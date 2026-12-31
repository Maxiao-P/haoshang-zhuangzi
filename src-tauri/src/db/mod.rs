pub mod queries;
pub mod seed_books;
mod seed_zhuangzi;
#[cfg(test)]
pub(crate) mod tests;

use rusqlite::{types::ValueRef, Connection, Params};
use serde_json::{json, Value as V};
use std::path::Path;
pub type Result<T> = std::result::Result<T, Box<dyn std::error::Error + Send + Sync>>;

fn migration_backup(path: &Path, name: &str) -> Result<()> {
    let dir = path.parent().ok_or("数据库路径无效")?.join("backups");
    let dest = dir.join(name);
    if !dest.try_exists()? {
        std::fs::create_dir_all(&dir)?;
        let tmp = tempfile::NamedTempFile::new_in(&dir)?.into_temp_path();
        crate::commands::backup::copy_db(path, &tmp)?;
        tmp.persist_noclobber(dest)?;
    }
    Ok(())
}

fn check_links(c: &Connection) -> Result<()> {
    if c.prepare("PRAGMA foreign_key_check")?.exists([])? {
        return Err("迁移后外键检查失败".into());
    }
    Ok(())
}

pub fn open(path: &Path) -> Result<Connection> {
    let existing = path.metadata().is_ok_and(|m| m.is_file() && m.len() > 0);
    let mut c = Connection::open(path)?;
    c.busy_timeout(std::time::Duration::from_secs(5))?;
    let upgrading = existing && c.query_row("SELECT NOT EXISTS(SELECT 1 FROM sqlite_master WHERE type='table' AND name='external_decks')",[],|r|r.get::<_,bool>(0))?;
    if existing && c.query_row("SELECT EXISTS(SELECT 1 FROM sqlite_master WHERE name='lessons' AND type='table') AND NOT EXISTS(SELECT 1 FROM pragma_table_info('lessons') WHERE name='revision')",[],|r|r.get::<_,bool>(0))? {
        migration_backup(path, "pre-v3-migration.sqlite")?;
    }
    let version: i32 = c.query_row("PRAGMA user_version", [], |r| r.get(0))?;
    let has_book = c.query_row(
        "SELECT EXISTS(SELECT 1 FROM pragma_table_info('chapters') WHERE name='book_id')",
        [],
        |r| r.get::<_, bool>(0),
    )?;
    let migrate_v4 = existing && (!has_book || version < 4);
    if migrate_v4 {
        migration_backup(path, "pre-v4-migration.sqlite")?;
    }
    if upgrading {
        let dir = path.parent().ok_or("数据库路径无效")?.join("backups");
        std::fs::create_dir_all(&dir)?;
        let tmp = tempfile::tempdir_in(&dir)?;
        let file = tmp.path().join("v1.sqlite");
        crate::commands::backup::copy_db(path, &file)?;
        std::fs::rename(file, dir.join("pre-v2-migration.sqlite"))?;
    }
    c.execute_batch("PRAGMA journal_mode=WAL;")?;
    c.pragma_update(None, "foreign_keys", !migrate_v4)?;
    let tx = c.transaction()?;
    tx.execute_batch(include_str!("schema.sql"))?;
    seed_books::ensure_zhuangzi(&tx)?;
    if migrate_v4 {
        let book = if has_book { "book_id" } else { "'zhuangzi'" };
        tx.execute_batch(&format!(
            "CREATE TABLE chapters_new(
            id TEXT PRIMARY KEY, book_id TEXT NOT NULL DEFAULT 'zhuangzi' REFERENCES books(id),
            order_index INTEGER NOT NULL, division TEXT NOT NULL, title TEXT NOT NULL,
            UNIQUE(book_id,order_index));
            INSERT INTO chapters_new(id,book_id,order_index,division,title)
            SELECT id,{book},order_index,division,title FROM chapters;
            DROP TABLE chapters;
            ALTER TABLE chapters_new RENAME TO chapters;"
        ))?;
    }
    for (name, definition) in [
        ("revision", "INTEGER NOT NULL DEFAULT 1"),
        (
            "source",
            "TEXT NOT NULL DEFAULT 'user' CHECK(source IN ('user','agent'))",
        ),
    ] {
        if !tx.query_row(
            "SELECT EXISTS(SELECT 1 FROM pragma_table_info('lessons') WHERE name=?)",
            [name],
            |r| r.get::<_, bool>(0),
        )? {
            tx.execute_batch(&format!(
                "ALTER TABLE lessons ADD COLUMN {name} {definition}"
            ))?;
        }
    }
    let columns = rows(&tx, "PRAGMA table_info(lesson_blocks)", [])?;
    let mut migrate = upgrading;
    for (name, default) in [
        ("layout", "plain"),
        ("subtitle", ""),
        ("bg_theme", "paper_plain"),
        ("speaker_notes", ""),
    ] {
        if !columns.iter().any(|col| col["name"] == name) {
            tx.execute_batch(&format!(
                "ALTER TABLE lesson_blocks ADD COLUMN {name} TEXT NOT NULL DEFAULT '{default}'"
            ))?;
            migrate = true;
        }
    }
    if migrate {
        tx.execute_batch(
            "UPDATE lesson_blocks SET show_in_handout=0,
            speaker_notes=CASE WHEN speaker_notes='' THEN content ELSE speaker_notes END
            WHERE lower(trim(block_type))='reminder' OR show_in_handout=0",
        )?;
    }
    seed_zhuangzi::seed(&tx)?;
    seed_books::seed_builtin_books(&tx)?;
    let s = settings(&tx)?;
    if s.get("last_book_id").is_none() || s.get("book_positions").is_none() {
        // A legacy setting can refer to a retired section. Keep the chapter if possible.
        let (chapter, passage) = tx.query_row(
            "SELECT c.id,p.id FROM chapters c LEFT JOIN passages p ON p.chapter_id=c.id AND p.id=?2
             WHERE c.id IN (?1,'ch_03') AND EXISTS(SELECT 1 FROM passages WHERE chapter_id=c.id)
             ORDER BY (c.id IS ?1) DESC LIMIT 1",
            rusqlite::params![s["last_chapter_id"].as_str(), s["last_passage_id"].as_str()],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )?;
        queries::update_reading_position(&tx, chapter, passage)?;
    }
    if version < 4 {
        tx.pragma_update(None, "user_version", 4)?;
    }
    if migrate_v4 {
        check_links(&tx)?;
    }
    tx.commit()?;
    if migrate_v4 {
        c.pragma_update(None, "foreign_keys", true)?;
        check_links(&c)?;
    }
    c.execute_batch(
        "PRAGMA temp_store=MEMORY;CREATE TEMP TABLE ai_session(secret TEXT NOT NULL);",
    )?;
    Ok(c)
}
pub fn uid() -> String {
    uuid::Uuid::new_v4().to_string()
}
pub fn now() -> String {
    chrono::Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Micros, true)
}
pub fn today() -> String {
    chrono::Local::now().date_naive().to_string()
}
pub fn rows(c: &Connection, sql: &str, p: impl Params) -> Result<Vec<V>> {
    let mut s = c.prepare_cached(sql)?;
    let mut r = s.query(p)?;
    let mut out = Vec::new();
    while let Some(row) = r.next()? {
        let mut v = json!({});
        for (i, k) in row.as_ref().column_names().into_iter().enumerate() {
            let value = match row.get_ref(i)? {
                ValueRef::Null => V::Null,
                ValueRef::Integer(n)
                    if matches!(
                        k,
                        "is_builtin"
                            | "enabled"
                            | "audience_visible"
                            | "show_in_handout"
                            | "is_finalized"
                            | "in_weekly_basket"
                            | "export_allowed"
                            | "ai_allowed"
                    ) =>
                {
                    json!(n != 0)
                }
                ValueRef::Integer(n) => json!(n),
                ValueRef::Real(n) => json!(n),
                ValueRef::Text(t)
                    if matches!(
                        k,
                        "divisions"
                            | "reading_aids"
                            | "ruby_items"
                            | "tags"
                            | "snapshot"
                            | "annotations"
                            | "builtin_annotations"
                    ) =>
                {
                    serde_json::from_slice(t)?
                }
                ValueRef::Text(t) => json!(std::str::from_utf8(t)?),
                ValueRef::Blob(_) => return Err("不支持二进制字段".into()),
            };
            v[k] = value;
        }
        out.push(v);
    }
    Ok(out)
}
pub fn one(c: &Connection, sql: &str, p: impl Params) -> Result<V> {
    rows(c, sql, p)?
        .into_iter()
        .next()
        .ok_or_else(|| "记录不存在".into())
}
pub fn changed(n: usize) -> Result<()> {
    if n == 0 {
        Err("记录不存在或课程已完成".into())
    } else {
        Ok(())
    }
}
pub fn setting(c: &Connection, k: &str, v: &V) -> Result<()> {
    c.execute(
        "INSERT INTO app_settings VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
        [k, &v.to_string()],
    )?;
    Ok(())
}
pub fn settings(c: &Connection) -> Result<V> {
    let mut v = json!({});
    for row in rows(c, "SELECT * FROM app_settings", [])? {
        v[row["key"].as_str().unwrap()] = serde_json::from_str(row["value"].as_str().unwrap())?
    }
    Ok(v)
}
pub use seed_zhuangzi::{check_local_only, normalize};
