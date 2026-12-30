import type { Lesson, LinkedBlock, PublicBlock } from '../../types/contracts';
import { filterPublicBlocks } from '../../lib/handoutExport';
import { callCommand, isTauriRuntime } from '../../lib/tauriApi';
import { slideBgArt } from '../../assets/art/manifest';
import { halves } from './SlideRenderer';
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
  if (!pages.length) throw Error('还没有可以公开的幻灯片');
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
      if (!result.ok) throw Error('卷画读取失败');
      images.set(url, await asData(await result.blob()));
    }
    const s = doc.addSlide();
    s.background = { data: images.get(url)! };
    const centered = ['question', 'quote', 'summary'].includes(b.layout),
      cover = b.layout === 'cover';
    const w = cover || b.layout === 'story' ? 8.6 : 11.2;
    function box(
      t: string,
      x: number,
      y: number,
      width: number,
      h: number,
      fontSize: number,
      color = '272A26',
    ) {
      if (t)
        s.addText(t, {
          x,
          y,
          w: width,
          h,
          fontSize,
          fontFace: '宋体',
          align: centered ? 'center' : 'left',
          valign: 'middle',
          fit: 'shrink',
          color,
          margin: 0,
        });
    }
    box('濠 上   ·   庄 子 共 读', 1, 0.42, 3, 0.42, 13, '315F53');
    s.addShape(doc.ShapeType.line, {
      x: 1,
      y: 6.87,
      w: 11.25,
      h: 0,
      line: { color: 'C6BDA7', width: 0.8 },
    });
    box(b.title, 1, cover ? 1.65 : 1, w, cover ? 2.35 : 1.25, cover ? 46 : 32, '254B40');
    box(b.subtitle, 1, cover ? 4 : 2.25, w, 0.65, 20, '96623E');
    if (b.layout === 'compare')
      halves(b.content).forEach((t, i) => box(t, 1 + i * 5.85, 2.95, 5.35, 3.4, 25));
    else
      box(
        b.content,
        1,
        cover ? 4.7 : 2.95,
        w,
        cover ? 1.55 : 3.45,
        centered ? 36 : b.layout === 'original' ? 32 : 24,
      );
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
