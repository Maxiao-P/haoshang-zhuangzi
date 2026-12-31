use crate::services::publication_policy::{check_public_edit, editor_detail};
use crate::{
    commands::{backup, lesson, lesson::*},
    db::queries,
    db::queries::*,
    AppState,
};
use serde_json::Value as V;
use tauri::State;
#[tauri::command]
pub fn list_books(store: State<'_, AppState>) -> Result<Vec<V>, String> {
    store.query(queries::list_books)
}
#[tauri::command]
pub fn list_chapters(
    store: State<'_, AppState>,
    book_id: Option<String>,
) -> Result<Vec<V>, String> {
    store.query(|c| queries::list_chapters(c, book_id))
}
#[tauri::command]
pub fn get_chapter_detail(store: State<'_, AppState>, chapter_id: String) -> Result<V, String> {
    store.query(|c| queries::get_chapter_detail(c, chapter_id))
}
#[tauri::command]
pub fn update_passage_section_title(
    store: State<'_, AppState>,
    passage_id: String,
    section_title: String,
) -> Result<(), String> {
    store.query(|c| queries::update_passage_section_title(c, passage_id, section_title))
}
#[tauri::command]
pub fn upsert_annotation(store: State<'_, AppState>, input: AnnotationInput) -> Result<V, String> {
    store.query(|c| queries::upsert_annotation(c, input))
}
#[tauri::command]
pub fn delete_annotation(store: State<'_, AppState>, id: String) -> Result<(), String> {
    store.query(|c| queries::delete_annotation(c, id))
}
#[tauri::command]
pub fn get_passage_studio(store: State<'_, AppState>, passage_id: String) -> Result<V, String> {
    store.query(|c| queries::get_passage_studio(c, passage_id))
}
#[tauri::command]
pub fn create_reference_source(
    store: State<'_, AppState>,
    author: String,
    book_title: String,
    source_type: String,
) -> Result<V, String> {
    store.query(|c| queries::create_reference_source(c, author, book_title, source_type))
}
#[tauri::command]
pub fn upsert_reference_entry(store: State<'_, AppState>, input: EntryInput) -> Result<V, String> {
    store.query(|c| queries::upsert_reference_entry(c, input))
}
#[tauri::command]
pub fn delete_reference_entry(store: State<'_, AppState>, id: String) -> Result<(), String> {
    store.query(|c| queries::delete_reference_entry(c, id))
}
#[tauri::command]
pub fn update_reference_key_points(
    store: State<'_, AppState>,
    entry_id: String,
    key_points: String,
) -> Result<(), String> {
    store.query(|c| queries::update_reference_key_points(c, entry_id, key_points))
}
#[tauri::command]
pub fn save_interpretation(
    store: State<'_, AppState>,
    passage_id: String,
    content: String,
    origin_type: String,
    change_note: String,
    is_finalized: bool,
) -> Result<V, String> {
    store.query(|c| {
        queries::save_interpretation(
            c,
            passage_id,
            content,
            origin_type,
            change_note,
            is_finalized,
        )
    })
}
#[tauri::command]
pub fn list_notes(
    store: State<'_, AppState>,
    filter: Option<NoteFilter>,
) -> Result<Vec<V>, String> {
    store.query(|c| queries::list_notes(c, filter))
}
#[tauri::command]
pub fn upsert_note(store: State<'_, AppState>, input: NoteInput) -> Result<V, String> {
    store.query(|c| queries::upsert_note(c, input))
}
#[tauri::command]
pub fn delete_note(store: State<'_, AppState>, id: String) -> Result<(), String> {
    store.query(|c| queries::delete_note(c, id))
}
#[tauri::command]
pub fn toggle_note_basket(
    store: State<'_, AppState>,
    id: String,
    in_weekly_basket: bool,
) -> Result<(), String> {
    store.query(|c| queries::toggle_note_basket(c, id, in_weekly_basket))
}
#[tauri::command]
pub fn global_search(
    store: State<'_, AppState>,
    query: String,
    book_id: Option<String>,
) -> Result<V, String> {
    store.query(|c| queries::global_search(c, query, book_id))
}
#[tauri::command]
pub fn get_home_summary(store: State<'_, AppState>) -> Result<V, String> {
    store.query(queries::get_home_summary)
}
#[tauri::command]
pub fn list_lessons(store: State<'_, AppState>) -> Result<Vec<V>, String> {
    store.query(lesson::list_lessons)
}
#[tauri::command]
pub fn get_lesson_detail(store: State<'_, AppState>, lesson_id: String) -> Result<V, String> {
    store.query(|c| editor_detail(c, lesson::get_lesson_detail(c, lesson_id)?))
}
#[tauri::command]
pub fn create_lesson(store: State<'_, AppState>, input: CreateLesson) -> Result<V, String> {
    store.query(|c| editor_detail(c, lesson::create_lesson(c, input)?))
}
#[tauri::command]
pub fn update_lesson(store: State<'_, AppState>, input: UpdateLesson) -> Result<V, String> {
    store.query(|c| editor_detail(c, lesson::update_lesson(c, input)?))
}
#[tauri::command]
pub fn delete_lesson(store: State<'_, AppState>, id: String) -> Result<(), String> {
    store.query(|c| lesson::delete_lesson(c, id))
}
#[tauri::command]
pub fn upsert_lesson_block(store: State<'_, AppState>, input: BlockInput) -> Result<V, String> {
    store.query(|c| {
        let id = input.lesson_id.clone();
        let block = lesson::upsert_lesson_block(c, input)?;
        if block["show_in_handout"] == true {
            check_public_edit(
                c,
                lesson::get_lesson_detail(c, id)?,
                block["id"].as_str().ok_or("缺少内容块编号")?,
            )?;
        }
        Ok(block)
    })
}
#[tauri::command]
pub fn delete_lesson_block(store: State<'_, AppState>, id: String) -> Result<(), String> {
    store.query(|c| lesson::delete_lesson_block(c, id))
}
#[tauri::command]
pub fn reorder_lesson_blocks(
    store: State<'_, AppState>,
    lesson_id: String,
    block_ids: Vec<String>,
) -> Result<(), String> {
    store.query(|c| lesson::reorder_lesson_blocks(c, lesson_id, block_ids))
}
#[tauri::command]
pub fn complete_lesson_with_snapshot(
    store: State<'_, AppState>,
    lesson_id: String,
) -> Result<V, String> {
    store.query(|c| lesson::complete_lesson_with_snapshot(c, lesson_id))
}
#[tauri::command]
pub fn save_lesson_reflection(
    store: State<'_, AppState>,
    lesson_id: String,
    resonance: String,
    unclear: String,
    next_plan: String,
) -> Result<(), String> {
    store.query(|c| lesson::save_lesson_reflection(c, lesson_id, resonance, unclear, next_plan))
}
#[tauri::command]
pub fn get_app_settings(store: State<'_, AppState>) -> Result<V, String> {
    store.query(backup::get_app_settings)
}
#[tauri::command]
pub fn update_app_settings(store: State<'_, AppState>, patch: V) -> Result<V, String> {
    store.query(|c| backup::update_app_settings(c, patch))
}

use super::decks;
#[tauri::command]
pub fn duplicate_lesson(
    store: State<'_, AppState>,
    lesson_id: String,
    new_title: Option<String>,
) -> Result<V, String> {
    store.query(|c| editor_detail(c, lesson::duplicate_lesson(c, lesson_id, new_title)?))
}
#[tauri::command]
pub fn list_external_decks(store: State<'_, AppState>) -> Result<Vec<V>, String> {
    store.query(decks::list_external_decks)
}
// Import and deletion own their transactions to recover file operations on commit failure.
#[tauri::command]
pub async fn import_external_deck_bytes(
    store: State<'_, AppState>,
    file_name: String,
    bytes_base64: String,
    title: String,
    deck_date: Option<String>,
    chapter_id: Option<String>,
    summary: Option<String>,
) -> Result<V, String> {
    let c = store.conn.lock().map_err(|_| "数据库锁异常")?;
    decks::import_external_deck_bytes(
        &c,
        file_name,
        bytes_base64,
        title,
        deck_date,
        chapter_id,
        summary,
    )
    .map_err(|e| e.to_string())
}
#[tauri::command]
pub fn update_external_deck(
    store: State<'_, AppState>,
    id: String,
    title: Option<String>,
    deck_date: Option<String>,
    chapter_id: Option<String>,
    summary: Option<String>,
) -> Result<V, String> {
    store.query(|c| decks::update_external_deck(c, id, title, deck_date, chapter_id, summary))
}
#[tauri::command]
pub fn save_external_deck_reflection(
    store: State<'_, AppState>,
    id: String,
    resonance: String,
    unclear: String,
    next_plan: String,
) -> Result<V, String> {
    store.query(|c| decks::save_external_deck_reflection(c, id, resonance, unclear, next_plan))
}
#[tauri::command]
pub fn delete_external_deck(store: State<'_, AppState>, id: String) -> Result<(), String> {
    let c = store.conn.lock().map_err(|_| "数据库锁异常")?;
    decks::delete_external_deck(&c, id).map_err(|e| e.to_string())
}
#[tauri::command]
pub fn open_external_deck_file(store: State<'_, AppState>, id: String) -> Result<(), String> {
    store.query(|c| decks::open_external_deck_file(c, id))
}

#[tauri::command]
pub fn update_reading_position(
    store: State<'_, AppState>,
    chapter_id: String,
    passage_id: Option<String>,
) -> Result<(), String> {
    store.query(|c| queries::update_reading_position(c, chapter_id, passage_id))
}
#[tauri::command]
pub fn list_lessons_with_preview(store: State<'_, AppState>) -> Result<Vec<V>, String> {
    store.query(lesson::list_lessons_with_preview)
}
#[tauri::command]
pub fn archive_lesson_with_reflection(
    app: tauri::AppHandle,
    store: State<'_, AppState>,
    lesson_id: String,
    resonance: Option<String>,
    unclear: Option<String>,
    next_plan: Option<String>,
) -> Result<V, String> {
    use tauri::Emitter;
    let detail = lesson::archive_lesson_with_reflection(
        &*store.conn.lock().map_err(|_| "数据库锁异常")?,
        lesson_id.clone(),
        resonance,
        unclear,
        next_plan,
    )
    .map_err(|e| e.to_string())?;
    let _=app.emit_to("main","lesson:changed",serde_json::json!({"action":"archived","lessonId":lesson_id,"source":"user","title":detail["lesson"]["title"]}));
    Ok(detail)
}
#[tauri::command]
pub fn get_audited_handout(
    store: State<'_, AppState>,
    lesson_id: String,
) -> Result<crate::services::publication_policy::AuditedPublicLesson, String> {
    store.query(|c| {
        Ok(crate::services::publication_policy::get_audited_handout(
            c, &lesson_id,
        )?)
    })
}
