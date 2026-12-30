import { useState } from 'react';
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
import { B, useNav, useLoad, useBeforeLeave, useTask, Modal } from '../../lib/ui';
import { callCommand } from '../../lib/tauriApi';
import { useDraftSave } from '../../lib/useDraftSave';
import { isPublicBlock } from '../../lib/handoutExport';
import type { Block, LessonDetail, SlideLayout, Passage } from '../../types/contracts';
import { useSettingsStore } from '../../stores/useSettingsStore';
import { SlideRenderer, layouts, themes } from './SlideRenderer';
import { Materials } from './Materials';
import { fields } from './lessonData';
import { HandoutPreviewModal } from './HandoutPreviewModal';
import { ExportDialog } from './ExportDialog';
const priorities = { must: '必讲·20分钟版', optional: '有时间再讲', next_time: '留到下次' };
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
  const { data, pending } = useLoad(() => callCommand('get_lesson_detail', { lessonId }), [lessonId]);
  const { go } = useNav();
  return data && data.lesson.status !== 'completed' ? (
    <Editor key={lessonId} detail={data} />
  ) : (
    <>
      <B onClick={() => go({ page: 'lesson' })}>返回课件讲堂</B>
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
    set(data.blocks);
    select(
      Math.max(
        0,
        id ? data.blocks.findIndex((x) => x.id === id) : Math.min(index, data.blocks.length - 1),
      ),
    );
    close();
    requestAnimationFrame(() =>
      document.querySelector('.film .chosen')?.scrollIntoView({ block: 'nearest' }),
    );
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
      ...(p && !personal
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
        <B icon={ArrowLeft} onClick={() => go({ page: 'lesson' })}>
          返回课件讲堂
        </B>
        <input
          className="deck-name"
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
        <B kind="primary" icon={Play} onClick={() => after(() => go({ page: 'present', id: lessonId }))}>
          播放并共享
        </B>
        <B kind="secondary" icon={FileDown} onClick={() => after(() => open('ppt'))}>
          导出 PPTX
        </B>
        <B onClick={() => after(() => open('hand'))}>导出讲义</B>
        <B
          onClick={() =>
            after(async () => {
              if (confirm('归档后将冻结本次课件，可复制一份重新备课。确认结课？')) {
                await callCommand('complete_lesson_with_snapshot', { lessonId });
                go({ page: 'lesson', id: lessonId });
              }
            })
          }
        >
          结课归档
        </B>
      </header>
      <div className="editor" inert={busy}>
        <aside className="film">
          <B kind="secondary" icon={Plus} onClick={() => open('add')}>
            新建一页
          </B>
          {blocks.map((s, i) => (
            <div className={i === index ? 'chosen' : ''} key={s.id}>
              <button className="frame" onClick={() => after(() => select(i))}>
                <div className="row between">
                  <b>{String(i + 1).padStart(2, '0')}</b>
                  {s.priority === 'next_time'
                    ? '留到下次'
                    : !isPublicBlock(s)
                      ? '私人'
                      : s.priority === 'must'
                        ? '必讲'
                        : '可选'}
                </div>
                <SlideRenderer block={s} showRuby={ruby} />
              </button>
              {i === index && (
                <div className="row between">
                  {[ArrowUp, ArrowDown, Copy, Trash2].map((icon, k) => (
                    <B
                      key={k}
                      aria-label={['上移', '下移', '复制', '删除'][k]}
                      icon={icon}
                      disabled={(k === 0 && !i) || (k === 1 && i === blocks.length - 1)}
                      onClick={() => {
                        if (k < 2) move(k ? 1 : -1);
                        else if (k === 2) add(s.layout, true);
                        else if (confirm('删除这一页？'))
                          after(async () => {
                            await callCommand('delete_lesson_block', { id: s.id });
                            await refresh();
                          });
                      }}
                    />
                  ))}
                </div>
              )}
            </div>
          ))}
        </aside>
        <section className="bench">
          <div className="format row">
            {b &&
              (['layout', 'bg_theme', 'priority'] as const).map((key, i) => (
                <select
                  key={key}
                  aria-label={['版式', '背景', '优先级'][i]}
                  value={b[key]}
                  onChange={(e) => change({ [key]: e.target.value })}
                >
                  {Object.entries([layouts, themes, priorities][i]).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
              ))}
            <B onClick={() => expand(!core)}>本课核心一句话 {core ? '−' : '＋'}</B>
            {!drawer && b && (
              <B icon={PanelRightOpen} onClick={() => toggle(true)}>
                素材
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
              <SlideRenderer block={b} editable onChange={change} showRuby={ruby} />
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
            <div className="empty">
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
      {modal === 'hand' && <HandoutPreviewModal lesson={lesson} blocks={blocks} close={close} />}
      {modal === 'ppt' && <ExportDialog detail={{ lesson, blocks }} close={close} />}
    </div>
  );
}
