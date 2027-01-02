export const plainSource = '濠上通俗白话（参考整理）';
export const commentarySource = '濠上逐字精注与章旨';
export function scholarSource(author: string) {
  if (author === '陈鼓应') return '《庄子今注今译》';
  if (author === '方勇') return '《庄子》译注（中华书局）';
  return '学者译文';
}

export function ancientSource({ author, source_title }: { author: string; source_title: string }) {
  if (author?.trim() && source_title.trim().startsWith(author.trim() + ' · ')) return source_title.trim();
  return [author?.trim(), source_title.trim()].filter(Boolean).join(' · ');
}
