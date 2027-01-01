import { formatNoteSource, noteTypes, toast } from '../../lib/ui';
import { copyText } from '../../lib/copyText';
import type { Note } from '../../types/contracts';

export function outline(notes: Note[]) {
  const groups = new Map<string, string[]>([
    ['quote', []],
    ['insight', []],
    ['life_case', []],
    ['question', []],
  ]);
  for (const note of notes) {
    const items = groups.get(note.note_type) ?? [];
    const source = formatNoteSource(note);
    const body = [note.title.trim(), note.content.trim()].filter(Boolean).join('\n');
    items.push(`${items.length + 1}. ${body}${source ? '\n   ——' + source : ''}`);
    groups.set(note.note_type, items);
  }
  const sections = ['本周共读 · 分享提纲'];
  for (const [type, items] of groups) {
    if (!items.length) continue;
    const label = type === 'quote' ? '金句原文' : (noteTypes[type] ?? '随笔');
    sections.push(`【${label}】\n${items.join('\n\n')}`);
  }
  return sections.join('\n\n');
}

export async function copyOutline(notes: Note[]) {
  const copied = await copyText(outline(notes));
  toast(
    copied
      ? `已复制 ${notes.length} 条备课提纲`
      : '复制未成功，请检查剪贴板权限后重试',
  );
  return copied;
}

export async function copyJournal(days: Map<string, Note[]>, count: number) {
  const lines = ['濠上 · 研读手札'];
  for (const [day, notes] of days) {
    lines.push(day.replace('星期', ' 星期'));
    for (const note of notes) {
      const source = formatNoteSource(note);
      lines.push([
        '【' + (noteTypes[note.note_type] ?? '随笔') + '】' + note.title.trim(),
        note.content.trim(),
        source && '　——' + source,
      ].filter(Boolean).join('\n'));
    }
  }
  const copied = await copyText(lines.join('\n\n'));
  toast(copied ? `已复制手札，共 ${count} 则` : '复制未成功，请检查剪贴板权限后重试');
}
