use super::*;
use rusqlite::params;
use serde::Deserialize;
use std::{collections::HashMap, sync::LazyLock};
#[derive(Deserialize)]
struct Chapter {
    id: String,
    order_index: i32,
    division: String,
    title: String,
    passages: Vec<Passage>,
}
#[derive(Deserialize)]
struct Passage {
    order_index: i32,
    original: String,
}

// Windows TraditionalChinese character pairs, with literary usages taking precedence.
static MAP: LazyLock<HashMap<char, char>> = LazyLock::new(|| {
    let mut chars = include_str!("../../data/traditional.txt").chars();
    let mut map = HashMap::new();
    while let (Some(a), Some(b)) = (chars.next(), chars.next()) {
        map.insert(a, b);
    }
    map.extend(
        "鲲鹏抟摇鸠抢蕲踌恶庄齐于为余后发云吊里游征系"
            .chars()
            .zip("鯤鵬摶搖鳩搶蘄躊惡莊齊於為餘後發雲弔里遊徵繫".chars()),
    );
    map
});
pub(super) fn to_traditional(s: &str) -> String {
    s.chars()
        .map(|c| MAP.get(&c).copied().unwrap_or(c))
        .collect::<String>()
}
fn trad(s: &str) -> String {
    to_traditional(s)
        .replace("裏", "里")
        .replace("顏成子遊", "顏成子游")
        .replace("子遊曰", "子游曰")
        .replace("餘嘗", "余嘗")
}
pub fn normalize(s: &str) -> String {
    trad(s)
        .chars()
        .filter(|c| c.is_alphanumeric())
        .flat_map(char::to_lowercase)
        .collect()
}
fn ruby(s: &str) -> V {
    let mut items = vec![];
    for line in include_str!("../../data/ruby.tsv").lines() {
        let mut parts = line.split_whitespace();
        let term = parts.next().unwrap();
        if !s.contains(term) {
            continue;
        }
        let pinyin = parts.next().unwrap().replace('_', " ");
        let gloss = match term {
            "儵" if !s.contains("儵鱼") => continue,
            "说" if !s.contains("往说之") => continue,
            "族" if s.contains("族庖") => "众、一般的",
            "介" if !s.contains("恶乎介") => continue,
            "族" if !s.contains("至于族") => continue,
            "倚" | "履" | "吊" | "樊" | "抢" | "踌躇" | "遁"
                if !s.contains("庖丁")
                    && !s.contains("抢榆")
                    && !s.contains("至于族")
                    && !s.contains("泽雉")
                    && !s.contains("老聃死") =>
            {
                continue
            }
            _ => parts.next().unwrap(),
        };
        items.push(json!({ "term":term,"pinyin":pinyin,"gloss":gloss }));
    }
    items.sort_by_key(|v| s.find(v["term"].as_str().unwrap()));
    json!(items)
}
fn corrected(p: &[Passage]) -> Vec<(&'static str, String)> {
    vec![
 ("吾生也有涯",p[0].original.clone()),
 ("庖丁解牛·解牛合乐",p[1].original.clone()),
 ("庖丁解牛·进乎技矣",p[2].original.clone()),
 ("庖丁解牛·游刃有余",p[3].original.trim_start_matches("『……").trim_end_matches('』').to_owned()),
 ("庖丁解牛·怵然为戒","虽然，每至于族，吾见其难为，怵然为戒，视为止，行为迟。动刀甚微，謋然已解，如土委地。提刀而立，为之四顾，为之踌躇满志，善刀而藏之。".into()),
 ("文惠君叹养生",p[4].original.clone()),
 ("公文轩见右师","公文轩见右师而惊曰：『是何人也？恶乎介也？天与，其人与？』曰：『天也，非人也。天之生是使独也，人之貌有与也。以是知其天也，非人也。』".into()),
 ("泽雉不蕲畜樊",p[5].original.clone()),
 ("老聃死与薪火相传",format!("{}{}",p[6].original,p[7].original))]
}
#[derive(Deserialize)]
struct RefChapter {
    id: String,
    passages: Vec<Reading>,
}
#[derive(Deserialize)]
struct Reading {
    original: String,
    plain_translation: String,
    commentary: String,
    annotations: Vec<V>,
    scholars: Vec<Scholar>,
}
#[derive(Deserialize)]
struct Scholar {
    author: String,
    text: String,
}

// Match the supplied passages separately, including both halves of the merged ending.
static LOCAL_ONLY: LazyLock<aho_corasick::AhoCorasick> = LazyLock::new(|| {
    let chapters: Vec<RefChapter> =
        serde_json::from_str(include_str!("../../data/zhuangzi_refs_33.json"))
            .expect("内置语料格式错误");
    let texts = chapters
        .into_iter()
        .flat_map(|c| c.passages)
        .flat_map(|p| p.scholars)
        .map(|s| compact(&s.text))
        .filter(|s| !s.is_empty());
    aho_corasick::AhoCorasick::new(texts).expect("内置译文索引错误")
});
fn compact(text: &str) -> String {
    text.chars().filter(|ch| !ch.is_whitespace()).collect()
}
pub fn check_local_only(text: &str) -> Result<()> {
    if LOCAL_ONLY.is_match(&compact(text)) {
        return Err("材料含仅供本地研读的学者译文，请移除后重试".into());
    }
    Ok(())
}
fn readings() -> Result<HashMap<String, Vec<Reading>>> {
    let chapters: Vec<RefChapter> =
        serde_json::from_str(include_str!("../../data/zhuangzi_refs_33.json"))?;
    let mut map = HashMap::new();
    for ch in chapters {
        let mut ps = ch.passages;
        if ch.id == "ch_03" {
            // Follow the stable V1 anchors. Join both closing readings by author.
            let ending = ps.pop().ok_or("缺少薪火段")?;
            let last = ps.last_mut().ok_or("缺少老聃段")?;
            last.original.push_str(&ending.original);
            last.plain_translation.push_str(&ending.plain_translation);
            last.commentary
                .push_str(&format!("\n{}", ending.commentary));
            last.annotations.extend(ending.annotations);
            for part in ending.scholars {
                let scholar = last
                    .scholars
                    .iter_mut()
                    .find(|s| s.author == part.author)
                    .ok_or("末段译者不一致")?;
                scholar.text.push_str(&format!("\n{}", part.text));
            }
            ps.insert(4,Reading{
                original:"怵然为戒".into(),
                plain_translation:"即便如此，每逢筋骨交错的地方，我看出下刀不易，就警觉起来，目光停在那里，动作也慢下来。刀只轻轻一动，骨肉便豁然分开，像泥土一样散落在地。我提刀站定，环顾四周，心满意足，擦好刀收了起来。".into(),
                commentary:"前文说游刃有余，这里却用一个「虽然」转折。庖丁并没有因熟练而轻忽眼前的难处。看定、放慢、轻动，到最后收刀，写出了他如何把握进退。".into(),
                annotations:vec![json!({"term":"族","text":"筋骨交错聚结之处，与上文「族庖」的族不同。"}),json!({"term":"怵然","text":"警惕戒慎的样子。"}),json!({"term":"视为止","text":"目光为此停住，专注于难处。"}),json!({"term":"謋然","text":"骨肉分离的声音。"}),json!({"term":"委地","text":"散落在地上。"}),json!({"term":"善刀","text":"把刀擦拭整理好。"})], scholars:vec![]
            });
            ps.insert(6,Reading{
                original:"公文轩见右师".into(),
                plain_translation:"公文轩见到右师，惊讶地说：「这是什么人呀？怎么只有一只脚？是天生的，还是人为的？」回答说：「是天，不是人。天生他就让他独足，常人的形体则是双足相配。由此知道这是天的安排，不是人的作为。」".into(),
                commentary:"公文轩从形貌的差异追问缘由，答话却把目光引向人所不能自主的遭际。读到这里，可以留意自己见到他人身体有异时，那一瞬间的惊讶。".into(),
                annotations:vec![json!({"term":"右师","text":"官名，此处代指担任这一官职的人。"}),json!({"term":"恶乎","text":"怎么，为什么。恶读 wū。"}),json!({"term":"介","text":"单独，此处指独足。"}),json!({"term":"有与","text":"有所配对，指两足成双。"}),json!({"term":"天与","text":"是天意吗？与通「欤」，表疑问。"})], scholars:vec![]
            });
        }
        map.insert(ch.id, ps);
    }
    Ok(map)
}
fn seed_reading(c: &Connection, id: &str, reading: Reading) -> Result<()> {
    let mut stmt=c.prepare_cached("INSERT INTO builtin_references
    (id,passage_id,kind,source_title,author,content,annotations_json,export_allowed,ai_allowed,order_index)
    VALUES(?1,?2,?3,?4,?5,?6,?7,0,?8,?9)
    ON CONFLICT(id) DO UPDATE SET content=excluded.content, annotations_json=excluded.annotations_json,
    author=excluded.author,source_title=excluded.source_title,export_allowed=0,ai_allowed=excluded.ai_allowed
    WHERE content!=excluded.content OR annotations_json!=excluded.annotations_json OR author!=excluded.author
    OR source_title!=excluded.source_title OR export_allowed!=0 OR ai_allowed!=excluded.ai_allowed")?;
    let notes = serde_json::to_string(&reading.annotations)?;
    for (order, kind, source, text) in [
        (1, "plain", "濠上通俗白话（参考整理）", reading.plain_translation),
        (2, "commentary", "濠上逐字精注与章旨", reading.commentary),
    ] {
        if text.trim().is_empty() {
            return Err(format!("{id} 缺少 {kind}").into());
        }
        stmt.execute(params![
            format!("{id}_{kind}"),
            id,
            kind,
            source,
            "",
            text,
            notes,
            true,
            order
        ])?;
    }
    // Remove retired slots as well as stale IDs from older imports.
    c.execute(
        "DELETE FROM builtin_references WHERE passage_id=? AND kind='scholar_translation'",
        [id],
    )?;
    for (i, s) in reading.scholars.into_iter().enumerate() {
        stmt.execute(params![
            format!("{id}_scholar_{i}"),
            id,
            "scholar_translation",
            match s.author.as_str() {
                "陈鼓应" => "《庄子今注今译》",
                "方勇" => "《庄子》译注（中华书局）",
                _ => "学者译文",
            },
            s.author,
            s.text,
            "[]",
            false,
            i + 3
        ])?;
    }
    Ok(())
}
pub fn seed(c: &Connection) -> Result<()> {
    let chapters: Vec<Chapter> = serde_json::from_str(include_str!("../../data/zhuangzi_33.json"))?;
    let titles: HashMap<String, String> =
        serde_json::from_str(include_str!("../../data/section_titles_162.json"))?;
    let mut refs = readings()?;
    for ch in chapters {
        c.execute(
            "INSERT OR IGNORE INTO chapters(id,order_index,division,title) VALUES(?,?,?,?)",
            params![ch.id, ch.order_index, ch.division, ch.title],
        )?;
        let parts = if ch.id == "ch_03" {
            corrected(&ch.passages)
        } else {
            {
                let mut ps = ch.passages;
                ps.sort_by_key(|p| p.order_index);
                ps.into_iter().map(|p| ("", p.original)).collect()
            }
        };
        let readings = refs.remove(&ch.id).ok_or("缺少篇章参考")?;
        if readings.len() != parts.len() {
            return Err(format!("{} 分段不匹配", ch.id).into());
        }
        for (i, ((title, s), reading)) in parts.into_iter().zip(readings).enumerate() {
            let n = i + 1;
            let id = format!("{}_p{n:03}", ch.id);
            if !normalize(&s).contains(&normalize(&reading.original)) {
                return Err(format!("{id} 原文不匹配").into());
            }
            c.execute(
                "INSERT INTO passages VALUES(?,?,?,?,?, ?,?) ON CONFLICT(id) DO UPDATE SET ruby_json=excluded.ruby_json,
                 original=excluded.original,content_traditional=excluded.content_traditional
                 WHERE passages.ruby_json!=excluded.ruby_json OR passages.original!=excluded.original
                 OR passages.content_traditional!=excluded.content_traditional",
                params![
                    id,
                    ch.id,
                    n,
                    title,
                    s,
                    trad(&s),
                    ruby(&s).to_string()
                ],
            )?;
            let curated = titles
                .get(&id)
                .ok_or_else(|| format!("{id} 缺少小节标题"))?;
            c.execute("UPDATE passages SET section_title=? WHERE id=? AND TRIM(COALESCE(section_title,''))=''",params![curated,id])?;
            seed_reading(c, &id, reading)?;
        }
    }
    let defaults = json!({"last_chapter_id":"ch_03","last_passage_id":null,"theme":"moon_white","font_size":"standard","font_family":"serif","line_height":"standard","show_ruby":true,"traditional":false,"ai_base_url":"","ai_model":""});
    for (k, v) in defaults.as_object().unwrap() {
        c.execute(
            "INSERT OR IGNORE INTO app_settings VALUES(?,?)",
            [k, &v.to_string()],
        )?;
    }
    if c.query_row("PRAGMA user_version", [], |r| r.get::<_, i32>(0))? == 0 {
        c.execute_batch("INSERT OR IGNORE INTO reference_sources VALUES ('personal','','个人读书摘录','personal'),('classic','','古代注疏笔记','classic'); PRAGMA user_version=1;")?;
        if c.query_row(
            "SELECT NOT EXISTS(SELECT 1 FROM lessons) AND NOT EXISTS(SELECT 1 FROM notes)",
            [],
            |r| r.get::<_, bool>(0),
        )? {
            let ts = now();
            c.execute("INSERT INTO lessons(id,title,core_takeaway,lesson_date,template,created_at,updated_at) VALUES('demo','第 1 次分享 · 庖丁解牛，为什么十九年不用换刀？','看清空隙，遇到难处慢下来。',?,'fable',?2,?2)",params![today(),ts])?;
            for (i, (kind, title, body, priority, layout, theme, notes, pid)) in [
                (
                    "heading",
                    "庖丁解牛，为什么十九年不用换刀？",
                    "《庄子·养生主》",
                    "must",
                    "cover",
                    "pine_branch",
                    "先问问大家，家里用得最久的一件东西是什么？听一两位说完，再翻页。",
                    "ch_03_p004",
                ),
                (
                    "original",
                    "一起慢慢读",
                    "今臣之刀十九年矣，所解数千牛矣，而刀刃若新发于硎。",
                    "must",
                    "original",
                    "paper_plain",
                    "硎读 xíng，是磨刀石。我先读一遍，第二遍请大家一起读。",
                    "ch_03_p004",
                ),
                (
                    "interpretation",
                    "刀往哪里走？",
                    "骨节之间留着空隙。庖丁顺着空隙走，刀就很少碰上硬骨头。",
                    "must",
                    "plain",
                    "paper_plain",
                    "用两只手比出一道缝，让大家看看刀从哪里进去。",
                    "ch_03_p004",
                ),
                (
                    "quote",
                    "熟练之后",
                    "虽然，每至于族，吾见其难为，怵然为戒，视为止，行为迟。",
                    "must",
                    "quote",
                    "distant_hills",
                    "把「虽然」读重些。再读到「迟」时，真的停一停。",
                    "ch_03_p005",
                ),
                (
                    "life_case",
                    "一团打结的毛线",
                    "越急着拉，结越紧。把线团放在桌上，拈起松动的一圈，结就一点点开了。",
                    "optional",
                    "story",
                    "pine_branch",
                    "带一团毛线来。请前排的朋友找一找，哪一圈还能动？",
                    "ch_03_p005",
                ),
                (
                    "question",
                    "换作是你呢？",
                    "最近有没有一件事，让你觉得该停下来，再看一眼？",
                    "must",
                    "question",
                    "ink_fish",
                    "留十秒安静想想。不想说出来的朋友，写给自己也好。",
                    "ch_03_p005",
                ),
                (
                    "summary",
                    "带走一句话",
                    "看清空隙，遇到难处慢下来。",
                    "must",
                    "summary",
                    "distant_hills",
                    "谢谢刚才分享的朋友。请大家挑一件明天就能试的小事。",
                    "ch_03_p005",
                ),
                (
                    "question",
                    "下次一起读",
                    "野鸡十步才啄一口食，为什么不愿住进笼子？",
                    "next_time",
                    "question",
                    "ink_fish",
                    "下次开场先读泽雉这一段，再请大家聊聊安稳和自在。",
                    "ch_03_p008",
                ),
            ]
            .into_iter()
            .enumerate()
            {
                c.execute("INSERT INTO lesson_blocks(id,lesson_id,order_index,block_type,title,content,priority,show_in_handout,passage_id,layout,bg_theme,speaker_notes)
 VALUES(?,'demo',?,?,?,?,?,1,?,?,?,?)",params![uid(),i+1,kind,title,body,priority,pid,layout,theme,notes])?;
            }
            for (kind, title, body) in [
                ("insight", "遇到难处", "熟练如庖丁，也会停下来仔细看。"),
                ("life_case", "解绳结", "今天解线团，先松一松，比硬拉管用。"),
            ] {
                c.execute(
                    "INSERT INTO notes VALUES(?,'ch_03_p005',NULL,?,?,?,'[]',0,?5,?5)",
                    params![uid(), kind, title, body, ts],
                )?;
            }
        }
    }
    Ok(())
}
