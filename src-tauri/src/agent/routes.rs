use super::{db, http::Session, json, schema, V};
use crate::services::text_guard::{private_note, Guard};
use hyper::http::request::Parts;
use rusqlite::{params, Connection, TransactionBehavior};
use tauri::Emitter;
type Reply = db::Result<(u16, V)>;
fn deny() -> Reply {
    Ok((403, json!({"error":"未授权或课程已归档"})))
}
fn missing() -> Reply {
    Ok((404, json!({"error":"资源不存在"})))
}
const LESSONS:&str="SELECT id,title,lesson_date share_date,core_takeaway goal,template,status,revision,source,updated_at,(SELECT count(*) FROM lesson_blocks WHERE lesson_id=l.id) block_count FROM lessons l";
const CHAPTERS:&str="SELECT c.id,c.title,c.book_id,b.title book_title,c.division AS [group],c.order_index,(SELECT count(*) FROM passages WHERE chapter_id=c.id) passage_count FROM chapters c JOIN books b ON b.id=c.book_id WHERE b.enabled=1";

pub(super) fn route(s: &Session, p: &Parts, data: &[u8]) -> Reply {
    let Some(path) = p.uri.path().strip_prefix("/api/v1/") else {
        return missing();
    };
    let parts = path.split('/').collect::<Vec<_>>();
    let scopes = s.scopes;
    let mut conn = s.conn.lock().map_err(|_| "数据库锁异常")?;
    if p.method == "POST" && path == "lessons" {
        if !scopes.write_new_drafts {
            return deny();
        }
        return write(&mut conn, s, p, data, None, false);
    }
    if let ("PUT", ["lessons", id]) = (p.method.as_str(), parts.as_slice()) {
        if !scopes.update_existing_drafts {
            return deny();
        }
        return write(&mut conn, s, p, data, Some(id), false);
    }
    if p.method == "POST" && path == "lessons/validate" {
        return write(&mut conn, s, p, data, None, true);
    }
    if p.method != "GET" {
        return missing();
    }
    let c = conn.transaction()?;
    let query = url::form_urlencoded::parse(p.uri.query().unwrap_or("").as_bytes())
        .collect::<std::collections::HashMap<_, _>>();
    let book = query.get("book_id").map(|s| s.as_ref());
    let chapter = query.get("chapter_id").map(|s| s.as_ref());
    let kind = query.get("kind").map(|s| s.as_ref());
    let guard = Guard::load(&c)?;
    let mut value = match parts.as_slice() {
        ["schema" | "books" | "chapters", ..] if !scopes.read_canon_and_templates => return deny(),
        ["schema"] => schema::describe(scopes),
        ["books"] => json!(db::rows(&c,"SELECT id,title,subtitle,category,dynasty,author,description,cover_key,divisions_json divisions,order_index,is_builtin,enabled,
            (SELECT count(*) FROM chapters WHERE book_id=b.id) chapter_count,
            (SELECT count(*) FROM passages p JOIN chapters c ON c.id=p.chapter_id WHERE c.book_id=b.id) passage_count
            FROM books b WHERE enabled=1 ORDER BY order_index,id",[])?),
        ["chapters"] => json!(db::rows(
            &c,
            &format!("{CHAPTERS} AND (?1 IS NULL OR c.book_id=?1) ORDER BY b.order_index,c.order_index"),
            [book]
        )?),
        ["chapters", id] => {
            let Some(mut ch) = db::rows(&c, &format!("{CHAPTERS} AND c.id=?"), [id])?.pop() else {
                return missing();
            };
            let mut ps=db::rows(&c,"SELECT id,order_index,section_title,original,ruby_json reading_aids FROM passages WHERE chapter_id=? ORDER BY order_index",[id])?;
            for b in &mut ps {
                if let Some(aids) = b["reading_aids"].as_array_mut() {
                    aids.retain(|aid| guard.inspect(aid).is_none());
                }
                if guard.inspect(&b["section_title"]).is_some() {
                    b["section_title"] = json!("")
                }
            }
            ch["passages"] = json!(ps);
            ch
        }
        ["basket"] | ["notes"] => {
            let basket = path == "basket";
            if (basket && !scopes.read_basket) || (!basket && !scopes.read_my_notes) {
                return deny();
            }
            let mut notes=db::rows(&c,"SELECT n.id,passage_id,n.title,n.content,n.note_type,n.note_type kind,n.tags_json tags FROM notes n LEFT JOIN passages p ON p.id=n.passage_id LEFT JOIN chapters c ON c.id=p.chapter_id
 WHERE (?1=0 OR in_weekly_basket=1) AND (?2 IS NULL OR chapter_id=?2) AND (?3 IS NULL OR note_type=?3)
 AND (?4 IS NULL OR c.book_id=?4) AND note_type IN ('quote','insight','question','fable','life_case') ORDER BY updated_at DESC",params![basket,chapter,kind,book])?;
            notes.retain(|n| !private_note(n));
            json!(notes)
        }
        ["interpretations"] => {
            if !scopes.read_my_interpretations {
                return deny();
            }
            json!(db::rows(&c,"SELECT passage_id,i.content,i.is_finalized,i.updated_at FROM interpretations i JOIN passages p ON p.id=i.passage_id JOIN chapters c ON c.id=p.chapter_id WHERE (?1 IS NULL OR chapter_id=?1) AND (?2 IS NULL OR c.book_id=?2) ORDER BY updated_at DESC",params![chapter,book])?)
        }
        ["lessons"] => json!(db::rows(
            &c,
            &format!("{LESSONS} WHERE status!='completed' ORDER BY updated_at DESC"),
            []
        )?),
        ["lessons", id] => {
            let Some(mut l) = db::rows(&c, &format!("{LESSONS} WHERE id=?"), [id])?.pop() else {
                return missing();
            };
            if l["status"] == "completed" {
                return deny();
            }
            if crate::services::publication_policy::audit_public_lesson(&c, id, false).is_err() {
                return Ok((422, json!({"error":"草稿含敏感或受限内容，无法返回"})));
            }
            // Never join linked notes, interpretations, reflections or presenter-only fields.
            l["blocks"]=json!(db::rows(&c,"SELECT block_type,title,subtitle,content,layout slide_layout,bg_theme slide_bg,priority stage,show_in_handout audience_visible,passage_id FROM lesson_blocks WHERE lesson_id=? AND show_in_handout=1 AND lower(trim(block_type))!='reminder' AND priority IN ('must','optional') ORDER BY order_index,rowid",[id])?);
            l
        }
        _ => return missing(),
    };
    if let Some(items) = value.as_array_mut() {
        items.retain(|v| {
            guard.inspect(v).is_none()
                && guard.joined_hit(v, &["title", "content", "goal"]).is_none()
        })
    }
    if guard.inspect(&value).is_some() {
        return Ok((422, json!({"error":"含受限内容，无法返回"})));
    }
    Ok((200, value))
}

fn write(
    c: &mut Connection,
    s: &Session,
    p: &Parts,
    data: &[u8],
    edit: Option<&str>,
    validate_only: bool,
) -> Reply {
    let key = p
        .headers
        .get("idempotency-key")
        .and_then(|h| h.to_str().ok())
        .filter(|k| !k.trim().is_empty() && edit.is_none() && !validate_only);
    let mut keys = s.keys.lock().map_err(|_| "会话锁异常")?;
    if let Some(id) = key.and_then(|k| keys.get(k)) {
        return Ok((200, json!({"lesson_id":id})));
    }
    let tx = c.transaction_with_behavior(if validate_only {
        TransactionBehavior::Deferred
    } else {
        TransactionBehavior::Immediate
    })?;
    let old = if let Some(id) = edit {
        let Some(row) =
            db::rows(&tx, "SELECT revision,status FROM lessons WHERE id=?", [id])?.pop()
        else {
            return missing();
        };
        if row["status"] == "completed" {
            return deny();
        }
        row["revision"].as_i64().ok_or("版本异常")?
    } else {
        0
    };
    let Ok(raw) = serde_json::from_slice::<V>(data) else {
        return Ok((400, json!({"errors":["无效 JSON"],"warnings":[]})));
    };
    if edit.is_some() {
        let header = p.headers.get("if-match");
        let rev = header
            .and_then(|h| h.to_str().ok())
            .and_then(|h| h.trim_matches('"').parse::<i64>().ok());
        let body = raw.get("expected_revision");
        if (body.is_none() && header.is_none())
            || (body.is_some() && raw["expected_revision"].as_i64() != Some(old))
            || (header.is_some() && rev != Some(old))
        {
            return Ok((
                409,
                json!({"error":"草稿已变更，请重新读取","current_revision":old}),
            ));
        }
    }
    let Ok(mut draft) = serde_json::from_value::<schema::Draft>(raw.clone()) else {
        return Ok((
            400,
            json!({"ok":false,"errors":["字段缺失、未知或类型不符，请检查 schema"],"warnings":[]}),
        ));
    };
    let guard = Guard::load(&tx)?;
    let (code, report) = schema::validate(&tx, &guard, &raw, &mut draft)?;
    if validate_only || code != 200 {
        return Ok((code, report));
    }
    let now = db::now();
    let id = if let Some(id) = edit {
        db::changed(tx.execute("UPDATE lessons SET title=?,lesson_date=?,core_takeaway=?,template=?,revision=revision+1,updated_at=? WHERE id=? AND revision=? AND status!='completed'",params![draft.title,draft.share_date,draft.goal,draft.template,now,id,old])?)?;
        tx.execute("DELETE FROM lesson_blocks WHERE lesson_id=?", [id])?;
        id.to_owned()
    } else {
        let id = db::uid();
        tx.execute("INSERT INTO lessons(id,title,lesson_date,core_takeaway,template,source,status,revision,created_at,updated_at) VALUES(?1,?2,?3,?4,?5,'agent','draft',1,?6,?6)",params![id,draft.title,draft.share_date,draft.goal,draft.template,now])?;
        id
    };
    for (i, b) in draft.blocks.iter().enumerate() {
        let priority = if b.stage == "defer" {
            "next_time"
        } else {
            &b.stage
        };
        tx.execute("INSERT INTO lesson_blocks(id,lesson_id,order_index,block_type,title,content,priority,show_in_handout,passage_id,layout,subtitle,bg_theme,speaker_notes) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)",
 params![db::uid(),id,i+1,b.block_type,b.title,b.content,priority,b.audience_visible,b.passage_id,b.slide_layout,b.subtitle,b.slide_bg,b.speaker_notes])?;
    }
    tx.commit()?;
    if let Some(k) = key {
        keys.insert(k.to_owned(), id.clone());
    }
    if let Some(app) = &s.app {
        let _=app.emit_to("main","lesson:changed",json!({"action":if edit.is_some(){"updated"}else{"created"},"lessonId":id,"source":"agent","title":draft.title}));
    }
    Ok((
        if edit.is_some() { 200 } else { 201 },
        json!({"lesson_id":id,"revision":old+1,"warnings":report["warnings"]}),
    ))
}
