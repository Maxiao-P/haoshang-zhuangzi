use crate::db::*;
use base64::{engine::general_purpose::STANDARD, Engine};
use rusqlite::{params, Connection};
use serde_json::Value as V;
use sha2::{Digest, Sha256};
use std::{
    fs,
    io::Write,
    path::{Path, PathBuf},
};

pub fn list_external_decks(c: &Connection) -> Result<Vec<V>> {
    rows(
        c,
        "SELECT * FROM external_decks ORDER BY deck_date DESC,updated_at DESC",
        [],
    )
}
fn deck(c: &Connection, id: &str) -> Result<V> {
    one(c, "SELECT * FROM external_decks WHERE id=?", [id])
}
fn data_dir(c: &Connection) -> Result<&Path> {
    Path::new(c.path().ok_or("数据库路径不可用")?)
        .parent()
        .ok_or_else(|| "无应用数据目录".into())
}
fn child_dir(root: &Path, name: &str) -> Result<PathBuf> {
    let dir = root.join(name);
    fs::create_dir_all(&dir)?;
    if dir.is_symlink() || dir.canonicalize()? != root.canonicalize()?.join(name) {
        return Err("目录越界".into());
    }
    Ok(dir)
}
pub(super) fn managed_path(root: &Path, d: &V) -> Result<PathBuf> {
    let id = uuid::Uuid::parse_str(d["id"].as_str().ok_or("归档编号无效")?)?;
    let ext = d["file_type"].as_str().ok_or("类型无效")?;
    let name = format!("{id}.{ext}");
    if !matches!(ext, "pptx" | "pdf") || d["stored_rel_path"] != format!("decks/{name}") {
        return Err("归档路径无效".into());
    }
    let path = child_dir(root, "decks")?.join(name);
    if path.try_exists()? && (!path.is_file() || path.is_symlink()) {
        return Err("归档文件无效".into());
    }
    Ok(path)
}
fn decode(s: &str) -> Result<Vec<u8>> {
    const MAX: usize = 80 * 1024 * 1024;
    if s.len() > MAX.div_ceil(3) * 4 {
        return Err("文件不能超过 80 MB".into());
    }
    let bytes = STANDARD.decode(s).map_err(|_| "文件编码无效")?;
    if bytes.is_empty() || bytes.len() > MAX {
        return Err("文件为空或超过 80 MB".into());
    }
    Ok(bytes)
}
fn stage(dir: &Path, bytes: &[u8]) -> Result<tempfile::NamedTempFile> {
    let mut tmp = tempfile::NamedTempFile::new_in(dir)?;
    tmp.write_all(bytes)?;
    tmp.as_file().sync_all()?;
    Ok(tmp)
}
fn extension(path: &Path) -> String {
    path.extension()
        .and_then(|x| x.to_str())
        .unwrap_or_default()
        .to_ascii_lowercase()
}
pub fn import_external_deck_bytes(
    c: &Connection,
    file_name: String,
    bytes_base64: String,
    title: String,
    deck_date: Option<String>,
    chapter_id: Option<String>,
    summary: Option<String>,
) -> Result<V> {
    let file = Path::new(&file_name);
    let ext = extension(file);
    if !matches!(ext.as_str(), "pdf" | "pptx") {
        return Err("只支持 .pptx 或 .pdf 课件".into());
    }
    let bytes = decode(&bytes_base64)?;
    let hash: String = Sha256::digest(&bytes)
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect();
    let tx = c.unchecked_transaction()?;
    if let Some(old) = rows(
        &tx,
        "SELECT title FROM external_decks WHERE sha256=?",
        [&hash],
    )?
    .first()
    {
        return Err(format!("这份课件已导入：{}", old["title"]).into());
    }
    let id = uid();
    let rel = format!("decks/{id}.{ext}");
    let title = if title.trim().is_empty() {
        file.file_stem()
            .and_then(|s| s.to_str())
            .unwrap_or("未命名课件")
    } else {
        title.trim()
    };
    tx.execute("INSERT INTO external_decks(id,title,deck_date,file_type,stored_rel_path,sha256,chapter_id,summary,created_at,updated_at)
        VALUES(?,?,?,?,?,?,?,?,?9,?9)",params![id,title,deck_date.unwrap_or_else(today),ext,rel,hash,chapter_id.filter(|s|!s.is_empty()),summary.unwrap_or_default(),now()])?;
    let d = deck(&tx, &id)?;
    let dir = child_dir(data_dir(c)?, "decks")?;
    let path = dir.join(format!("{id}.{ext}"));
    stage(&dir, &bytes)?.persist_noclobber(&path)?;
    if let Err(e) = tx.commit() {
        fs::remove_file(path)?;
        return Err(e.into());
    }
    Ok(d)
}
pub fn update_external_deck(
    c: &Connection,
    id: String,
    title: Option<String>,
    deck_date: Option<String>,
    chapter_id: Option<String>,
    summary: Option<String>,
) -> Result<V> {
    changed(c.execute("UPDATE external_decks SET title=coalesce(?,title),deck_date=coalesce(?,deck_date),
        chapter_id=nullif(coalesce(?,chapter_id),''),summary=coalesce(?,summary),updated_at=? WHERE id=?",
        params![title,deck_date,chapter_id,summary,now(),id])?)?;
    deck(c, &id)
}
pub fn save_external_deck_reflection(
    c: &Connection,
    id: String,
    resonance: String,
    unclear: String,
    next_plan: String,
) -> Result<V> {
    changed(c.execute("UPDATE external_decks SET reflection_resonance=?,reflection_unclear=?,reflection_next=?,updated_at=? WHERE id=?",params![resonance,unclear,next_plan,now(),id])?)?;
    deck(c, &id)
}
pub fn delete_external_deck(c: &Connection, id: String) -> Result<()> {
    let tx = c.unchecked_transaction()?;
    let path = managed_path(data_dir(c)?, &deck(&tx, &id)?)?;
    changed(tx.execute("DELETE FROM external_decks WHERE id=?", [id])?)?;
    if !path.try_exists()? {
        tx.commit()?;
        return Ok(());
    }
    let tmp = tempfile::tempdir_in(path.parent().ok_or("路径异常")?)?;
    let staged = tmp.path().join("deleted");
    fs::rename(&path, &staged)?;
    if let Err(e) = tx.commit() {
        let dir = tmp.keep();
        fs::rename(staged, path)?;
        fs::remove_dir(dir)?;
        return Err(e.into());
    }
    tmp.close()?;
    Ok(())
}
pub fn open_external_deck_file(c: &Connection, id: String) -> Result<()> {
    launch(&managed_path(data_dir(c)?, &deck(c, &id)?)?)
}
fn launch(path: &Path) -> Result<()> {
    if !path.is_file() {
        return Err("找不到课件文件".into());
    }
    std::process::Command::new("explorer.exe")
        .arg(std::path::absolute(path)?)
        .spawn()?;
    Ok(())
}
fn safe_name(name: &str) -> Result<()> {
    let stem = name
        .split('.')
        .next()
        .unwrap_or_default()
        .trim()
        .to_ascii_uppercase();
    if stem.is_empty()
        || name.ends_with([' ', '.'])
        || name
            .chars()
            .any(|ch| ch.is_control() || r#"<>:"/\|?*"#.contains(ch))
        || matches!(
            stem.as_str(),
            "CON" | "PRN" | "AUX" | "NUL" | "CONIN$" | "CONOUT$"
        )
        || ((stem.starts_with("COM") || stem.starts_with("LPT"))
            && stem[3..].chars().count() == 1
            && stem[3..].chars().all(char::is_numeric))
    {
        return Err("文件名或目录名无效".into());
    }
    Ok(())
}
fn export_type(p: &Path) -> Result<()> {
    if !matches!(extension(p).as_str(), "pptx" | "pdf" | "png" | "zip") {
        return Err("不支持的导出格式".into());
    }
    Ok(())
}
// PowerPoint splits text across drawing runs. Check their joined text before persisting.
fn check_pptx(bytes: &[u8], guard: Option<&crate::services::text_guard::Guard>) -> Result<()> {
    use quick_xml::{events::Event, Reader};
    use std::io::{Cursor, Read};
    if !bytes.starts_with(b"PK") {
        if guard.is_some() {
            return Err("课件格式无效".into());
        }
        return check_local_only(&String::from_utf8_lossy(bytes));
    }
    let mut archive = zip::ZipArchive::new(Cursor::new(bytes))?;
    let mut budget = 64 * 1024 * 1024u64;
    for i in 0..archive.len() {
        let file = archive.by_index(i)?;
        if !file.name().ends_with(".xml") && !file.name().ends_with(".rels") {
            continue;
        }
        let mut xml = Vec::new();
        let size = file.take(budget + 1).read_to_end(&mut xml)?;
        budget = budget.checked_sub(size as u64).ok_or("幻灯片文本过大")?;
        if let Some(g) = guard {
            g.check(std::str::from_utf8(&xml)?)?
        }
        let mut reader = Reader::from_reader(xml.as_slice());
        let mut text = String::new();
        loop {
            match reader.read_event()? {
                Event::Text(t) => text.push_str(t.as_ref()),
                Event::CData(t) => text.push_str(t.as_ref()),
                Event::GeneralRef(r) => {
                    if let Some(ch) = r.resolve_char_ref()? {
                        text.push(ch)
                    } else if let Some(value) =
                        quick_xml::escape::resolve_predefined_entity(r.as_ref())
                    {
                        text.push_str(value)
                    }
                }
                Event::Eof => break,
                _ => {}
            }
        }
        check_local_only(&text)?;
        if let Some(g) = guard {
            g.check(&text)?;
        }
    }
    Ok(())
}
pub fn save_export(root: &Path, subdir: &str, filename: &str, encoded: &str) -> Result<PathBuf> {
    save_checked(root, subdir, filename, encoded, None)
}
pub(super) fn save_checked(
    root: &Path,
    subdir: &str,
    filename: &str,
    encoded: &str,
    guard: Option<&crate::services::text_guard::Guard>,
) -> Result<PathBuf> {
    safe_name(filename)?;
    if let Some(g) = guard {
        g.check(filename)?;
    }
    export_type(Path::new(filename))?;
    let bytes = decode(encoded)?;
    if extension(Path::new(filename)) == "pptx" {
        check_pptx(&bytes, guard)?;
    }
    let mut dir = child_dir(root, "濠上课件")?;
    if !matches!(subdir, "" | "濠上课件") {
        safe_name(subdir)?;
        dir = child_dir(&dir, subdir)?;
    }
    let mut path = dir.join(filename);
    if path.try_exists()? {
        path = dir.join(format!(
            "{}_{}.{}",
            path.file_stem().unwrap().to_string_lossy(),
            uid(),
            extension(&path)
        ));
    }
    stage(&dir, &bytes)?.persist_noclobber(&path)?;
    Ok(std::path::absolute(path)?)
}
pub fn open_export(root: &Path, path: &Path) -> Result<()> {
    export_type(path)?;
    if !path.is_absolute()
        || !path.starts_with(root.join("濠上课件"))
        || path.is_symlink()
        || !path
            .canonicalize()?
            .starts_with(child_dir(root, "濠上课件")?.canonicalize()?)
    {
        return Err("只能打开濠上课件目录内的导出文件".into());
    }
    safe_name(
        path.file_name()
            .and_then(|x| x.to_str())
            .ok_or("文件名无效")?,
    )?;
    launch(path)
}
