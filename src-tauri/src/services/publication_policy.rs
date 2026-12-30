use super::text_guard::{private_note, Guard};
use crate::{
    commands::lesson::{self, PublicBlock},
    db,
};
use rusqlite::Connection;
use serde::Serialize;
use serde_json::{json, Value as V};

#[derive(Serialize)]
pub struct AuditedPublicLesson {
    pub title: String,
    pub share_date: String,
    pub goal: String,
    pub blocks: Vec<PublicBlock>,
    pub hidden_count: usize,
    pub blocked_matches: Vec<V>,
}
pub fn visible(b: &V, compact: bool) -> bool {
    b["show_in_handout"] == true
        && b["audience_visible"] != false
        && b["stage"] != "defer"
        && !b["block_type"]
            .as_str()
            .unwrap_or_default()
            .trim()
            .eq_ignore_ascii_case("reminder")
        && matches!(b["priority"].as_str(), Some("must" | "optional"))
        && (!compact || b["priority"] == "must")
}
fn prepare(c: &Connection, id: &str, compact: bool) -> db::Result<AuditedPublicLesson> {
    let d = lesson::get_lesson_detail(c, id.to_owned())?;
    audit_detail(c, &d, compact)
}
fn audit_detail(c: &Connection, d: &V, compact: bool) -> db::Result<AuditedPublicLesson> {
    let guard = Guard::load(c)?;
    let l = &d["lesson"];
    let mut result = AuditedPublicLesson {
        title: String::new(),
        share_date: String::new(),
        goal: String::new(),
        blocks: vec![],
        hidden_count: 0,
        blocked_matches: vec![],
    };
    let mut inspect = |index: usize, title: &V, public: &V, private: bool| {
        let source = if private {
            Some("私密或受限手记")
        } else {
            guard.inspect(public).or_else(|| {
                guard.joined_hit(
                    public,
                    &["title", "subtitle", "content", "public_hint", "goal"],
                )
            })
        };
        if let Some(source) = source {
            let label =
                if private || guard.inspect(title).is_some() || guard.inspect(public).is_none() {
                    json!("已遮蔽")
                } else {
                    title.clone()
                };
            let field = if private {
                "关联手记"
            } else {
                public
                    .as_object()
                    .and_then(|fields| {
                        fields
                            .iter()
                            .find(|(_, v)| guard.inspect(v).is_some())
                            .map(|(k, _)| k.as_str())
                    })
                    .unwrap_or("公开内容")
            };
            result.blocked_matches.push(json!({"block_index":index,"title":label,"source":source,"fragment":format!("{field}〔敏感片段已遮蔽〕")}));
        }
    };
    inspect(
        0,
        &l["title"],
        &json!({"title":l["title"],"lesson_date":l["lesson_date"],"goal":l["core_takeaway"]}),
        false,
    );
    for (i, b) in d["blocks"]
        .as_array()
        .ok_or("缺少内容块")?
        .iter()
        .enumerate()
    {
        if !visible(b, compact) {
            result.hidden_count += 1;
            continue;
        }
        let mut b = b.clone();
        if b["ruby_items"].is_null() {
            b["ruby_items"] = json!([])
        }
        let block: PublicBlock = serde_json::from_value(b.clone())?;
        let private = if let Some(note) = b["note_id"].as_str() {
            db::rows(
                c,
                "SELECT note_type,title,tags_json tags FROM notes WHERE id=?",
                [note],
            )?
            .first()
            .is_none_or(private_note)
        } else {
            false
        };
        let mut fields = json!(block);
        fields["public_hint"] = b["public_hint"].clone();
        inspect(i + 1, &b["title"], &fields, private);
        result.blocks.push(block);
    }
    if result.blocked_matches.is_empty() {
        result.title = l["title"].as_str().unwrap_or_default().into();
        result.share_date = l["lesson_date"].as_str().unwrap_or_default().into();
        result.goal = l["core_takeaway"].as_str().unwrap_or_default().into();
    } else {
        result.blocks.clear()
    }
    Ok(result)
}
pub fn audit_public_lesson(
    c: &Connection,
    id: &str,
    compact_20min: bool,
) -> Result<AuditedPublicLesson, String> {
    let report = prepare(c, id, compact_20min).map_err(|e| e.to_string())?;
    if report.blocked_matches.is_empty() {
        Ok(report)
    } else {
        Err(format!("公开审核未通过：{}", json!(report.blocked_matches)))
    }
}
pub fn get_audited_handout(c: &Connection, id: &str) -> Result<AuditedPublicLesson, String> {
    prepare(c, id, false).map_err(|e| e.to_string())
}

// Older editors print directly from LessonDetail. Preserve local text for editing,
// but never mark an unsafe slide as printable in the IPC response.
pub(crate) fn editor_detail(c: &Connection, mut detail: V) -> db::Result<V> {
    let report = audit_detail(c, &detail, false)?;
    for b in detail["blocks"].as_array_mut().ok_or("缺少课件页")? {
        if !visible(b, false) && b["priority"] != "next_time" {
            b["show_in_handout"] = json!(false)
        }
    }
    for hit in report.blocked_matches {
        let i = hit["block_index"].as_u64().ok_or("审核位置异常")? as usize;
        if i == 0 {
            return Err("课程标题或目标含受限内容，请先修改后再打开".into());
        }
        detail["blocks"][i - 1]["show_in_handout"] = json!(false);
    }
    Ok(detail)
}
pub(crate) fn check_public_edit(c: &Connection, detail: V, block_id: &str) -> db::Result<()> {
    let report = audit_detail(c, &detail, false)?;
    for hit in report.blocked_matches {
        let i = hit["block_index"].as_u64().ok_or("审核位置异常")? as usize;
        if i > 0 && detail["blocks"][i - 1]["id"] == block_id {
            return Err(format!("公开内容含受限材料，请移除或改为仅讲师可见：{hit}").into());
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn split_text_is_hidden_in_legacy_editor_without_changing_storage() -> db::Result<()> {
        let dir = tempfile::tempdir()?;
        let c = db::open(&dir.path().join("test.db"))?;
        c.execute_batch("INSERT INTO reference_entries VALUES ('e','ch_01_p001','personal','甲乙丙丁戊己庚辛壬癸子丑寅卯','','');
            UPDATE lesson_blocks SET title='甲乙丙丁戊',subtitle='己庚辛壬癸',content='子丑寅卯' WHERE order_index=1;")?;
        let d = lesson::get_lesson_detail(&c, "demo".into())?;
        assert!(check_public_edit(&c, d.clone(), d["blocks"][0]["id"].as_str().unwrap()).is_err());
        assert_eq!(editor_detail(&c, d)?["blocks"][0]["show_in_handout"], false);
        assert_eq!(
            lesson::get_lesson_detail(&c, "demo".into())?["blocks"][0]["show_in_handout"],
            true
        );
        Ok(())
    }
}
