import { useEffect, useState } from 'react';
import { Modal, useLoad, workTitle, useNav, formatNoteSource, fail, type Route } from '../lib/ui';
import { callCommand } from '../lib/tauriApi';
import type { Search } from '../types/contracts';
export function GlobalSearchModal({ close }: { close: () => void }) {
  const { data: books } = useLoad(() => callCommand('list_books'));
  const [bookId, setBook] = useState('');
  const [q, set] = useState(''),
    [result, show] = useState<Search>();
  const { go } = useNav();
  useEffect(() => {
    let active = true;
    show(undefined);
    const t = setTimeout(() => {
      if (q.trim())
        callCommand('global_search', { query: q.trim(), bookId: bookId || undefined })
          .then((r) => {
            if (active) show(r);
          })
          .catch(fail);
    }, 250);
    return () => {
      active = false;
      clearTimeout(t);
    };
  }, [q, bookId]);
  function hit(route: Route, text: string, source = '') {
    const start = Math.max(0, text.indexOf(q.trim()) - 20);
    return (
      <button className="line" key={route.id} onClick={() => go(route)}>
        {source && <strong className="hit-source">{source}</strong>}
        {start ? '…' : ''}
        {text.slice(start, start + 105)}
        {text.length > start + 105 ? '…' : ''}
      </button>
    );
  }
  return (
    <Modal instant title="搜索书房" close={close}>
      <input
        className="input canon-search"
        data-initial-focus
        aria-label="关键词"
        placeholder="输入篇名、字句或关键词"
        value={q}
        onChange={(e) => set(e.target.value)}
      />
      {books && books.length > 1 && (
        <div role="group" aria-label="按典籍搜索" className="row book-filter">
          {[{ id: '', title: '全部' }, ...books].map((book) => (
            <button
              key={book.id}
              aria-pressed={book.id === bookId}
              onClick={() => setBook(book.id)}
            >
              {book.title}
            </button>
          ))}
        </div>
      )}
      {result && (
        <div className="stack canon-results">
          <h3 aria-live="polite">原文 · {result.passages.length}</h3>
          {result.passages.map((p) =>
            hit(
              { page: 'reader', id: p.id, chapter: p.chapter_id },
              p.original,
              ['《' + workTitle(p.book_title, p.chapter_title) + '》', p.section_title]
                .filter(Boolean)
                .join(' · '),
            ),
          )}
          <h3>我的白话 · {result.interpretations.length}</h3>
          {result.interpretations.map((i) => hit({ page: 'studio', id: i.passage_id }, i.content))}
          <h3>手记 · {result.notes.length}</h3>
          {result.notes.map((n) =>
            hit(
              { page: 'notes', id: n.id },
              [n.title, n.content].filter(Boolean).join(' '),
              formatNoteSource(n),
            ),
          )}
          <h3>课件讲堂 · {result.lessons.length}</h3>
          {result.lessons.map((l) =>
            hit(
              { page: l.status === 'completed' ? 'lesson' : 'slides', id: l.id },
              l.lesson_date + ' ' + l.title,
            ),
          )}
        </div>
      )}
    </Modal>
  );
}
