import { useLayoutEffect, useRef } from 'react';
import { useToastStore } from '../stores/useToastStore';
export function ToastStack() {
  const { items, dismiss } = useToastStore();
  const stack = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const slots = Array.from(stack.current!.querySelectorAll<HTMLElement>('.toast-slot')).reverse();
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
    <div ref={stack} className="toast-stack" role="status">
      {items.map((t) => (
        <div key={t.id} className="toast-slot">
          <div className="toast-item row">
            <button onClick={() => dismiss(t.id)}>{t.message}</button>
            {t.action && (
              <button
                onClick={() => {
                  dismiss(t.id);
                  t.action?.onClick();
                }}
              >
                <u>{t.action.label}</u>
              </button>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}
