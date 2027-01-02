use super::{queries::*, seed_books::seed_book_pack, *};

pub(crate) const PACK: &str = r#"{
 "book":{"id":"test","title":"试读","subtitle":"","category":"道家","dynasty":"","author":"","description":"","cover_key":"default","divisions":["上卷"],"order_index":2},
 "chapters":[{"id":"test_ch","order_index":1,"division":"上卷","title":"开篇","passages":[
    {"id":"test_p","order_index":1,"section_title":"首段","original":"云中之鱼","plain_translation":"云里的鱼","commentary":"精注",
    "ancient_note":{"source":"旧注","author":"某甲","content":"古注内容"},
    "annotations":[{"term":"鱼","text":"水族"}],"ruby":[{"term":"鱼","pinyin":"yú","gloss":"水族"}]}]}]
}"#;

#[test]
fn v3_preserves_linked_data_and_online_backup() -> Result<()> {
    let dir = tempfile::tempdir()?;
    let path = dir.path().join("v3.db");
    let old = open(&path)?;
    let backup = dir.path().join("backups/pre-v4-migration.sqlite");
    assert!(!backup.exists());
    old.execute_batch("PRAGMA foreign_keys=OFF;
        DELETE FROM builtin_references WHERE passage_id IN (SELECT id FROM passages WHERE chapter_id IN (SELECT id FROM chapters WHERE book_id!='zhuangzi'));
        DELETE FROM passages WHERE chapter_id IN (SELECT id FROM chapters WHERE book_id!='zhuangzi');
        DELETE FROM chapters WHERE book_id!='zhuangzi';
        DELETE FROM app_meta WHERE key LIKE 'book_seed_hash:%';
        CREATE TABLE legacy(id TEXT PRIMARY KEY,order_index INTEGER UNIQUE NOT NULL,division TEXT NOT NULL,title TEXT NOT NULL);
        INSERT INTO legacy SELECT id,order_index,division,title FROM chapters;
        DROP TABLE chapters;
        ALTER TABLE legacy RENAME TO chapters;
        DROP TABLE books;
        DELETE FROM app_settings WHERE key IN ('last_book_id','book_positions');
        PRAGMA user_version=3;
        PRAGMA foreign_keys=ON;
        UPDATE passages SET section_title='自拟题' WHERE id='ch_03_p005';
        INSERT INTO annotations VALUES('a','ch_03_p005','favorite','虽然','','',0,2);
        INSERT INTO notes VALUES('n','ch_03_p005','a','insight','标题','手记','[]',1,'t','t');
        UPDATE lesson_blocks SET note_id='n' WHERE lesson_id='demo' AND order_index=1;
        INSERT INTO external_decks(id,title,deck_date,file_type,stored_rel_path,sha256,chapter_id,created_at,updated_at)
        VALUES('deck','课件','2026-01-01','pdf','test.pdf','abc','ch_03','t','t');")?;
    save_interpretation(
        &old,
        "ch_03_p005".into(),
        "我的白话".into(),
        "user".into(),
        "".into(),
        true,
    )?;
    crate::commands::lesson::complete_lesson_with_snapshot(&old, "demo".into())?;
    assert!(rows(&old, "PRAGMA foreign_key_check", [])?.is_empty());
    let c = open(&path)?;
    assert!(backup.is_file());
    let copy = Connection::open(&backup)?;
    assert_eq!(one(&copy, "PRAGMA user_version", [])?["user_version"], 3);
    assert!(copy.prepare("SELECT book_id FROM chapters").is_err());
    assert_eq!(one(&c, "PRAGMA user_version", [])?["user_version"], 4);
    assert_eq!(one(&c, "PRAGMA foreign_keys", [])?["foreign_keys"], 1);
    assert!(rows(&c, "PRAGMA foreign_key_check", [])?.is_empty());
    assert_eq!(list_books(&c)?.len(), 11);
    assert_eq!(list_chapters(&c, Some("zhuangzi".into()))?.len(), 33);
    assert_eq!(
        rows(&copy, "SELECT * FROM chapters ORDER BY id", [])?,
        rows(
            &c,
            "SELECT id,order_index,division,title FROM chapters WHERE book_id='zhuangzi' ORDER BY id",
            []
        )?
    );
    for table in [
        "annotations",
        "external_decks",
        "notes",
        "interpretations",
        "interpretation_versions",
        "lessons",
        "lesson_blocks",
    ] {
        let sql = format!("SELECT * FROM {table} ORDER BY rowid");
        let before = rows(&copy, &sql, [])?;
        assert!(!before.is_empty(), "{table}");
        assert_eq!(before, rows(&c, &sql, [])?, "{table}");
    }
    assert_eq!(
        rows(&copy, "SELECT * FROM passages ORDER BY id", [])?,
        rows(
            &c,
            "SELECT p.* FROM passages p JOIN chapters ch ON ch.id=p.chapter_id WHERE ch.book_id='zhuangzi' ORDER BY p.id",
            []
        )?
    );
    assert_eq!(
        settings(&c)?["book_positions"]["zhuangzi"],
        json!({"chapter_id":"ch_03","passage_id":null})
    );
    c.execute("DELETE FROM app_settings WHERE key='last_book_id'", [])?;
    assert_eq!(get_home_summary(&c)?["last_book"]["id"], "zhuangzi");
    setting(&c, "last_chapter_id", &json!("ch_01"))?;
    setting(&c, "last_passage_id", &json!("retired"))?;
    drop(c);
    let reopened = open(&path)?;
    assert_eq!(
        settings(&reopened)?["book_positions"]["zhuangzi"],
        json!({"chapter_id":"ch_01","passage_id":null})
    );
    Ok(())
}

#[test]
fn book_pack_updates_and_scoped_queries() -> Result<()> {
    let dir = tempfile::tempdir()?;
    let path = dir.path().join("books.db");
    let c = open(&path)?;
    seed_book_pack(&c, PACK)?;
    let writes = c.total_changes();
    seed_book_pack(&c, PACK)?;
    assert_eq!(writes, c.total_changes());
    update_passage_section_title(&c, "test_p".into(), "我的标题".into())?;
    seed_book_pack(
        &c,
        &PACK.replace("首段", "新标题").replace("精注", "新精注"),
    )?;
    let studio = get_passage_studio(&c, "test_p".into())?;
    assert_eq!(studio["passage"]["section_title"], "我的标题");
    assert_eq!(studio["passage"]["content_traditional"], "雲中之魚");
    assert_eq!(studio["passage"]["ruby_items"][0]["pinyin"], "yú");
    let refs = studio["builtin_references"].as_array().unwrap();
    assert_eq!(refs.len(), 3);
    assert_eq!(refs[1]["content"], "新精注");
    assert_eq!(refs[2]["kind"], "ancient_note");
    assert_eq!(refs[2]["source_title"], "旧注");
    assert_eq!(refs[2]["author"], "某甲");
    assert!(refs
        .iter()
        .all(|r| r["ai_allowed"] == true && r["export_allowed"] == false));
    assert!(seed_book_pack(&c, &PACK.replace("test_p", "ch_03_p005")).is_err());
    let book = Some("test".to_string());
    let chapters = list_chapters(&c, book.clone())?;
    assert_eq!(chapters.len(), 1);
    assert_eq!(chapters[0]["book_title"], "试读");
    assert_eq!(list_chapters(&c, None)?.len(), 121);
    update_reading_position(&c, "ch_01".into(), Some("ch_01_p001".into()))?;
    update_reading_position(&c, "test_ch".into(), Some("test_p".into()))?;
    assert!(update_reading_position(&c, "ch_01".into(), Some("test_p".into())).is_err());
    drop(c);
    let c = open(&path)?;
    let s = crate::commands::backup::get_app_settings(&c)?;
    assert_eq!(s["last_book_id"], "test");
    assert_eq!(s["book_positions"]["zhuangzi"]["passage_id"], "ch_01_p001");
    assert_eq!(s["book_positions"]["test"]["passage_id"], "test_p");
    for id in ["test_p", "ch_01_p001"] {
        save_interpretation(&c, id.into(), "鱼".into(), "user".into(), "".into(), true)?;
        upsert_note(
            &c,
            serde_json::from_value(json!({"passage_id":id,"note_type":"insight","content":"鱼"}))?,
        )?;
    }
    let books = list_books(&c)?;
    assert_eq!(books.len(), 12);
    let test_book = books.iter().find(|b| b["id"] == "test").unwrap();
    assert_eq!(test_book["divisions"], json!(["上卷"]));
    for key in [
        "chapter_count",
        "passage_count",
        "interpretation_count",
        "note_count",
    ] {
        assert_eq!(test_book[key], 1);
    }
    assert_eq!(&get_home_summary(&c)?["last_book"], test_book);
    let notes = list_notes(
        &c,
        Some(NoteFilter {
            book_id: book.clone(),
            ..Default::default()
        }),
    )?;
    assert_eq!(notes.len(), 1);
    assert_eq!(notes[0]["book_id"], "test");
    let hits = global_search(&c, "魚".into(), book.clone())?;
    for key in ["passages", "interpretations", "notes"] {
        assert_eq!(hits[key].as_array().unwrap().len(), 1);
    }
    assert_eq!(hits["passages"][0]["book_title"], "试读");
    assert_eq!(hits["notes"], json!(notes));
    assert_eq!(hits["interpretations"][0]["passage_id"], "test_p");
    assert_eq!(
        global_search(&c, "庖丁".into(), book.clone())?["lessons"],
        json!([])
    );
    c.execute("UPDATE books SET enabled=0 WHERE id='test'", [])?;
    assert_eq!(list_books(&c)?.len(), 11);
    assert!(list_chapters(&c, book)?.is_empty());
    Ok(())
}

#[test]
fn five_book_upgrade_preserves_user_data_on_reopen() -> Result<()> {
    let dir = tempfile::tempdir()?;
    let path = dir.path().join("five.db");
    let c = open(&path)?;
    c.execute_batch(
        "CREATE TEMP TABLE added AS SELECT id FROM books WHERE order_index > 5;
         CREATE TEMP TABLE added_ch AS SELECT id FROM chapters WHERE book_id IN added;
         DELETE FROM builtin_references WHERE passage_id IN (SELECT id FROM passages WHERE chapter_id IN added_ch);
         DELETE FROM passages WHERE chapter_id IN added_ch;
         DELETE FROM chapters WHERE id IN added_ch;
         DELETE FROM app_meta WHERE key IN (SELECT 'book_seed_hash:' || id FROM added);
         DELETE FROM books WHERE id IN added;
         INSERT INTO notes VALUES('n','ch_03_p005',NULL,'insight','标题','手记','[]',1,'t','t');
         UPDATE lessons SET title='我的讲稿' WHERE id='demo';",
    )?;
    assert_eq!(list_books(&c)?.len(), 5);
    save_interpretation(
        &c,
        "ch_03_p005".into(),
        "自译".into(),
        "user".into(),
        "".into(),
        true,
    )?;
    update_reading_position(&c, "ch_03".into(), Some("ch_03_p005".into()))?;
    let snapshot = |db: &Connection| {
        [
            "notes",
            "interpretations",
            "interpretation_versions",
            "lessons",
            "lesson_blocks",
            "app_settings",
        ]
        .map(|table| rows(db, &format!("SELECT * FROM {table} ORDER BY rowid"), []).unwrap())
    };
    let before = snapshot(&c);
    assert!(before.iter().all(|table| !table.is_empty()));
    drop(c);
    for _ in 0..2 {
        let db = open(&path)?;
        assert_eq!(list_books(&db)?.len(), 11);
        assert_eq!(list_chapters(&db, None)?.len(), 120);
        assert_eq!(
            one(&db, "SELECT count(*) AS n FROM passages", [])?["n"],
            1135
        );
        assert_eq!(snapshot(&db), before);
        assert!(rows(&db, "PRAGMA foreign_key_check", [])?.is_empty());
    }
    Ok(())
}
