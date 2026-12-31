import { formatNoteSource, noteTypes, toast } from '../../lib/ui';
import { copyText } from '../../lib/copyText';
import type { Note } from '../../types/contracts';

function outline(notes: Note[]) {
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
      ? `已复制 ${notes.length} 条备课提纲，可直接发给群友或交给 AI 备课`
      : '复制未成功，请检查剪贴板权限后重试',
  );
}
