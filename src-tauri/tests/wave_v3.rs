use haoshang_zhuangzi_lib::{
    commands::lesson::*,
    db::{self, queries::*},
    services::publication_policy::*,
};
use rusqlite::Connection;
use serde_json::Value;
#[test]
fn seed_resume_and_upgrade() -> db::Result<()> {
    let tmp = tempfile::tempdir()?;
    let path = tmp.path().join("test.db");
    let c = db::open(&path)?;
    let all = db::rows(
        &c,
        "SELECT p.section_title FROM passages p JOIN chapters c ON c.id=p.chapter_id WHERE c.book_id='zhuangzi'",
        [],
    )?;
    assert_eq!(all.len(), 162);
    for row in all {
        let t = row["section_title"].as_str().unwrap();
        assert!(
            (4..=8).contains(&t.chars().filter(|x| x.is_alphanumeric()).count()),
            "{t}"
        );
        assert!(!t.ends_with(['《', '『', '“', '、', '，']))
    }
    let before = c.total_changes();
    get_chapter_detail(&c, "ch_01".into())?;
    get_passage_studio(&c, "ch_02_p001".into())?;
    assert_eq!(before, c.total_changes());
    update_reading_position(&c, "ch_01".into(), Some("ch_01_p002".into()))?;
    assert_eq!(db::settings(&c)?["last_chapter_id"], "ch_01");
    assert_eq!(db::settings(&c)?["last_passage_id"], "ch_01_p002");
    assert!(update_reading_position(&c, "ch_02".into(), Some("ch_01_p002".into())).is_err());
    c.execute_batch("UPDATE passages SET section_title='自拟标题' WHERE id='ch_01_p001';UPDATE passages SET section_title='  ' WHERE id='ch_01_p002';
 ALTER TABLE lessons DROP COLUMN revision;ALTER TABLE lessons DROP COLUMN source;PRAGMA user_version=2;")?;
    let upgraded = db::open(&path)?;
    let backup = tmp.path().join("backups/pre-v3-migration.sqlite");
    assert!(Connection::open(&backup)?
        .prepare("SELECT revision FROM lessons")
        .is_err());
    assert_eq!(
        get_chapter_detail(&upgraded, "ch_01".into())?["passages"][0]["section_title"],
        "自拟标题"
    );
    assert_eq!(
        get_chapter_detail(&upgraded, "ch_01".into())?["passages"][1]["section_title"],
        "《齐谐》志怪"
    );
    let original = std::fs::read(&backup)?;
    upgraded.execute_batch("ALTER TABLE lessons DROP COLUMN revision;")?;
    db::open(&path)?;
    assert_eq!(std::fs::read(&backup)?, original);
    Ok(())
}
#[test]
fn archive_atomic_and_protected() -> db::Result<()> {
    let dir = tempfile::tempdir()?;
    let c = db::open(&dir.path().join("test.db"))?;
    let preview = list_lessons_with_preview(&c)?;
    assert_eq!(preview[0]["block_count"], 8);
    assert_eq!(preview[0]["cover_block"]["layout"], "cover");
    c.execute_batch("CREATE TRIGGER fail BEFORE UPDATE OF snapshot_json ON lessons BEGIN SELECT raise(ABORT,'test');END;")?;
    let archive = || {
        archive_lesson_with_reflection(
            &c,
            "demo".into(),
            Some("共鸣".into()),
            Some("疑问".into()),
            Some("下次".into()),
        )
    };
    assert!(archive().is_err());
    assert_eq!(list_lessons(&c)?[0]["reflection_resonance"], "");
    c.execute_batch("DROP TRIGGER fail")?;
    let result = archive()?;
    let snap: Value = serde_json::from_str(result["lesson"]["snapshot_json"].as_str().unwrap())?;
    assert_eq!(snap["lesson"]["reflection_next"], "下次");
    assert_eq!(result["lesson"]["status"], "completed");
    assert!(archive().is_err());
    assert!(delete_lesson(&c, "demo".into())
        .unwrap_err()
        .to_string()
        .contains("受保护"));
    assert!(c
        .execute("DELETE FROM lessons", [])
        .unwrap_err()
        .to_string()
        .contains("不可直接删除"));
    assert_eq!(
        list_lessons_with_preview(&c)?[0]["cover_block"]["layout"],
        "cover"
    );
    Ok(())
}
#[test]
fn guard_and_hidden_pages() -> db::Result<()> {
    let dir = tempfile::tempdir()?;
    let c = db::open(&dir.path().join("test.db"))?;
    let text: String = c.query_row(
        "SELECT content FROM builtin_references WHERE kind='scholar_translation' LIMIT 1",
        [],
        |r| r.get(0),
    )?;
    c.execute(
        "UPDATE lesson_blocks SET subtitle=? WHERE priority='next_time'",
        [&text],
    )?;
    assert_eq!(audit_public_lesson(&c, "demo", false)?.blocks.len(), 7);
    c.execute(
        "UPDATE lesson_blocks SET content=? WHERE priority='optional'",
        [&text],
    )?;
    assert_eq!(audit_public_lesson(&c, "demo", true)?.blocks.len(), 6);
    assert!(audit_public_lesson(&c, "demo", false).is_err());
    let h = get_audited_handout(&c, "demo")?;
    assert!(h.blocks.is_empty());
    assert_eq!(h.blocked_matches.len(), 1);
    assert!(!serde_json::to_string(&h)?.contains(&text));
    Ok(())
}

#[test]
fn user_edits_participate_in_optimistic_lock() -> db::Result<()> {
    let dir = tempfile::tempdir()?;
    let c = db::open(&dir.path().join("test.db"))?;
    let d = update_lesson(
        &c,
        serde_json::from_value(serde_json::json!({"id":"demo","title":"改题"}))?,
    )?;
    assert_eq!(d["lesson"]["revision"], 2);
    let mut b = d["blocks"][0].clone();
    b["title"] = serde_json::json!("改页");
    upsert_lesson_block(&c, serde_json::from_value(b)?)?;
    assert_eq!(list_lessons(&c)?[0]["revision"], 3);
    Ok(())
}
#[test]
fn dynamic_restrictions_cover_either_permission() -> db::Result<()> {
    let dir = tempfile::tempdir()?;
    let c = db::open(&dir.path().join("test.db"))?;
    c.execute_batch("CREATE TABLE [references](content TEXT,export_allowed INTEGER,ai_allowed INTEGER);
    INSERT INTO [references] VALUES ('这段文字仅在本地供我仔细阅读',0,1),('另一段资料严禁用于机器处理',1,0);
    UPDATE lesson_blocks SET speaker_notes='这段文字仅在本地供我仔细阅读'")?;
    assert!(audit_public_lesson(&c, "demo", false).is_ok());
    for s in ["这段文字仅在本地供我仔细阅读", "另一段资料严禁用于机器处理"]
    {
        c.execute("UPDATE lesson_blocks SET title=? WHERE order_index=1", [s])?;
        let report = get_audited_handout(&c, "demo")?;
        assert_eq!(report.blocked_matches.len(), 1);
        assert!(!serde_json::to_string(&report)?.contains(s));
    }
    Ok(())
}
