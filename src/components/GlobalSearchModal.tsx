import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { CornerDownLeft, BookOpen, SearchX } from 'lucide-react';
import { B, Modal, useLoad, workTitle, useNav, formatNoteSource, fail, type Route } from '../lib/ui';
import { callCommand } from '../lib/tauriApi';
import type { Search } from '../types/contracts';

function searchRows(result: Search, query: string) {
  const rows: { route: Route; text: string; source?: string; heading?: string }[] = [];
  function group<T>(name: string, items: T[], row: (item: T) => (typeof rows)[number]) {
    items.forEach((item, index) =>
      rows.push({
        ...row(item),
        heading: index === 0 ? name + ' · ' + items.length : undefined,
      }),
    );
  }
  group('原文', result.passages, (p) => ({
    route: { page: 'reader', id: p.id, chapter: p.chapter_id },
    text: p.original,
    source: ['《' + workTitle(p.book_title, p.chapter_title) + '》', p.section_title]
      .filter(Boolean)
      .join(' · '),
  }));
  group('我的白话', result.interpretations, (i) => ({
    route: { page: 'studio', id: i.passage_id },
    text: i.content,
  }));
  group('手记', result.notes, (n) => ({
    route: { page: 'notes', id: n.id },
    text: [n.title, n.content, ...n.tags.filter((t) => t.includes(query))]
      .filter(Boolean)
      .join(' '),
    source: formatNoteSource(n),
  }));
  group('课件讲堂', result.lessons, (l) => ({
    route: { page: l.status === 'completed' ? 'lesson' : 'slides', id: l.id },
    text: [l.lesson_date, l.title, l.core_takeaway?.includes(query) && l.core_takeaway]
      .filter(Boolean)
      .join(' '),
  }));
  const pattern = new RegExp('(' + query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ')', 'iu');
  return rows.map(({ route, text, source, heading }) => {
    const match = text.search(pattern);
    const start = Math.max(0, match - 20);
    const end = start + Math.max(105, query.length + 40);
    return {
      route,
      heading,
      snippet: (
        <>
          {source && (
            <strong className="hit-source">
              {match < 0 ? highlight(source, pattern) : source}
            </strong>
          )}
          {start ? '…' : ''}
          {highlight(text.slice(start, end), pattern)}
          {text.length > end ? '…' : ''}
        </>
      ),
    };
  });
}

function highlight(text: string, pattern: RegExp) {
  return text.split(pattern).map((part, i) => (i % 2 ? <mark key={i}>{part}</mark> : part));
}

export function GlobalSearchModal({ close }: { close: () => void }) {
  const { data: books } = useLoad(() => callCommand('list_books'));
  const [bookId, setBook] = useState('');
  const [q, set] = useState('');
  const [result, show] = useState<Search>();
  const [composing, setComposing] = useState(false);
  const [failed, setFailed] = useState(false);
  const [attempt, retry] = useState(0);
  const [active, select] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const { go } = useNav();
  const query = q.trim();
  useEffect(() => {
    let current = true;
    show(undefined);
    select(0);
    setFailed(false);
    if (!query || composing) return;
    // Each request scans the local library. Skip intermediate IME and typing events.
    const timer = window.setTimeout(() => {
      callCommand('global_search', { query, bookId: bookId || undefined })
        .then((r) => {
          if (current) show(r);
        })
        .catch((error) => {
          if (current) {
            setFailed(true);
            fail(error);
          }
        });
    }, 120);
    return () => {
      window.clearTimeout(timer);
      current = false;
    };
  }, [query, bookId, composing, attempt]);

  const rows = useMemo(() => (result && query ? searchRows(result, query) : []), [result, query]);
  useLayoutEffect(() => {
    if (list.current) list.current.scrollTop = 0;
  }, [rows]);

  return (
    <Modal instant title="搜索书房" close={close}>
      <div
        className="search-body"
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing || e.keyCode === 229) {
            e.stopPropagation();
            return;
          }
          if (!rows.length) return;
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault();
            const next = (active + (e.key === 'ArrowDown' ? 1 : -1) + rows.length) % rows.length;
            select(next);
            input.current?.focus({ preventScroll: true });
            list.current?.querySelector('#hit-' + next)?.scrollIntoView?.({ block: 'nearest' });
          } else if (e.key === 'Enter' && e.target === input.current && rows[active]) {
            e.preventDefault();
            go(rows[active].route);
          }
        }}
      >
        <input
          ref={input}
          className="input canon-search"
          data-initial-focus
          aria-label="关键词"
          aria-controls="search-hits"
          aria-autocomplete="list"
          aria-activedescendant={rows[active] ? 'hit-' + active : undefined}
          placeholder="输入篇名、字句或关键词"
          onCompositionStart={() => setComposing(true)}
          onCompositionEnd={() => setComposing(false)}
          value={q}
          onChange={(e) => set(e.target.value)}
        />
        {books && books.length > 1 && (
          <div role="group" aria-label="按典籍搜索" className="row book-filter">
            {[{ id: '', title: '全部' }, ...books].map((book) => (
              <button
                key={book.id}
                aria-pressed={book.id === bookId}
                onClick={() => {
                  setBook(book.id);
                  input.current?.focus();
                }}
              >
                {book.title}
              </button>
            ))}
          </div>
        )}
        {failed && (
          <div className="search-prompt" role="status">
            <strong>暂时无法搜索</strong>
            <B kind="soft" onClick={() => {
              retry(n => n + 1);
              input.current?.focus();
            }}>重新搜索</B>
          </div>
        )}
        {!failed && (!query || (result && !rows.length)) && (
          <div className="search-prompt" role="status">
            {query ? <SearchX aria-hidden /> : <BookOpen aria-hidden />}
            <strong>{query ? '没找到相符的内容' : bookId ? '在《' + books?.find(b => b.id === bookId)?.title + '》中查找' : '从一句原文开始'}</strong>
            <span>{query ? '试试只搜其中几个字，或换一个关键词。' : '可查找原文、我的白话、手记和课件。'}</span>
          </div>
        )}
        <div
          hidden={failed || !query || (!!result && !rows.length)}
          aria-busy={!!query && !result && !failed && !composing}
          className="canon-results"
          role="listbox"
          aria-label="搜索结果"
          id="search-hits"
          ref={list}
        >
          {rows.map(({ route, heading, snippet }, index) => (
            <div key={route.page + '-' + route.id} role="presentation">
              {heading && <h3>{heading}</h3>}
              <div
                role="option"
                id={'hit-' + index}
                aria-selected={active === index}
                onMouseMove={() => select(index)}
                onClick={() => go(route)}
              >
                {snippet}
                {active === index && <CornerDownLeft size={18} aria-hidden />}
              </div>
            </div>
          ))}
        </div>
        <footer className="row between">
          <span role="status">
            {rows.length ? '共 ' + rows.length + ' 条' : ''}
          </span>
          {result && !rows.length ? (
            <B kind="soft" onClick={() => {
              if (bookId) setBook('');
              else set('');
              input.current?.focus();
            }}>
              {bookId ? '在全部典籍中查找' : '清空重搜'}
            </B>
          ) : (
            <span>↑↓ 选条目 · Enter 直达 · Esc 关闭</span>
          )}
        </footer>
      </div>
    </Modal>
  );
}
