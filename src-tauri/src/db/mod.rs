pub mod queries;
mod seed_zhuangzi;
use rusqlite::{types::ValueRef, Connection, Params};
use serde_json::{json, Value as V};
use std::path::Path;
pub type Result<T> = std::result::Result<T, Box<dyn std::error::Error + Send + Sync>>;
pub fn open(path: &Path) -> Result<Connection> {
    let existing = path.metadata().is_ok_and(|m| m.is_file() && m.len() > 0);
    let mut c = Connection::open(path)?;
    c.busy_timeout(std::time::Duration::from_secs(5))?;
    let upgrading = existing && c.query_row("SELECT NOT EXISTS(SELECT 1 FROM sqlite_master WHERE type='table' AND name='external_decks')",[],|r|r.get::<_,bool>(0))?;
    if existing && c.query_row("SELECT EXISTS(SELECT 1 FROM sqlite_master WHERE name='lessons' AND type='table') AND NOT EXISTS(SELECT 1 FROM pragma_table_info('lessons') WHERE name='revision')",[],|r|r.get::<_,bool>(0))? {
        let dir=path.parent().ok_or("数据库路径无效")?.join("backups");
        let dest=dir.join("pre-v3-migration.sqlite");
        if !dest.try_exists()? {
            std::fs::create_dir_all(&dir)?;
            let tmp=tempfile::NamedTempFile::new_in(&dir)?.into_temp_path();
            crate::commands::backup::copy_db(path,&tmp)?;
            tmp.persist_noclobber(dest)?;
        }
    }
    if upgrading {
        let dir = path.parent().ok_or("数据库路径无效")?.join("backups");
        std::fs::create_dir_all(&dir)?;
        let tmp = tempfile::tempdir_in(&dir)?;
        let file = tmp.path().join("v1.sqlite");
        crate::commands::backup::copy_db(path, &file)?;
        std::fs::rename(file, dir.join("pre-v2-migration.sqlite"))?;
    }
    c.execute_batch("PRAGMA journal_mode=WAL;PRAGMA foreign_keys=ON;")?;
    let tx = c.transaction()?;
    tx.execute_batch(include_str!("schema.sql"))?;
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
    if tx.query_row("PRAGMA user_version", [], |r| r.get::<_, i32>(0))? < 3 {
        tx.pragma_update(None, "user_version", 3)?;
    }
    tx.commit()?;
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
                        "audience_visible"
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
                        "reading_aids"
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
