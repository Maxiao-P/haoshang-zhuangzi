import { useState } from 'react';
import { BookOpen, Plus, Save, Columns2 } from 'lucide-react';
import { B, toast, useTask } from '../../lib/ui';
import { callCommand } from '../../lib/tauriApi';
import { Annotations, renderEmphasis } from '../../components/Annotations';
import { plainSource } from '../../lib/sources';
import type { Reference, Source, Studio } from '../../types/contracts';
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
  const [tab, show] = useState(
    !data.builtin_references.length && !data.passage.builtin_plain && entries.length ? 3 : 0,
  );
  const list = data.builtin_references.filter((r) =>
    tab === 0
      ? r.kind === 'plain'
      : tab === 1
        ? r.kind === 'scholar_translation'
        : ['commentary', 'ancient_note'].includes(r.kind),
  );
  return (
    <section className="paper-surface pad stack">
      <h2>看懂意思</h2>
      <div className="tabs">
        {['通俗白话', '名家对照', '章旨与详解', '我的书摘'].map((v, i) => (
          <button key={v} aria-pressed={tab === i} onClick={() => show(i)}>
            {v}
          </button>
        ))}
      </div>
      <div key={tab} className="reference-body">
        {tab !== 3 ? (
          <>
            {tab === 1 && list.length > 0 && (
              <p className="wash quiet">
                仅供本机个人研学对照，按本节节选，不发送给 AI，也不导出至学员画面、PPTX 或讲义
              </p>
            )}
            {list.map((r) => (
              <article key={r.id}>
                <h3 className="source-credit">
                  <BookOpen size={17} aria-hidden />
                  <span>
                    {r.author ? r.author + ' · ' : ''}
                    {r.source_title || (tab === 0 ? plainSource : '')}
                  </span>
                </h3>
                <p className="prose zhuangzi-plain">{renderEmphasis(r.content)}</p>
              </article>
            ))}
            {!list.length &&
              (tab === 0 && data.passage.builtin_plain ? (
                <article>
                  <h3 className="source-credit">{plainSource}</h3>
                  <p className="prose zhuangzi-plain">{data.passage.builtin_plain}</p>
                </article>
              ) : tab === 1 ? (
                <div className="stack wash">
                  <p>本节暂未收录名家对照，可先参考通俗白话或添加手头书本摘录</p>
                  <div className="row">
                    <B kind="secondary" onClick={() => show(0)}>
                      看通俗白话
                    </B>
                    <B
                      onClick={() => {
                        show(3);
                        expand(true);
                      }}
                    >
                      添加书摘
                    </B>
                  </div>
                </div>
              ) : (
                <p>本节暂无相关资料。</p>
              ))}
            {tab === 0 && (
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
              <select
                className="select"
                aria-label="第二条参考"
                value={second === active ? (active + 1) % entries.length : second}
                onChange={(e) => pair(Number(e.target.value))}
              >
                {entries.map(
                  (r, i) =>
                    i !== active && (
                      <option value={i} key={r.id}>
                        {r.book_title}
                      </option>
                    ),
                )}
              </select>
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
                <select
                  aria-label="选择书目"
                  className="select"
                  value={source}
                  onChange={(e) => select(e.target.value)}
                >
                  <option value="">新建书目</option>
                  {sources.map((s) => (
                    <option value={s.id} key={s.id}>
                      {s.book_title}
                    </option>
                  ))}
                </select>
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
      {tab !== 3 && (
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
