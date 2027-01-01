import { PaperSelect } from '../../components/PaperSelect';
import { useMemo, useState } from 'react';
import { PenLine, Copy, Search, ArrowRight, BookOpen, Trash2, ShoppingBasket, X } from 'lucide-react';
import { B, useNav, formatNoteSource, noteTypes, useLoad, toast, fail } from '../../lib/ui';
import { callCommand } from '../../lib/tauriApi';
import { ShareSelection } from './ShareSelection';
import { copyJournal, copyOutline } from './outline';
import { ART } from '../../assets/art/manifest';
export function NotesView({ id }: { id?: string }) {
  const { open, go, revision } = useNav(),
    [type, choose] = useState(id === 'basket' ? 'basket' : ''),
    [q, set] = useState('');
  const [sharing, share] = useState(false);
  const [bookId, setBook] = useState('');
  const [tag, setTag] = useState('');
  const { data: books } = useLoad(() => callCommand('list_books'));
  const [refresh, setRefresh] = useState(0);
  const all = useLoad(() => callCommand('list_notes', { filter: {} }), [revision, refresh]);
  const scoped = useLoad(async () => {
    if (!q && !bookId) return;
    return {
      q,
      bookId,
      notes: await callCommand('list_notes', {
        filter: { book_id: bookId || undefined, query: q || undefined },
      }),
    };
  }, [q, bookId, revision, refresh]);
  const filtered = !!(q || bookId);
  const { pending, error } = filtered ? scoped : all;
  // Keep the index and open entries in place until the first search resolves.
  const loaded = filtered && scoped.data ? scoped.data.notes : all.data;
  const reload = () => setRefresh((n) => n + 1);
  const popular = useMemo(() => {
    const counts = new Map<string, number>();
    for (const note of all.data ?? []) {
      for (const name of new Set(note.tags)) {
        if (name.trim()) counts.set(name, (counts.get(name) ?? 0) + 1);
      }
    }
    return [...counts].sort((a, b) => b[1] - a[1]).slice(0, 8);
  }, [all.data]);
  const data = tag ? loaded?.filter((n) => n.tags.includes(tag)) : loaded;
  function chip(name: string, count?: number) {
    return (
      <button key={name} className="journal-tag" aria-pressed={tag === name}
        title={count ? '#' + name + ' · ' + count + ' 则' : '#' + name}
        onClick={() => setTag(tag === name ? '' : name)}>
        #{name}
      </button>
    );
  }
  const filtering = filtered && (scoped.data?.q !== q || scoped.data?.bookId !== bookId);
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
        <B icon={PenLine} kind="primary" onClick={() => open('quick')}>
          随手记一句
        </B>
        <div className="journal-filter">
          <Search size={18} aria-hidden />
          <input
            className="input"
            type="search"
            aria-label="筛选手记"
            placeholder="搜索手记、标签"
            value={q}
            onChange={(e) => set(e.target.value)}
          />
        </div>
        {books && books.length > 1 && (
          <PaperSelect
            aria-label="按典籍筛选手记"
            value={bookId}
            onChange={setBook}
            options={[
              { value: '', label: '全部典籍' },
              ...books.map((b) => ({ value: b.id, label: b.title })),
            ]}
          />
        )}
        <nav aria-label="手记目录">
          {Object.entries(categories).map(([k, v]) => (
            <B
              key={k}
              aria-pressed={k === type}
              kind={k === type ? 'soft' : 'ghost'}
              onClick={() => choose(k)}
            >
              {k === 'basket' && <ShoppingBasket size={18} aria-hidden />}
              {v}
              <small>{matches(k).length}</small>
            </B>
          ))}
        </nav>
        {popular.length > 0 && (
          <section className="journal-tags" aria-label="常用标签">
            <h3>常用标签</h3>
            <div className="row">{popular.map(([name, count]) => chip(name, count))}</div>
          </section>
        )}
      </aside>
      <section className="journal-pages" key={JSON.stringify([type, tag])}>
        <header className="row between journal-heading">
          <div className="row">
            <h2>{categories[type]}</h2>
            {data && <small>共 {notes.length} 则</small>}
            {tag && (
              <B className="current-tag" onClick={() => setTag('')} title="取消标签筛选">
                <span>当前标签：#{tag}</span><X size={16} aria-hidden />
              </B>
            )}
          </div>
          {type !== 'basket' && notes.length > 0 && (
            <B kind="soft" disabled={filtering || !!error} icon={Copy}
              onClick={() => copyJournal(days, notes.length)}>
              复制手札
            </B>
          )}
          {type === 'basket' && notes.length > 0 && (
            <div className="row">
              <B
                kind="soft"
                disabled={filtering || !!error}
                icon={Copy}
                onClick={() => copyOutline(notes)}
              >
                复制分享提纲{(q || bookId || tag) && '（筛选结果）'}
              </B>
              {notes.length > 1 && (
                <B disabled={filtering || !!error} onClick={() => share(true)}>挑几则分享</B>
              )}
              {sharing && <ShareSelection notes={notes} close={() => share(false)} />}
              <B className="accent" onClick={() => go({ page: 'lesson' })}>
                去备课 →
              </B>
            </div>
          )}
        </header>
        {!data || error ? (
          pending
        ) : !notes.length ? (
          <div className="empty" role="status">
            <img
              width="280" height="280"
              src={type === 'basket' && !q ? ART.emptyBasket : ART.emptyFish}
              alt=""
            />
            {q || bookId || tag || (type && type !== 'basket') ? (
              <>
                <p>没找到相符的手记。换个词，或翻翻全部手记。</p>
                <B
                  onClick={() => {
                    set('');
                    setBook('');
                    setTag('');
                    choose('');
                  }}
                >
                  查看全部手记
                </B>
              </>
            ) : type === 'basket' ? (
              <>
                <h3>本周备课篮还是空的</h3>
                <p>{data.length ? '从手记里挑几则想和大家聊的，放进备课篮。' : '先记下想和大家聊的一句话，保存时勾选放进备课篮。'}</p>
                {data.length ? (
                  <B kind="soft" onClick={() => choose('')}>去挑手记</B>
                ) : (
                  <B kind="soft" onClick={() => open('quick')}>写一则手记</B>
                )}
              </>
            ) : (
              <>
                <h3>还没有手记</h3>
                <p>写下今天读到的一句话，或是它让你想起的一件小事。</p>
                <B kind="soft" onClick={() => open('quick')}>
                  写第一则手记
                </B>
              </>
            )}
          </div>
        ) : (
          Array.from(days, ([day, items]) => (
            <section className="journal-day" key={day}>
              <h3>{day.replace('星期', ' 星期')}</h3>
              {items.map((n) => (
                <article
                  ref={(el) => {
                    if (el && id === n.id) el.scrollIntoView?.({ block: 'center' });
                  }}
                  className="journal-entry"
                  data-type={n.note_type}
                  key={n.id}
                >
                  <div className="row journal-meta">
                    <strong>{n.note_type === 'quote' ? '金句' : noteTypes[n.note_type]}</strong>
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
                        <ArrowRight size={16} aria-hidden />
                      </B>
                    )}
                    <time dateTime={n.updated_at}>
                      {new Date(n.updated_at).toLocaleTimeString('zh-CN', {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </time>
                  </div>
                  {n.title && <h4>{n.title}</h4>}
                  <div className="prose">{n.content}</div>
                  <footer className="row">
                    {[...new Set(n.tags)].filter((name) => name.trim()).map((name) => chip(name))}
                    <div className="row journal-actions">
                      <B icon={PenLine} onClick={() => open('quick', { note: n })}>
                        编辑
                      </B>
                      <B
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
                  </footer>
                </article>
              ))}
            </section>
          ))
        )}
      </section>
    </div>
  );
}
