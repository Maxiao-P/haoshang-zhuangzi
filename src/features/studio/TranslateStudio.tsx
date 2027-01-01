import { registerPendingSave } from '../../lib/saveCoordinator';
import { Fragment, useState, useRef, useEffect } from 'react';
import { ArrowLeft, ChevronLeft, ChevronRight, Plus, BookOpen, History, Save, RotateCcw } from 'lucide-react';
import { formatPassageTitle } from '../reader/useReadingAnchor';
import {
  B,
  useNav,
  passageSource,
  useLoad,
  basket,
  fail,
  noteTypes,
  toast,
  useBeforeLeave,
} from '../../lib/ui';
import { callCommand } from '../../lib/tauriApi';
import { useDraftSave } from '../../lib/useDraftSave';
import { RubyPassageText } from '../../components/RubyPassageText';
import { NoteForm } from '../../components/QuickNoteModal';
import { References } from './References';
import { Assistant } from './Assistant';
import { useBookPosition } from '../reader/bookPosition';
import type { Chapter, Passage, Studio } from '../../types/contracts';
export function TranslateStudio({
  passageId,
  quote,
  focus,
}: {
  focus?: boolean;
  passageId: string;
  quote?: string;
}) {
  const { data, pending, error } = useLoad(
    () => callCommand('get_passage_studio', { passageId }),
    [passageId],
  );
  const chapters = useLoad(() => callCommand('list_chapters'));
  const chapterId = data?.passage.chapter_id;
  const detail = useLoad(async () => {
    if (!chapterId) return;
    return callCommand('get_chapter_detail', { chapterId });
  }, [chapterId]);
  const [mode, choose] = useState(focus ? 2 : innerWidth >= 1280 ? 3 : 1);
  const first = useRef(true);
  useEffect(() => {
    if (data && chapters.data) first.current = false;
  }, [data, chapters.data]);
  if (!chapters.data) return chapters.pending;
  // Leave the old layout painted but read-only until the new editor is ready.
  return data && !error ? (
    <Desk
      key={data.passage.id}
      turning={data.passage.id !== passageId}
      mode={mode}
      choose={choose}
      focus={!first.current || !!focus}
      passages={detail.data?.passages ?? []}
      retry={detail.error ? detail.reload : undefined}
      data={data}
      chapter={chapters.data?.find((c) => c.id === data.passage.chapter_id)}
      quote={quote}
    />
  ) : (
    pending
  );
}
const origins: Record<string, string> = {
  manual: '自己写的',
  autosave: '自动保存',
  ai_polish: '采用 AI 建议',
  restore: '恢复旧版',
};
function speakingEstimate(text: string) {
  const count = text.match(/[\p{L}\p{N}]/gu)?.length ?? 0;
  if (!count) return '';
  // 每分钟 180 字，每 30 字约十秒。
  const seconds = Math.max(1, Math.round(count / 30)) * 10;
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  const duration = [minutes && minutes + ' 分', rest && rest + ' 秒'].filter(Boolean).join(' ');
  return count + ' 字 · 口述约 ' + duration;
}

function Desk({
  turning,
  passages,
  retry,
  mode,
  choose,
  data,
  chapter,
  quote,
  focus,
}: {
  turning: boolean;
  passages: Passage[];
  retry?: () => void;
  mode: number;
  choose: (mode: number) => void;
  focus?: boolean;
  data: Studio;
  chapter?: Chapter;
  quote?: string;
}) {
  const { passage: p, interpretation: i } = data,
    passageId = p.id;
  const { go, revision } = useNav();
  const [entries, setEntries] = useState(data.reference_entries),
    [books, setBooks] = useState(data.reference_sources);
  const [value, set] = useState(i?.content ?? ''),
    [final, finish] = useState(i?.is_finalized ?? false),
    [remark, note] = useState(''),
    [versions, history] = useState(data.versions);
  const savePosition = useBookPosition(chapter, p.id);
  const name = chapter?.title;
  const book = chapter?.book_title;
  const location = [book !== name && book, name, '第' + p.order_index + '节', p.section_title]
    .filter(Boolean)
    .join(' · ');
  const writer = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (mode === 2 || (focus && mode === 3)) writer.current?.focus({ preventScroll: true });
  }, [mode]);
  const existing = data.notes.find((n) => n.tags.includes('化译要点'));
  const [memo, setMemo] = useState(existing?.content ?? '');
  const pointId = useRef(existing?.id);
  const pointsDraft = useDraftSave();
  function remember(content: string) {
    setMemo(content);
    pointsDraft.schedule(async () => {
      if (!content.trim()) {
        if (pointId.current) await callCommand('delete_note', { id: pointId.current });
        pointId.current = undefined;
        return;
      }
      const saved = await callCommand('upsert_note', {
        input: {
          id: pointId.current,
          passage_id: p.id,
          note_type: 'insight',
          title: '我记下的要点',
          tags: ['化译要点'],
          content,
          in_weekly_basket: existing?.in_weekly_basket ?? false,
        },
      });
      pointId.current = saved.id;
    });
  }
  const notes = useLoad(
    () => callCommand('list_notes', { filter: { passage_id: passageId } }),
    [revision],
  );
  const { status, schedule, flush, settled } = useDraftSave();
  const [dirty, mark] = useState(new Set<string>());
  async function savePoints() {
    return (await pointsDraft.settled()) && saveReferences();
  }
  useEffect(() => registerPendingSave(saveReferences), [entries, dirty]);
  async function saveReferences() {
    const save = entries.filter((r) => dirty.has(r.id));
    if (!save.length) return true;
    try {
      await Promise.all(
        save.map((r) =>
          callCommand('update_reference_key_points', { entryId: r.id, keyPoints: r.key_points }),
        ),
      );
      mark((current) => (current === dirty ? new Set() : current));
      return true;
    } catch (e) {
      fail(e);
      return false;
    }
  }
  const reflection = useRef({ dirty: false, saving: false });
  const desk = useRef<HTMLDivElement>(null);
  function ready() {
    if (reflection.current.saving) toast('手记正在保存，请稍候');
    else if (reflection.current.dirty) toast('体会还没保存，请先保存手记或清空内容');
    else if (remark.trim()) toast('备注还没保存，请先保存为一版或清空备注');
    else if (Array.from(desk.current?.querySelectorAll<HTMLInputElement>(
      '.reference-body form [name]') ?? []).some((field) => field.value.trim()))
      toast('书摘还没保存，请先保存参考资料或清空内容');
    else return true;
    return false;
  }
  // App.go awaits this guard before committing any route, including another section.
  async function saved() {
    const root = desk.current;
    if (!root || root.inert || !ready()) return false;
    root.inert = true;
    try {
      return (await settled()) && (await savePoints()) && (await savePosition());
    } finally {
      root.inert = false;
    }
  }
  useBeforeLeave(saved);
  const index = passages.findIndex((item) => item.id === passageId);
  const previous = passages[index - 1];
  const next = index < 0 ? undefined : passages[index + 1];
  function turn(target?: Passage) {
    if (target && !turning && !desk.current?.inert) go({ page: 'studio', id: target.id });
  }
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (!e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || e.isComposing || e.repeat ||
          e.defaultPrevented || document.querySelector('[role="dialog"], [role="listbox"]')) return;
      if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
      e.preventDefault();
      turn(e.key === 'ArrowUp' ? previous : next);
    }
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [previous, next, go, turning]);
  async function switchMode(next: number) {
    if (desk.current?.inert || !ready()) return;
    if (next !== mode && (await savePoints())) choose(next);
  }
  function change(
    content: string,
    done: boolean,
    originType = 'autosave',
    changeNote = '',
    before?: string,
  ) {
    set(content);
    finish(done);
    schedule(async () => {
      if (before?.trim())
        await callCommand('save_interpretation', {
          passageId,
          content: before,
          isFinalized: final,
          originType: 'manual',
          changeNote: originType === 'restore' ? '恢复旧版前' : '采用建议前',
        });
      await callCommand('save_interpretation', {
        passageId,
        content,
        isFinalized: done,
        originType,
        changeNote,
      });
      if (originType === 'manual') {
        note('');
        toast('白话已保存，相同正文会合并为一版');
      }
      history((await callCommand('get_passage_studio', { passageId })).versions);
    }, originType !== 'autosave');
  }
  return (
    <div className="translation stack" inert={turning} aria-busy={turning}>
      <div className="row between desk-tools">
        <div className="row return-group">
          <B
            kind="secondary"
            className="return-button"
            icon={ArrowLeft}
            onClick={() => go({ page: 'reader', id: p.id, chapter: p.chapter_id })}
          >
            返回研读
          </B>
          <div className="section-nav" role="group" aria-label="本篇切节">
            {retry ? <B onClick={retry}>重试</B> : [previous, next].map((target, i) => (
              <B key={i} icon={i ? ChevronRight : ChevronLeft}
                aria-label={i ? '下一节' : '上一节'}
                title={target ? formatPassageTitle(target.section_title, target.original) +
                  (i ? ' · Alt+↓' : ' · Alt+↑') : i ? '已是末节' : '已是首节'}
                disabled={!target} onClick={() => turn(target)} />
            ))}
          </div>
          <span className="ochre return-title" title={location}>
            {location}
          </span>
        </div>
        <div className="steps row" role="group" aria-label="研读步骤">
          {['① 读原文', '② 看懂意思', '③ 用自己的话说'].map((v, k) => (
            <Fragment key={k}>
              {k > 0 && <span aria-hidden="true" />}
              <B aria-pressed={(mode === 3 ? 1 : mode) === k} onClick={() => switchMode(k)}>
                {v}
              </B>
            </Fragment>
          ))}
        </div>
        <div className="row layout-options">
          {['双栏专注', '宽屏三栏'].map((v, i) => (
            <B
              key={i}
              aria-pressed={(mode === 3) === !!i}
              kind={(mode === 3) === !!i ? 'soft' : 'ghost'}
              onClick={() => switchMode(i ? 3 : 1)}
            >
              {v}
            </B>
          ))}
        </div>
        <div className="row save-group">
          <B
            className="save"
            onClick={() => {
              void flush();
              void pointsDraft.flush();
            }}
          >
            {pointsDraft.status !== '已自动保存 ✓' ? pointsDraft.status : status}
          </B>
          <B
            icon={Plus}
            kind="secondary"
            onClick={() =>
              basket(p.id, value.trim() || p.original, value.trim() ? 'insight' : 'quote').catch(
                fail,
              )
            }
          >
            放入备课篮
          </B>
        </div>
      </div>
      <div ref={desk} className={'desk mode' + mode}>
        <section className="paper-surface pad stack">
          <h2>{book}原文</h2>
          <RubyPassageText passage={p} />
          {quote && <div className="wash">刚才选读　{quote}</div>}
          {mode === 2 ? (
            <>
              {(memo || entries.some((r) => r.key_points)) && <h3>我记下的要点</h3>}
              {memo && <p className="prose">{memo}</p>}
              {entries
                .filter((r) => r.key_points)
                .map((r) => (
                  <p className="prose" key={r.id}>
                    {r.key_points}
                  </p>
                ))}
              <B icon={BookOpen} kind="secondary" onClick={() => switchMode(1)}>
                重新翻开参考书
              </B>
            </>
          ) : (
            <>
              {!!p.ruby_items.length && <h3>本段字词简释</h3>}
              {!!p.ruby_items.length && (
                <dl className="ruby-glossary">
                  {p.ruby_items.map((r) => (
                    <div key={r.term}>
                      <dt>{r.term}</dt>
                      <dd lang="zh-Latn">{r.pinyin}</dd>
                      <dd>{r.gloss}</dd>
                    </div>
                  ))}
                </dl>
              )}
            </>
          )}
        </section>
        {(mode === 1 || mode === 3) && (
          <References
            data={data}
            memo={memo}
            remember={remember}
            entries={entries}
            sources={books}
            passageId={p.id}
            close={() => switchMode(2)}
            add={(r, s) => {
              setEntries((a) => [...a, r]);
              if (!books.some((b) => b.id === s.id)) setBooks([...books, s]);
            }}
            points={(id, key_points) => {
              mark(new Set(dirty).add(id));
              setEntries((a) => a.map((r) => (r.id === id ? { ...r, key_points } : r)));
            }}
          />
        )}
        {mode >= 2 && (
          <section className="paper-surface pad stack draft-sheet">
            <h2>我的白话与体会</h2>

            <label className="draft-prompt">
              如果现在有位朋友坐在你面前，你会怎么告诉她这段话的意思？
              <textarea
                className="textarea writing"
                rows={7}
                ref={writer}
                placeholder="从第一句话写起…"
                aria-label="我的白话"
                value={value}
                onChange={(e) => change(e.target.value, final)}
              />
            </label>
            <div className="draft-meta" title="按每分钟 180 字估算，不计标点与空格">{speakingEstimate(value)}</div>
            <div className="row draft-version">
              <input
                aria-label="简短备注"
                className="input flex"
                value={remark}
                onChange={(e) => note(e.target.value)}
                placeholder="简短备注（可选）"
              />
              <B
                kind="soft"
                icon={Save}
                disabled={!value.trim()}
                onClick={() => change(value, final, 'manual', remark)}
              >
                保存为一版
              </B>
            </div>
            <label className="draft-final">
              <input
                type="checkbox"
                checked={final}
                disabled={!value.trim() && !final}
                onChange={(e) => change(value, e.target.checked, 'manual', remark)}
              />
              标记已定稿
            </label>

            <details className="draft-history">
              <summary>
                <History size={18} /> 以前的我怎么理解
              </summary>
              {!versions.length && <p>写下白话后，这里会留下每一版。</p>}
              {versions.map((v) => (
                <article key={v.id} className="wash">
                  <strong>
                    {new Date(v.created_at).toLocaleString()} ·{' '}
                    {origins[v.origin_type] ?? v.origin_type}
                  </strong>
                  <p>{v.change_note}</p>
                  <p className="prose">{v.content}</p>
                  <B
                    icon={RotateCcw}
                    onClick={() =>
                      change(v.content, v.is_finalized, 'restore', '恢复于 ' + v.created_at, value)
                    }
                  >
                    恢复旧版
                  </B>
                </article>
              ))}
            </details>
            <header className="reflection">
              <h2>我的体会与生活案例</h2>
              <p>和今天的生活联系起来</p>
            </header>
            <NoteForm
              inline
              onDraft={(dirty, saving) => { reflection.current = { dirty, saving }; }}
              passage={p.id}
              source={passageSource(name, p, book)}
              saved={notes.reload}
            />
            {(notes.data ?? data.notes)
              .filter((n) => !n.tags.includes('化译要点'))
              .map((n) => (
                <div className="wash prose" key={n.id}>
                  <strong>{noteTypes[n.note_type]}　</strong>
                  {n.content}
                </div>
              ))}
            <hr />
            <Assistant
              builtins={data.builtin_references}
              original={p.original}
              entries={entries}
              value={value}
              adopt={(v) => change(v, false, 'ai_polish', 'AI 口语建议', value)}
            />
          </section>
        )}
      </div>
    </div>
  );
}
