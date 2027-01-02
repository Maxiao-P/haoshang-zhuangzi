use haoshang_zhuangzi_lib::{
    commands::{backup::*, lesson::*},
    db::{queries::*, *},
};
use rusqlite::Connection;
use serde_json::{from_value, json, Value};
use std::{fs::File, io::Read};

const P: &str = "ch_03_p005";
fn fixture() -> (tempfile::TempDir, Connection) {
    let dir = tempfile::tempdir().unwrap();
    let c = open(&dir.path().join("test.db")).unwrap();
    (dir, c)
}
#[test]
fn note_sources_follow_passages() -> Result<()> {
    let (_dir, c) = fixture();
    let pid = "ch_01_p002";
    let saved = upsert_note(
        &c,
        from_value(json!({"passage_id":pid,"note_type":"insight","content":"云与风"}))?,
    )?;
    let check = |note: &Value| {
        assert_eq!(note["id"], saved["id"]);
        assert_eq!(note["chapter_id"], "ch_01");
        assert_eq!(note["chapter_title"], "逍遥游");
        assert_eq!(note["passage_order_index"], 2);
        assert_eq!(note["section_title"], "《齐谐》志怪");
    };
    check(&saved);
    check(&get_home_summary(&c)?["recent_notes"][0]);
    check(&get_passage_studio(&c, pid.into())?["notes"][0]);
    for q in ["逍遥游", "齐谐"] {
        let filter = from_value(json!({"query":q}))?;
        check(&list_notes(&c, Some(filter))?[0]);
        check(&global_search(&c, q.into(), None)?["notes"][0]);
    }
    update_passage_section_title(&c, pid.into(), "新题".into())?;
    assert_eq!(
        global_search(&c, "新题".into(), None)?["notes"][0]["section_title"],
        "新题"
    );
    let free = upsert_note(
        &c,
        from_value(json!({"note_type":"insight","content":"散记"}))?,
    )?;
    assert!(free["chapter_id"].is_null());
    Ok(())
}

#[test]
fn seed_and_resume() -> Result<()> {
    let (dir, c) = fixture();
    assert_eq!(
        c.query_row("PRAGMA journal_mode", [], |r| r.get::<_, String>(0))?,
        "wal"
    );
    assert!(c.query_row("PRAGMA foreign_keys", [], |r| r.get::<_, bool>(0))?);
    let home = get_home_summary(&c)?;
    assert_eq!(home["last_chapter"]["id"], "ch_03");
    assert_eq!(home["recent_notes"].as_array().unwrap().len(), 2);
    assert_eq!(
        get_lesson_detail(&c, "demo".into())?["blocks"]
            .as_array()
            .unwrap()
            .len(),
        8
    );
    update_passage_section_title(&c, P.into(), "我的标题".into())?;
    delete_lesson(&c, "demo".into())?;
    c.execute("DELETE FROM notes", [])?;
    drop(c);
    let c = open(&dir.path().join("test.db"))?;
    assert_eq!(list_books(&c)?.len(), 11);
    assert_eq!(list_chapters(&c, None)?.len(), 120);
    assert_eq!(list_chapters(&c, Some("zhuangzi".into()))?.len(), 33);
    assert!(list_notes(&c, None)?.is_empty() && list_lessons(&c)?.is_empty());
    let mut terms = vec![];
    for id in ["ch_01", "ch_02", "ch_03"] {
        let ch = get_chapter_detail(&c, id.into())?;
        let ps = ch["passages"].as_array().unwrap();
        if id == "ch_03" {
            assert_eq!(ps.len(), 9);
            assert_eq!(ps[4]["section_title"], "我的标题");
            assert!(ps[4]["original"]
                .as_str()
                .unwrap()
                .contains("謋然已解，如土委地"));
            assert!(ps[6]["original"]
                .as_str()
                .unwrap()
                .contains("天之生是使独也，人之貌有与也"));
            assert!(ps[8]["original"]
                .as_str()
                .unwrap()
                .ends_with("不知其尽也。"));
            assert!(!ps
                .iter()
                .any(|p| p["original"].as_str().unwrap().contains("……")));
        }
        for p in ps {
            for item in p["ruby_items"].as_array().unwrap() {
                if item["term"] == "怵" {
                    assert_eq!(item["pinyin"], "chù")
                }
                terms.push(item["term"].as_str().unwrap().to_owned());
            }
        }
    }
    for t in "涯 殆 缘督 庖 倚 履 踦 砉 騞 郤 窾 肯綮 軱 硎 族 怵 謋 踌躇 恶乎 介 雉 蕲 樊 聃 吊 遁 悬解 鲲 鹏 抟 扶摇 蜩 学鸠 决起 抢 榆枋 蟪蛄 泠然 綦 籁 蘧蘧".split_whitespace(){assert!(terms.iter().any(|x|x==t),"{t}")}
    get_passage_studio(&c, P.into())?;
    update_reading_position(&c, "ch_03".into(), Some(P.into()))?;
    assert_eq!(get_home_summary(&c)?["last_passage"]["id"], P);
    assert!(!global_search(&c, "魚其名，為鯤".into(), None)?["passages"]
        .as_array()
        .unwrap()
        .is_empty());
    Ok(())
}
#[test]
fn anchor_context_and_utf16() {
    let mut a = Anchor {
        selected_text: "无涯".into(),
        prefix_text: "知也".into(),
        suffix_text: "。".into(),
        start_offset: 2,
        end_offset: 4,
    };
    assert_eq!(resolve_anchor_offset("知也无涯。", &a).status, "exact");
    let r = resolve_anchor_offset("🐟，知也无涯。随无涯", &a);
    assert_eq!(r.status, "recovered");
    assert_eq!(r.start_offset, Some(5));
    assert_eq!(
        resolve_anchor_offset("知也，无涯。", &a).start_offset,
        Some(3)
    );
    a.start_offset = 0;
    assert_eq!(
        resolve_anchor_offset("有无涯，无涯", &a).status,
        "needs_confirmation"
    );
}
#[test]
fn marks_and_studio() -> Result<()> {
    let (_dir, c) = fixture();
    let input = json!({"passage_id":P,"selected_text":"虽然","mark_type":"to_share","start_offset":0,"end_offset":2});
    for _ in 0..2 {
        upsert_annotation(&c, from_value(input.clone())?)?;
    }
    assert_eq!(get_home_summary(&c)?["basket_count"], 1);
    let source = create_reference_source(&c, "甲".into(), "书".into(), "personal".into())?;
    let entry = upsert_reference_entry(
        &c,
        from_value(json!({"passage_id":P,"source_id":source["id"],"content":"摘记"}))?,
    )?;
    let id = entry["id"].as_str().unwrap().to_owned();
    update_reference_key_points(&c, id.clone(), "要点".into())?;
    let s = get_passage_studio(&c, P.into())?;
    assert_eq!(s["reference_entries"][0]["key_points"], "要点");
    assert_eq!(
        s["passage"]["annotations"][0]["resolution"]["status"],
        "exact"
    );
    delete_reference_entry(&c, id)?;
    let n = upsert_note(
        &c,
        from_value(json!({"passage_id":P,"note_type":"insight","content":"新记录","tags":["甲"]}))?,
    )?;
    let id = n["id"].as_str().unwrap().to_owned();
    toggle_note_basket(&c, id.clone(), true)?;
    assert_eq!(
        list_notes(
            &c,
            Some(from_value(json!({"tag":"甲","in_weekly_basket":true}))?)
        )?
        .len(),
        1
    );
    delete_note(&c, id)?;
    Ok(())
}
fn save(c: &Connection, text: &str) -> Result<Value> {
    save_interpretation(c, P.into(), text.into(), "self".into(), "".into(), false)
}
#[test]
fn versions_are_append_only() -> Result<()> {
    let (_dir, c) = fixture();
    for s in ["初稿", "初稿", "修订"] {
        save(&c, s)?;
    }
    let s = get_passage_studio(&c, P.into())?;
    assert_eq!(s["versions"].as_array().unwrap().len(), 2);
    assert_eq!(s["versions"][1]["content"], "初稿");
    assert_eq!(s["interpretation"]["content"], "修订");
    Ok(())
}
#[test]
fn frozen_and_carryover() -> Result<()> {
    let (_dir, c) = fixture();
    save(&c, "讲课时")?;
    let b = upsert_lesson_block(
        &c,
        from_value(
            json!({"lesson_id":"demo","passage_id":P,"content":"下次讲","priority":"next_time","block_type":"quote","show_in_handout":true}),
        )?,
    )?;
    assert!(reorder_lesson_blocks(&c, "demo".into(), vec![]).is_err());
    let snap = complete_lesson_with_snapshot(&c, "demo".into())?;
    save(&c, "后来")?;
    assert!(delete_lesson_block(&c, b["id"].as_str().unwrap().into()).is_err());
    save_lesson_reflection(&c, "demo".into(), "好".into(), "疑".into(), "下次".into())?;
    let again = complete_lesson_with_snapshot(&c, "demo".into())?;
    assert_eq!(
        again["lesson"]["snapshot_json"],
        snap["lesson"]["snapshot_json"]
    );
    assert_eq!(again["blocks"][8]["interpretation_content"], "讲课时");
    assert_eq!(
        get_home_summary(&c)?["last_lesson_carryover"]["reflection_next"],
        "下次"
    );
    let new = create_lesson(
        &c,
        from_value(json!({"title":"新","template":"blank","include_carryover":true}))?,
    )?;
    assert_eq!(new["blocks"][1]["content"], "下次讲");
    assert_ne!(new["blocks"][1]["id"], b["id"]);
    Ok(())
}
#[test]
fn public_projection() -> Result<()> {
    let s = sanitize_live_presentation(from_value(json!({"current_index":3,"visible_blocks":[
    {"block_type":"reminder","show_in_handout":true,"content":"秘密"},
    {"block_type":"quote","show_in_handout":false,"content":"秘密"},
    {"block_type":"quote","content":"秘密"},
    {"block_type":"quote","show_in_handout":true,"content":"公开","note_content":"秘密"}
    ]}))?);
    assert_eq!(s.current_index, 0);
    assert_eq!(s.visible_blocks.len(), 1);
    assert!(!json!(s).to_string().contains("秘密"));
    Ok(())
}
#[test]
fn online_backup_and_archive() -> Result<()> {
    let (dir, c) = fixture();
    let db = dir.path().join("test.db");
    save(&c, "第一版")?;
    save(&c, "第二版")?;
    let settings =
        update_app_settings(&c, json!({"ai_api_key":"session-only","traditional":true}))?;
    assert_eq!(settings["ai_key_configured"], true);
    assert!(!settings.to_string().contains("session-only"));
    let backups = dir.path().join("daily");
    run_sqlite_online_backup(&db, &backups)?;
    run_sqlite_online_backup(&db, &backups)?;
    assert_eq!(std::fs::read_dir(backups)?.count(), 2);
    let zip = archive(&db, dir.path())?;
    assert!(zip.is_absolute());
    let mut z = zip::ZipArchive::new(File::open(zip)?)?;
    for folder in ["我的白话/", "我的手记/", "历次课程/"] {
        assert!(z
            .file_names()
            .any(|n| n.starts_with(folder) && n.ends_with(".md")))
    }
    let mut md = String::new();
    z.by_name("我的白话/03-养生主.md")?
        .read_to_string(&mut md)?;
    assert!(md.contains("第一版") && md.contains("第二版"));
    let out = dir.path().join("extract");
    z.extract(&out)?;
    assert!(out.join("manifest.json").exists() && out.join("恢复说明.txt").exists());
    let file = out.join("haoshang.sqlite");
    assert!(file.exists());
    let copy = Connection::open(file)?;
    assert_eq!(list_chapters(&copy, None)?.len(), 120);
    assert_eq!(list_chapters(&copy, Some("zhuangzi".into()))?.len(), 33);
    assert_eq!(
        copy.query_row("SELECT content FROM interpretations", [], |r| r
            .get::<_, String>(0))?,
        "第二版"
    );
    Ok(())
}

use haoshang_zhuangzi_lib::commands::{ai::reject_private_references, decks::*};
#[test]
fn whole_book_readings_and_permissions() -> Result<()> {
    let (dir, c) = fixture();
    assert!(!dir.path().join("backups").exists());
    assert_eq!(list_chapters(&c, None)?.len(), 120);
    let chapters = list_chapters(&c, Some("zhuangzi".into()))?;
    assert_eq!(chapters.len(), 33);
    let mut count = 0;
    let mut scholars = 0;
    for chapter in chapters {
        let id = chapter["id"].as_str().unwrap();
        let detail = get_chapter_detail(&c, id.into())?;
        let ps = detail["passages"].as_array().unwrap();
        if id == "ch_03" {
            assert_eq!(ps.len(), 9);
            for (p, word) in ps.iter().zip([
                "生命",
                "宰牛",
                "技术",
                "十九年",
                "警觉",
                "养生",
                "右师",
                "野鸡",
                "火种",
            ]) {
                assert!(
                    p["builtin_plain"].as_str().unwrap().contains(word),
                    "{word}"
                );
            }
        }
        if chapter["title"] == "盗跖" {
            for (term, sound) in [("跖", "zhí"), ("枢", "shū"), ("诏", "zhào"), ("说", "shuì")]
            {
                assert!(ps[0]["ruby_items"]
                    .as_array()
                    .unwrap()
                    .iter()
                    .any(|r| r["term"] == term && r["pinyin"] == sound));
            }
        }
        for p in ps {
            count += 1;
            assert!(!p["builtin_plain"].as_str().unwrap().trim().is_empty());
            assert!(!p["builtin_annotations"].as_array().unwrap().is_empty());
            let studio = get_passage_studio(&c, p["id"].as_str().unwrap().into())?;
            let refs = studio["builtin_references"].as_array().unwrap();
            assert_eq!(refs[0]["content"], p["builtin_plain"]);
            assert_eq!(refs[0]["kind"], "plain");
            assert_eq!(refs[1]["kind"], "commentary");
            for r in refs {
                assert_eq!(r["export_allowed"], false);
                if r["kind"] == "scholar_translation" {
                    assert_eq!(r["ai_allowed"], false);
                    if scholars == 0 {
                        reject_private_references(&c, r["content"].as_str().unwrap()).unwrap_err();
                    }
                    scholars += 1;
                } else {
                    assert_eq!(r["ai_allowed"], true);
                    assert_eq!(r["annotations"], p["builtin_annotations"]);
                }
            }
        }
    }
    assert_eq!((count, scholars), (162, 266));
    Ok(())
}
#[test]
fn migrate_real_v1_with_wal() -> Result<()> {
    let dir = tempfile::tempdir()?;
    let path = dir.path().join("v1.db");
    let old = Connection::open(&path)?;
    old.execute_batch(include_str!("v1.sql"))?;
    old.execute_batch("PRAGMA user_version=1; PRAGMA journal_mode=WAL;
        INSERT INTO chapters VALUES('ch_03',3,'内篇','养生主');
        INSERT INTO passages VALUES('ch_03_p005','ch_03',5,'自取标题','虽然','雖然','[]');
        INSERT INTO notes VALUES('n','ch_03_p005',NULL,'life_case','标题','旧手记','[]',1,'t','t');
        INSERT INTO lessons(id,title,core_takeaway,lesson_date,template,created_at,updated_at) VALUES('l','旧课','','2026-10-01','blank','t','t');
        INSERT INTO lesson_blocks VALUES('a','l',1,'reminder','','私密提示','must',1,NULL,NULL),('b','l',2,'quote','','私人摘录','must',0,NULL,NULL),('c','l',3,'quote','','可见','must',1,NULL,NULL);")?;
    save(&old, "旧白话")?;
    let frozen = complete_lesson_with_snapshot(&old, "l".into())?;
    let c = open(&path)?;
    let backup = dir.path().join("backups/pre-v2-migration.sqlite");
    let original = std::fs::read(&backup)?;
    let copy = Connection::open(&backup)?;
    assert!(rows(&copy, "SELECT * FROM external_decks", []).is_err());
    assert_eq!(
        one(&copy, "SELECT * FROM lesson_blocks WHERE id='a'", [])?["show_in_handout"],
        true
    );
    assert_eq!(
        one(&copy, "SELECT content FROM notes", [])?["content"],
        "旧手记"
    );
    assert_eq!(
        one(&c, "SELECT content FROM notes", [])?["content"],
        "旧手记"
    );
    assert_eq!(
        one(&c, "SELECT content FROM interpretation_versions", [])?["content"],
        "旧白话"
    );
    assert_eq!(
        get_passage_studio(&c, P.into())?["interpretation"]["content"],
        "旧白话"
    );
    let detail = get_lesson_detail(&c, "l".into())?;
    assert_eq!(
        frozen["lesson"]["snapshot_json"],
        detail["lesson"]["snapshot_json"]
    );
    let stored = rows(&c, "SELECT * FROM lesson_blocks ORDER BY order_index", [])?;
    for i in 0..2 {
        assert_eq!(stored[i]["show_in_handout"], false);
        assert_eq!(stored[i]["speaker_notes"], stored[i]["content"]);
        assert_eq!(detail["blocks"][i]["speaker_notes"], stored[i]["content"]);
        assert_eq!(detail["blocks"][i]["show_in_handout"], false);
    }
    assert_eq!(stored[2]["speaker_notes"], "");
    assert_eq!(
        duplicate_lesson(&c, "l".into(), None)?["blocks"][0]["show_in_handout"],
        false
    );
    drop(c);
    drop(old);
    drop(copy);
    let _again = open(&path)?;
    assert_eq!(std::fs::read(backup)?, original);
    Ok(())
}
#[test]
fn duplicate_frozen_slides() -> Result<()> {
    let (_dir, c) = fixture();
    let draft = duplicate_lesson(&c, "demo".into(), None)?;
    let frozen = complete_lesson_with_snapshot(&c, "demo".into())?;
    c.execute(
        "UPDATE lesson_blocks SET title='changed' WHERE lesson_id='demo'",
        [],
    )?;
    let copy = duplicate_lesson(&c, "demo".into(), Some("再讲".into()))?;
    assert_eq!(copy["lesson"]["status"], "draft");
    assert_eq!(copy["lesson"]["title"], "再讲");
    assert!(copy["lesson"]["snapshot_json"].is_null());
    assert_ne!(copy["lesson"]["id"], draft["lesson"]["id"]);
    for i in 0..8 {
        let p = &copy["blocks"][i];
        assert_ne!(p["id"], frozen["blocks"][i]["id"]);
        assert!(!p["speaker_notes"].as_str().unwrap().is_empty());
        for k in [
            "title",
            "content",
            "layout",
            "subtitle",
            "speaker_notes",
            "bg_theme",
            "priority",
        ] {
            assert_eq!(p[k], frozen["blocks"][i][k]);
        }
    }
    let mut b = copy["blocks"][0].clone();
    b["layout"] = json!("compare");
    b["subtitle"] = json!("副标题");
    assert_eq!(
        upsert_lesson_block(&c, from_value(b)?)?["subtitle"],
        "副标题"
    );
    assert_eq!(get_lesson_detail(&c, "demo".into())?, frozen);
    Ok(())
}
#[test]
fn projection_privacy_and_compact() -> Result<()> {
    let mut state = json!({"is_masked":true,"current_index":4,"visible_blocks":[
        {"block_type":"quote","show_in_handout":true,"content":"秘密","priority":"next_time"},
        {"block_type":"reminder","show_in_handout":true,"content":"秘密","priority":"must"},
        {"block_type":"quote","show_in_handout":false,"content":"秘密","priority":"must"},
        {"block_type":"quote","show_in_handout":true,"content":"选读","priority":"optional"},
        {"block_type":"quote","show_in_handout":true,"content":"公开","priority":"must","speaker_notes":"秘密","layout":"cover","subtitle":"副题","bg_theme":"ink_fish"}
    ]});
    for compact in [false, true] {
        state["compact_20min"] = json!(compact);
        let s = sanitize_live_presentation(from_value(state.clone())?);
        assert!(s.is_masked);
        assert_eq!(s.visible_blocks.len(), if compact { 1 } else { 2 });
        assert_eq!(s.visible_blocks[s.current_index].subtitle, "副题");
        assert!(!json!(s).to_string().contains("秘密"));
    }
    Ok(())
}

#[test]
fn external_deck_lifecycle_and_archive() -> Result<()> {
    let (dir, c) = fixture();
    let import = |name: &str, chapter: &str| {
        import_external_deck_bytes(
            &c,
            name.into(),
            "YWJj".into(),
            "老课件".into(),
            Some("2026-10-10".into()),
            Some(chapter.into()),
            None,
        )
    };
    assert!(import("非法.exe", "ch_03").is_err());
    assert!(import("旧课.pdf", "missing").is_err());
    assert!(!dir.path().join("decks").exists());
    let deck = import("课件.PPTX", "ch_03")?;
    assert_eq!(
        deck["sha256"],
        "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
    );
    let file = dir.path().join(deck["stored_rel_path"].as_str().unwrap());
    assert_eq!(std::fs::read(&file)?, b"abc");
    assert!(import("改名.pdf", "ch_01")
        .unwrap_err()
        .to_string()
        .contains("已导入"));
    assert_eq!(std::fs::read_dir(dir.path().join("decks"))?.count(), 1);
    let id = deck["id"].as_str().unwrap().to_string();
    let changed = update_external_deck(
        &c,
        id.clone(),
        Some("秋日分享".into()),
        None,
        Some("".into()),
        Some("摘要".into()),
    )?;
    assert!(changed["chapter_id"].is_null());
    let saved =
        save_external_deck_reflection(&c, id.clone(), "心得".into(), "存疑".into(), "续讲".into())?;
    assert_eq!(list_external_decks(&c)?, [saved]);
    let zip = archive(&dir.path().join("test.db"), dir.path())?;
    let mut z = zip::ZipArchive::new(File::open(zip)?)?;
    let mut index = String::new();
    z.by_name("历次课程/外部归档课件清单.md")?
        .read_to_string(&mut index)?;
    for word in [
        "秋日分享",
        "2026-10-10",
        "心得",
        "存疑",
        "续讲",
        deck["stored_rel_path"].as_str().unwrap(),
    ] {
        assert!(index.contains(word));
    }
    let mut md = String::new();
    z.by_name("历次课程/0001.md")?.read_to_string(&mut md)?;
    assert!(
        md.contains("私人备份") && md.contains("请勿外发") && md.matches("讲师备注").count() == 8
    );
    assert_eq!(
        z.by_name(deck["stored_rel_path"].as_str().unwrap())?.size(),
        3
    );
    delete_external_deck(&c, id)?;
    assert!(!file.exists() && list_external_decks(&c)?.is_empty());
    let pdf = import("另存.pdf", "ch_01")?;
    assert_eq!(pdf["file_type"], "pdf");
    Ok(())
}
#[test]
fn safe_export_and_collision() -> Result<()> {
    let dir = tempfile::tempdir()?;
    let save = |folder: &str, name: &str| save_export(dir.path(), folder, name, "YWJj");
    for bad in [
        "../a.pptx",
        "a/b.pdf",
        "a:evil.png",
        "CON.zip",
        "file.exe",
        "x.pptx.",
    ] {
        assert!(save("", bad).is_err());
    }
    assert!(save("..", "课件.pdf").is_err());
    let first = save("濠上课件", "分享.pptx")?;
    let second = save("", "分享.pptx")?;
    assert!(first.is_absolute());
    assert_ne!(first, second);
    assert_eq!(std::fs::read(first)?, b"abc");
    let outside = dir.path().join("private.pdf");
    std::fs::write(&outside, b"private")?;
    assert!(open_export(dir.path(), &outside).is_err());
    Ok(())
}

#[test]
fn pptx_runs_are_checked_before_writing() -> Result<()> {
    use base64::{engine::general_purpose::STANDARD, Engine};
    use std::io::{Cursor, Write};
    let (dir, c) = fixture();
    let scholar:String=c.query_row("SELECT content FROM builtin_references WHERE kind='scholar_translation' ORDER BY length(content) LIMIT 1",[],|r|r.get(0))?;
    let parts = scholar.split_at(scholar.char_indices().nth(2).unwrap().0);
    for (a, b, allowed) in [(parts.0, parts.1, false), ("自己写的", "分享", true)] {
        let mut z = zip::ZipWriter::new(Cursor::new(Vec::new()));
        z.start_file(
            "ppt/slides/slide1.xml",
            zip::write::SimpleFileOptions::default(),
        )?;
        write!(z, "<p:sld><a:t>{a}</a:t><a:t>{b}</a:t></p:sld>")?;
        let bytes = z.finish()?.into_inner();
        let result = save_export(dir.path(), "", "分享.pptx", &STANDARD.encode(&bytes));
        if allowed {
            assert_eq!(std::fs::read(result?)?, bytes);
        } else {
            assert!(result.unwrap_err().to_string().contains("学者译文"));
            assert!(!dir.path().join("濠上课件/分享.pptx").exists());
        }
    }
    Ok(())
}

fn check_text(id: &str, text: &str) {
    assert!(
        !text.trim().is_empty()
            && !text
                .chars()
                .any(|ch| ('\u{e000}'..='\u{f8ff}').contains(&ch))
            && !text.contains(['�', '□', '\0', '\u{feff}', '\u{fffc}'])
            && !text.contains("**")
            && !text.contains("???"),
        "{id}"
    );
    let mut stack = Vec::new();
    for ch in text.chars() {
        match ch {
            '「' => stack.push('」'),
            '『' => stack.push('』'),
            '“' => stack.push('”'),
            '‘' => stack.push('’'),
            '」' | '』' | '”' | '’' => assert_eq!(stack.pop(), Some(ch), "{id}"),
            _ => {}
        }
    }
    assert!(stack.is_empty(), "{id}");
}

#[test]
fn corpus_integrity_after_upgrade() -> Result<()> {
    let (dir, old) = fixture();
    old.execute_batch("UPDATE passages SET original=rtrim(original,'』') WHERE id='ch_03_p003';
        UPDATE builtin_references SET content='”残片' WHERE kind='scholar_translation';
        INSERT INTO builtin_references(id,passage_id,kind,source_title,author,content,annotations_json,export_allowed,ai_allowed,order_index)
        VALUES('stale','ch_05_p004','scholar_translation','旧','方勇','错段','[]',0,0,3);")?;
    drop(old);
    let c = open(&dir.path().join("test.db"))?;
    let data = rows(&c, "SELECT p.id,p.original,r.kind,r.content,r.author,r.source_title FROM passages p JOIN builtin_references r ON r.passage_id=p.id", [])?;
    // Rank each translation against every passage, including passages of similar length.
    // A vocabulary match flags swapped records for review, not proof of verbatim attribution.
    let pairs = |s: &str| {
        s.chars()
            .filter(|ch| ch.is_alphanumeric())
            .collect::<Vec<_>>()
            .windows(2)
            .map(|w| (w[0], w[1]))
            .collect::<std::collections::HashSet<_>>()
    };
    let candidates: Vec<_> = data
        .iter()
        .filter(|r| r["kind"] == "plain")
        .map(|r| {
            let text = format!(
                "{}{}",
                r["original"].as_str().unwrap(),
                r["content"].as_str().unwrap()
            );
            (r["id"].as_str().unwrap().to_owned(), pairs(&text))
        })
        .collect();
    let mut counts = [0; 3];
    for r in data {
        let id = r["id"].as_str().unwrap();
        let original = r["original"].as_str().unwrap();
        let text = r["content"].as_str().unwrap();
        let title = match r["kind"].as_str().unwrap() {
            "plain" => {
                counts[0] += 1;
                check_text(id, original);
                check_text(id, text);
                "濠上通俗白话（参考整理）"
            }
            "commentary" => {
                counts[1] += 1;
                assert_eq!(text.matches("**").count() % 2, 0, "{id}");
                check_text(id, &text.replace("**", ""));
                "濠上逐字精注与章旨"
            }
            "scholar_translation" => {
                counts[2] += 1;
                check_text(id, text);
                let words = pairs(text);
                let best = candidates
                    .iter()
                    .map(|(candidate, context)| {
                        let score = words.intersection(context).count() as f64
                            / (context.len() as f64).sqrt();
                        (candidate, score)
                    })
                    .max_by(|a, b| a.1.total_cmp(&b.1))
                    .unwrap();
                assert_eq!(best.0, id, "check passage alignment for {id}");
                let ratio = text.chars().count() as f64 / original.chars().count() as f64;
                assert!((0.7..=3.2).contains(&ratio), "{id}");
                assert!(!text.contains(['\r', '\t', ' ']));
                for part in text.lines() {
                    assert!(!part.starts_with(['”', '’', '，', '。', '；', '…', '、', '：']));
                    assert!(
                        part.trim_end_matches(['”', '’'])
                            .ends_with(['。', '！', '？']),
                        "{id}"
                    );
                }
                match id {
                    "ch_02_p007" => assert!(text.contains("朝三")),
                    "ch_04_p006" => assert!(text.contains("支离疏")),
                    "ch_05_p004" => panic!("retired translation"),
                    _ => {}
                }
                match r["author"].as_str().unwrap() {
                    "陈鼓应" => "《庄子今注今译》",
                    "方勇" => "《庄子》译注（中华书局）",
                    _ => "学者译文",
                }
            }
            _ => continue,
        };
        assert_eq!(r["source_title"], title);
    }
    assert_eq!(counts, [1135, 1135, 266]);
    let ancient_count: i64 = c.query_row(
        "SELECT count(*) FROM builtin_references WHERE kind='ancient_note'",
        [],
        |r| r.get(0),
    )?;
    assert_eq!(ancient_count, 973);
    let locked: i64 = c.query_row(
        "SELECT count(*) FROM builtin_references WHERE kind='scholar_translation'
         AND export_allowed=0 AND ai_allowed=0",
        [],
        |r| r.get(0),
    )?;
    assert_eq!(locked, 266);
    let ruby: String = c.query_row(
        "SELECT ruby_json FROM passages WHERE id='ch_17_p007'",
        [],
        |r| r.get(0),
    )?;
    assert!(ruby.contains("儵") && ruby.contains("tiáo") && ruby.contains("白条鱼"));
    Ok(())
}
