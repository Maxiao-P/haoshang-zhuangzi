import { callCommand, isTauriRuntime } from './tauriApi';
import { toPng } from 'html-to-image';
import type { AuditedPublicLesson, Lesson, LinkedBlock, PublicBlock } from '../types/contracts';

export function isPublicBlock(
  block: Pick<LinkedBlock, 'priority' | 'block_type' | 'show_in_handout'>,
): boolean {
  return (
    typeof block.priority === 'string' &&
    block.priority.trim().toLowerCase() !== 'next_time' &&
    block.show_in_handout === true &&
    typeof block.block_type === 'string' &&
    block.block_type.trim().toLowerCase() !== 'reminder'
  );
}

export function filterPublicBlocks<T extends LinkedBlock | PublicBlock>(
  blocks: T[],
  compact20Min = false,
): T[] {
  return blocks.filter((b) => {
    if (!isPublicBlock(b)) return false;
    if (compact20Min && b.priority !== 'must') return false;
    return true;
  });
}

export function toPublicProjection(blocks: LinkedBlock[], compact20Min = false): PublicBlock[] {
  return filterPublicBlocks(blocks, compact20Min).map((b) => ({
    id: b.id,
    layout: b.layout,
    subtitle: b.subtitle,
    bg_theme: b.bg_theme,
    block_type: b.block_type,
    title: b.title,
    content: b.content,
    priority: b.priority,
    show_in_handout: true,
    ruby_items: b.ruby_items ?? [],
  }));
}

export function blockTypeLabel(type: string): string {
  switch (type) {
    case 'original':
      return '今天一起读';
    case 'interpretation':
      return '用今天的话来说';
    case 'quote':
      return '留一句金句';
    case 'insight':
      return '今天的体会';
    case 'life_case':
      return '生活里的故事';
    case 'question':
      return '一起聊一聊';
    case 'reminder':
      return '私人提醒';
    default:
      return '分享内容';
  }
}

export function formatWeChatHandoutText(
  lesson: Pick<Lesson, 'title' | 'lesson_date' | 'core_takeaway'>,
  blocks: (LinkedBlock | PublicBlock)[],
): string {
  const pub = filterPublicBlocks(blocks, false);
  const lines: string[] = [];
  lines.push(`〔濠上 · 经典共读讲义〕`);
  lines.push(`《${lesson.title}》`);
  if (lesson.lesson_date) {
    lines.push(`日期：${lesson.lesson_date}`);
  }
  lines.push('');

  if (lesson.core_takeaway.trim()) {
    lines.push(`▎今日核心`);
    lines.push(lesson.core_takeaway.trim());
    lines.push('');
  }

  for (const b of pub) {
    const heading = b.title.trim() || blockTypeLabel(b.block_type);
    lines.push(`▎${heading}`);
    if (b.subtitle) lines.push(b.subtitle);
    if (b.content.trim()) {
      lines.push(b.content.trim());
    }
    lines.push('');
  }

  lines.push('—— 读有所会，言有所出 · 濠上');
  return lines.join('\n').trim();
}

export async function exportHandoutLongImage(
  element: HTMLElement,
  filename: string,
  lessonId: string,
): Promise<string> {
  const dataUrl = await toPng(element, {
    pixelRatio: 2,
    backgroundColor: '#FBFAF6',
    cacheBust: true,
  });
  if (isTauriRuntime()) {
    return callCommand('save_exported_file', {
      lessonId,
      compact20min: false,
      subdir: '濠上课件',
      filename,
      bytesBase64: dataUrl.split(',')[1],
    });
  }
  const a = document.createElement('a');
  a.href = dataUrl;
  a.download = filename.endsWith('.png') ? filename : `${filename}.png`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  return '';
}

export function groupMessage(report: AuditedPublicLesson, completed: boolean) {
  if (report.blocked_matches.length) return '';
  const date = report.share_date.trim();
  const day = new Date(date + 'T00:00:00Z');
  const weekday = Number.isNaN(day.valueOf()) ? '' : '（周' + '日一二三四五六'[day.getUTCDay()] + '）';
  const question = filterPublicBlocks(report.blocks)
    .find(b => b.block_type === 'question' && b.content.trim())?.content;
  const short = (text: string) => {
    const chars = Array.from(text.trim().replace(/\s+/g, ' '));
    return chars.length <= 80 ? chars.join('') : chars.slice(0, 79).join('') + '…';
  };
  return [
    (completed ? '共读回顾' : '共读预告') + '｜' + report.title.trim(),
    date && date + weekday,
    report.goal.trim() && (completed ? '这一课，我们读到' : '这次一起读') + '：' + short(report.goal),
    question && '一起想一想：' + short(question),
    completed ? '读完之后，哪一句还留在你心里？欢迎在群里聊聊。'
      : '欢迎带着自己的故事来，一起读，一起聊。',
  ].filter(Boolean).join('\n\n');
}
