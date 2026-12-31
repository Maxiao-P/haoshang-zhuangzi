import { useState } from 'react';
import { PenLine, Plus, BookOpen, Trash2, ShoppingBasket } from 'lucide-react';
import { B, useNav, formatNoteSource, noteTypes, useLoad, toast, fail } from '../../lib/ui';
import { callCommand } from '../../lib/tauriApi';
import { ART } from '../../assets/art/manifest';
export function NotesView({ id }: { id?: string }) {
  const { open, go, revision } = useNav(),
    [type, choose] = useState(id === 'basket' ? 'basket' : ''),
    [q, set] = useState('');
  const [bookId, setBook] = useState('');
  const { data: books } = useLoad(() => callCommand('list_books'));
  const { data, pending, reload } = useLoad(
    () =>
      callCommand('list_notes', {
        filter: { book_id: bookId || undefined, query: q || undefined },
      }),
    [q, bookId, revision],
  );
  const categories: Record<string, string> = { '': '全部手记', basket: '本周备课篮', ...noteTypes };
  const matches = (key: string) =>
    (data ?? []).filter((n) =>
      key === 'basket' ? n.in_weekly_basket : !key || n.note_type === key,
    );
  const notes = matches(type).sort((a, b) => b.updated_at.localeCompare(a.updated_at));
  const days = new Map<string, typeof notes>();
  for (const n of notes) {
    const day = new Date(n.updated_at).toLocaleDateString('zh-CN', { dateStyle: 'full' });
    if (!days.has(day)) days.set(day, []);
    days.get(day)!.push(n);
  }
  return (
    <div className="journal">
      <aside className="stack">
        <h1>我的手记</h1>
        <B icon={Plus} kind="primary" onClick={() => open('quick')}>
          随手记一句
        </B>
        <input
          className="input"
          type="search"
          aria-label="筛选手记"
          placeholder="按关键词筛选手记"
          value={q}
          onChange={(e) => set(e.target.value)}
        />
        {books && books.length > 1 && (
          <select
            className="select"
            aria-label="按典籍筛选手记"
            value={bookId}
            onChange={(e) => setBook(e.target.value)}
          >
            <option value="">全部典籍</option>
            {books.map((b) => (
              <option key={b.id} value={b.id}>
                {b.title}
              </option>
            ))}
          </select>
        )}
        <nav>
          {Object.entries(categories).map(([k, v]) => (
            <B
              key={k}
              aria-pressed={k === type}
              kind={k === type ? 'soft' : 'ghost'}
              onClick={() => choose(k)}
            >
              {v}
              <small>{matches(k).length}</small>
            </B>
          ))}
        </nav>
      </aside>
      <section className="journal-pages" key={type}>
        <h2>{categories[type]}</h2>
        {!data ? (
          pending
        ) : !notes.length ? (
          <div className="empty">
            <img
              width="280"
              src={type === 'basket' && !q ? ART.emptyBasket : ART.emptyFish}
              alt=""
            />
            {q || bookId || (type && type !== 'basket') ? (
              <>
                没有找到相符的手记
                <B
                  onClick={() => {
                    set('');
                    setBook('');
                    choose('');
                  }}
                >
                  查看全部手记
                </B>
              </>
            ) : type === 'basket' ? (
              <>
                本周备课篮还是空的
                <B onClick={() => go({ page: 'reader' })}>去研读，挑一句放入备课篮</B>
              </>
            ) : (
              <>
                还没有手记<B onClick={() => open('quick')}>写第一篇手记</B>
              </>
            )}
          </div>
        ) : (
          Array.from(days, ([day, items]) => (
            <section key={day}>
              <h3 className="rule">{day}</h3>
              <div className="note-grid">
                {items.map((n) => (
                  <article
                    ref={(el) => {
                      if (el && id === n.id) el.scrollIntoView?.({ block: 'center' });
                    }}
                    className="paper-surface pad stack"
                    key={n.id}
                  >
                    <div className="row between">
                      <strong className="accent">
                        {noteTypes[n.note_type]}　{n.title}
                      </strong>
                      {new Date(n.updated_at).toLocaleTimeString()}
                    </div>
                    {n.passage_id && (
                      <B
                        className="note-source"
                        icon={BookOpen}
                        onClick={() =>
                          go({
                            page: 'reader',
                            chapter: n.chapter_id ?? undefined,
                            id: n.passage_id!,
                          })
                        }
                      >
                        {formatNoteSource(n) ? '出自 · ' + formatNoteSource(n) : '回到原文'}
                      </B>
                    )}
                    <div className="prose zhuangzi-plain">{n.content}</div>
                    <div className="row">
                      <B
                        kind="soft"
                        icon={ShoppingBasket}
                        onClick={() =>
                          callCommand('toggle_note_basket', {
                            id: n.id,
                            inWeeklyBasket: !n.in_weekly_basket,
                          })
                            .then(() => {
                              reload();
                              if (n.in_weekly_basket)
                                toast('已移出本周备课篮', {
                                  label: '撤销',
                                  onClick: () => {
                                    callCommand('toggle_note_basket', {
                                      id: n.id,
                                      inWeeklyBasket: true,
                                    })
                                      .then(reload)
                                      .catch(fail);
                                  },
                                });
                            })
                            .catch(fail)
                        }
                      >
                        {n.in_weekly_basket ? '移出' : '放入'}本周备课篮
                      </B>
                      <B icon={PenLine} onClick={() => open('quick', { note: n })}>
                        编辑
                      </B>
                      <B
                        icon={Trash2}
                        onClick={() => {
                          if (confirm('确定删除这条手记？'))
                            callCommand('delete_note', { id: n.id }).then(reload).catch(fail);
                        }}
                      >
                        删除
                      </B>
                    </div>
                  </article>
                ))}
              </div>
            </section>
          ))
        )}
      </section>
    </div>
  );
}
