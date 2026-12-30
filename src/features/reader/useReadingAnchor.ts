import { useEffect, useLayoutEffect, useRef, useState } from 'react';

export function formatPassageTitle(sectionTitle: string, original: string): string {
  if (sectionTitle.trim()) return sectionTitle.trim();
  const start = Array.from(original.trim()).slice(0, 16).join('');
  const sentence = start.split(/[。！？；\n]/u)[0];
  const boundary = Math.max(...['，', '、', '：', ',', ' '].map((c) => sentence.lastIndexOf(c)));
  let title = sentence;
  if (sentence === start && original.trim() !== start) {
    if (boundary > 0) title = sentence.slice(0, boundary);
    else {
      title = '';
      for (const { segment } of new Intl.Segmenter('zh', { granularity: 'word' }).segment(
        original.trim(),
      )) {
        if ((title + segment).length > start.length) break;
        title += segment;
      }
    }
  }
  return title.replace(/[《『“（、，：；「〈【‘(,\s]+$/u, '') || '未题';
}

export function useReadingAnchor(chapterId?: string, target?: string) {
  const roll = useRef<HTMLElement>(null);
  const [active, setActive] = useState<string>();
  const [follow, setFollow] = useState(true);
  const selected = useRef<string | undefined>(undefined);
  const lockedAt = useRef<number | undefined>(undefined);
  const jumping = useRef(false);
  const timer = useRef(0);
  const frame = useRef(0);

  function select(id: string) {
    selected.current = id;
    setActive(id);
  }
  function finishJump() {
    clearTimeout(timer.current);
    jumping.current = false;
    lockedAt.current = roll.current?.scrollTop;
  }
  function pick(id: string) {
    if (jumping.current) roll.current?.scrollTo({ top: roll.current.scrollTop, behavior: 'instant' });
    finishJump();
    select(id);
  }
  function jump(id: string, instant = false) {
    const section = document.getElementById(id);
    if (!section) return;
    select(id);
    jumping.current = true;
    clearTimeout(timer.current);
    timer.current = window.setTimeout(finishJump, 250);
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    section.scrollIntoView?.({ behavior: instant || reduce ? 'instant' : 'smooth', block: 'start' });
    if (!instant && !reduce)
      section.animate?.(
        [
          { backgroundColor: 'var(--accent-soft)' },
          { backgroundColor: 'var(--accent-soft)', offset: 0.55 },
          {},
        ],
        { duration: 1100 },
      );
  }

  useLayoutEffect(() => {
    const root = roll.current;
    if (!root || !chapterId) return;
    const first = root.querySelector('.passage')?.id;
    if (target && target !== first && document.getElementById(target)) jump(target, true);
    else if (first) {
      root.scrollTop = 0;
      select(first);
    }
    return () => {
      clearTimeout(timer.current);
      jumping.current = false;
      lockedAt.current = undefined;
    };
  }, [chapterId, target]);

  useEffect(() => {
    const root = roll.current;
    if (!root) return;
    const sections = Array.from(root.querySelectorAll<HTMLElement>('.passage'));
    function sync() {
      frame.current = 0;
      if (!root || !follow || jumping.current || !sections.length) return;
      const { scrollTop, clientHeight, scrollHeight } = root;
      if (lockedAt.current !== undefined && Math.abs(scrollTop - lockedAt.current) <= 70) return;
      lockedAt.current = undefined;
      if (scrollTop <= 24) return select(sections[0].id);
      if (scrollTop + clientHeight >= scrollHeight - 24) return select(sections.at(-1)!.id);
      const anchorY = root.getBoundingClientRect().top + clientHeight * 0.32;
      let i = Math.max(
        0,
        sections.findIndex((s) => s.id === selected.current),
      );
      while (i > 0 && sections[i].getBoundingClientRect().top > anchorY + 32) i--;
      while (i + 1 < sections.length && sections[i + 1].getBoundingClientRect().top < anchorY - 32) i++;
      select(sections[i].id);
    }
    function scroll() {
      if (jumping.current) {
        clearTimeout(timer.current);
        timer.current = window.setTimeout(finishJump, 160);
      } else if (follow && !frame.current) frame.current = requestAnimationFrame(sync);
    }
    root.addEventListener('scroll', scroll, { passive: true });
    return () => {
      root.removeEventListener('scroll', scroll);
      cancelAnimationFrame(frame.current);
      frame.current = 0;
    };
  }, [chapterId, follow]);

  return { roll, active, follow, pick, jump, setFollow };
}
