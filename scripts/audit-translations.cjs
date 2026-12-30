// Run from repository root. The report contains offsets only, never the private excerpts.
// Candidate spans are hints for review. They must not be auto-published.
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const file = 'src-tauri/data/zhuangzi_refs_33.json';
const base = '937cde61962542c8a2e61c41894c378330c9d286';
// CP936 U+E859 -> FE95 -> GB18030 U+4CA1 (史䲡).
const before = JSON.parse(
  execFileSync('git', ['show', base + ':' + file], {
    encoding: 'utf8',
    maxBuffer: 4_000_000,
  }).replaceAll('\uE859', '䲡'),
);
const after = JSON.parse(fs.readFileSync(file, 'utf8'));

function tokens(s) {
  const chars = s.replace(/[^\p{Script=Han}]/gu, '');
  return [...chars, ...(chars.match(/.(?=.)/gu) || []).map((a, i) => a + chars[i + 1])];
}
function align(p, t) {
  const a = [p.original, p.plain_translation];
  const bounds = [0, ...Array.from(t.matchAll(/[。？！；][”’]*/g), (m) => m.index + m[0].length)];
  if (bounds.at(-1) !== t.length) bounds.push(t.length);
  function score(x, y) {
    const bag = new Set(tokens(y));
    return (
      tokens(x).reduce((n, w) => n + (bag.has(w) ? w.length ** 2 : 0), 0) / (tokens(x).length + 1)
    );
  }
  let best = -1,
    range;
  const len = p.original.length;
  for (let i = 0; i < bounds.length - 1; i++) {
    for (let j = i + 1; j < bounds.length; j++) {
      const x = t.slice(bounds[i], bounds[j]);
      if (x.length > 3.3 * len && j > i + 1) break;
      if (x.length < 0.65 * len && bounds.length > 2) continue;
      let s =
        a.reduce(
          (n, y) =>
            n +
            score(y, x) +
            score(x, y) +
            score(y.slice(0, 13), x.slice(0, 22)) +
            score(y.slice(-13), x.slice(-22)),
          0,
        ) -
        0.25 * Math.abs(x.length / len - 1.55);
      if (s > best) {
        best = s;
        range = [bounds[i], bounds[j]];
      }
    }
  }
  return range || [0, t.length];
}

// Each retained Han character must be traceable to this chapter and translator.
// Prefer the original slot on ties. Ranges are UTF-16, zero-based, end exclusive.
function trace(chapter, passage, author, text) {
  const sources = [passage, ...chapter.passages.filter((p) => p !== passage)].map((p) => [
    p.order_index,
    p.scholars.find((s) => s.author === author).text,
  ]);
  const ranges = [];
  while (text) {
    let best = '',
      last;
    for (const [index, source] of sources) {
      let lo = 0,
        hi = text.length + 1;
      while (lo + 1 < hi) {
        const mid = (lo + hi) >> 1;
        if (source.includes(text.slice(0, mid))) lo = mid;
        else hi = mid;
      }
      if (lo <= best.length) continue;
      best = text.slice(0, lo);
      const start = source.indexOf(best);
      last = [index, start, start + lo];
    }

    if ((!best || best.length < 4) && /\p{L}/u.test(text[0])) throw Error('无法追溯原字');
    if (best && /\p{L}/u.test(best)) ranges.push(last.join('-'));
    text = text.slice(best.length || 1);
  }
  return ranges.join(' ');
}
const report = [
  '篇,原始节序,作者,原字数,候选起点,候选终点,清洗后字数,处理,取材范围(节序-起点-终点)',
];
for (const [i, c] of before.entries()) {
  for (const [j, p] of c.passages.entries()) {
    const clean = after[i].passages[j];
    for (const { author, text } of p.scholars) {
      const x = clean.scholars.find((s) => s.author === author)?.text ?? '';
      const letters = (v) => v.replace(/[“”；。]/g, '');
      const action = !x
        ? '剔除'
        : x === text
          ? '原样'
          : letters(x) === letters(text)
            ? '标点'
            : '截取或接续';
      report.push(
        [
          c.title,
          j + 1,
          author,
          text.length,
          ...align(p, text),
          x.length,
          action,
          trace(c, p, author, x),
        ].join(','),
      );
    }
  }
}
fs.writeFileSync('translation-audit.csv', '\uFEFF' + report.join('\n') + '\n');
