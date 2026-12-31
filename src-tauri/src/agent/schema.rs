use super::{json, AgentBridgeScopes, V};
use crate::{db, services::text_guard::Guard};
use rusqlite::Connection;
use serde::Deserialize;

pub const TEMPLATES: [&str; 4] = ["fable", "quote", "life_topic", "blank"];
const BACKGROUNDS: [&str; 4] = ["paper_plain", "distant_hills", "pine_branch", "ink_fish"];
const LAYOUTS: [(&str, &str, usize, &str); 8] = [
    ("cover", "heading", 30, "title、subtitle"),
    ("original", "original", 120, "content、passage_id"),
    ("plain", "interpretation", 120, "title、content"),
    ("quote", "quote", 50, "content、subtitle"),
    ("story", "life_case", 150, "title、content"),
    ("compare", "insight", 100, "title、content 双栏"),
    ("question", "question", 60, "content"),
    ("summary", "summary", 80, "title、content"),
];
pub fn describe(scopes: AgentBridgeScopes) -> V {
    let layouts:Vec<_>=LAYOUTS.iter().map(|(id,kind,max,fields)|json!({"id":id,"block_type":kind,"recommended_fields":fields,"recommended_chars":max})).collect();
    json!({"version":env!("CARGO_PKG_VERSION"),"scopes":scopes,"templates":TEMPLATES,"slide_layout":layouts,"slide_bg":BACKGROUNDS,
 "block_type":["heading","original","interpretation","quote","life_case","insight","question","summary","reminder"],
 "stage":["must","optional","defer"],"compare":"两栏之间独占一行 ---，左右均不能为空",
 "fields":{"title":"必填","goal":"课程目标","share_date":"YYYY-MM-DD，默认今天","template":"默认 blank，不附加模板页","blocks":"非空数组，按顺序替换","speaker_notes":"仅讲师可见","audience_visible":"默认 true，reminder 强制隐藏","stage":"默认 must，defer 留待下次","passage_id":"可选，须为已有段落"},
 "routes":{"GET":["health","schema","books","chapters?book_id=","chapters/{id}","basket?book_id=&chapter_id=&kind=","notes?book_id=&chapter_id=&kind=","interpretations?book_id=&chapter_id=","lessons","lessons/{id}"],"POST":["lessons/validate","lessons"],"PUT":"lessons/{id} 需 expected_revision 或 If-Match"},
 "example":{"method":"POST","path":"/api/v1/lessons","headers":{"Idempotency-Key":"unique-request-id"},"body":{"title":"濠梁之乐","share_date":db::today(),"goal":"换个角度看鱼之乐","template":"fable","blocks":[{"slide_layout":"original","slide_bg":"paper_plain","block_type":"original","stage":"must","title":"濠梁之上","subtitle":"秋水","content":"庄子与惠子游于濠梁之上。","passage_id":"ch_17_p007","speaker_notes":"停顿片刻","audience_visible":true}]}}})
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Draft {
    pub title: String,
    #[serde(default, alias = "core_takeaway")]
    pub goal: String,
    #[serde(default = "db::today", alias = "lesson_date")]
    pub share_date: String,
    #[serde(default = "blank")]
    pub template: String,
    pub expected_revision: Option<i64>,
    pub blocks: Vec<Block>,
}
fn blank() -> String {
    "blank".into()
}
fn plain() -> String {
    "plain".into()
}
fn paper() -> String {
    "paper_plain".into()
}
fn must() -> String {
    "must".into()
}
fn yes() -> bool {
    true
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Block {
    #[serde(default = "plain", alias = "layout")]
    pub slide_layout: String,
    #[serde(default = "paper", alias = "bg_theme")]
    pub slide_bg: String,
    #[serde(default)]
    pub block_type: String,
    #[serde(default = "must", alias = "priority")]
    pub stage: String,
    #[serde(default)]
    pub title: String,
    #[serde(default)]
    pub subtitle: String,
    #[serde(default)]
    pub content: String,
    #[serde(default)]
    pub speaker_notes: String,
    #[serde(default = "yes", alias = "show_in_handout")]
    pub audience_visible: bool,
    pub passage_id: Option<String>,
}
pub fn validate(c: &Connection, g: &Guard, raw: &V, d: &mut Draft) -> db::Result<(u16, V)> {
    let mut errors = vec![];
    if d.expected_revision.is_some_and(|n| n < 1) {
        errors.push("版本号须为正整数".to_owned())
    }
    let mut warnings = vec![];
    let mut restricted = g
        .joined_hit(raw, &["title", "goal", "core_takeaway"])
        .is_some();
    if restricted {
        errors.push("课程标题或目标含受限内容".to_string())
    }
    if let Some(blocks) = raw["blocks"].as_array() {
        for (index, b) in blocks.iter().enumerate() {
            if g.inspect(b).is_some()
                || g.joined_hit(b, &["title", "subtitle", "content", "speaker_notes"])
                    .is_some()
            {
                restricted = true;
                errors.push(format!(
                    "第{}页含受限参考或学者译文，请移除后重试",
                    index + 1
                ));
            }
        }
    }
    if !restricted && g.inspect(raw).is_some() {
        restricted = true;
        errors.push("含受限内容，请移除后重试".to_string())
    }
    if d.title.trim().is_empty()
        || !TEMPLATES.contains(&d.template.as_str())
        || d.share_date.len() != 10
        || chrono::NaiveDate::parse_from_str(&d.share_date, "%Y-%m-%d").is_err()
        || d.blocks.is_empty()
    {
        errors.push("请检查标题、模板、日期，并提供至少一页内容".to_owned())
    }
    for (i, b) in d.blocks.iter_mut().enumerate() {
        let page = i + 1;
        let Some((_, kind, max, _)) = LAYOUTS.iter().find(|l| l.0 == b.slide_layout) else {
            errors.push(format!("第{page}页版式无效"));
            continue;
        };
        if b.block_type.is_empty() {
            b.block_type = kind.to_string()
        }
        if b.block_type == "reminder" {
            b.audience_visible = false
        }
        if b.stage == "next_time" {
            b.stage = "defer".into()
        }
        if !BACKGROUNDS.contains(&b.slide_bg.as_str())
            || !matches!(b.stage.as_str(), "must" | "optional" | "defer")
            || !(b.block_type == "reminder" || LAYOUTS.iter().any(|l| l.1 == b.block_type))
            || (b.title.trim().is_empty() && b.content.trim().is_empty())
        {
            errors.push(format!("第{page}页背景、阶段、类型或内容无效"))
        }
        if let Some(id) = &b.passage_id {
            if !c.query_row(
                "SELECT EXISTS(SELECT 1 FROM passages WHERE id=?)",
                [id],
                |r| r.get::<_, bool>(0),
            )? {
                errors.push(format!("第{page}页段落不存在"))
            }
        }
        if b.slide_layout == "compare" {
            let parts = b.content.replace("\r\n", "\n");
            let cols = parts.split("\n---\n").collect::<Vec<_>>();
            if cols.len() != 2 || cols.iter().any(|s| s.trim().is_empty()) {
                errors.push(format!("第{page}页请用单独一行 --- 分隔两栏"))
            }
        }
        if b.content
            .chars()
            .chain(b.title.chars())
            .chain(b.subtitle.chars())
            .count()
            > *max
        {
            warnings.push(format!("第{page}页建议不超过{max}字"))
        }
    }
    Ok((
        if restricted {
            422
        } else if errors.is_empty() {
            200
        } else {
            400
        },
        json!({"ok":errors.is_empty(),"errors":errors,"warnings":warnings}),
    ))
}
