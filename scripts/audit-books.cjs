const fs = require('node:fs');
const path = require('node:path');

const booksDir = path.join(__dirname, '..', 'src-tauri', 'data', 'books');
const files = [
  'daodejing.json', 'daxue.json', 'zhongyong.json', 'lunyu.json',
  'mengzi.json', 'shijing.json', 'shangshu.json',
  'liji.json', 'zhouyi.json', 'chunqiu.json',
];

const seenBookIds = new Set(['zhuangzi']);
const seenChapterIds = new Set();
const seenPassageIds = new Set();
const errors = [];
const warnings = [];
let totalChapters = 0;
let totalPassages = 0;
let totalAncient = 0;
let totalAnnotations = 0;
let totalRuby = 0;

for (const file of files) {
  const fullPath = path.join(booksDir, file);
  if (!fs.existsSync(fullPath)) {
    errors.push(`Missing book pack: ${file}`);
    continue;
  }
  const sizeKb = (fs.statSync(fullPath).size / 1024).toFixed(1);
  const pack = JSON.parse(fs.readFileSync(fullPath, 'utf8'));
  const { book, chapters } = pack;
  if (!book || !book.id || !book.title) {
    errors.push(`${file}: invalid book metadata`);
    continue;
  }
  if (seenBookIds.has(book.id)) {
    errors.push(`${file}: duplicate book id ${book.id}`);
  }
  seenBookIds.add(book.id);

  let bookPassages = 0;
  let bookChars = 0;
  chapters.forEach((ch, ci) => {
    totalChapters++;
    if (ch.order_index !== ci + 1) {
      errors.push(`${file}: chapter ${ch.id} order_index ${ch.order_index} != ${ci + 1}`);
    }
    if (seenChapterIds.has(ch.id) || /^ch_\d+$/.test(ch.id)) {
      errors.push(`${file}: conflicting chapter id ${ch.id}`);
    }
    seenChapterIds.add(ch.id);
    if (!book.divisions.includes(ch.division)) {
      errors.push(`${file}: chapter ${ch.id} division "${ch.division}" not in book.divisions`);
    }
    ch.passages.forEach((p, pi) => {
      totalPassages++;
      bookPassages++;
      if (p.order_index !== pi + 1) {
        errors.push(`${file}: passage ${p.id} order_index ${p.order_index} != ${pi + 1}`);
      }
      if (seenPassageIds.has(p.id) || /^p_\d+_\d+$/.test(p.id)) {
        errors.push(`${file}: conflicting passage id ${p.id}`);
      }
      seenPassageIds.add(p.id);

      if (!p.original || p.original.trim().length < 4) {
        errors.push(`${file}: ${p.id} original too short`);
      }
      if (p.original.includes('……') || p.original.includes('...')) {
        errors.push(`${file}: ${p.id} contains ellipsis truncation`);
      }
      if (!p.plain_translation || p.plain_translation.trim().length < 6) {
        errors.push(`${file}: ${p.id} plain_translation too short`);
      }
      if (!p.commentary || p.commentary.trim().length < 10) {
        errors.push(`${file}: ${p.id} commentary too short`);
      }
      if (p.ancient_note && p.ancient_note.content && p.ancient_note.content.trim()) {
        totalAncient++;
      } else {
        warnings.push(`${file}: ${p.id} missing ancient_note`);
      }
      if (!Array.isArray(p.annotations) || p.annotations.length === 0) {
        warnings.push(`${file}: ${p.id} has no annotations`);
      } else {
        totalAnnotations += p.annotations.length;
      }
      if (Array.isArray(p.ruby)) {
        totalRuby += p.ruby.length;
        for (const r of p.ruby) {
          if (!p.original.includes(r.term)) {
            errors.push(`${file}: ${p.id} ruby term "${r.term}" not found in original`);
          }
        }
      }
      bookChars += p.original.length;
    });
  });

  console.log(
    `[OK] ${book.title} (${file}, ${sizeKb} KB): ${chapters.length} chapters, ${bookPassages} passages, ${bookChars} chars`,
  );
}

console.log(
  `\nSUMMARY: ${files.length} new books, ${totalChapters} chapters, ${totalPassages} passages, ${totalAncient} ancient_notes, ${totalAnnotations} annotations, ${totalRuby} ruby items`,
);
console.log(`Errors: ${errors.length}, Warnings: ${warnings.length}`);
if (warnings.length) {
  console.log('Warnings (first 10):', warnings.slice(0, 10));
}
if (errors.length) {
  console.error('Errors (first 20):', errors.slice(0, 20));
  process.exit(1);
}
