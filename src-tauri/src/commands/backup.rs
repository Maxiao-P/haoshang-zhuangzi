use super::lesson::{get_lesson_detail, list_lessons};
use crate::db::queries::list_notes;
use crate::{db::*, AppState};
use rusqlite::{backup::Backup, Connection, OpenFlags};
use serde_json::{json, Value as V};
use std::{
    fs::{self, File},
    io::{Seek, Write},
    path::{Path, PathBuf},
    time::Duration,
};
use tauri::{AppHandle, Manager, State};
use zip::{write::SimpleFileOptions, ZipWriter};

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn retention_only_removes_managed_backups() -> Result<()> {
        let dir = tempfile::tempdir()?;
        let db = dir.path().join("source.sqlite");
        let _conn = crate::db::open(&db)?;
        let keep = dir.path().join("daily-personal.sqlite");
        fs::write(&keep, b"keep")?;
        let date = chrono::NaiveDate::from_ymd_opt(2026, 12, 1).unwrap();
        for n in 0..16 {
            rotate(&db, dir.path(), date + chrono::Duration::weeks(n))?;
        }
        let names = fs::read_dir(dir.path())?
            .flatten()
            .map(|f| f.file_name().to_string_lossy().into_owned())
            .collect::<Vec<_>>();
        assert_eq!(
            names.iter().filter(|s| s.starts_with("daily-2")).count(),
            14
        );
        assert_eq!(names.iter().filter(|s| s.starts_with("weekly-")).count(), 8);
        assert!(!dir.path().join("daily-2026-12-01.sqlite").exists());
        assert_eq!(fs::read(keep)?, b"keep");
        Ok(())
    }
}

pub fn get_app_settings(c: &Connection) -> Result<V> {
    let mut s = settings(c)?;
    s["ai_key_configured"] = json!(!ai_key(c)?.is_empty());
    Ok(s)
}
pub fn ai_key(c: &Connection) -> Result<String> {
    Ok(c.query_row(
        "SELECT coalesce((SELECT secret FROM temp.ai_session LIMIT 1),'')",
        [],
        |r| r.get(0),
    )?)
}
pub fn update_app_settings(c: &Connection, patch: V) -> Result<V> {
    let s = settings(c)?;
    if patch
        .get("ai_base_url")
        .is_some_and(|url| url != &s["ai_base_url"])
    {
        c.execute("DELETE FROM temp.ai_session", [])?;
    }
    for (k, v) in patch.as_object().ok_or("请提供设置对象")? {
        match k.as_str() {
            "ai_api_key" => {
                c.execute("DELETE FROM temp.ai_session", [])?;
                c.execute(
                    "INSERT INTO temp.ai_session VALUES(?)",
                    [v.as_str().ok_or("密钥必须为文本")?.trim()],
                )?;
                continue;
            }
            "ai_key_configured" | "last_book_id" | "book_positions" => continue,
            "last_passage_id" if v.is_null() || v.is_string() => (),
            _ if s.get(k).is_some_and(|old| {
                old.is_boolean() && v.is_boolean() || old.is_string() && v.is_string()
            }) => {}
            _ => return Err(format!("设置项或格式无效：{k}").into()),
        }
        setting(c, k, v)?;
    }
    let mut current = get_app_settings(c)?;
    if let Some(id) = current["last_passage_id"].as_str() {
        let p = one(c, "SELECT chapter_id FROM passages WHERE id=?", [id])?;
        if patch.get("last_chapter_id").is_some() && current["last_chapter_id"] != p["chapter_id"] {
            current["last_passage_id"] = V::Null;
            setting(c, "last_passage_id", &V::Null)?;
        } else {
            current["last_chapter_id"] = p["chapter_id"].clone();
            setting(c, "last_chapter_id", &p["chapter_id"])?;
        }
    }
    if patch.get("last_chapter_id").is_some() || patch.get("last_passage_id").is_some() {
        queries::update_reading_position(
            c,
            current["last_chapter_id"]
                .as_str()
                .ok_or("缺少篇目")?
                .into(),
            current["last_passage_id"].as_str().map(str::to_owned),
        )?;
        return get_app_settings(c);
    }
    Ok(current)
}
fn read(path: &Path) -> Result<Connection> {
    Ok(Connection::open_with_flags(
        path,
        OpenFlags::SQLITE_OPEN_READ_ONLY,
    )?)
}
pub(crate) fn copy_db(path: &Path, dest: &Path) -> Result<()> {
    let src = read(path)?;
    let mut dst = Connection::open(dest)?;
    Backup::new(&src, &mut dst)?.run_to_completion(128, Duration::from_millis(5), None)?;
    dst.execute_batch("PRAGMA journal_mode=DELETE;")?;
    let status: String = dst.query_row("PRAGMA quick_check", [], |r| r.get(0))?;
    if status != "ok" {
        return Err(status.into());
    }
    Ok(())
}
pub fn run_sqlite_online_backup(db_path: &Path, backup_dir: &Path) -> Result<()> {
    rotate(db_path, backup_dir, chrono::Local::now().date_naive())
}
pub(crate) fn rotate(path: &Path, dir: &Path, date: chrono::NaiveDate) -> Result<()> {
    fs::create_dir_all(dir)?;
    for (prefix, fmt, limit) in [("daily-", "%Y-%m-%d", 14), ("weekly-", "%G-W%V", 8)] {
        let target = dir.join(format!("{prefix}{}.sqlite", date.format(fmt)));
        if !target.exists() {
            let tmp = tempfile::tempdir_in(dir)?;
            let file = tmp.path().join("new.sqlite");
            copy_db(path, &file)?;
            fs::rename(file, target)?;
        }
        let mut files = Vec::new();
        for entry in fs::read_dir(dir)? {
            let entry = entry?;
            let name = entry.file_name();
            let name = name.to_string_lossy();
            if let Some(date) = name
                .strip_prefix(prefix)
                .and_then(|n| n.strip_suffix(".sqlite"))
            {
                let valid = if prefix == "daily-" {
                    chrono::NaiveDate::parse_from_str(date, fmt).is_ok() && date.len() == 10
                } else {
                    date.len() == 8
                        && chrono::NaiveDate::parse_from_str(&format!("{date}-1"), "%G-W%V-%u")
                            .is_ok()
                };
                if valid && entry.file_type()?.is_file() {
                    files.push(entry.path())
                }
            }
        }
        files.sort();
        for old in files.iter().rev().skip(limit) {
            fs::remove_file(old)?;
        }
    }
    Ok(())
}
fn put<W: Write + Seek>(z: &mut ZipWriter<W>, name: &str, body: &str) -> Result<()> {
    z.start_file(name, SimpleFileOptions::default())?;
    z.write_all(body.as_bytes())?;
    Ok(())
}
fn field<'a>(v: &'a V, k: &str) -> &'a str {
    v[k].as_str().unwrap_or_default()
}
pub fn archive(path: &Path, target: &Path) -> Result<PathBuf> {
    let target = std::path::absolute(target)?;
    let explicit = target
        .extension()
        .is_some_and(|x| x.eq_ignore_ascii_case("zip"))
        && !target.is_dir();
    let dir = if explicit {
        target.parent().ok_or("请选择目录")?
    } else {
        &target
    };
    fs::create_dir_all(dir)?;
    let tmp = tempfile::tempdir_in(dir)?;
    let db = tmp.path().join("haoshang.sqlite");
    copy_db(path, &db)?;
    let c = read(&db)?;
    let mut out = tempfile::NamedTempFile::new_in(dir)?;
    let mut z = ZipWriter::new(out.as_file_mut());
    z.start_file("haoshang.sqlite", SimpleFileOptions::default())?;
    std::io::copy(&mut File::open(&db)?, &mut z)?;
    for folder in ["我的白话/", "我的手记/", "历次课程/"] {
        z.add_directory(folder, SimpleFileOptions::default())?;
    }
    let chapters = rows(&c, "SELECT * FROM chapters ORDER BY order_index", [])?;
    for ch in chapters {
        let title = field(&ch, "title");
        let mut text = format!("# {title}\n");
        for p in rows(&c,"SELECT p.id,p.order_index,p.original,p.section_title,i.* FROM passages p JOIN interpretations i ON i.passage_id=p.id WHERE p.chapter_id=? ORDER BY p.order_index",[field(&ch,"id")])?{
 text+=&format!("\n## 第 {} 段 {}\n\n{}\n\n### 当前白话\n\n{}\n\n### 历史演变\n",p["order_index"],field(&p,"section_title"),field(&p,"original"),field(&p,"content"));
 for v in rows(&c,"SELECT * FROM interpretation_versions WHERE passage_id=? ORDER BY id",[field(&p,"id")])?{
 text+=&format!("\n#### {} · {} {}\n\n{}\n",field(&v,"created_at"),field(&v,"origin_type"),field(&v,"change_note"),field(&v,"content"));
 }}
        put(
            &mut z,
            &format!(
                "我的白话/{:02}-{title}.md",
                ch["order_index"].as_i64().unwrap()
            ),
            &text,
        )?;
    }
    let notes = list_notes(&c, None)?;
    for (i, n) in notes.iter().enumerate() {
        put(
            &mut z,
            &format!("我的手记/{:04}.md", i + 1),
            &format!(
                "# {}\n\n{} · {} · {}\n\n{}\n\n{}\n",
                field(n, "title"),
                field(n, "note_type"),
                field(n, "updated_at"),
                field(n, "passage_id"),
                field(n, "content"),
                n["tags"]
            ),
        )?;
    }
    let decks = super::decks::list_external_decks(&c)?;
    let mut index = String::from("# 外部归档课件清单 · 私人备份，请勿外发\n");
    for d in &decks {
        let rel = field(d, "stored_rel_path");
        let original = super::decks::managed_path(path.parent().ok_or("数据库路径无效")?, d)?;
        index += &format!(
            "\n## {} · {}\n\n文件名：{}\n\n{}\n\n共鸣：{}\n\n疑惑：{}\n\n下次：{}\n",
            field(d, "title"),
            field(d, "deck_date"),
            rel,
            field(d, "summary"),
            field(d, "reflection_resonance"),
            field(d, "reflection_unclear"),
            field(d, "reflection_next")
        );
        if original.try_exists()? {
            z.start_file(rel, SimpleFileOptions::default())?;
            std::io::copy(&mut File::open(original)?, &mut z)?;
        } else {
            index += "\n**原件缺失**\n";
        }
    }
    put(&mut z, "历次课程/外部归档课件清单.md", &index)?;
    let lessons = list_lessons(&c)?;
    for (i, l) in lessons.iter().enumerate() {
        let mut text = format!(
            "# {}\n\n> 私人备份，请勿外发\n\n{} · {}\n\n{}\n",
            field(l, "title"),
            field(l, "lesson_date"),
            field(l, "status"),
            field(l, "core_takeaway")
        );
        let detail = get_lesson_detail(&c, field(l, "id").into())?;
        for b in detail["blocks"].as_array().ok_or("缺少内容块")? {
            text += &format!(
                "\n## {} · {} · {}\n\n{}\n",
                field(b, "title"),
                field(b, "priority"),
                if b["show_in_handout"] == true
                    && b["block_type"] != "reminder"
                    && b["priority"] != "next_time"
                {
                    "公开"
                } else {
                    "仅自己"
                },
                field(b, "content")
            );
            text += &format!(
                "\n{}\n\n讲师备注（私人）：{}\n",
                field(b, "subtitle"),
                field(b, "speaker_notes")
            );
            for key in ["original", "interpretation_content", "note_content"] {
                let extra = field(b, key);
                if !extra.is_empty() && extra != field(b, "content") {
                    text += &format!("\n{extra}\n")
                }
            }
        }
        text += &format!(
            "\n## 课后三句话\n\n共鸣：{}\n\n疑惑：{}\n\n下次：{}\n",
            field(l, "reflection_resonance"),
            field(l, "reflection_unclear"),
            field(l, "reflection_next")
        );
        put(&mut z, &format!("历次课程/{:04}.md", i + 1), &text)?;
    }
    put(
        &mut z,
        "manifest.json",
        &serde_json::to_string_pretty(
            &json!({"format_version":2,"external_decks":decks.len(),"created_at":now(),"database":"haoshang.sqlite","notes":notes.len(),"lessons":lessons.len(),"interpretations":c.query_row("SELECT count(*) FROM interpretations",[],|r|r.get::<_,i64>(0))?}),
        )?,
    )?;
    put(&mut z,"恢复说明.txt","此为私人全量备份，包含未公开手记及讲师提示，请勿作为讲义分享。\n先完全退出濠上，将应用数据目录中原有的 haoshang.db、haoshang.db-wal 和 haoshang.db-shm 一并移到安全位置。将解压的 haoshang.sqlite 复制到应用数据目录（Windows 下通常是 %APPDATA%\\com.haoshang.zhuangzi），改名为 haoshang.db，并将备份中的 decks 目录一并恢复到应用数据目录后再打开应用。Markdown 文件可独立阅读。")?;
    z.finish()?.sync_all()?;
    let mut dest = if explicit {
        target.clone()
    } else {
        dir.join(format!("濠上学习资料_{}.zip", today()))
    };
    if dest.exists() {
        dest = dir.join(format!(
            "{}_{}.zip",
            dest.file_stem().unwrap().to_string_lossy(),
            chrono::Local::now().format("%H%M%S%f")
        ))
    }
    out.persist_noclobber(&dest)?;
    Ok(dest)
}
#[tauri::command]
pub async fn export_full_archive_zip(
    app: AppHandle,
    store: State<'_, AppState>,
    target_path: Option<String>,
) -> std::result::Result<String, String> {
    let target = match target_path.filter(|s| !s.trim().is_empty()) {
        Some(s) => PathBuf::from(s),
        None => app
            .path()
            .document_dir()
            .or_else(|_| app.path().desktop_dir())
            .map_err(|e| e.to_string())?
            .join("濠上备份"),
    };
    let path = store.path.clone();
    tauri::async_runtime::spawn_blocking(move || {
        archive(&path, &target)
            .map(|p| p.to_string_lossy().into_owned())
            .map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}
#[tauri::command]
pub fn open_folder_in_explorer(path: String) -> std::result::Result<(), String> {
    let p = Path::new(&path);
    let dir = if p.is_file() {
        p.parent().ok_or("无上级目录")?
    } else {
        p
    };
    if !dir.is_dir() {
        return Err("文件夹不存在".into());
    }
    std::process::Command::new("explorer.exe")
        .arg(std::path::absolute(dir).map_err(|e| e.to_string())?)
        .spawn()
        .map_err(|e| e.to_string())?;
    Ok(())
}

fn documents(app: &AppHandle) -> std::result::Result<PathBuf, String> {
    app.path()
        .document_dir()
        .or_else(|_| app.path().desktop_dir())
        .map_err(|e| e.to_string())
}
#[tauri::command]
pub async fn save_exported_file(
    app: AppHandle,
    subdir: Option<String>,
    filename: String,
    bytes_base64: String,
    lesson_id: Option<String>,
    compact_20min: Option<bool>,
) -> std::result::Result<String, String> {
    let root = documents(&app)?;
    tauri::async_runtime::spawn_blocking(move || {
        let guard = app.state::<crate::AppState>().query(|c| {
            if let Some(id) = lesson_id {
                crate::services::publication_policy::audit_public_lesson(
                    c,
                    &id,
                    compact_20min.unwrap_or(false),
                )?;
            }
            crate::services::text_guard::Guard::load(c)
        })?;
        super::decks::save_checked(
            &root,
            subdir.as_deref().unwrap_or_default(),
            &filename,
            &bytes_base64,
            Some(&guard),
        )
        .map(|p| p.to_string_lossy().into_owned())
        .map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}
#[tauri::command]
pub fn open_file_in_default_app(app: AppHandle, path: String) -> std::result::Result<(), String> {
    super::decks::open_export(&documents(&app)?, Path::new(&path)).map_err(|e| e.to_string())
}
