import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useToastStore, type ToastItem } from '../stores/useToastStore';

function Toast({ item, paused }: { item: ToastItem; paused: boolean }) {
  const dismiss = useToastStore(s => s.dismiss);
  const [leaving, leave] = useState(false);
  const remaining = useRef(item.action ? 6000 : 3400);
  useEffect(() => {
    if (leaving) {
      const delay = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 0 : 140;
      const timer = setTimeout(() => dismiss(item.id), delay);
      return () => clearTimeout(timer);
    }
    if (paused) return;
    const start = Date.now();
    const timer = setTimeout(() => leave(true), remaining.current);
    return () => {
      clearTimeout(timer);
      remaining.current -= Date.now() - start;
    };
  }, [paused, leaving, dismiss, item.id]);
  return (
    <div className="toast-slot" inert={leaving} aria-hidden={leaving}>
      <div className="toast-item row">
        <button onClick={() => leave(true)}>{item.message}</button>
        {item.action && (
          <button onClick={() => {
            if (leaving) return;
            leave(true);
            item.action?.onClick();
          }}>
            <u>{item.action.label}</u>
          </button>
        )}
      </div>
    </div>
  );
}

export function ToastStack() {
  const items = useToastStore(s => s.items);
  const [hover, point] = useState(false);
  const [focused, focus] = useState(false);
  const [hidden, hide] = useState(document.hidden);
  useEffect(() => {
    const update = () => hide(document.hidden);
    document.addEventListener('visibilitychange', update);
    return () => document.removeEventListener('visibilitychange', update);
  }, []);
  const stack = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const slots = Array.from(stack.current!.querySelectorAll<HTMLElement>('.toast-slot')).reverse();
    if (!stack.current!.contains(document.activeElement)) focus(false);
    if (!stack.current!.matches(':hover')) point(false);
    function arrange() {
      const heights = slots.map((slot) => slot.offsetHeight);
      let offset = 0;
      slots.forEach((slot, i) => {
        slot.style.transform = offset ? 'translateY(-' + offset + 'px)' : 'none';
        offset += heights[i];
      });
    }
    arrange();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(arrange);
    slots.forEach((slot) => observer.observe(slot));
    return () => observer.disconnect();
  }, [items]);
  return (
    <div ref={stack} className="toast-stack" role="status"
      onPointerEnter={e => { if (e.pointerType !== 'touch') point(true); }}
      onPointerLeave={() => point(false)}
      onFocus={() => focus(true)}
      onBlur={() => focus(false)}>
      {items.slice(0, 3).map(item => (
        <Toast key={item.id} item={item} paused={hover || focused || hidden} />
      ))}
    </div>
  );
}
