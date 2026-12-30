import { useEffect, useState } from 'react';
import { Modal, useNav, formatNoteSource, fail, type Route } from '../lib/ui';
import { callCommand } from '../lib/tauriApi';
import type { Search } from '../types/contracts';
export function GlobalSearchModal({ close }: { close: () => void }) {
  const [q, set] = useState(''),
    [result, show] = useState<Search>();
  const { go } = useNav();
  useEffect(() => {
    let active = true;
    show(undefined);
    const t = setTimeout(() => {
      if (q.trim())
        callCommand('global_search', { query: q.trim() })
          .then((r) => {
            if (active) show(r);
          })
          .catch(fail);
    }, 250);
    return () => {
      active = false;
      clearTimeout(t);
    };
  }, [q]);
  function hit(route: Route, text: string) {
    const start = Math.max(0, text.indexOf(q) - 20);
    return (
      <button className="line" key={route.id} onClick={() => go(route)}>
        {start ? '…' : ''}
        {text.slice(start, start + 105)}
        {text.length > start + 105 ? '…' : ''}
      </button>
    );
  }
  return (
    <Modal instant title="搜索书房" close={close}>
      <input
        className="input"
        data-initial-focus
        aria-label="关键词"
        placeholder="输入篇名、字句或关键词"
        value={q}
        onChange={(e) => set(e.target.value)}
      />
      {result && (
        <>
          <h3>原文 · {result.passages.length}</h3>
          {result.passages.map((p) =>
            hit(
              { page: 'reader', id: p.id, chapter: p.chapter_id },
              p.chapter_title + ' · ' + p.section_title + ' ' + p.original,
            ),
          )}
          <h3>我的白话 · {result.interpretations.length}</h3>
          {result.interpretations.map((i) => hit({ page: 'studio', id: i.passage_id }, i.content))}
          <h3>手记 · {result.notes.length}</h3>
          {result.notes.map((n) =>
            hit(
              { page: 'notes', id: n.id },
              [formatNoteSource(n), n.title, n.content].filter(Boolean).join(' '),
            ),
          )}
          <h3>课件讲堂 · {result.lessons.length}</h3>
          {result.lessons.map((l) =>
            hit(
              { page: l.status === 'completed' ? 'lesson' : 'slides', id: l.id },
              l.lesson_date + ' ' + l.title,
            ),
          )}
        </>
      )}
    </Modal>
  );
}
