import { useLayoutEffect, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

export function ReadingPopover({
  rect,
  gloss = false,
  children,
}: {
  rect: DOMRect;
  gloss?: boolean;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = ref.current!;
    function place() {
      const gap = 10;
      const { offsetWidth: width, offsetHeight: height } = el;
      const center = rect.left + rect.width / 2;
      const above = rect.top - gap - height;
      const below = rect.bottom + gap;
      const useTop = above >= gap || (below + height > innerHeight - gap && rect.top > innerHeight - rect.bottom);
      const left = Math.max(gap, Math.min(center - width / 2, innerWidth - gap - width));
      const top = useTop ? above : below;
      el.style.left = left + 'px';
      el.style.top = Math.max(gap, Math.min(top, innerHeight - gap - height)) + 'px';
      el.style.transformOrigin = Math.max(0, Math.min(width, center - left)) + 'px ' +
        (useTop ? 'bottom' : 'top');
    }
    place();
    const observer = typeof ResizeObserver !== 'undefined' && new ResizeObserver(place);
    if (observer) observer.observe(el);
    window.addEventListener('resize', place);
    return () => {
      if (observer) observer.disconnect();
      window.removeEventListener('resize', place);
    };
  }, [rect]);
  return createPortal(
    <div
      ref={ref}
      role={gloss ? 'tooltip' : 'group'}
      aria-label={gloss ? undefined : '划词操作'}
      className={gloss ? 'gloss-popover' : 'selection row'}
      onMouseDown={gloss ? undefined : (e) => e.preventDefault()}
    >
      {children}
    </div>,
    document.body,
  );
}
