import { useState, useEffect, type ReactNode } from 'react';
import type { Passage, Ruby, Anchor } from '../types/contracts';
import { useSettingsStore } from '../stores/useSettingsStore';
export function anchorFor(text: string, start = 0, end = text.length): Anchor {
  return {
    selected_text: text.slice(start, end),
    start_offset: start,
    end_offset: end,
    prefix_text: Array.from(text.slice(0, start)).slice(-16).join(''),
    suffix_text: Array.from(text.slice(end)).slice(0, 16).join(''),
  };
}
function offset(root: HTMLElement, node: Node, index: number) {
  const r = document.createRange();
  r.selectNodeContents(root);
  r.setEnd(node, index);
  const fragment = r.cloneContents();
  fragment.querySelectorAll('rt').forEach((el) => el.remove());
  return fragment.textContent?.length ?? 0;
}
type Props = {
  passage: Pick<Passage, 'original' | 'ruby_items'> & Partial<Passage>;
  showRuby?: boolean;
  traditional?: boolean;
  passive?: boolean;
  onSelection?: (a: Anchor, rect: DOMRect) => void;
};
export function RubyPassageText({ passage: p, showRuby, traditional, passive, onSelection }: Props) {
  const settings = useSettingsStore((s) => s.settings);
  const [tip, set] = useState<{ item: Ruby; x: number; y: number }>();
  useEffect(() => {
    if (!tip) return;
    const hide = () => set(undefined);
    document.addEventListener('pointerdown', hide);
    document.addEventListener('keydown', hide);
    document.addEventListener('scroll', hide, true);
    return () => {
      document.removeEventListener('pointerdown', hide);
      document.removeEventListener('keydown', hide);
      document.removeEventListener('scroll', hide, true);
    };
  }, [tip]);
  const text = p.original,
    display = ((traditional ?? settings.traditional) && p.content_traditional) || text;
  const terms = p.ruby_items.filter((r) => r.term).sort((a, b) => b.term.length - a.term.length);
  const marks = (p.annotations ?? []).filter((m) => m.resolution.status !== 'needs_confirmation');
  const edges = new Set(marks.flatMap((m) => [m.resolution.start_offset, m.resolution.end_offset]));
  function marked(start: number, end: number) {
    const out: ReactNode[] = [];
    for (let i = start; i < end; ) {
      let j = i + 1;
      while (j < end && !edges.has(j)) j++;
      const cls = marks
        .filter((m) => m.resolution.start_offset! <= i && m.resolution.end_offset! > i)
        .map((m) => 'mark-' + m.mark_type.replace('_', '-'))
        .join(' ');
      out.push(
        cls ? (
          <span key={i} className={cls}>
            {display.slice(i, j)}
          </span>
        ) : (
          display.slice(i, j)
        ),
      );
      i = j;
    }
    return out;
  }
  const nodes: ReactNode[] = [];
  for (let i = 0; i < text.length; ) {
    const item = terms.find((r) => text.startsWith(r.term, i));
    if (!item) {
      let j = i + 1;
      while (j < text.length && !terms.some((r) => text.startsWith(r.term, j))) j++;
      nodes.push(...marked(i, j));
      i = j;
      continue;
    }
    const reveal = (el: HTMLElement) => {
      if (window.getSelection()?.toString()) return;
      const rect = el.getBoundingClientRect();
      set({
        item,
        x: Math.max(8, Math.min(innerWidth - 328, rect.left)),
        y: Math.max(8, Math.min(innerHeight - 155, rect.bottom + 6)),
      });
    };
    const props = passive
      ? {}
      : {
          role: 'button',
          tabIndex: 0,
          onClick: (e: React.MouseEvent<HTMLElement>) => reveal(e.currentTarget),
          onKeyDown: (e: React.KeyboardEvent<HTMLElement>) => {
            if (e.key === 'Enter') reveal(e.currentTarget);
          },
        };
    const end = i + item.term.length;
    nodes.push(
      (showRuby ?? settings.show_ruby) ? (
        <ruby key={i} className="ruby-word" {...props}>
          {marked(i, end)}
          <rt>{item.pinyin}</rt>
        </ruby>
      ) : (
        <span className="ruby-word" key={i} {...props}>
          {marked(i, end)}
        </span>
      ),
    );
    i = end;
  }
  return (
    <>
      <div
        className="zhuangzi-original prose"
        onMouseUp={(e) => {
          const s = window.getSelection(),
            root = e.currentTarget;
          if (!s?.rangeCount || s.isCollapsed || !onSelection) return;
          const r = s.getRangeAt(0);
          if (!root.contains(r.commonAncestorContainer)) return;
          const start = offset(root, r.startContainer, r.startOffset),
            end = offset(root, r.endContainer, r.endOffset);
          if (end > start)
            onSelection(
              anchorFor(text, start, end),
              r.getBoundingClientRect?.() ?? root.getBoundingClientRect(),
            );
        }}
      >
        {nodes}
      </div>
      {tip && (
        <aside className="gloss-popover" role="tooltip" style={{ left: tip.x, top: tip.y }}>
          <strong>
            {tip.item.term}　{tip.item.pinyin}
          </strong>
          <div>{tip.item.gloss}</div>
        </aside>
      )}
    </>
  );
}
