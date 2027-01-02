use crate::db::{self, normalize};
use rusqlite::Connection;
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::{
    collections::{HashMap, HashSet},
    hash::{DefaultHasher, Hash, Hasher},
    sync::{Arc, Mutex},
};

const WIDTH: usize = 12;
pub struct Guard {
    grams: HashMap<u64, usize>,
    short: aho_corasick::AhoCorasick,
    short_ids: Vec<usize>,
    sources: Vec<String>,
}
fn fingerprint(s: &[char]) -> u64 {
    let mut h = DefaultHasher::new();
    s.hash(&mut h);
    h.finish()
}
type Cache = Option<([u8; 32], Arc<Guard>)>;
static CACHE: Mutex<Cache> = Mutex::new(None);

impl Guard {
    pub fn load(c: &Connection) -> db::Result<Arc<Self>> {
        // Legacy personal extracts have no permission flags. Treat them as local-only.
        // Tiny dictionary glosses such as 鲜：很少 identify an annotation only
        // together with its headword. Always index restricted translations verbatim.
        let mut sql=String::from("SELECT source_title||' '||author,content FROM builtin_references WHERE export_allowed=0 OR ai_allowed=0
        UNION ALL SELECT source_title,
          CASE WHEN kind IN ('plain','commentary') AND ai_allowed=1
            AND length(trim(json_extract(j.value,'$.text'),'。！？；， ')) <= 2
            AND length(json_extract(j.value,'$.term')) > 0
          THEN json_extract(j.value,'$.term') || json_extract(j.value,'$.text')
          ELSE json_extract(j.value,'$.text') END FROM builtin_references r,json_each(r.annotations_json) j WHERE (export_allowed=0 OR ai_allowed=0) AND json_type(j.value,'$.text')='text'
        UNION ALL SELECT '本地摘录',content FROM reference_entries
        UNION ALL SELECT '本地摘录要点',key_points FROM reference_entries");
        if c.query_row(
            "SELECT EXISTS(SELECT 1 FROM sqlite_master WHERE name='references')",
            [],
            |r| r.get::<_, bool>(0),
        )? {
            sql.push_str(" UNION ALL SELECT '受限参考',content FROM [references] WHERE export_allowed=0 OR ai_allowed=0");
        }
        let mut stmt = c.prepare(&sql)?;
        let mut entries = stmt
            .query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))?
            .collect::<rusqlite::Result<Vec<_>>>()?;
        let canon = c.query_row(
            "SELECT group_concat(original,char(10)) FROM passages",
            [],
            |r| r.get::<_, String>(0),
        )?;
        let mut hash = Sha256::new();
        hash.update(canon.as_bytes());
        for (name, s) in &entries {
            for v in [name, s] {
                hash.update(v.len().to_le_bytes());
                hash.update(v.as_bytes())
            }
        }
        let key = hash.finalize().into();
        let mut cache = CACHE.lock().map_err(|_| "审核索引异常")?;
        if let Some((k, g)) = &*cache {
            if k == &key {
                return Ok(g.clone());
            }
        }
        // Do not mistake a quotation of the ancient original for a modern translation.
        let canon_norm: Vec<String> = canon.lines().map(normalize).collect();
        let originals: HashSet<_> = canon_norm
            .iter()
            .flat_map(|s| {
                s.chars()
                    .collect::<Vec<_>>()
                    .windows(WIDTH)
                    .map(fingerprint)
                    .collect::<Vec<_>>()
            })
            .collect();
        let mut grams = HashMap::new();
        let mut sources = vec![];
        let mut short_candidates = vec![];
        let mut short_candidate_ids = vec![];
        entries.sort_by_key(|(_, s)| s.chars().count());
        for (name, s) in entries {
            let n = normalize(&s);
            if n.is_empty() {
                continue;
            }
            let chars = n.chars().collect::<Vec<_>>();
            if chars.len() < WIDTH {
                short_candidates.push(n);
                short_candidate_ids.push(sources.len());
            } else {
                let mut indexed = false;
                for window in chars.windows(WIDTH) {
                    let k = fingerprint(window);
                    if !originals.contains(&k) {
                        grams.entry(k).or_insert(sources.len());
                        indexed = true
                    }
                }
                if !indexed {
                    // A whole restricted entry still takes precedence over a quotation.
                    grams.insert(fingerprint(&chars[..WIDTH]), sources.len());
                }
            }
            sources.push(name);
        }
        let mut short = vec![];
        let mut short_ids = vec![];
        if !short_candidates.is_empty() {
            let ac = aho_corasick::AhoCorasick::new(&short_candidates)?;
            let mut in_canon = vec![false; short_candidates.len()];
            for line in &canon_norm {
                for m in ac.find_overlapping_iter(line) {
                    in_canon[m.pattern().as_usize()] = true;
                }
            }
            for ((pat, sid), hit_canon) in short_candidates
                .into_iter()
                .zip(short_candidate_ids)
                .zip(in_canon)
            {
                if !hit_canon {
                    short.push(pat);
                    short_ids.push(sid);
                }
            }
        }
        let g = Arc::new(Self {
            grams,
            short_ids,
            short: aho_corasick::AhoCorasick::new(short)?,
            sources,
        });
        *cache = Some((key, g.clone()));
        Ok(g)
    }
    pub fn hit(&self, s: &str) -> Option<&str> {
        let n = normalize(s);
        if let Some(m) = self.short.find(&n) {
            return Some(&self.sources[self.short_ids[m.pattern().as_usize()]]);
        }
        n.chars().collect::<Vec<_>>().windows(WIDTH).find_map(|w| {
            self.grams
                .get(&fingerprint(w))
                .map(|i| self.sources[*i].as_str())
        })
    }
    pub fn inspect(&self, v: &Value) -> Option<&str> {
        match v {
            Value::String(s) => self.hit(s),
            Value::Array(a) => a.iter().find_map(|x| self.inspect(x)),
            Value::Object(o) => o.values().find_map(|x| self.inspect(x)),
            _ => None,
        }
    }
    // Keep display order: JSON map iteration is not slide order.
    pub fn joined_hit(&self, v: &Value, keys: &[&str]) -> Option<&str> {
        let combined = keys
            .iter()
            .filter_map(|k| v[*k].as_str())
            .collect::<String>();
        self.hit(&combined)
    }
    pub fn check(&self, text: &str) -> db::Result<()> {
        if self.hit(text).is_some() {
            return Err("含受限参考或学者译文，请移除后重试".into());
        }
        Ok(())
    }
}
pub fn private_note(note: &Value) -> bool {
    let marked = |s: &str| {
        let lower = s.to_lowercase();
        [
            "私密",
            "敏感",
            "不外传",
            "仅限本地",
            "confidential",
            "secret",
            "私人",
            "隐私",
            "受限",
            "保密",
            "不公开",
            "禁止导出",
            "仅自己",
            "private",
            "restricted",
            "sensitive",
            "local_only",
            "no_export",
            "no_ai",
        ]
        .iter()
        .any(|tag| lower.contains(tag))
    };
    marked(&note["note_type"].to_string())
        || marked(&note["tags"].to_string())
        || marked(&note["title"].to_string())
}
