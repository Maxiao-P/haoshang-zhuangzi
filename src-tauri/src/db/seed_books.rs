use super::{seed_zhuangzi::to_traditional, Result};
use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

// Register each pack with include_str!("../../data/books/<id>.json").
const BUILTIN_PACKS: &[&str] = &[
    include_str!("../../data/books/daodejing.json"),
    include_str!("../../data/books/daxue.json"),
    include_str!("../../data/books/zhongyong.json"),
    include_str!("../../data/books/lunyu.json"),
    include_str!("../../data/books/mengzi.json"),
    include_str!("../../data/books/shijing.json"),
    include_str!("../../data/books/shangshu.json"),
    include_str!("../../data/books/liji.json"),
    include_str!("../../data/books/zhouyi.json"),
    include_str!("../../data/books/chunqiu.json"),
];

#[derive(Deserialize)]
pub struct BookPack {
    book: Book,
    chapters: Vec<Chapter>,
}
#[derive(Deserialize)]
struct Book {
    id: String,
    title: String,
    subtitle: String,
    category: String,
    dynasty: String,
    author: String,
    description: String,
    cover_key: String,
    divisions: Vec<String>,
    order_index: i64,
}
#[derive(Deserialize)]
struct Chapter {
    id: String,
    order_index: i64,
    division: String,
    title: String,
    passages: Vec<Passage>,
}
#[derive(Deserialize)]
struct Passage {
    id: String,
    order_index: i64,
    section_title: String,
    original: String,
    plain_translation: String,
    commentary: String,
    ancient_note: Option<AncientNote>,
    annotations: Vec<Annotation>,
    ruby: Option<Vec<Ruby>>,
}
#[derive(Deserialize)]
struct AncientNote {
    source: String,
    author: Option<String>,
    content: String,
}
#[derive(Deserialize, Serialize)]
struct Annotation {
    term: String,
    text: String,
}
#[derive(Deserialize, Serialize)]
struct Ruby {
    term: String,
    pinyin: String,
    gloss: String,
}

pub(super) fn ensure_zhuangzi(tx: &Connection) -> Result<()> {
    tx.execute(r#"INSERT INTO books(id,title,subtitle,category,dynasty,author,cover_key,divisions_json,order_index)
        VALUES('zhuangzi','庄子','南华真经 · 三十三篇','道家','战国','庄周','zhuangzi','["内篇","外篇","杂篇"]',1)
        ON CONFLICT(id) DO NOTHING"#, [])?;
    Ok(())
}

pub fn seed_builtin_books(tx: &Connection) -> Result<()> {
    ensure_zhuangzi(tx)?;
    for pack in BUILTIN_PACKS {
        seed_book_pack(tx, pack)?;
    }
    Ok(())
}

pub fn seed_book_pack(tx: &Connection, json_str: &str) -> Result<()> {
    if tx.is_autocommit() {
        let transaction = tx.unchecked_transaction()?;
        seed_book_pack(&transaction, json_str)?;
        transaction.commit()?;
        return Ok(());
    }
    let BookPack { book: b, chapters } = serde_json::from_str(json_str)?;
    if b.id == "zhuangzi" || b.id.trim().is_empty() {
        return Err("书包编号为空或与庄子冲突".into());
    }
    let key = format!("book_seed_hash:{}", b.id);
    let hash: String = Sha256::digest(json_str.as_bytes())
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect();
    if tx.query_row(
        "SELECT EXISTS(SELECT 1 FROM app_meta WHERE key=? AND value=?)",
        [&key, &hash],
        |r| r.get::<_, bool>(0),
    )? {
        return Ok(());
    }
    tx.execute("INSERT INTO books(id,title,subtitle,category,dynasty,author,description,cover_key,divisions_json,order_index)
        VALUES(?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET
        title=excluded.title,subtitle=excluded.subtitle,category=excluded.category,dynasty=excluded.dynasty,
        author=excluded.author,description=excluded.description,cover_key=excluded.cover_key,
        divisions_json=excluded.divisions_json,order_index=excluded.order_index",
        params![b.id,b.title,b.subtitle,b.category,b.dynasty,b.author,b.description,b.cover_key,serde_json::to_string(&b.divisions)?,b.order_index])?;
    for ch in chapters {
        if tx.execute("INSERT INTO chapters(id,book_id,order_index,division,title) VALUES(?,?,?,?,?)
            ON CONFLICT(id) DO UPDATE SET order_index=excluded.order_index,division=excluded.division,title=excluded.title
            WHERE chapters.book_id=excluded.book_id", params![ch.id,b.id,ch.order_index,ch.division,ch.title])? == 0 {
            return Err(format!("篇目编号已被其他典籍使用：{}",ch.id).into());
        }
        for p in ch.passages {
            if tx.execute("INSERT INTO passages(id,chapter_id,order_index,section_title,original,content_traditional,ruby_json)
                VALUES(?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET
                order_index=excluded.order_index, original=excluded.original,content_traditional=excluded.content_traditional,
                ruby_json=excluded.ruby_json,section_title=CASE WHEN trim(passages.section_title)='' THEN excluded.section_title ELSE passages.section_title END
                WHERE passages.chapter_id=excluded.chapter_id",
                params![p.id,ch.id,p.order_index,p.section_title,p.original,to_traditional(&p.original),serde_json::to_string(&p.ruby.unwrap_or_default())?])? == 0 {
                return Err(format!("段落编号已被其他篇目使用：{}",p.id).into());
            }
            let notes = serde_json::to_string(&p.annotations)?;
            let mut stmt = tx.prepare_cached("INSERT INTO builtin_references
                (id,passage_id,kind,source_title,author,content,annotations_json,export_allowed,ai_allowed,order_index)
                VALUES(?,?,?,?,?,?,?,0,1,?) ON CONFLICT(id) DO UPDATE SET
                source_title=excluded.source_title,author=excluded.author,content=excluded.content,
                annotations_json=excluded.annotations_json,export_allowed=0,ai_allowed=1,order_index=excluded.order_index")?;
            for (order, kind, source, content) in [
                (1, "plain", "濠上通俗白话（参考整理）", p.plain_translation),
                (2, "commentary", "濠上逐字精注与章旨", p.commentary),
            ] {
                stmt.execute(params![
                    format!("{}_{kind}", p.id),
                    p.id,
                    kind,
                    source,
                    "",
                    content,
                    notes,
                    order
                ])?;
            }
            let id = format!("{}_ancient_note", p.id);
            if let Some(note) = p.ancient_note {
                stmt.execute(params![
                    id,
                    p.id,
                    "ancient_note",
                    note.source,
                    note.author.unwrap_or_default(),
                    note.content,
                    "[]",
                    3
                ])?;
            } else {
                tx.execute("DELETE FROM builtin_references WHERE id=? AND passage_id=? AND kind='ancient_note'",[id,p.id])?;
            }
        }
    }
    tx.execute("INSERT INTO app_meta(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",[key,hash])?;
    Ok(())
}
