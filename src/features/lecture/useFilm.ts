import { useLayoutEffect, useRef } from 'react';

function frames(rail: HTMLElement) {
  return Array.from(rail.querySelectorAll<HTMLElement>('[data-frame]'));
}

export function useFilm(busy: boolean, pages: readonly unknown[], selected?: string) {
  const rail = useRef<HTMLElement>(null);
  const before = useRef<Map<string, number> | null>(null);
  const restore = useRef(false);

  // Capture live positions immediately before React commits a new page order.
  function capture() {
    const el = rail.current;
    if (!el || !el.animate || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    before.current = new Map(frames(el).map(node => [
      node.dataset.frame!, node.getBoundingClientRect().top + el.scrollTop,
    ]));
  }

  useLayoutEffect(() => {
    const el = rail.current;
    if (!el || busy || (!restore.current && !before.current)) return;
    const current = el.querySelector<HTMLButtonElement>('.chosen .frame');
    const old = before.current;
    before.current = null;
    if (restore.current || old) {
      current?.parentElement?.scrollIntoView?.({ block: 'nearest', behavior: 'instant' });
      if (restore.current) (current ?? el.querySelector('button'))?.focus({ preventScroll: true });
      restore.current = false;
    }
    if (!old) return;
    const nodes = frames(el);
    for (const node of nodes) node.getAnimations().forEach(a => a.cancel());
    const bounds = el.getBoundingClientRect();
    const measured = nodes.map(node => ({ node, rect: node.getBoundingClientRect() }));
    for (const { node, rect } of measured) {
      if (rect.bottom < bounds.top || rect.top > bounds.bottom) continue;
      const y = old.get(node.dataset.frame!);
      const delta = y === undefined ? 0 : y - rect.top - el.scrollTop;
      if (y !== undefined && Math.abs(delta) < .5) continue;
      node.animate([
        y === undefined ? { opacity: .45, transform: 'translateY(-6px) scale(.98)' }
          : { transform: 'translateY(' + delta + 'px)' },
        { opacity: 1, transform: 'none' },
      ], { duration: 215, easing: 'cubic-bezier(.2,.75,.24,1)' });
    }
  }, [busy, pages, selected]);

  return { rail, capture, focusPage: () => { restore.current = true; } };
}
