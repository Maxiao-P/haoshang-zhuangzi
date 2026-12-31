use super::*;
use rusqlite::params;
use serde::{Deserialize, Serialize};

#[derive(Serialize, Deserialize, Debug, Clone)]
pub struct Anchor {
    pub selected_text: String,
    #[serde(default)]
    pub prefix_text: String,
    #[serde(default)]
    pub suffix_text: String,
    pub start_offset: usize,
    pub end_offset: usize,
}
#[derive(Serialize, Debug, PartialEq)]
pub struct Resolution {
    pub status: &'static str,
    pub start_offset: Option<usize>,
    pub end_offset: Option<usize>,
}

pub fn resolve_anchor_offset(text: &str, a: &Anchor) -> Resolution {
    let unknown = Resolution {
        status: "needs_confirmation",
        start_offset: None,
        end_offset: None,
    };
    if a.selected_text.is_empty() {
        return unknown;
    }
    let mut exact = None;
    let mut contextual = vec![];
    let mut matches = vec![];
    for (i, _) in text
        .char_indices()
        .filter(|(i, _)| text[*i..].starts_with(&a.selected_text))
    {
        let start = text[..i].encode_utf16().count();
        let end = start + a.selected_text.encode_utf16().count();
        if (start, end) == (a.start_offset, a.end_offset) {
            exact = Some(start)
        }
        if text[..i].ends_with(&a.prefix_text)
            && text[i + a.selected_text.len()..].starts_with(&a.suffix_text)
        {
            contextual.push(start)
        }
        matches.push(start)
    }
    let found = if contextual.len() == 1 {
        Some(contextual[0])
    } else if matches.len() == 1 {
        Some(matches[0])
    } else {
        exact.filter(|pos| contextual.contains(pos))
    };
    if let Some(pos) = found {
        return Resolution {
            status: if Some(pos) == exact {
                "exact"
            } else {
                "recovered"
            },
            start_offset: Some(pos),
            end_offset: Some(pos + a.selected_text.encode_utf16().count()),
        };
    }
    unknown
}
const BOOKS: &str = "SELECT b.id,b.title,b.subtitle,b.category,b.dynasty,b.author,b.description,b.cover_key,
 b.divisions_json divisions,b.order_index,b.is_builtin,b.enabled,
 (SELECT count(*) FROM chapters WHERE book_id=b.id) chapter_count,
 (SELECT count(*) FROM chapters c JOIN passages p ON c.id=p.chapter_id WHERE c.book_id=b.id) passage_count,
 (SELECT count(*) FROM chapters c JOIN passages p ON c.id=p.chapter_id JOIN interpretations i ON i.passage_id=p.id WHERE c.book_id=b.id AND trim(i.content)<>'') interpretation_count,
 (SELECT count(*) FROM chapters c JOIN passages p ON c.id=p.chapter_id JOIN notes n ON n.passage_id=p.id WHERE c.book_id=b.id) note_count
 FROM books b";

pub fn list_books(c: &Connection) -> Result<Vec<V>> {
    rows(
        c,
        &format!("{BOOKS} WHERE b.enabled=1 ORDER BY b.order_index,b.id"),
        [],
    )
}

const CHAPTERS:&str="SELECT c.*,b.title book_title,(SELECT count(*) FROM passages WHERE chapter_id=c.id) passage_count,
 (SELECT count(*) FROM interpretations i JOIN passages p ON p.id=i.passage_id WHERE p.chapter_id=c.id AND trim(i.content)<>'') interpretation_count,
 (SELECT count(*) FROM notes n JOIN passages p ON p.id=n.passage_id WHERE p.chapter_id=c.id) note_count,
 (SELECT count(*) FROM annotations a JOIN passages p ON p.id=a.passage_id WHERE p.chapter_id=c.id) annotation_count FROM chapters c JOIN books b ON b.id=c.book_id";
pub fn list_chapters(c: &Connection, book_id: Option<String>) -> Result<Vec<V>> {
    rows(c, &format!("{CHAPTERS} WHERE b.enabled=1 AND (?1 IS NULL OR c.book_id=?1) ORDER BY b.order_index,c.order_index"), [book_id])
}
const PASSAGES:&str="SELECT p.id,p.chapter_id,p.order_index,p.section_title,p.original,p.content_traditional,p.ruby_json ruby_items,
 (SELECT content FROM builtin_references WHERE passage_id=p.id AND kind='plain' ORDER BY order_index LIMIT 1) builtin_plain,
 (SELECT annotations_json FROM builtin_references WHERE passage_id=p.id AND kind='plain' ORDER BY order_index LIMIT 1) builtin_annotations,
 (SELECT count(*) FROM reference_entries WHERE passage_id=p.id) reference_count,
 (SELECT count(*) FROM notes WHERE passage_id=p.id) note_count FROM passages p";
fn enrich(c: &Connection, p: &mut V) -> Result<()> {
    let id = p["id"].as_str().unwrap();
    let mut marks = rows(
        c,
        "SELECT * FROM annotations WHERE passage_id=? ORDER BY start_offset",
        [id],
    )?;
    for m in &mut marks {
        let a = serde_json::from_value(m.clone())?;
        m["resolution"] = json!(resolve_anchor_offset(p["original"].as_str().unwrap(), &a));
    }
    let current = rows(c, "SELECT * FROM interpretations WHERE passage_id=?", [id])?.pop();
    p["annotations"] = json!(marks);
    p["interpretation"] = json!(current);
    Ok(())
}
pub fn get_chapter_detail(c: &Connection, chapter_id: String) -> Result<V> {
    let chapter = one(c, &format!("{CHAPTERS} WHERE c.id=?"), [&chapter_id])?;
    let mut ps = rows(
        c,
        &format!("{PASSAGES} WHERE chapter_id=? ORDER BY order_index"),
        [&chapter_id],
    )?;
    for p in &mut ps {
        enrich(c, p)?;
    }
    Ok(json!({"chapter":chapter,"passages":ps}))
}
pub fn update_reading_position(
    c: &Connection,
    chapter_id: String,
    passage_id: Option<String>,
) -> Result<()> {
    let book: String = c.query_row(
        "SELECT c.book_id FROM chapters c JOIN passages p ON p.chapter_id=c.id WHERE c.id=?1 AND (?2 IS NULL OR p.id=?2) LIMIT 1",
        params![chapter_id, passage_id], |row| row.get(0)
    )?;
    let mut positions = settings(c)?["book_positions"].take();
    if !positions.is_object() {
        positions = json!({});
    }
    positions[&book] = json!({"chapter_id":chapter_id,"passage_id":passage_id});
    c.execute("INSERT INTO app_settings(key,value) VALUES
        ('last_book_id',json_quote(?1)),('last_chapter_id',json_quote(?2)),('last_passage_id',json_quote(?3)),('book_positions',?4)
        ON CONFLICT(key) DO UPDATE SET value=excluded.value",
        params![book,chapter_id,passage_id,positions.to_string()])?;
    Ok(())
}
pub fn update_passage_section_title(
    c: &Connection,
    passage_id: String,
    section_title: String,
) -> Result<()> {
    changed(c.execute(
        "UPDATE passages SET section_title=? WHERE id=?",
        [section_title, passage_id],
    )?)
}
#[derive(Deserialize)]
pub struct AnnotationInput {
    pub id: Option<String>,
    pub passage_id: String,
    pub mark_type: String,
    #[serde(flatten)]
    pub anchor: Anchor,
}
pub fn upsert_annotation(c: &Connection, input: AnnotationInput) -> Result<V> {
    let a = input.anchor;
    let id = input.id.unwrap_or_else(uid);
    c.execute("INSERT INTO annotations VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET mark_type=excluded.mark_type,selected_text=excluded.selected_text,prefix_text=excluded.prefix_text,suffix_text=excluded.suffix_text,start_offset=excluded.start_offset,end_offset=excluded.end_offset WHERE annotations.passage_id=excluded.passage_id
 ON CONFLICT(passage_id,mark_type,start_offset,end_offset) DO UPDATE SET selected_text=excluded.selected_text,prefix_text=excluded.prefix_text,suffix_text=excluded.suffix_text",
 params![id,input.passage_id,input.mark_type,a.selected_text,a.prefix_text,a.suffix_text,a.start_offset,a.end_offset]).and_then(|n|if n==0{Err(rusqlite::Error::InvalidQuery)}else{Ok(n)})?;
    let m=one(c,"SELECT * FROM annotations WHERE passage_id=? AND mark_type=? AND start_offset=? AND end_offset=?",params![input.passage_id,input.mark_type,a.start_offset,a.end_offset])?;
    if input.mark_type == "to_share" {
        c.execute("INSERT INTO notes VALUES(?,?,?,'quote','金句',?,'[]',1,?5,?5) ON CONFLICT(annotation_id) DO UPDATE SET in_weekly_basket=1,content=excluded.content,updated_at=excluded.updated_at",params![uid(),input.passage_id,m["id"].as_str(),a.selected_text,now()])?;
    }
    Ok(m)
}
pub fn delete_annotation(c: &Connection, id: String) -> Result<()> {
    changed(c.execute("DELETE FROM annotations WHERE id=?", [id])?)
}
const ENTRIES:&str="SELECT e.*,s.author,s.book_title,s.source_type FROM reference_entries e JOIN reference_sources s ON s.id=e.source_id";
pub fn get_passage_studio(c: &Connection, passage_id: String) -> Result<V> {
    let mut p = one(c, &format!("{PASSAGES} WHERE p.id=?"), [&passage_id])?;
    enrich(c, &mut p)?;
    Ok(json!({"passage":p,"interpretation":p["interpretation"],
 "builtin_references":rows(c,"SELECT id,passage_id,kind,source_title,author,content,annotations_json annotations,export_allowed,ai_allowed,order_index FROM builtin_references WHERE passage_id=? ORDER BY order_index",[&passage_id])?,
 "reference_sources":rows(c,"SELECT * FROM reference_sources ORDER BY rowid",[])?,
 "reference_entries":rows(c,&format!("{ENTRIES} WHERE passage_id=?"),[&passage_id])?,
 "versions":rows(c,"SELECT * FROM interpretation_versions WHERE passage_id=? ORDER BY id DESC",[&passage_id])?,
 "notes":list_notes(c,Some(NoteFilter{passage_id:Some(passage_id),..Default::default()}))?}))
}
pub fn create_reference_source(
    c: &Connection,
    author: String,
    book_title: String,
    source_type: String,
) -> Result<V> {
    let id = uid();
    c.execute(
        "INSERT INTO reference_sources VALUES(?,?,?,?)",
        [&id, &author, &book_title, &source_type],
    )?;
    one(c, "SELECT * FROM reference_sources WHERE id=?", [id])
}
#[derive(Deserialize)]
pub struct EntryInput {
    pub id: Option<String>,
    pub passage_id: String,
    pub source_id: String,
    pub content: String,
    #[serde(default)]
    pub key_points: String,
    #[serde(default)]
    pub page_ref: String,
}
pub fn upsert_reference_entry(c: &Connection, input: EntryInput) -> Result<V> {
    let id = input.id.unwrap_or_else(uid);
    c.execute("INSERT INTO reference_entries VALUES(?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET passage_id=excluded.passage_id,source_id=excluded.source_id,content=excluded.content,key_points=excluded.key_points,page_ref=excluded.page_ref",params![id,input.passage_id,input.source_id,input.content,input.key_points,input.page_ref])?;
    one(c, &format!("{ENTRIES} WHERE e.id=?"), [id])
}
pub fn delete_reference_entry(c: &Connection, id: String) -> Result<()> {
    changed(c.execute("DELETE FROM reference_entries WHERE id=?", [id])?)
}
pub fn update_reference_key_points(
    c: &Connection,
    entry_id: String,
    key_points: String,
) -> Result<()> {
    changed(c.execute(
        "UPDATE reference_entries SET key_points=? WHERE id=?",
        [key_points, entry_id],
    )?)
}
pub fn save_interpretation(
    c: &Connection,
    passage_id: String,
    content: String,
    origin_type: String,
    change_note: String,
    is_finalized: bool,
) -> Result<V> {
    let ts = now();
    c.execute("INSERT INTO interpretation_versions(passage_id,content,origin_type,change_note,is_finalized,created_at)
 SELECT ?1,?2,?3,?4,?5,?6 WHERE NOT EXISTS(SELECT 1 FROM interpretations WHERE passage_id=?1 AND content=?2)",params![passage_id,content,origin_type,change_note,is_finalized,ts])?;
    c.execute("INSERT INTO interpretations VALUES(?,?,?,?,?,?) ON CONFLICT(passage_id) DO UPDATE SET content=excluded.content,origin_type=excluded.origin_type,change_note=excluded.change_note,is_finalized=excluded.is_finalized,updated_at=excluded.updated_at",params![passage_id,content,origin_type,change_note,is_finalized,ts])?;
    one(
        c,
        "SELECT * FROM interpretations WHERE passage_id=?",
        [passage_id],
    )
}
#[derive(Deserialize, Default)]
pub struct NoteFilter {
    pub book_id: Option<String>,
    pub passage_id: Option<String>,
    pub note_type: Option<String>,
    pub in_weekly_basket: Option<bool>,
    pub query: Option<String>,
    pub tag: Option<String>,
}
#[derive(Deserialize)]
pub struct NoteInput {
    pub id: Option<String>,
    pub passage_id: Option<String>,
    pub note_type: String,
    #[serde(default)]
    pub title: String,
    pub content: String,
    #[serde(default)]
    pub tags: Vec<String>,
    #[serde(default)]
    pub in_weekly_basket: bool,
}
const NOTES: &str = "SELECT n.id, n.passage_id, n.annotation_id, n.note_type, n.title, n.content,
    n.tags_json tags, n.in_weekly_basket, n.created_at, n.updated_at,
    c.book_id, b.title book_title, p.chapter_id, c.title chapter_title, p.order_index passage_order_index, p.section_title
    FROM notes n
    LEFT JOIN passages p ON p.id = n.passage_id
    LEFT JOIN chapters c ON c.id = p.chapter_id LEFT JOIN books b ON b.id=c.book_id";
pub fn list_notes(c: &Connection, filter: Option<NoteFilter>) -> Result<Vec<V>> {
    let f = filter.unwrap_or_default();
    let mut notes = rows(
        c,
        &format!(
            "{NOTES} WHERE (?1 IS NULL OR n.passage_id=?1)
            AND (?2 IS NULL OR n.note_type=?2)
            AND (?3 IS NULL OR n.in_weekly_basket=?3)
            AND (?4 IS NULL OR EXISTS(SELECT 1 FROM json_each(n.tags_json) WHERE value=?4))
            AND (?5 IS NULL OR c.book_id=?5)
            ORDER BY n.updated_at DESC,n.rowid DESC"
        ),
        params![
            f.passage_id,
            f.note_type,
            f.in_weekly_basket,
            f.tag,
            f.book_id
        ],
    )?;
    if let Some(q) = f.query {
        retain_hits(
            &mut notes,
            &normalize(&q),
            &["title", "content", "tags", "chapter_title", "section_title"],
        )
    }
    Ok(notes)
}
pub fn upsert_note(c: &Connection, input: NoteInput) -> Result<V> {
    let id = input.id.unwrap_or_else(uid);
    c.execute("INSERT INTO notes VALUES(?,?,NULL,?,?,?,?,?,?8,?8) ON CONFLICT(id) DO UPDATE SET passage_id=excluded.passage_id,note_type=excluded.note_type,title=excluded.title,content=excluded.content,tags_json=excluded.tags_json,in_weekly_basket=excluded.in_weekly_basket,updated_at=excluded.updated_at",params![id,input.passage_id,input.note_type,input.title,input.content,json!(input.tags).to_string(),input.in_weekly_basket,now()])?;
    one(c, &format!("{NOTES} WHERE n.id=?"), [id])
}
pub fn delete_note(c: &Connection, id: String) -> Result<()> {
    changed(c.execute("DELETE FROM notes WHERE id=?", [id])?)
}
pub fn toggle_note_basket(c: &Connection, id: String, in_weekly_basket: bool) -> Result<()> {
    changed(c.execute(
        "UPDATE notes SET in_weekly_basket=?,updated_at=? WHERE id=?",
        params![in_weekly_basket, now(), id],
    )?)
}
fn retain_hits(data: &mut Vec<V>, q: &str, fields: &[&str]) {
    data.retain(|v| {
        !q.is_empty()
            && fields
                .iter()
                .any(|k| normalize(&v[k].to_string()).contains(q))
    })
}
pub fn global_search(c: &Connection, query: String, book_id: Option<String>) -> Result<V> {
    let q = normalize(&query);
    let mut ps=rows(c,"SELECT p.id,p.chapter_id,c.book_id,b.title book_title,c.title chapter_title,p.section_title,p.original FROM passages p JOIN chapters c ON c.id=p.chapter_id JOIN books b ON b.id=c.book_id WHERE (?1 IS NULL OR c.book_id=?1) ORDER BY b.order_index,c.order_index,p.order_index",[&book_id])?;
    retain_hits(&mut ps, &q, &["chapter_title", "section_title", "original"]);
    let mut it = rows(c, "SELECT i.* FROM interpretations i JOIN passages p ON p.id=i.passage_id JOIN chapters c ON c.id=p.chapter_id WHERE (?1 IS NULL OR c.book_id=?1)", [&book_id])?;
    retain_hits(&mut it, &q, &["content"]);
    let notes = list_notes(
        c,
        Some(NoteFilter {
            query: Some(query),
            book_id: book_id.clone(),
            ..Default::default()
        }),
    )?;
    let mut ls=rows(c,"SELECT l.id,l.title,l.core_takeaway,l.status,l.lesson_date,l.reflection_resonance,l.reflection_unclear,l.reflection_next,coalesce(l.snapshot_json,(SELECT group_concat(title||' '||content) FROM lesson_blocks WHERE lesson_id=l.id)) body FROM lessons l
        WHERE ?1 IS NULL OR EXISTS(SELECT 1 FROM lesson_blocks lb LEFT JOIN notes n ON n.id=lb.note_id
        JOIN passages p ON p.id=lb.passage_id OR p.id=n.passage_id JOIN chapters c ON c.id=p.chapter_id
        WHERE lb.lesson_id=l.id AND c.book_id=?1)",[book_id])?;
    retain_hits(
        &mut ls,
        &q,
        &[
            "title",
            "core_takeaway",
            "reflection_resonance",
            "reflection_unclear",
            "reflection_next",
            "body",
        ],
    );
    for l in &mut ls {
        l.as_object_mut().unwrap().remove("body");
    }
    Ok(json!({"passages":ps,"interpretations":it,"notes":notes,"lessons":ls}))
}
pub fn get_home_summary(c: &Connection) -> Result<V> {
    let s = settings(c)?;
    let chapter = one(
        c,
        &format!("{CHAPTERS} WHERE c.id=?"),
        [s["last_chapter_id"].as_str()],
    )?;
    let books = list_books(c)?;
    let last_book = match books.iter().find(|b| b["id"] == chapter["book_id"]) {
        Some(book) => book.clone(),
        None => one(
            c,
            &format!("{BOOKS} WHERE b.id=?"),
            [chapter["book_id"].as_str()],
        )?,
    };
    let passage=one(c,"SELECT id,chapter_id,order_index,section_title,original FROM passages WHERE chapter_id=? ORDER BY (id IS ? ) DESC,order_index LIMIT 1",params![chapter["id"].as_str(),s["last_passage_id"].as_str()])?;
    let lesson=rows(c,"SELECT * FROM lessons WHERE status!='completed' ORDER BY (date(lesson_date,'weekday 0')=date('now','localtime','weekday 0')) DESC,status='preparing' DESC,updated_at DESC LIMIT 1",[])?.pop();
    Ok(
        json!({"books":books,"last_book":last_book,"last_chapter":chapter,"last_passage":passage,"current_lesson":lesson,"last_lesson_carryover":crate::commands::lesson::carryover(c)?,"recent_notes":rows(c,&format!("{NOTES} ORDER BY n.updated_at DESC,n.rowid DESC LIMIT 5"),[])?, "basket_count":c.query_row("SELECT count(*) FROM notes WHERE in_weekly_basket=1",[],|r|r.get::<_,i64>(0))?}),
    )
}
