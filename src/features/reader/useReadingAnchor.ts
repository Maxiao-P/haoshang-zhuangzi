import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';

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

const BASE_RATIO = 0.28;
const HOLD_DISTANCE = 52;
const SETTLE_MS = 100;
const clamp = (value: number, max: number) => Math.max(0, Math.min(value, max));

// Work in scroll-content coordinates so jumps and wheel tracking share the same curve.
function measure(root: HTMLElement) {
  const nodes = Array.from(root.querySelectorAll<HTMLElement>('.passage'));
  const height = root.clientHeight;
  if (!nodes.length || !height) return;
  const max = Math.max(0, root.scrollHeight - height);
  const top = clamp(root.scrollTop, max);
  const origin = root.getBoundingClientRect().top + root.clientTop - root.scrollTop;
  const sections = nodes.map((node) => {
    const rect = node.getBoundingClientRect();
    return { id: node.id, start: rect.top - origin, end: rect.bottom - origin };
  });
  const first = sections[0];
  const last = sections.at(-1)!;
  const base = height * BASE_RATIO;
  const zone = Math.min(height * 0.65, max / 2);
  const start = Math.min(base, (first.start + first.end) / 2);
  const end = Math.max(base, Math.min(height - 48, (last.start + last.end) / 2 - max));
  function focus(y: number) {
    if (!zone) return start;
    const progress = clamp((y - (max - zone)) / zone, 1);
    const smooth = progress * progress * (3 - 2 * progress);
    return y + base - (base - start) * clamp(1 - y / zone, 1) + (end - base) * smooth;
  }
  return { sections, height, max, top, focus };
}

function destination(layout: NonNullable<ReturnType<typeof measure>>, index: number) {
  const { sections, height, max, focus } = layout;
  const { start, end } = sections[index];
  const inset = end - start > height ? 24 : Math.round(height * 0.22);
  const ideal = clamp(start - inset, max);
  const margin = Math.min(24, (end - start) / 3);
  if (focus(ideal) >= start + margin && focus(ideal) <= end - margin) return ideal;
  // Near the ends, invert the monotone curve to center a short target under the line.
  let low = 0, high = max;
  while (high - low > 0.5) {
    const mid = (low + high) / 2;
    if (focus(mid) < (start + end) / 2) low = mid;
    else high = mid;
  }
  return Math.round((low + high) / 2);
}

export function useReadingAnchor(chapterId?: string, target?: string) {
  const roll = useRef<HTMLElement>(null);
  const [active, setActive] = useState<string>();
  const [panelId, setPanelId] = useState<string>();
  const [follow, changeFollow] = useState(true);
  const selected = useRef<string | undefined>(undefined);
  const pickedAt = useRef<number | undefined>(undefined);
  const jumping = useRef<number | undefined>(undefined);
  const jumpTimer = useRef(0);
  const panelTimer = useRef(0);
  const lastChange = useRef(-Infinity);
  const frame = useRef(0);

  const select = useCallback((id: string, automatic = false, catchingUp = false) => {
    selected.current = id;
    setActive(id);
    clearTimeout(panelTimer.current);
    const now = performance.now();
    if (automatic && (catchingUp || now - lastChange.current < SETTLE_MS)) {
      panelTimer.current = window.setTimeout(() => setPanelId(id), SETTLE_MS);
    } else setPanelId(id);
    lastChange.current = automatic ? now : -Infinity;
  }, []);

  const finishJump = useCallback(() => {
    clearTimeout(jumpTimer.current);
    jumping.current = undefined;
  }, []);
  function watchJump() {
    clearTimeout(jumpTimer.current);
    jumpTimer.current = window.setTimeout(finishJump, 400);
  }
  const interrupt = useCallback(() => {
    const root = roll.current;
    if (jumping.current === undefined || !root) return;
    finishJump();
    root.scrollTo({ top: root.scrollTop, behavior: 'instant' });
  }, [finishJump]);
  const pick = useCallback((id: string) => {
    interrupt();
    cancelAnimationFrame(frame.current);
    frame.current = 0;
    pickedAt.current = roll.current?.scrollTop;
    select(id);
  }, [interrupt, select]);
  function setFollow(value: boolean) {
    if (value === follow) return;
    pickedAt.current = undefined;
    if (!value && selected.current) select(selected.current);
    changeFollow(value);
  }
  function jump(id: string, instant = false) {
    const root = roll.current;
    if (!root) return;
    const layout = measure(root);
    const index = layout?.sections.findIndex((s) => s.id === id) ?? -1;
    if (!layout && !root.contains(document.getElementById(id))) return;
    if (layout && index < 0) return;
    finishJump();
    pickedAt.current = undefined;
    select(id);
    if (!layout) return;
    const top = destination(layout, index);
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const smooth = !instant && !reduce && Math.abs(top - layout.top) > 1;
    if (smooth) {
      jumping.current = top;
      watchJump();
    }
    root.scrollTo({ top, behavior: smooth ? 'smooth' : 'instant' });
  }

  useLayoutEffect(() => {
    const root = roll.current;
    if (!root || !chapterId) return;
    const first = root.querySelector('.passage')?.id;
    if (target && target !== first && root.contains(document.getElementById(target))) jump(target, true);
    else if (first) {
      root.scrollTop = 0;
      select(first);
    }
    return () => {
      finishJump();
      clearTimeout(panelTimer.current);
      pickedAt.current = undefined;
    };
  }, [chapterId, target]);

  useEffect(() => {
    const root = roll.current;
    if (!root || !chapterId) return;
    let wheelPending = false;
    function wheel(event: WheelEvent) {
      if (!event.deltaY || event.ctrlKey) return;
      wheelPending = true;
      interrupt();
    }
    function sync() {
      frame.current = 0;
      const fromWheel = wheelPending;
      wheelPending = false;
      if (!root || !follow || jumping.current !== undefined) return;
      const layout = measure(root);
      if (!layout || !layout.max) return;
      const { sections, top, max, focus } = layout;
      const current = sections.findIndex((s) => s.id === selected.current);
      const line = focus(top);
      // Boundaries are the gap midpoints. Cross farther in the travel direction
      // before switching back, with less resistance for very short passages.
      let index = 0;
      while (index + 1 < sections.length) {
        const a = sections[index], b = sections[index + 1];
        const boundary = (a.end + b.start) / 2;
        const band = Math.min(18, (a.end - a.start) / 4, (b.end - b.start) / 4);
        if (line < boundary + (current <= index ? band : -band)) break;
        index++;
      }
      if (top <= Math.min(16, max * 0.05)) index = 0;
      if (pickedAt.current !== undefined && current >= 0) {
        const travel = top - pickedAt.current;
        const section = sections[current];
        const visible = section.end > top && section.start < top + layout.height;
        const reachedEdge = (top === max && travel > 0) || (top === 0 && travel < 0);
        if (visible && Math.abs(travel) < Math.min(HOLD_DISTANCE, max / 4) &&
            (!reachedEdge || Math.abs(travel) < 4)) return;
        // Let the line catch up with a clicked passage instead of moving backwards.
        if (visible && (index - current) * travel < 0) return;
        pickedAt.current = undefined;
      }
      if (index === current) return;
      // A single native wheel frame can cross several short passages. Re-measure
      // on the next frame instead of queuing stale IDs if the user reverses.
      if (fromWheel && current >= 0 && Math.abs(index - current) > 1) {
        select(sections[current + Math.sign(index - current)].id, true, true);
        wheelPending = true;
        frame.current = requestAnimationFrame(sync);
      } else select(sections[index].id, true);
    }
    function scroll() {
      if (jumping.current !== undefined) watchJump();
      else if (follow && !frame.current) frame.current = requestAnimationFrame(sync);
    }
    function end() {
      if (root && jumping.current !== undefined && Math.abs(root.scrollTop - jumping.current) <= 1)
        finishJump();
    }
    root.addEventListener('scroll', scroll, { passive: true });
    root.addEventListener('scrollend', end);
    root.addEventListener('wheel', wheel, { passive: true });
    root.addEventListener('pointerdown', interrupt);
    return () => {
      root.removeEventListener('scroll', scroll);
      root.removeEventListener('scrollend', end);
      root.removeEventListener('wheel', wheel);
      root.removeEventListener('pointerdown', interrupt);
      cancelAnimationFrame(frame.current);
      frame.current = 0;
    };
  }, [chapterId, follow, interrupt, finishJump, select]);

  return { roll, active, panelId, follow, pick, jump, setFollow };
}
