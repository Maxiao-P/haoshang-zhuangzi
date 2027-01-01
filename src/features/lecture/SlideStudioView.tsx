import { useFilm } from './useFilm';
import { PaperSelect } from '../../components/PaperSelect';
import { ArchiveLessonModal } from './ArchiveLessonModal';
import { useRef, useEffect, useState } from 'react';
import {
  ArrowLeft,
  Play,
  FileDown,
  Plus,
  Copy,
  ArrowUp,
  ArrowDown,
  Trash2,
  LockKeyhole,
  PanelRightOpen,
} from 'lucide-react';
import { toast, B, useNav, useLoad, useBeforeLeave, useTask, Modal } from '../../lib/ui';
import { callCommand } from '../../lib/tauriApi';
import { useDraftSave } from '../../lib/useDraftSave';
import { isPublicBlock } from '../../lib/handoutExport';
import type { Block, LessonDetail, SlideLayout, Passage } from '../../types/contracts';
import { useSettingsStore } from '../../stores/useSettingsStore';
import { SlideRenderer, longPageParts, layouts, themes } from './SlideRenderer';
import { Materials } from './Materials';
import { fields } from './lessonData';
import { HandoutPreviewModal } from './HandoutPreviewModal';
import { ExportDialog } from './ExportDialog';
const priorities = { must: '必讲', optional: '有时间再讲', next_time: '留到下次' };
const kinds: Record<SlideLayout, string> = {
  cover: 'heading',
  plain: 'interpretation',
  quote: 'quote',
  original: 'original',
  question: 'question',
  story: 'life_case',
  compare: 'insight',
  summary: 'summary',
};
export function SlideStudioView({ lessonId }: { lessonId: string }) {
  const { data, pending } = useLoad(
    () => callCommand('get_lesson_detail', { lessonId }),
    [lessonId],
  );
  const { go } = useNav();
  return data && data.lesson.status !== 'completed' ? (
    <Editor key={lessonId} detail={data} />
  ) : (
    <>
      <B
        kind="secondary"
        className="return-button"
        icon={ArrowLeft}
        onClick={() => go({ page: 'lesson' })}
      >
        返回课件讲堂
      </B>
      {data ? '本课已归档' : pending}
    </>
  );
}
function Editor({ detail }: { detail: LessonDetail }) {
  const { go } = useNav(),
    { run, busy } = useTask(),
    meta = useDraftSave(),
    draft = useDraftSave();
  const [lesson, update] = useState(detail.lesson),
    [blocks, set] = useState(detail.blocks),
    [index, select] = useState(0);
  const [drawer, toggle] = useState(innerWidth >= 1200),
    [modal, open] = useState(''),
    [core, expand] = useState(false);
  const b = blocks[index],
    lessonId = lesson.id,
    close = () => open('');
  const film = useFilm(busy, blocks, b?.id);
  const ruby = useSettingsStore((s) => s.settings.show_ruby);
  const status =
    [meta.status, draft.status].find((s) => s.includes('失败')) ??
    [meta.status, draft.status].find((s) => s.includes('正在')) ??
    draft.status;
  async function saved() {
    return (await meta.settled()) && (await draft.settled());
  }
  useBeforeLeave(saved);
  function after(job: () => unknown) {
    run(async () => {
      if (await saved()) await job();
    });
  }
  function change(patch: Partial<Block>) {
    const next = { ...b, ...patch };
    set(blocks.map((item, i) => (index === i ? next : item)));
    draft.schedule(() => callCommand('upsert_lesson_block', { input: fields(next) }));
  }
  function rename(patch: Partial<typeof lesson>) {
    const next = { ...lesson, ...patch };
    update(next);
    const { id, title, lesson_date, core_takeaway } = next;
    meta.schedule(() =>
      callCommand('update_lesson', { input: { id, title, lesson_date, core_takeaway } }),
    );
  }
  async function refresh(id?: string) {
    const data = await callCommand('get_lesson_detail', { lessonId });
    film.capture();
    film.focusPage();
    set(data.blocks);
    select(
      Math.max(
        0,
        id ? data.blocks.findIndex((x) => x.id === id) : Math.min(index, data.blocks.length - 1),
      ),
    );
    close();
  }
  function add(layout: SlideLayout, copy = false) {
    after(async () => {
      const input = copy
        ? { ...fields(b), id: undefined, order_index: undefined }
        : {
            lesson_id: lessonId,
            layout,
            title: layout === 'cover' ? lesson.title : '',
            content: '',
            priority: 'must' as const,
            block_type: kinds[layout],
            show_in_handout: true,
            bg_theme:
              layout === 'cover' || layout === 'story'
                ? ('pine_branch' as const)
                : ('paper_plain' as const),
          };
      const created = await callCommand('upsert_lesson_block', { input });
      if (copy && index < blocks.length - 1) {
        const blockIds = blocks.map((x) => x.id);
        blockIds.splice(index + 1, 0, created.id);
        await callCommand('reorder_lesson_blocks', { lessonId, blockIds });
      }
      await refresh(created.id);
    });
  }
  const parts = b && longPageParts(b);
  function splitPage() {
    if (!parts) return;
    after(async () => {
      // Save the continuation before shortening the original.
      const created = await callCommand('upsert_lesson_block', {
        input: {
          ...fields(b),
          id: undefined,
          order_index: undefined,
          content: parts[1],
          speaker_notes: '',
        },
      });
      try {
        const blockIds = blocks.map((x) => x.id);
        blockIds.splice(index + 1, 0, created.id);
        await callCommand('reorder_lesson_blocks', { lessonId, blockIds });
        await callCommand('upsert_lesson_block', { input: { ...fields(b), content: parts[0] } });
      } finally {
        await refresh(b.id);
      }
    });
  }
  const undo = useRef<((page: Block, i: number) => void) | null>(null);
  useEffect(() => {
    undo.current = (page, i) =>
      after(async () => {
        const restored = await callCommand('upsert_lesson_block', {
          input: { ...fields(page), id: undefined, order_index: undefined },
        });
        const blockIds = blocks.map((x) => x.id);
        blockIds.splice(i, 0, restored.id);
        await callCommand('reorder_lesson_blocks', { lessonId, blockIds });
        await refresh(restored.id);
      });
    return () => {
      undo.current = null;
    };
  });
  function move(step: number) {
    after(async () => {
      const ids = blocks.map((x) => x.id);
      ids.splice(index, 1);
      ids.splice(index + step, 0, b.id);
      await callCommand('reorder_lesson_blocks', { lessonId, blockIds: ids });
      await refresh(b.id);
    });
  }
  function insert(text: string, personal: boolean, p?: Passage) {
    if (!b) return;
    const key = personal ? 'speaker_notes' : 'content';
    change({
      [key]: [b[key], text].filter(Boolean).join('\n'),
      ...(p && !personal && b.layout !== 'compare'
        ? {
            passage_id: p.id,
            ruby_items: p.ruby_items,
            layout: 'original',
            block_type: b.block_type === 'reminder' ? 'reminder' : 'original',
          }
        : {}),
    });
  }
  return (
    <div className="workspace">
      <header className="toolbar" inert={busy}>
        <B
          kind="secondary"
          className="return-button"
          icon={ArrowLeft}
          onClick={() => go({ page: 'lesson' })}
        >
          返回课件讲堂
        </B>
        <input
          className="deck-name return-title"
          aria-label="课件标题"
          title={lesson.title}
          value={lesson.title}
          onChange={(e) => rename({ title: e.target.value })}
        />
        <input
          type="date"
          aria-label="日期"
          value={lesson.lesson_date}
          onChange={(e) => rename({ lesson_date: e.target.value })}
        />
        <B className="save" onClick={saved}>
          {status}
        </B>
        <B
          kind="primary"
          icon={Play}
          onClick={() => after(() => go({ page: 'present', id: lessonId }))}
        >
          播放并共享
        </B>
        <B kind="secondary" icon={FileDown} onClick={() => after(() => open('ppt'))}>
          导出 PPTX
        </B>
        <B onClick={() => after(() => open('hand'))}>导出讲义</B>
        <B onClick={() => after(() => open('archive'))}>结课归档</B>
      </header>
      <div className="editor" inert={busy}>
        <aside className="film" ref={film.rail} aria-label="课件页面">
          <header>
            <B kind="secondary" icon={Plus} onClick={() => open('add')}>
              新建一页
            </B>
            {b && (
              <div className="row between">
                {[ArrowUp, ArrowDown, Copy, Trash2].map((icon, k) => (
                  <B
                    key={k}
                    aria-label={['上移', '下移', '复制', '删除'][k]}
                    title={['上移 · Alt+↑', '下移 · Alt+↓', '复制本页', '删除本页'][k]}
                    icon={icon}
                    disabled={(k === 0 && !index) || (k === 1 && index === blocks.length - 1)}
                    onClick={() => {
                      if (k < 2) move(k ? 1 : -1);
                      else if (k === 2) add(b.layout, true);
                      else if (confirm('删除这一页？删除后 5 秒内可以撤销。'))
                        after(async () => {
                          await callCommand('delete_lesson_block', { id: b.id });
                          await refresh();
                          toast('已删除这一页', {
                            label: '撤销',
                            onClick: () => undo.current?.(b, index),
                          });
                        });
                    }}
                  />
                ))}
              </div>
            )}
          </header>
          {blocks.map((s, i) => (
            <div data-frame={s.id} className={i === index ? 'chosen' : ''} key={s.id}>
              <button
                aria-current={i === index ? 'page' : undefined}
                className={
                  'frame' +
                  (!s.show_in_handout || s.block_type === 'reminder' ? ' private-frame' : '')
                }
                tabIndex={i === index ? 0 : -1}
                title="↑ ↓ 翻页，Alt + ↑ ↓ 调序，Home / End 到首尾"
                onClick={() => {
                  if (i === index) return;
                  film.focusPage();
                  after(() => select(i));
                }}
                onKeyDown={(e) => {
                  if (busy || e.ctrlKey || e.metaKey || e.shiftKey) return;
                  const step = e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0;
                  if (!step && (e.altKey || !['Home', 'End'].includes(e.key))) return;
                  e.preventDefault();
                  const to = step ? i + step : e.key === 'Home' ? 0 : blocks.length - 1;
                  if (to < 0 || to >= blocks.length || to === i) return;
                  film.focusPage();
                  if (e.altKey) move(step);
                  else after(() => select(to));
                }}
              >
                <div className="row between">
                  <b>{String(i + 1).padStart(2, '0')}</b>
                  {(!s.show_in_handout || s.block_type === 'reminder') && (
                    <LockKeyhole size={16} aria-label="仅讲师可见" />
                  )}
                  {s.priority === 'next_time'
                    ? '留待下次'
                    : s.priority === 'must'
                      ? '必讲'
                      : '可选'}
                </div>
                <SlideRenderer block={s} showRuby={ruby} />
              </button>

            </div>
          ))}
        </aside>
        <section className="bench">
          <div className="format row">
            {b && (
              <span className="folio">
                第 {index + 1} / {blocks.length} 页
              </span>
            )}
            {b &&
              (['layout', 'bg_theme'] as const).map((key, i) => (
                <PaperSelect
                  key={key}
                  aria-label={['版式', '背景'][i]}
                  value={b[key]}
                  onChange={(value) => change({ [key]: value })}
                  options={Object.entries([layouts, themes][i]).map(([value, label]) => ({
                    value,
                    label,
                  }))}
                />
              ))}
            <B className="takeaway" onClick={() => expand(!core)}>
              本课核心一句话 {core ? '−' : '＋'}
            </B>
            {!drawer && b && (
              <B icon={PanelRightOpen} onClick={() => toggle(true)}>
                选材
              </B>
            )}
          </div>
          {core && (
            <input
              className="input"
              aria-label="本课核心一句话"
              value={lesson.core_takeaway}
              onChange={(e) => rename({ core_takeaway: e.target.value })}
            />
          )}
          {b ? (
            <div className="canvas">
              {b.layout === 'compare' && <p className="quiet">用换行或 --- 分隔左右两栏</p>}
              {!isPublicBlock(b) && (
                <p className="warning">
                  {b.priority === 'next_time'
                    ? '本页留到下次，本次演示/讲义/PPTX 均不出现'
                    : '私人页 · 仅讲师可见'}
                </p>
              )}
              <SlideRenderer
                pageIndex={index}
                block={b}
                editable
                onChange={change}
                showRuby={ruby}
              />
              {parts && (
                <div className="row wash ochre">
                  本页字数偏多，腾讯会议共享时学员可能看不清
                  <B kind="secondary" onClick={splitPage}>
                    拆成两页
                  </B>
                  <B
                    onClick={() =>
                      change({
                        content: parts[0],
                        speaker_notes: [b.speaker_notes, parts[1]].filter(Boolean).join('\n'),
                      })
                    }
                  >
                    移入讲师备注
                  </B>
                </div>
              )}
              <div className="row slide-options">
                <div role="group" aria-label="谁能看" className="row">
                  {[true, false].map((visible) => (
                    <B
                      key={String(visible)}
                      disabled={visible && b.block_type === 'reminder'}
                      aria-pressed={visible === (b.show_in_handout && b.block_type !== 'reminder')}
                      icon={visible ? undefined : LockKeyhole}
                      onClick={() => change({ show_in_handout: visible })}
                    >
                      {visible ? '学员可见' : '仅讲师可见'}
                    </B>
                  ))}
                </div>
                <div role="group" aria-label="优先级" className="row">
                  {(Object.keys(priorities) as Block['priority'][]).map((priority) => (
                    <B
                      key={priority}
                      aria-pressed={priority === b.priority}
                      onClick={() => change({ priority })}
                    >
                      {priorities[priority]}
                    </B>
                  ))}
                </div>
              </div>
              <label className="memo">
                <strong>
                  <LockKeyhole size={17} /> 讲师备注 · 只有自己看得见
                </strong>
                <textarea
                  aria-label="讲师备注"
                  placeholder="记下提词、生活故事，或想留给大家的问题…"
                  value={b.speaker_notes}
                  onChange={(e) => change({ speaker_notes: e.target.value })}
                />
              </label>
            </div>
          ) : (
            <div className="empty" role="status">
              <p>从一段原文或一个想和大家聊的问题开始吧。</p>
              <B kind="primary" onClick={() => open('add')}>
                选择第一页版式
              </B>
            </div>
          )}
        </section>
        {drawer && b && <Materials close={() => toggle(false)} insert={insert} />}
      </div>
      {modal === 'add' && (
        <Modal title="新建一页" close={close}>
          <div className="layout-list">
            {(Object.keys(layouts) as SlideLayout[]).map((k) => (
              <B key={k} disabled={busy} kind="secondary" onClick={() => add(k)}>
                {layouts[k]}
              </B>
            ))}
          </div>
        </Modal>
      )}
      {modal === 'archive' && (
        <ArchiveLessonModal
          lesson={lesson}
          count={blocks.length}
          close={close}
          done={() => go({ page: 'lesson' })}
        />
      )}
      {modal === 'hand' && <HandoutPreviewModal lesson={lesson} blocks={blocks} close={close} />}
      {modal === 'ppt' && <ExportDialog detail={{ lesson, blocks }} close={close} />}
    </div>
  );
}
