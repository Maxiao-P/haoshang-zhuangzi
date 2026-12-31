pub mod agent;
pub mod commands;
pub mod db;
pub mod services;
use commands::{ai, backup, lesson, study, updater};
use std::{path::PathBuf, sync::Mutex};
use tauri::Manager;
pub struct AppState {
    path: PathBuf,
    conn: Mutex<rusqlite::Connection>,
    live: Mutex<lesson::LivePresentationState>,
}
impl AppState {
    fn query<T>(
        &self,
        f: impl FnOnce(&rusqlite::Connection) -> db::Result<T>,
    ) -> Result<T, String> {
        let mut c = self.conn.lock().map_err(|_| "数据库锁异常")?;
        let tx = c.transaction().map_err(|e| e.to_string())?;
        let result = f(&tx).map_err(|e| e.to_string())?;
        tx.commit().map_err(|e| e.to_string())?;
        Ok(result)
    }
}
pub fn run() {
    let handler: fn(tauri::ipc::Invoke<tauri::Wry>) -> bool = tauri::generate_handler![
        study::list_books,
        study::list_chapters,
        study::update_reading_position,
        study::list_lessons_with_preview,
        study::archive_lesson_with_reflection,
        study::get_audited_handout,
        agent::get_agent_bridge_status,
        agent::configure_agent_bridge,
        agent::export_agent_skill_file,
        study::get_chapter_detail,
        study::update_passage_section_title,
        study::upsert_annotation,
        study::delete_annotation,
        study::get_passage_studio,
        study::create_reference_source,
        study::upsert_reference_entry,
        study::delete_reference_entry,
        study::update_reference_key_points,
        study::save_interpretation,
        study::list_notes,
        study::upsert_note,
        study::delete_note,
        study::toggle_note_basket,
        study::global_search,
        study::get_home_summary,
        study::list_lessons,
        study::get_lesson_detail,
        study::create_lesson,
        study::update_lesson,
        study::delete_lesson,
        study::upsert_lesson_block,
        study::delete_lesson_block,
        study::reorder_lesson_blocks,
        study::complete_lesson_with_snapshot,
        study::save_lesson_reflection,
        study::get_app_settings,
        study::update_app_settings,
        lesson::open_audience_window,
        lesson::close_audience_window,
        lesson::arrange_meeting_split,
        lesson::sync_live_presentation,
        lesson::get_live_presentation_state,
        study::duplicate_lesson,
        study::list_external_decks,
        study::import_external_deck_bytes,
        study::update_external_deck,
        study::save_external_deck_reflection,
        study::delete_external_deck,
        study::open_external_deck_file,
        backup::save_exported_file,
        backup::open_file_in_default_app,
        backup::export_full_archive_zip,
        backup::open_folder_in_explorer,
        ai::invoke_ai_assistant,
        ai::test_ai_connection,
        updater::get_app_version,
        updater::check_app_update,
        updater::install_app_update_and_restart
    ];
    tauri::Builder::default()
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .setup(|app| {
            let dir = app.path().app_data_dir()?;
            std::fs::create_dir_all(&dir)?;
            let path = dir.join("haoshang.db");
            let conn = db::open(&path).map_err(|e| std::io::Error::other(e.to_string()))?;
            app.manage(
                agent::AgentBridgeState::new(&conn, app.path().home_dir()?)
                    .map_err(|e| std::io::Error::other(e.to_string()))?,
            );
            app.manage(AppState {
                path: path.clone(),
                conn: Mutex::new(conn),
                live: Mutex::default(),
            });
            std::thread::spawn(move || {
                if let Err(e) = backup::run_sqlite_online_backup(&path, &dir.join("backups")) {
                    eprintln!("自动备份失败：{e}")
                }
            });
            Ok(())
        })
        .invoke_handler(move |invoke| {
            if invoke.message.webview().label() != "main"
                && invoke.message.command() != "get_live_presentation_state"
            {
                invoke.resolver.reject("共享窗口仅可读取公开画面");
                return true;
            }
            handler(invoke)
        })
        .build(tauri::generate_context!())
        .expect("濠上启动失败")
        .run(|app, event| {
            if matches!(event, tauri::RunEvent::Exit) {
                app.state::<agent::AgentBridgeState>().shutdown()
            }
        })
}
