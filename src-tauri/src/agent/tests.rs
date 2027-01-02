use super::*;
use std::{
    io::{Read, Write},
    net::TcpStream,
};
fn request(port: u16, token: &str, method: &str, path: &str, body: &str, extra: &str) -> (u16, V) {
    let mut tcp = TcpStream::connect(("127.0.0.1", port)).unwrap();
    tcp.set_read_timeout(Some(std::time::Duration::from_secs(20)))
        .unwrap();
    let host = if extra == "bad" {
        "evil.test".to_owned()
    } else {
        format!("localhost:{port}")
    };
    let auth = if token.is_empty() {
        String::new()
    } else {
        format!("Authorization: Bearer {token}\r\n")
    };
    let headers = if extra == "bad" { "" } else { extra };
    write!(tcp,"{method} /api/v1/{path} HTTP/1.1\r\nHost: {host}\r\n{auth}{headers}Content-Length: {}\r\nConnection: close\r\n\r\n{body}",body.len()).unwrap();
    let mut raw = String::new();
    tcp.read_to_string(&mut raw).unwrap();
    let (header, data) = raw.split_once("\r\n\r\n").unwrap();
    assert!(!header
        .to_lowercase()
        .contains("access-control-allow-origin"));
    (
        header.split_whitespace().nth(1).unwrap().parse().unwrap(),
        serde_json::from_str(data).unwrap(),
    )
}
#[test]
fn loopback_session() -> db::Result<()> {
    let dir = tempfile::tempdir()?;
    let path = dir.path().join("test.sqlite");
    let c = db::open(&path)?;
    c.execute_batch("INSERT INTO notes VALUES('secret','ch_03_p005',NULL,'insight','个人','隐藏手记','[\"私密\"]',1,'t','t');
 INSERT INTO notes VALUES('ok','ch_03_p005',NULL,'insight','自写','读书心得','[]',1,'t','t');")?;
    let secret: String = c.query_row(
        "SELECT content FROM builtin_references WHERE kind='scholar_translation' LIMIT 1",
        [],
        |r| r.get(0),
    )?;
    let state = AgentBridgeState::new(&c, dir.path().into())?;
    let mut b = state.0.lock().unwrap();
    assert!(!b.status().enabled);
    b.start(path.clone(), None, 0..=0, None)?;
    let p = b.status().port.unwrap();
    let t = b.status().token.unwrap();
    assert_eq!(t.len(), 64);
    assert!(!fs::read_to_string(&b.discovery)?.contains(&t));
    assert_eq!(
        request(p, "", "GET", "health", "", ""),
        (200, json!({"ok":true,"app":"haoshang"}))
    );
    assert_eq!(request(p, "", "GET", "schema", "", "").0, 401);
    assert_eq!(request(p, &t, "GET", "schema", "", "bad").0, 403);
    let get = |url: &str| request(p, &t, "GET", url, "", "");
    let (code, schema) = get("schema");
    assert_eq!(code, 200, "{schema}");
    for (key, n) in [("templates", 4), ("slide_layout", 8), ("slide_bg", 4)] {
        assert_eq!(schema[key].as_array().unwrap().len(), n)
    }
    assert_eq!(get("books").1.as_array().unwrap().len(), 11);
    assert_eq!(get("chapters").1.as_array().unwrap().len(), 120);
    assert_eq!(get("chapters?book_id=zhuangzi").1.as_array().unwrap().len(), 33);
    let before = db::settings(&c)?;
    for i in 1..=33 {
        let (code, ch) = get(&format!("chapters/ch_{i:02}"));
        assert_eq!(code, 200, "第{i}篇 {ch}");
        assert!(!ch.to_string().contains(&secret));
        assert!(ch["passages"][0]["reading_aids"].is_array());
    }
    assert_eq!(before, db::settings(&c)?);
    assert_eq!(get("notes").0, 403);
    let mut oversized = TcpStream::connect(("127.0.0.1", p))?;
    write!(oversized,"POST /api/v1/lessons HTTP/1.1\r\nHost: 127.0.0.1:{p}\r\nAuthorization: Bearer {t}\r\nContent-Length: 2097153\r\nConnection: close\r\n\r\n")?;
    let mut answer = String::new();
    oversized.read_to_string(&mut answer)?;
    assert!(answer.starts_with("HTTP/1.1 413"));
    assert_eq!(get("interpretations").0, 403);
    assert_eq!(get("basket").1.as_array().unwrap().len(), 1);
    b.stop();
    assert!(!b.discovery.exists());
    assert!(TcpStream::connect(("127.0.0.1", p)).is_err());
    b.scopes.read_my_notes = true;
    b.scopes.update_existing_drafts = true;
    b.start(path, None, 0..=0, None)?;
    let p = b.status().port.unwrap();
    let token = b.status().token.unwrap();
    assert_ne!(token, t);
    assert_eq!(request(p, &t, "GET", "schema", "", "").0, 401);
    let call = |m, url, body: &V, h| request(p, &token, m, url, &body.to_string(), h);
    let (_, notes) = call("GET", "notes?chapter_id=ch_03&kind=insight", &V::Null, "");
    assert!(notes.to_string().contains("读书心得"));
    assert!(!notes.to_string().contains("隐藏手记"));
    let mut draft = schema["example"]["body"].clone();
    draft["blocks"]
        .as_array_mut()
        .unwrap()
        .push(json!({"slide_layout":"question","content":"你怎么看？"}));
    assert_eq!(call("POST", "lessons/validate", &draft, "").0, 200);
    let mut bad = draft.clone();
    bad["blocks"][1]["content"] = json!(secret);
    let (code, v) = call("POST", "lessons", &bad, "");
    assert_eq!(code, 422);
    assert!(!v.to_string().contains(&secret));
    bad["blocks"] = json!([]);
    assert_eq!(call("POST", "lessons", &bad, "").0, 400);
    c.execute_batch("CREATE TRIGGER fail_second BEFORE INSERT ON lesson_blocks WHEN NEW.order_index=2 BEGIN SELECT raise(ABORT,'test'); END;")?;
    assert_eq!(call("POST", "lessons", &draft, "").0, 500);
    assert_eq!(crate::commands::lesson::list_lessons(&c)?.len(), 1);
    c.execute_batch("DROP TRIGGER fail_second")?;
    let h = "Idempotency-Key: first\r\n";
    let (code, res) = call("POST", "lessons", &draft, h);
    assert_eq!(code, 201, "{res}");
    let (code, retry) = call("POST", "lessons", &draft, h);
    assert_eq!(code, 200);
    assert_eq!(retry["lesson_id"], res["lesson_id"]);
    let id = res["lesson_id"].as_str().unwrap();
    let url = format!("lessons/{id}");
    let l = crate::commands::lesson::get_lesson_detail(&c, id.into())?;
    assert_eq!(l["lesson"]["source"], "agent");
    assert_eq!(l["lesson"]["revision"], 1);
    assert_eq!(l["blocks"].as_array().unwrap().len(), 2);
    assert_eq!(
        call("GET", "lessons", &V::Null, "")
            .1
            .as_array()
            .unwrap()
            .len(),
        2
    );
    let (status, public) = call("GET", &url, &V::Null, "");
    assert_eq!(status, 200);
    assert!(!public.to_string().contains("speaker_notes"));
    assert_eq!(call("PUT", &url, &draft, "").0, 409);
    draft["title"] = json!("修改标题");
    assert_eq!(
        call("PUT", &url, &draft, "If-Match: \"1\"\r\n").1["revision"],
        2
    );
    draft["expected_revision"] = json!(1);
    let (code, conflict) = call("PUT", &url, &draft, "");
    assert_eq!(code, 409);
    assert_eq!(conflict["current_revision"], 2);
    draft["expected_revision"] = json!(2);
    assert_eq!(call("PUT", &url, &draft, "").0, 200);
    crate::commands::lesson::archive_lesson_with_reflection(&c, id.into(), None, None, None)?;
    for m in ["GET", "PUT"] {
        assert_eq!(call(m, &url, &draft, "").0, 403)
    }
    assert_eq!(b.status().recent_logs.len(), 20);
    assert!(!json!(b.status().recent_logs).to_string().contains(&token));
    b.stop();
    assert!(TcpStream::connect(("127.0.0.1", p)).is_err());
    Ok(())
}

#[test]
fn book_routes_and_permissions() -> db::Result<()> {
    let dir = tempfile::tempdir()?;
    let c = db::open(&dir.path().join("agent.db"))?;
    db::seed_books::seed_book_pack(&c, db::tests::PACK)?;
    for id in ["test_p", "ch_03_p005"] {
        db::queries::save_interpretation(
            &c,
            id.into(),
            "试译".into(),
            "user".into(),
            "".into(),
            false,
        )?;
        db::queries::upsert_note(
            &c,
            serde_json::from_value(
                json!({"passage_id":id,"note_type":"insight","content":"试读心得","in_weekly_basket":true}),
            )?,
        )?;
    }
    let mut session = http::Session {
        port: 0,
        token: String::new(),
        app: None,
        conn: Mutex::new(c),
        logs: Default::default(),
        keys: Default::default(),
        scopes: AgentBridgeScopes {
            read_my_notes: true,
            read_my_interpretations: true,
            ..Default::default()
        },
    };
    let get = |s: &http::Session, path: &str| {
        let (parts, _) = hyper::Request::get(format!("/api/v1/{path}"))
            .body(())
            .unwrap()
            .into_parts();
        routes::route(s, &parts, &[])
    };
    let (status, books) = get(&session, "books")?;
    assert_eq!(status, 200);
    assert_eq!(books[1]["id"], "test");
    assert_eq!(books[1]["divisions"], json!(["上卷"]));
    let (status, chapters) = get(&session, "chapters?book_id=test")?;
    assert_eq!(status, 200);
    assert_eq!(chapters.as_array().unwrap().len(), 1);
    assert_eq!(chapters[0]["book_id"], "test");
    assert_eq!(chapters[0]["book_title"], "试读");
    for path in ["basket", "notes", "interpretations"] {
        let (status, items) = get(&session, &format!("{path}?book_id=test"))?;
        assert_eq!(status, 200);
        assert_eq!(items.as_array().unwrap().len(), 1);
        assert_eq!(items[0]["passage_id"], "test_p");
        assert_eq!(
            get(&session, &format!("{path}?book_id=test&chapter_id=ch_03"))?.1,
            json!([])
        );
    }
    session.scopes.read_canon_and_templates = false;
    assert_eq!(get(&session, "books")?.0, 403);
    assert_eq!(get(&session, "chapters?book_id=test")?.0, 403);
    Ok(())
}
