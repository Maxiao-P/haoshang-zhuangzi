import { useCallback, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { overlayMotion } from '../lib/overlayMotion';
import { Check, ChevronDown } from 'lucide-react';

type Props = {
  'aria-label': string;
  options: { value: string; label: ReactNode }[];
  triggerLabel?: string;
  onChoose?: (value: string) => void;
  name?: string;
  value?: string;
  defaultValue?: string;
  onChange?: (value: string) => void;
};

export function PaperSelect({
  'aria-label': label, options, name, value, defaultValue, onChange, triggerLabel, onChoose,
}: Props) {
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const [local, setLocal] = useState(defaultValue);
  const [cursor, setCursor] = useState<number | null>(null);
  const selected = Math.max(0, options.findIndex(o => o.value === (value ?? local)));
  const open = cursor !== null && options.length > 0;
  const active = Math.min(cursor ?? selected, options.length - 1);

  // Capture the current pose before React removes the conditional portal.
  const attachMenu = useCallback((node: HTMLDivElement | null) => {
    menu.current = node;
    if (!node) return;
    const exit = overlayMotion(node, id);
    return () => {
      exit?.();
      menu.current = null;
    };
  }, [id]);
  useLayoutEffect(() => {
    if (!options.length) setCursor(null);
  }, [options.length]);

  // 菜单脱离滚动容器，焦点留在触发器，避免干扰抽屉和弹窗的 Tab 顺序。
  useLayoutEffect(() => {
    if (!open) return;
    const button = trigger.current!;
    const list = menu.current!;
    function place() {
      const rect = button.getBoundingClientRect();
      const below = window.innerHeight - rect.bottom - 14;
      const above = rect.top - 14;
      list.style.minWidth = Math.min(rect.width, window.innerWidth - 16) + 'px';
      // Nine 44px rows plus the paper border and padding.
      const limit = 408;
      const up = below < Math.min(list.scrollHeight + 2, limit) && above > below;
      list.dataset.side = up ? 'top' : 'bottom';
      list.style.maxHeight = Math.min(limit, up ? above : below) + 'px';
      list.style.left = Math.max(8, Math.min(rect.left, window.innerWidth - list.offsetWidth - 8)) + 'px';
      list.style.top = (up ? rect.top - 6 - list.offsetHeight : rect.bottom + 6) + 'px';
    }
    function outside(e: Event) {
      if (!button.contains(e.target as Node) && !list.contains(e.target as Node)) setCursor(null);
    }
    place();
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('scroll', outside, true);
    window.addEventListener('resize', place);
    return () => {
      document.removeEventListener('pointerdown', outside, true);
      document.removeEventListener('scroll', outside, true);
      window.removeEventListener('resize', place);
    };
  }, [open, options.length]);

  useLayoutEffect(() => {
    if (open) menu.current?.children[active]?.scrollIntoView?.({ block: 'nearest' });
  }, [active, open]);

  function choose(index: number) {
    setCursor(null);
    const next = options[index].value;
    setLocal(next);
    onChoose?.(next);
    if (index !== selected) onChange?.(next);
  }

  function keyDown(e: KeyboardEvent) {
    if (e.altKey && onChoose && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      setCursor(null);
      return;
    }
    switch (e.key) {
      case 'ArrowDown': setCursor(open ? Math.min(active + 1, options.length - 1) : selected); break;
      case 'ArrowUp': setCursor(open ? Math.max(0, active - 1) : selected); break;
      case 'Home': setCursor(0); break;
      case 'End': setCursor(options.length - 1); break;
      case 'Enter':
      case ' ':
        if (open) choose(active);
        else setCursor(selected);
        break;
      case 'Escape':
        if (!open) return;
        setCursor(null);
        break;
      default: return;
    }
    e.stopPropagation();
    e.preventDefault();
  }

  return (
    <>
      {name && <input type="hidden" name={name} value={options[selected]?.value ?? ''} />}
      <button
        type="button"
        ref={trigger}
        role="combobox"
        className="paper-select"
        aria-label={label}
        aria-controls={open ? id : undefined}
        aria-expanded={open}
        aria-activedescendant={open ? id + '-' + active : undefined}
        disabled={!options.length}
        onClick={() => setCursor(open ? null : selected)}
        onKeyDown={keyDown}
        onBlur={() => setCursor(null)}
      >
        <span>{triggerLabel ?? options[selected]?.label ?? '暂无选项'}</span>
        <ChevronDown aria-hidden size={17} />
      </button>
      {open && createPortal(
        <div
          id={id}
          ref={attachMenu}
          className="paper-menu"
          role="listbox"
          aria-label={label}
          onMouseDown={e => e.preventDefault()}
        >
          {options.map((o, i) => (
            <div
              key={o.value}
              id={id + '-' + i}
              role="option"
              aria-selected={i === selected}
              data-active={i === active}
              onClick={() => choose(i)}
            >
              {o.label}
              {i === selected && <Check size={17} aria-hidden />}
            </div>
          ))}
        </div>,
        document.body,
      )}
    </>
  );
}
