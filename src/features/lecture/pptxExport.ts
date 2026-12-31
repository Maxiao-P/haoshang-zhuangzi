import type { Lesson, LinkedBlock, PublicBlock } from '../../types/contracts';
import { filterPublicBlocks } from '../../lib/handoutExport';
import { callCommand, isTauriRuntime } from '../../lib/tauriApi';
import { slideBgArt } from '../../assets/art/manifest';
import { halves, imprint, slideFooter, slideType } from './SlideRenderer';

// Same units as the 16:9 preview: 100 cqw = 960 pt in LAYOUT_WIDE.
const pt = 9.6;
const inch = pt / 72;
const top = 56.25 * 0.14;
const available = 56.25 * 0.73;

function compose(b: Pick<PublicBlock, 'title' | 'subtitle' | 'content' | 'layout'>) {
  const width = b.layout === 'cover' || b.layout === 'story' ? 66 : 84;
  const style = slideType(b.layout);
  const fields = (['title', 'subtitle', 'content'] as const).flatMap((key) => {
    if (!b[key]) return [];
    const split = key === 'content' && b.layout === 'compare';
    const columns = (split ? halves(b[key]) : [b[key]]).map((text, index) => ({
      text,
      x: index ? 56.12 : 8,
      w: split ? (index ? 35.88 : 40) : width,
      lines: text.split(/\r?\n/).map((line) => Array.from(line).length),
    }));
    return [{
      key, columns, ...style[key],
      rule: key === 'title' && (b.layout === 'cover' || b.layout === 'summary'),
    }];
  });
  // PowerPoint may only recalculate shrink-to-fit after editing. Size the
  // entire stack up front, accounting for hard breaks and the taller column.
  function measure(scale: number) {
    const gap = 1.4 * scale;
    let height = 0;
    const rows = fields.map((field, index) => {
      const size = field.size * scale;
      const lines = Math.max(...field.columns.map((col) => {
        const perLine = Math.max(1, Math.floor(col.w / size));
        return col.lines.reduce((n, count) => n + Math.max(1, Math.ceil(count / perLine)), 0);
      }));
      const h = size * field.leading * lines;
      if (index) height += gap;
      const y = height;
      height += h + (field.rule ? 2.82 : 0);
      return { ...field, size, y, h };
    });
    return { rows, height };
  }
  let low = 0, high = 1;
  if (measure(1).height <= available) low = 1;
  for (let i = 0; i < 14 && low < 1; i++) {
    const mid = (low + high) / 2;
    if (measure(mid).height <= available) low = mid;
    else high = mid;
  }
  const { rows, height } = measure(low);
  if (rows.some((r) => r.size * pt < 1))
    throw Error('这一页的文字太多了，请分成几页再导出。');
  return { rows, start: top + (available - height) / 2, centered: style.centered };
}

export function asData(file: Blob) {
  return new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onerror = () => reject(r.error);
    r.onload = () => resolve(String(r.result));
    r.readAsDataURL(file);
  });
}
export async function exportLessonToPptx(
  lesson: Lesson,
  blocks: (LinkedBlock | (PublicBlock & { speaker_notes?: string }))[],
  options: { includeSpeakerNotes?: boolean; compact20Min?: boolean; download?: boolean } = {},
) {
  const pages = filterPublicBlocks(blocks, options.compact20Min);
  if (!pages.length) throw Error('还没有可以公开的幻灯片，请先选一页给学员看。');
  const { default: Pptx } = await import('pptxgenjs');
  const doc = new Pptx();
  doc.layout = 'LAYOUT_WIDE';
  doc.title = lesson.title;
  doc.author = '濠上';
  const images = new Map<string, string>();
  for (const b of pages) {
    const url = slideBgArt(b.bg_theme);
    if (!images.has(url)) {
      const result = await fetch(url);
      if (!result.ok) throw Error('没能读取课件背景，请重新打开课件再试。');
      images.set(url, await asData(await result.blob()));
    }
    const s = doc.addSlide();
    s.background = { data: images.get(url)! };
    const { rows, start, centered } = compose(b);
    const font = {
      fontFace: 'Noto Serif SC', lang: 'zh-CN', margin: 0, fit: 'shrink' as const,
      paraSpaceBefore: 0, paraSpaceAfter: 0,
    };
    s.addText('濠', {
      ...font, x: 8 * inch, y: 3.4 * inch, w: 2.25 * inch, h: 2.45 * inch,
      fontSize: 1.65 * pt, color: 'FFFFFF', fill: { color: 'A64536' }, align: 'center',
    });
    s.addText(imprint, {
      ...font, x: 10.8 * inch, y: 3.4 * inch, w: 12 * inch, h: 2.45 * inch,
      fontSize: 1.65 * pt, charSpacing: 0.55 * pt, color: '315F53',
    });
    s.addShape(doc.ShapeType.line, {
      x: 8 * inch, y: 52.43 * inch, w: 65 * inch, h: 0,
      line: { color: 'BFB398', width: 0.08 * pt },
    });
    s.addText(slideFooter(b.layout), {
      ...font, x: 75 * inch, y: 51.42 * inch, w: 17 * inch, h: 2.02 * inch,
      fontSize: 1.28 * pt, charSpacing: 0.15 * pt, color: '796553', align: 'right',
    });
    for (const row of rows) {
      const y = start + row.y;
      for (const col of row.columns) {
        if (!col.text) continue;
        s.addText(col.text, {
          ...font, x: col.x * inch, y: y * inch, w: col.w * inch, h: row.h * inch,
          fontSize: row.size * pt, bold: row.key === 'title', color: row.color,
          align: centered ? 'center' : 'left',
          valign: row.columns.length === 2 ? 'top' : 'middle',
          lineSpacing: row.size * pt * row.leading,
          wrap: true,
        });
      }
      if (row.columns.length === 2)
        s.addShape(doc.ShapeType.line, {
          x: 52 * inch, y: y * inch, w: 0, h: row.h * inch,
          line: { color: 'B19E87', width: 0.12 * pt },
        });
      if (row.rule)
        s.addShape(doc.ShapeType.line, {
          x: (centered ? 47 : 8) * inch, y: (y + row.h + 2.71) * inch, w: 6 * inch, h: 0,
          line: { color: '96623E', width: 0.22 * pt },
        });
    }
    if (options.includeSpeakerNotes && b.speaker_notes) s.addNotes(b.speaker_notes);
  }
  const filename =
    (lesson.title.replace(/[\\/:*?"<>|]/g, '_').slice(0, 70) || '濠上') +
    (options.includeSpeakerNotes ? '（自用含备注）' : '（公开）') +
    '.pptx';
  const bytesBase64 = (await doc.write({ outputType: 'base64', compression: true })) as string;
  if (isTauriRuntime())
    return callCommand('save_exported_file', {
      lessonId: lesson.id,
      compact20min: options.compact20Min ?? false,
      subdir: '濠上课件',
      filename,
      bytesBase64,
    });
  if (options.download !== false) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(
      new Blob([Uint8Array.from(atob(bytesBase64), (c) => c.charCodeAt(0))], {
        type: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
      }),
    );
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 30000);
  }
  return bytesBase64;
}
