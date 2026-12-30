use crate::db::*;
use crate::AppState;
use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value as V};
use tauri::{
    AppHandle, Emitter, Manager, PhysicalPosition, PhysicalSize, State, WebviewUrl,
    WebviewWindowBuilder,
};

#[derive(Deserialize)]
pub struct CreateLesson {
    pub title: String,
    #[serde(default)]
    pub core_takeaway: String,
    pub lesson_date: Option<String>,
    pub template: String,
    #[serde(default)]
    pub include_carryover: bool,
}
#[derive(Deserialize)]
pub struct UpdateLesson {
    pub id: String,
    pub title: Option<String>,
    pub core_takeaway: Option<String>,
    pub lesson_date: Option<String>,
    pub status: Option<String>,
}
#[derive(Deserialize)]
pub struct BlockInput {
    pub id: Option<String>,
    pub lesson_id: String,
    pub block_type: String,
    #[serde(default)]
    pub title: String,
    pub content: String,
    pub priority: String,
    pub show_in_handout: bool,
    pub passage_id: Option<String>,
    pub note_id: Option<String>,
    pub order_index: Option<i64>,
    pub layout: Option<String>,
    pub subtitle: Option<String>,
    pub bg_theme: Option<String>,
    pub speaker_notes: Option<String>,
}

const HEADER:&str="SELECT revision,source,id,title,core_takeaway,lesson_date,template,status,created_at,updated_at,completed_at,reflection_resonance,reflection_unclear,reflection_next FROM lessons";
pub fn list_lessons(c: &Connection) -> Result<Vec<V>> {
    rows(
        c,
        &format!("{HEADER} ORDER BY lesson_date DESC, updated_at DESC"),
        [],
    )
}
fn blocks(c: &Connection, id: &str) -> Result<Vec<V>> {
    rows(c,"SELECT b.*,p.original,p.ruby_json ruby_items,i.content interpretation_content,n.content note_content FROM lesson_blocks b LEFT JOIN passages p ON b.passage_id=p.id LEFT JOIN interpretations i ON i.passage_id=p.id LEFT JOIN notes n ON n.id=b.note_id WHERE lesson_id=? ORDER BY b.order_index,b.rowid",[id])
}
fn snapshot_blocks(mut bs: V) -> Result<V> {
    for block in bs.as_array_mut().ok_or("快照缺失")? {
        let legacy = block.get("speaker_notes").is_none();
        for (key, value) in [
            ("layout", "plain"),
            ("subtitle", ""),
            ("bg_theme", "paper_plain"),
            ("speaker_notes", ""),
        ] {
            if block[key].is_null() {
                block[key] = json!(value);
            }
        }
        if legacy
            && (block["show_in_handout"] != true
                || is_reminder(block["block_type"].as_str().unwrap_or_default()))
        {
            block["show_in_handout"] = json!(false);
            block["speaker_notes"] = block["content"].clone();
        }
    }
    Ok(bs)
}
fn is_reminder(kind: &str) -> bool {
    kind.trim().eq_ignore_ascii_case("reminder")
}
pub fn get_lesson_detail(c: &Connection, lesson_id: String) -> Result<V> {
    let lesson = one(c, "SELECT * FROM lessons WHERE id=?", [&lesson_id])?;
    let bs = if let Some(raw) = lesson["snapshot_json"].as_str() {
        snapshot_blocks(serde_json::from_str::<V>(raw)?["blocks"].take())?
    } else {
        json!(blocks(c, &lesson_id)?)
    };
    Ok(json!({"lesson":lesson,"blocks":bs}))
}
pub fn carryover(c: &Connection) -> Result<V> {
    let Some(last)=rows(c,"SELECT id,title,reflection_next,snapshot_json snapshot FROM lessons WHERE status='completed' ORDER BY completed_at DESC,rowid DESC LIMIT 1",[])?.pop() else{return Ok(V::Null)};
    let normalized = snapshot_blocks(last["snapshot"]["blocks"].clone())?;
    let bs: Vec<_> = normalized
        .as_array()
        .ok_or("快照缺失")?
        .iter()
        .filter(|b| b["priority"] == "next_time")
        .collect();
    Ok(
        json!({"lesson_id":last["id"],"title":last["title"],"blocks":bs,"reflection_next":last["reflection_next"]}),
    )
}
pub fn create_lesson(c: &Connection, input: CreateLesson) -> Result<V> {
    let template: &[(&str, &str)] = match input.template.as_str() {
        "fable" => &[
            ("original", "读寓言"),
            ("interpretation", "用自己的话讲"),
            ("question", "故事里的疑问"),
            ("life_case", "回到生活"),
        ],
        "quote" => &[
            ("quote", "读金句"),
            ("interpretation", "这句话的意思"),
            ("question", "大家怎么想？"),
        ],
        "life_topic" => &[
            ("life_case", "生活中的困惑"),
            ("original", "庄子怎么说"),
            ("question", "试着换个角度"),
        ],
        "blank" => &[],
        _ => return Err("未知模板".into()),
    };
    let id = uid();
    c.execute("INSERT INTO lessons(id,title,core_takeaway,lesson_date,template,created_at,updated_at) VALUES(?,?,?,?,?,?6,?6)",params![id,input.title,input.core_takeaway,input.lesson_date.unwrap_or_else(today),input.template,now()])?;
    for (i, (kind, title)) in template.iter().enumerate() {
        let (layout, theme) = match *kind {
            "original" => ("original", "paper_plain"),
            "quote" => ("quote", "distant_hills"),
            "question" => ("question", "ink_fish"),
            "life_case" => ("story", "pine_branch"),
            _ => ("plain", "paper_plain"),
        };
        c.execute(
            "INSERT INTO lesson_blocks(id,lesson_id,order_index,block_type,title,content,priority,show_in_handout,layout,bg_theme) VALUES(?,?,?,?,?,'','must',1,?,?)",
            params![uid(), id, i + 1, kind, title,layout,theme],
        )?;
    }
    if input.include_carryover {
        if let Some(bs) = carryover(c)?["blocks"].as_array() {
            for b in bs {
                copy_block(c, &id, b, true)?;
            }
        }
    }
    get_lesson_detail(c, id)
}
fn copy_block(c: &Connection, id: &str, b: &V, carry: bool) -> Result<()> {
    let mut block: BlockInput = serde_json::from_value(b.clone())?;
    block.id = None;
    block.lesson_id = id.into();
    block.order_index = None;
    if carry {
        block.priority = "optional".into();
    }
    if let Some(n) = &block.note_id {
        if rows(c, "SELECT id FROM notes WHERE id=?", [n])?.is_empty() {
            block.note_id = None;
        }
    }
    upsert_lesson_block(c, block)?;
    Ok(())
}
pub fn duplicate_lesson(c: &Connection, lesson_id: String, new_title: Option<String>) -> Result<V> {
    let detail = get_lesson_detail(c, lesson_id)?;
    let l = &detail["lesson"];
    let title = new_title
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| format!("{}（副本）", l["title"].as_str().unwrap_or_default()));
    let id = uid();
    c.execute("INSERT INTO lessons(id,title,core_takeaway,lesson_date,template,created_at,updated_at) VALUES(?,?,?,?,?,?6,?6)",params![id,title,l["core_takeaway"].as_str(),today(),l["template"].as_str(),now()])?;
    for b in detail["blocks"].as_array().ok_or("缺少内容块")? {
        copy_block(c, &id, b, false)?;
    }
    get_lesson_detail(c, id)
}
fn touch(c: &Connection, id: &str) -> Result<()> {
    changed(c.execute(
        "UPDATE lessons SET revision=revision+1,updated_at=? WHERE id=? AND status!='completed'",
        params![now(), id],
    )?)
}
pub fn update_lesson(c: &Connection, input: UpdateLesson) -> Result<V> {
    if input.status.as_deref() == Some("completed") {
        return Err("请使用结课命令保存快照".into());
    }
    changed(c.execute("UPDATE lessons SET revision=revision+1,title=coalesce(?,title),core_takeaway=coalesce(?,core_takeaway),lesson_date=coalesce(?,lesson_date),status=coalesce(?,status),updated_at=? WHERE id=? AND status!='completed'",params![input.title,input.core_takeaway,input.lesson_date,input.status,now(),input.id])?)?;
    get_lesson_detail(c, input.id)
}
pub fn delete_lesson(c: &Connection, id: String) -> Result<()> {
    if one(c, "SELECT status FROM lessons WHERE id=?", [&id])?["status"] == "completed" {
        return Err("已归档的往期课程受保护，不可直接删除".into());
    }
    changed(c.execute(
        "DELETE FROM lessons WHERE id=? AND status!='completed'",
        [id],
    )?)
}
pub fn upsert_lesson_block(c: &Connection, input: BlockInput) -> Result<V> {
    if !matches!(
        input.layout.as_deref(),
        None | Some(
            "cover" | "original" | "plain" | "quote" | "story" | "compare" | "question" | "summary"
        )
    ) || !matches!(
        input.bg_theme.as_deref(),
        None | Some("paper_plain" | "distant_hills" | "pine_branch" | "ink_fish")
    ) {
        return Err("未知版式或背景".into());
    }
    touch(c, &input.lesson_id)?;
    let id = input.id.unwrap_or_else(uid);
    changed(c.execute("INSERT INTO lesson_blocks(id,lesson_id,order_index,block_type,title,content,priority,show_in_handout,passage_id,note_id,layout,subtitle,bg_theme,speaker_notes) VALUES(?1,?2,coalesce(?3,(SELECT order_index FROM lesson_blocks WHERE id=?1),(SELECT coalesce(max(order_index),0)+1 FROM lesson_blocks WHERE lesson_id=?2)),?4,?5,?6,?7,?8,?9,?10,coalesce(?11,'plain'),coalesce(?12,''),coalesce(?13,'paper_plain'),coalesce(?14,''))
 ON CONFLICT(id) DO UPDATE SET order_index=excluded.order_index,block_type=excluded.block_type,title=excluded.title,content=excluded.content,priority=excluded.priority,show_in_handout=excluded.show_in_handout,passage_id=excluded.passage_id,note_id=excluded.note_id,
 layout=coalesce(?11,layout),subtitle=coalesce(?12,subtitle),bg_theme=coalesce(?13,bg_theme),speaker_notes=coalesce(?14,speaker_notes) WHERE lesson_blocks.lesson_id=excluded.lesson_id",params![id,input.lesson_id,input.order_index,input.block_type,input.title,input.content,input.priority,input.show_in_handout && !is_reminder(&input.block_type),input.passage_id,input.note_id,input.layout,input.subtitle,input.bg_theme,input.speaker_notes])?)?;
    one(c, "SELECT * FROM lesson_blocks WHERE id=?", [id])
}
pub fn delete_lesson_block(c: &Connection, id: String) -> Result<()> {
    let lesson_id: String = c.query_row(
        "SELECT lesson_id FROM lesson_blocks WHERE id=?",
        [&id],
        |r| r.get(0),
    )?;
    touch(c, &lesson_id)?;
    changed(c.execute("DELETE FROM lesson_blocks WHERE id=?", [id])?)
}
pub fn reorder_lesson_blocks(
    c: &Connection,
    lesson_id: String,
    block_ids: Vec<String>,
) -> Result<()> {
    let mut ids: Vec<String> = c
        .prepare("SELECT id FROM lesson_blocks WHERE lesson_id=?")?
        .query_map([&lesson_id], |r| r.get(0))?
        .collect::<rusqlite::Result<_>>()?;
    let mut requested = block_ids.clone();
    requested.sort();
    ids.sort();
    if requested != ids {
        return Err("排序必须包含本课全部内容块且不能重复".into());
    }
    touch(c, &lesson_id)?;
    for (i, id) in block_ids.iter().enumerate() {
        c.execute(
            "UPDATE lesson_blocks SET order_index=? WHERE id=?",
            params![i + 1, id],
        )?;
    }
    Ok(())
}
pub fn complete_lesson_with_snapshot(c: &Connection, lesson_id: String) -> Result<V> {
    let mut detail = get_lesson_detail(c, lesson_id.clone())?;
    if detail["lesson"]["status"] != "completed" {
        let ts = now();
        if detail["lesson"].get("revision").is_some() {
            touch(c, &lesson_id)?;
            detail["lesson"]["revision"] =
                json!(detail["lesson"]["revision"].as_i64().ok_or("版本异常")? + 1);
        }
        detail["lesson"]["status"] = json!("completed");
        detail["lesson"]["completed_at"] = json!(ts);
        detail["lesson"]["updated_at"] = json!(ts);
        detail["lesson"]
            .as_object_mut()
            .unwrap()
            .remove("snapshot_json");
        c.execute("UPDATE lessons SET status='completed',snapshot_json=?1,completed_at=?2,updated_at=?2 WHERE id=?3",params![detail.to_string(),ts,lesson_id])?;
    }
    get_lesson_detail(c, lesson_id)
}
pub fn save_lesson_reflection(
    c: &Connection,
    lesson_id: String,
    resonance: String,
    unclear: String,
    next_plan: String,
) -> Result<()> {
    changed(c.execute("UPDATE lessons SET revision=revision+1,reflection_resonance=?,reflection_unclear=?,reflection_next=?,updated_at=? WHERE id=? AND status='completed'",params![resonance,unclear,next_plan,now(),lesson_id])?)
}

fn plain_layout() -> String {
    "plain".into()
}
fn paper_theme() -> String {
    "paper_plain".into()
}
// Explicit public projection: linked private notes and presenter metadata never serialize.
#[derive(Clone, Deserialize, Serialize, Debug)]
pub struct PublicBlock {
    #[serde(default)]
    pub id: String,
    pub block_type: String,
    #[serde(default)]
    pub title: String,
    pub content: String,
    #[serde(default)]
    pub priority: String,
    #[serde(default)]
    pub show_in_handout: bool,
    #[serde(default)]
    pub ruby_items: Vec<Ruby>,
    #[serde(default = "plain_layout")]
    pub layout: String,
    #[serde(default)]
    pub subtitle: String,
    #[serde(default = "paper_theme")]
    pub bg_theme: String,
}
#[derive(Clone, Deserialize, Serialize, Debug)]
pub struct Ruby {
    term: String,
    pinyin: String,
    gloss: String,
}
#[derive(Clone, Deserialize, Serialize, Debug)]
#[serde(default)]
pub struct LivePresentationState {
    pub lesson_id: Option<String>,
    pub lesson_title: String,
    pub core_takeaway: String,
    pub current_index: usize,
    pub is_masked: bool,
    pub compact_20min: bool,
    pub show_ruby: bool,
    pub theme: String,
    pub font_scale: f64,
    pub visible_blocks: Vec<PublicBlock>,
}
impl Default for LivePresentationState {
    fn default() -> Self {
        Self {
            lesson_id: None,
            lesson_title: String::new(),
            core_takeaway: String::new(),
            current_index: 0,
            is_masked: false,
            compact_20min: false,
            show_ruby: true,
            theme: "moon_white".into(),
            font_scale: 1.,
            visible_blocks: vec![],
        }
    }
}
pub fn sanitize_live_presentation(mut s: LivePresentationState) -> LivePresentationState {
    let public = |b: &PublicBlock| {
        b.show_in_handout
            && !is_reminder(&b.block_type)
            && !b.priority.trim().eq_ignore_ascii_case("next_time")
            && (!s.compact_20min || b.priority == "must")
    };
    let pos = s
        .visible_blocks
        .iter()
        .take(s.current_index)
        .filter(|b| public(b))
        .count();
    s.visible_blocks.retain(public);
    s.current_index = pos.min(s.visible_blocks.len().saturating_sub(1));
    s
}
type Cmd<T> = std::result::Result<T, String>;
fn error(e: impl ToString) -> String {
    e.to_string()
}
#[tauri::command]
pub fn get_live_presentation_state(store: State<'_, AppState>) -> Cmd<LivePresentationState> {
    Ok(store.live.lock().map_err(error)?.clone())
}
#[tauri::command]
pub fn sync_live_presentation(
    app: AppHandle,
    store: State<'_, AppState>,
    state: LivePresentationState,
) -> Cmd<()> {
    let mut public = sanitize_live_presentation(state);
    if let Some(id) = &public.lesson_id {
        let audited = store.query(|c| {
            Ok(crate::services::publication_policy::audit_public_lesson(
                c,
                id,
                public.compact_20min,
            )?)
        })?;
        public.lesson_title = audited.title;
        public.core_takeaway = audited.goal;
        if !public.visible_blocks.is_empty() && !public.is_masked {
            public.visible_blocks = audited.blocks
        } else {
            public.visible_blocks.clear()
        }
        public.current_index = public
            .current_index
            .min(public.visible_blocks.len().saturating_sub(1));
    } else {
        public = LivePresentationState::default()
    }
    if !matches!(
        public.theme.as_str(),
        "moon_white" | "warm_paper" | "night_ink"
    ) {
        public.theme = "moon_white".into()
    }
    let mut live = store.live.lock().map_err(error)?;
    *live = public;
    app.emit("lesson:sync-slide", &*live).map_err(error)
}
#[tauri::command]
pub async fn open_audience_window(app: AppHandle, store: State<'_, AppState>) -> Cmd<()> {
    let w = if let Some(w) = app.get_webview_window("audience") {
        w
    } else {
        WebviewWindowBuilder::new(&app, "audience", WebviewUrl::App("audience.html".into()))
            .title("濠上 · 学员共享画面")
            .build()
            .map_err(error)?
    };
    w.show().map_err(error)?;
    w.set_focus().map_err(error)?;
    let live = store.live.lock().map_err(error)?;
    w.emit("lesson:sync-slide", &*live).map_err(error)
}
#[tauri::command]
pub fn close_audience_window(app: AppHandle) -> Cmd<()> {
    if let Some(w) = app.get_webview_window("audience") {
        w.close().map_err(error)?;
    }
    Ok(())
}
#[tauri::command]
pub fn arrange_meeting_split(app: AppHandle) -> Cmd<()> {
    let main = app.get_webview_window("main").ok_or("未找到讲师窗口")?;
    let audience = app
        .get_webview_window("audience")
        .ok_or("请先打开共享画面")?;
    let m = main
        .primary_monitor()
        .map_err(error)?
        .ok_or("未找到主屏幕")?;
    let area = m.work_area();
    let left = area.size.width * 3 / 5;
    for (w, x, width) in [(audience, 0, left), (main, left, area.size.width - left)] {
        w.unminimize().map_err(error)?;
        w.unmaximize().map_err(error)?;
        w.set_min_size(Some(PhysicalSize::new(
            width.min(480),
            area.size.height.min(400),
        )))
        .map_err(error)?;
        w.set_size(PhysicalSize::new(width, area.size.height))
            .map_err(error)?;
        w.set_position(PhysicalPosition::new(
            area.position.x + x as i32,
            area.position.y,
        ))
        .map_err(error)?;
        w.show().map_err(error)?;
    }
    Ok(())
}

pub fn list_lessons_with_preview(c: &Connection) -> Result<Vec<V>> {
    // A single indexed lookup per cover, with frozen courses read from their snapshot.
    let mut lessons=rows(c,"SELECT l.*, (SELECT count(*) FROM lesson_blocks WHERE lesson_id=l.id) block_count,
    b.id cover_id,b.order_index,b.block_type,b.title block_title,b.content,b.priority,b.show_in_handout,b.layout,b.subtitle,b.bg_theme,b.passage_id,b.note_id,b.speaker_notes
    FROM lessons l LEFT JOIN lesson_blocks b ON b.id=(
       SELECT id FROM lesson_blocks WHERE lesson_id=l.id ORDER BY
       (show_in_handout=1 AND lower(trim(block_type))!='reminder' AND priority!='next_time') DESC,order_index,rowid LIMIT 1)
    ORDER BY l.lesson_date DESC,l.updated_at DESC",[])?;
    for row in &mut lessons {
        let mut cover = json!({"lesson_id":row["id"]});
        let fields = row.as_object_mut().ok_or("课程格式异常")?;
        for key in [
            "cover_id",
            "order_index",
            "block_type",
            "block_title",
            "content",
            "priority",
            "show_in_handout",
            "layout",
            "subtitle",
            "bg_theme",
            "passage_id",
            "note_id",
            "speaker_notes",
        ] {
            cover[match key {
                "cover_id" => "id",
                "block_title" => "title",
                k => k,
            }] = fields.remove(key).unwrap_or_default();
        }
        if cover["id"].is_null() {
            cover = V::Null
        }
        if let Some(V::String(raw)) = fields.remove("snapshot_json") {
            let blocks = snapshot_blocks(serde_json::from_str::<V>(&raw)?["blocks"].take())?;
            let blocks = blocks.as_array().ok_or("快照缺失")?;
            row["block_count"] = json!(blocks.len());
            cover = blocks
                .iter()
                .find(|b| crate::services::publication_policy::visible(b, false))
                .or_else(|| blocks.first())
                .cloned()
                .unwrap_or_default();
        }
        row["cover_block"] = cover;
    }
    Ok(lessons)
}

pub fn archive_lesson_with_reflection(
    c: &Connection,
    id: String,
    resonance: Option<String>,
    unclear: Option<String>,
    next_plan: Option<String>,
) -> Result<V> {
    let tx = c.unchecked_transaction()?;
    changed(tx.execute("UPDATE lessons SET reflection_resonance=coalesce(?,reflection_resonance), reflection_unclear=coalesce(?,reflection_unclear), reflection_next=coalesce(?,reflection_next) WHERE id=? AND status!='completed'",params![resonance,unclear,next_plan,id])?)?;
    let detail = complete_lesson_with_snapshot(&tx, id)?;
    tx.commit()?;
    Ok(detail)
}
