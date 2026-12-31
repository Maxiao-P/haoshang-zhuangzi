import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useState,
  useRef,
  useCallback,
  type ReactNode,
  type ButtonHTMLAttributes,
} from 'react';
import { createPortal } from 'react-dom';
import { overlayMotion } from './overlayMotion';
import { X, RefreshCw, type LucideIcon } from 'lucide-react';
import { useToastStore, type ToastItem } from '../stores/useToastStore';
import { formatError, callCommand } from './tauriApi';
import type { Note } from '../types/contracts';
export const toast = (msg: string, action?: ToastItem['action']) =>
  useToastStore.getState().push(msg, action);
export const pushToast = toast;
export const fail = (e: unknown) => toast(formatError(e));
export const pages = {
  home: '今日书房',
  shelf: '藏书架',
  reader: '研读经典',
  notes: '我的手记',
  lesson: '课件讲堂',
};
export type Page = keyof typeof pages | 'studio' | 'present' | 'slides';
export type Route = {
  page: Page;
  id?: string;
  chapter?: string;
  create?: boolean;
  importDeck?: boolean;
  focus?: boolean;
  quote?: string;
};
export type Overlay = 'reading' | 'settings' | 'search' | 'quick';
export type Draft = { note?: Note; passage?: string; text?: string; source?: string };

export function workTitle(book?: string | null, chapter?: string | null) {
  return book && book !== chapter ? [book, chapter].filter(Boolean).join('·') : chapter || '';
}

export function formatNoteSource(
  note: Pick<Note, 'book_title' | 'chapter_title' | 'passage_order_index' | 'section_title'>,
  compact = false,
) {
  const { chapter_title: chapter, passage_order_index: order, section_title: title } = note;
  const work = workTitle(note.book_title, chapter);
  const name = work && !compact ? '《' + work + '》' : work;
  const section = order == null ? '' : `第${order}节`;
  const label = [name, section].filter(Boolean).join(compact ? ' · ' : '· ');
  return compact || (chapter && chapter === note.book_title)
    ? label
    : [label, title?.trim()].filter(Boolean).join(' ');
}

export function passageSource(
  chapter: string | undefined,
  p: { order_index: number; section_title: string },
  book?: string,
) {
  return formatNoteSource({
    book_title: book,
    chapter_title: chapter,
    passage_order_index: p.order_index,
    section_title: p.section_title,
  });
}
type BeforeLeave = () => Promise<boolean>;
export const Navigation = createContext({
  go: (_r: Route) => {},
  open: (_o: Overlay, _d?: Draft) => {},
  revision: 0,
  beforeLeave: (_fn?: BeforeLeave) => {},
});
export const useNav = () => useContext(Navigation);
export function useBeforeLeave(save: BeforeLeave) {
  const { beforeLeave } = useNav();
  useEffect(() => {
    beforeLeave(save);
    return () => beforeLeave();
  }, [beforeLeave, save]);
}
export const noteTypes: Record<string, string> = {
  quote: '摘录金句',
  insight: '读书感悟',
  fable: '寓言故事',
  life_case: '生活案例',
  question: '讨论提问',
};
export async function basket(passage_id: string, content: string, note_type = 'quote') {
  await callCommand('upsert_note', {
    input: { passage_id, content, note_type, in_weekly_basket: true },
  });
  toast('已放进本周备课篮');
}
export function B({
  icon: Icon,
  kind = 'ghost',
  children,
  className = '',
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { icon?: LucideIcon; kind?: string }) {
  return (
    <button type="button" className={'btn btn-' + kind + ' ' + className} {...props}>
      {Icon && <Icon aria-hidden size={19} />}
      {children}
    </button>
  );
}
export function Modal({
  title,
  close,
  children,
  drawer = false,
  instant = false,
}: {
  title: string;
  close: () => void;
  children: ReactNode;
  drawer?: boolean;
  instant?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const prev = document.activeElement as HTMLElement;
    const panel = ref.current!;
    const exit = instant ? undefined : overlayMotion(panel.parentElement!, title, panel);
    const focusTarget =
      ref.current?.querySelector<HTMLElement>('[data-initial-focus]') ?? ref.current;
    focusTarget?.focus();
    return () => {
      exit?.();
      prev?.focus({ preventScroll: true });
    };
  }, []);
  const style = drawer ? 'drawer' : 'modal';
  return createPortal(
    <div
      className={style + '-backdrop'}
      data-instant={instant || undefined}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) {
          e.preventDefault();
          close();
        }
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.stopPropagation();
          close();
        }
        if (e.key === 'Tab') {
          const list = ref.current!.querySelectorAll<HTMLElement>(
            'button:enabled,input:enabled,textarea:enabled,summary',
          );
          const first = list[0],
            last = list[list.length - 1];
          if (
            e.shiftKey &&
            (document.activeElement === first || document.activeElement === ref.current)
          ) {
            e.preventDefault();
            last?.focus();
          } else if (!e.shiftKey && document.activeElement === last) {
            e.preventDefault();
            first?.focus();
          }
        }
      }}
    >
      <div
        tabIndex={-1}
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={style + '-panel stack'}
      >
        <div className="row between">
          <h2>{title}</h2>
          <B icon={X} onClick={close}>
            关闭
          </B>
        </div>
        {children}
      </div>
    </div>,
    document.body,
  );
}
export function useLoad<T>(load: () => Promise<T>, deps: unknown[] = []) {
  const [data, set] = useState<T>(),
    [error, setError] = useState(''),
    [n, tick] = useState(0);
  const reload = useCallback(() => tick((i) => i + 1), []);
  useEffect(() => {
    let alive = true;
    setError('');
    load().then(
      (v) => {
        if (alive) set(v);
      },
      (e) => {
        if (alive) setError(formatError(e));
      },
    );
    return () => {
      alive = false;
    };
  }, [...deps, n]);
  const pending = error ? (
    <div role="alert">
      {error}
      <B icon={RefreshCw} onClick={reload}>
        重试
      </B>
    </div>
  ) : (
    <p>正在翻开书页…</p>
  );
  return { data, reload, pending, error, set };
}
export function useTask() {
  const [busy, set] = useState(false);
  return {
    busy,
    run: (job: () => Promise<unknown>) => {
      if (!busy) {
        set(true);
        job()
          .catch(fail)
          .finally(() => set(false));
      }
    },
  };
}
