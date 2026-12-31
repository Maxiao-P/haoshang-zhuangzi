import { PaperSelect } from '../../components/PaperSelect';
import { useState } from 'react';
import { BookOpen, Plus, Save, Columns2 } from 'lucide-react';
import { B, toast, useTask } from '../../lib/ui';
import { callCommand } from '../../lib/tauriApi';
import { Annotations, renderEmphasis } from '../../components/Annotations';
import { ancientSource, plainSource } from '../../lib/sources';
import type { Reference, Source, Studio } from '../../types/contracts';
const preferenceKey = 'haoshang.studio.referenceTab';

export function References({
  data,
  memo,
  remember,
  entries,
  sources,
  passageId,
  add,
  points,
  close,
}: {
  data: Studio;
  memo: string;
  remember: (s: string) => void;
  entries: Reference[];
  sources: Source[];
  passageId: string;
  add: (r: Reference, s: Source) => void;
  points: (id: string, value: string) => void;
  close: () => void;
}) {
  const [active, pick] = useState(0),
    [compare, split] = useState(false),
    [second, pair] = useState(1),
    [form, expand] = useState(false),
    [source, select] = useState(sources.at(-1)?.id ?? '');
  const { run, busy } = useTask();
  const hasAncient = data.builtin_references.some((r) => r.kind === 'ancient_note');
  const hasScholar = data.builtin_references.some((r) => r.kind === 'scholar_translation');
  const labels = {
    plain: '通俗白话',
    ancient_note: '古注参考',
    scholar_translation: '名家对照',
    commentary: '章旨与详解',
    excerpts: '我的书摘',
  };
  type Tab = keyof typeof labels;
  const [tab, setTab] = useState<Tab>(() => {
    try {
      const preferred = localStorage.getItem(preferenceKey);
      if (preferred === 'ancient_note') return hasAncient ? preferred : 'plain';
      if (preferred === 'scholar_translation') return hasScholar ? preferred : 'plain';
      if (preferred === 'commentary' || preferred === 'plain') return preferred;
    } catch {
      // Storage may be disabled. Keep the usual first-open behavior.
    }
    return !data.builtin_references.length && !data.passage.builtin_plain && entries.length
      ? 'excerpts'
      : 'plain';
  });
  function show(next: Tab) {
    setTab(next);
    if (next === 'excerpts') return;
    try {
      localStorage.setItem(preferenceKey, next);
    } catch {
      // The current tab still works without persistent storage.
    }
  }
  const list = data.builtin_references.filter((r) => r.kind === tab);
  return (
    <section className="paper-surface pad stack">
      <h2>看懂意思</h2>
      <div className="tabs" role="group" aria-label="参考资料">
        {(Object.keys(labels) as Tab[]).map((kind) => {
          if (kind === 'ancient_note' && !hasAncient) return null;
          if (kind === 'scholar_translation' && hasAncient && !hasScholar) return null;
          return (
            <button key={kind} aria-pressed={tab === kind} onClick={() => show(kind)}>
              {labels[kind]}
            </button>
          );
        })}
      </div>
      <div key={tab} className="reference-body">
        {tab !== 'excerpts' ? (
          <>
            {tab === 'scholar_translation' && list.length > 0 && (
              <p className="wash quiet">
                仅供本机个人研学对照，按本节节选，不发送给 AI，也不导出至学员画面、PPTX 或讲义
              </p>
            )}
            {list.map((r) => (
              <article key={r.id} data-kind={r.kind}>
                <h3 className="source-credit">
                  <BookOpen size={17} aria-hidden />
                  <span>
                    {r.kind === 'ancient_note'
                      ? '古注来源 · ' + ancientSource(r)
                      : [r.author, r.source_title || (tab === 'plain' ? plainSource : '')]
                          .filter(Boolean)
                          .join(' · ')}
                  </span>
                </h3>
                <p className="prose zhuangzi-plain">{renderEmphasis(r.content)}</p>
              </article>
            ))}
            {!list.length &&
              (tab === 'plain' && data.passage.builtin_plain ? (
                <article>
                  <h3 className="source-credit">{plainSource}</h3>
                  <p className="prose zhuangzi-plain">{data.passage.builtin_plain}</p>
                </article>
              ) : tab === 'scholar_translation' ? (
                <div className="stack wash">
                  <p>本节暂未收录名家对照，可先参考通俗白话或添加书摘</p>
                  <div className="row">
                    <B kind="secondary" onClick={() => show('plain')}>
                      看通俗白话
                    </B>
                    <B
                      onClick={() => {
                        show('excerpts');
                        expand(true);
                      }}
                    >
                      添加书摘
                    </B>
                  </div>
                </div>
              ) : (
                <div className="stack wash">
                  <p>这一节还没有相关资料，可以添一则自己的书摘。</p>
                  <B onClick={() => { show('excerpts'); expand(true); }}>添加书摘</B>
                </div>
              ))}
            {tab === 'plain' && (
              <Annotations
                items={
                  list[0]?.annotations.length
                    ? list[0].annotations
                    : data.passage.builtin_annotations
                }
              />
            )}
          </>
        ) : (
          <>
            <div className="row actions">
              {entries.map((r, i) => (
                <B key={r.id} kind={active === i ? 'soft' : 'ghost'} onClick={() => pick(i)}>
                  {r.book_title}
                </B>
              ))}
              {entries.length > 1 && (
                <B icon={Columns2} onClick={() => split(!compare)}>
                  {compare ? '只看一家' : '对照两家'}
                </B>
              )}
            </div>
            {compare && entries.length > 2 && (
              <PaperSelect
                aria-label="第二条参考"
                value={String(second === active ? (active + 1) % entries.length : second)}
                onChange={(value) => pair(Number(value))}
                options={entries.flatMap((r, i) =>
                  i === active ? [] : [{ value: String(i), label: r.book_title }],
                )}
              />
            )}
            {(compare
              ? [
                  entries[active],
                  entries[second === active ? (active + 1) % entries.length : second],
                ]
              : [entries[active]]
            )
              .filter(Boolean)
              .map((r) => (
                <article className="stack" key={r.id}>
                  <strong>
                    {r.author}《{r.book_title}》 {r.page_ref}
                  </strong>
                  <p className="prose">{r.content}</p>
                  <label>
                    我记下的要点
                    <textarea
                      className="textarea"
                      value={r.key_points}
                      onChange={(e) => points(r.id, e.target.value)}
                    />
                  </label>
                  <B
                    icon={Save}
                    onClick={() =>
                      run(async () => {
                        await callCommand('update_reference_key_points', {
                          entryId: r.id,
                          keyPoints: r.key_points,
                        });
                        toast('要点已保存');
                      })
                    }
                  >
                    保存要点
                  </B>
                </article>
              ))}
            {!entries.length && !form && (
              <p className="quiet">手边的书里有哪句话能帮你读懂这一节？摘下来，连同书名一起存好。</p>
            )}
            <B icon={Plus} kind="secondary" onClick={() => expand(!form)}>
              {form ? '收起' : '添加手头书本摘录'}
            </B>
            {form && (
              <form
                className="stack"
                onSubmit={(e) => {
                  e.preventDefault();
                  const fields = new FormData(e.currentTarget),
                    get = (k: string) => String(fields.get(k) || '').trim();
                  run(async () => {
                    const s =
                      sources.find((x) => x.id === source) ??
                      (await callCommand('create_reference_source', {
                        author: get('author'),
                        bookTitle: get('book'),
                        sourceType: 'book',
                      }));
                    const r = await callCommand('upsert_reference_entry', {
                      input: {
                        passage_id: passageId,
                        source_id: s.id,
                        content: get('content'),
                        page_ref: get('page'),
                      },
                    });
                    add(r, s);
                    pick(entries.length);
                    select(s.id);
                    expand(false);
                    split(false);
                  });
                }}
              >
                <PaperSelect
                  aria-label="选择书目"
                  value={source}
                  onChange={select}
                  options={[{ value: '', label: '新建书目' }, ...sources.map(s => ({ value: s.id, label: s.book_title }))]}
                />
                {!source && (
                  <>
                    <input
                      className="input"
                      name="book"
                      required
                      aria-label="书名"
                      placeholder="书名"
                    />
                    <input className="input" name="author" aria-label="作者" placeholder="作者" />
                  </>
                )}
                <input className="input" name="page" aria-label="页码" placeholder="页码" />
                <textarea
                  required
                  className="textarea"
                  name="content"
                  aria-label="参考文字"
                  placeholder="粘贴或录入参考文字"
                />
                <B disabled={busy} type="submit">
                  保存参考资料
                </B>
              </form>
            )}
          </>
        )}
      </div>
      {tab !== 'excerpts' && (
        <label>
          我记下的要点
          <textarea
            rows={2}
            className="textarea"
            value={memo}
            placeholder="记下几个关键词…"
            onChange={(e) => remember(e.target.value)}
          />
        </label>
      )}
      <B kind="primary" onClick={close}>
        合上参考，用自己的话说 →
      </B>
    </section>
  );
}
