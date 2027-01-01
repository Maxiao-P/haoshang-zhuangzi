import { ArchiveLessonModal } from './ArchiveLessonModal';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, MonitorPlay, EyeOff, LockKeyhole } from 'lucide-react';
import { Modal, B, useLoad, useNav, fail, useTask, useBeforeLeave } from '../../lib/ui';
import { isPublicBlock, toPublicProjection } from '../../lib/handoutExport';
import { callCommand } from '../../lib/tauriApi';
import { useSettingsStore } from '../../stores/useSettingsStore';
import { SlideRenderer } from './SlideRenderer';
import { Projection } from './AudienceWindow';
import type { LessonDetail, LivePresentationState } from '../../types/contracts';
function Timer() {
  const [elapsed, set] = useState(0),
    [since, start] = useState(0),
    [now, tick] = useState(0);
  useEffect(() => {
    if (since) {
      const t = setInterval(() => tick(Date.now()), 300);
      return () => clearInterval(t);
    }
  }, [since]);
  const seconds = Math.floor((elapsed + (since ? now - since : 0)) / 1000);
  return (
    <div className="row tempo">
      <strong>
        {[Math.floor(seconds / 60), seconds % 60].map((n) => String(n).padStart(2, '0')).join(':')}
      </strong>
      <span role="status">{seconds >= 1200 ? '已满 20 分钟' : seconds >= 900 ? '临近尾声' : ''}</span>
      <B
        onClick={() => {
          if (since) {
            set(elapsed + Date.now() - since);
            start(0);
          } else {
            const time = Date.now();
            tick(time);
            start(time);
          }
        }}
      >
        {since ? '暂停' : '开始计时'}
      </B>
      <B
        onClick={() => {
          set(0);
          start(0);
        }}
      >
        重置
      </B>
    </div>
  );
}
export function PresenterView({ lessonId }: { lessonId: string }) {
  const { data, pending } = useLoad(
    () => callCommand('get_lesson_detail', { lessonId }),
    [lessonId],
  );
  const { go } = useNav();
  return data ? (
    <Stage {...data} />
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
      {pending}
    </>
  );
}
function Stage({ lesson, blocks }: LessonDetail) {
  const { go } = useNav(),
    { run, busy } = useTask();
  const { theme, show_ruby: preference } = useSettingsStore((s) => s.settings);
  const [override, setRuby] = useState<boolean>();
  const show_ruby = override ?? preference;
  const [compact, short] = useState(false),
    [mask, hide] = useState(false),
    [index, set] = useState(0);
  const track = useMemo(
    () => blocks.filter((b) => b.priority !== 'next_time' && (!compact || b.priority === 'must')),
    [blocks, compact],
  );
  const current = track[index],
    next = track.slice(index + 1).find(isPublicBlock);
  const visible = useMemo(() => toPublicProjection(blocks, compact), [blocks, compact]);
  const pos = track.slice(0, index + 1).filter(isPublicBlock).length - 1;
  const state = useMemo<LivePresentationState>(
    () => ({
      lesson_id: lesson.id,
      lesson_title: lesson.title,
      core_takeaway: lesson.core_takeaway,
      current_index: Math.max(0, pos),
      compact_20min: compact,
      is_masked: mask || pos < 0,
      show_ruby,
      theme,
      font_scale: 1,
      visible_blocks: mask || pos < 0 ? [] : visible,
    }),
    [lesson, pos, compact, mask, show_ruby, theme, visible],
  );
  const queue = useRef(Promise.resolve<unknown>(null));
  const [error, warn] = useState(false);
  useEffect(() => {
    // Skip superseded slides still waiting for the host. Never drop a masking request.
    let stale = false;
    queue.current = queue.current
      .catch(() => {})
      .then(() => {
        if (!stale || state.is_masked) return callCommand('sync_live_presentation', { state });
      });
    queue.current.then(
      () => { if (!stale) warn(false); },
      (e) => {
        if (stale) return;
        warn(true);
        fail(e);
      },
    );
    return () => { stale = true; };
  }, [state, index]);
  useBeforeLeave(async () => {
    await queue.current.catch(() => {});
    try {
      await callCommand('close_audience_window');
      return true;
    } catch (e) {
      fail(e);
      return false;
    }
  });
  const [exit, ask] = useState<'leave' | 'archive'>();
  const [help, showHelp] = useState(false);
  const canCompact = blocks.some((b) => b.priority === 'must');
  function setCompact(enabled: boolean) {
    if (!canCompact) return;
    const filtered = blocks.filter(
      (b) => b.priority !== 'next_time' && (!enabled || b.priority === 'must'),
    );
    const anchor = blocks.findIndex((b) => b.id === current?.id);
    const retained = new Set(filtered.map((b) => b.id));
    const target =
      blocks.slice(Math.max(0, anchor)).find((b) => retained.has(b.id)) ?? filtered.at(-1);
    set(
      Math.max(
        0,
        filtered.findIndex((b) => b.id === target?.id),
      ),
    );
    short(enabled);
  }
  const viewed = useRef(false);
  function leave() {
    if (viewed.current && lesson.status !== 'completed') ask('leave');
    else go({ page: 'lesson' });
  }
  function move(n: number) {
    if (index + n >= 0 && index + n < track.length) viewed.current = true;
    set((i) => Math.max(0, Math.min(i + n, track.length - 1)));
  }
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (
        exit ||
        document.querySelector('[role=dialog]') ||
        e.isComposing ||
        e.ctrlKey ||
        e.metaKey ||
        e.altKey ||
        (e.target instanceof Element &&
          e.target.closest(
            'input:not([type=checkbox]),textarea,select,[contenteditable]:not([contenteditable=false])',
          )) ||
        ((e.target instanceof HTMLButtonElement || e.target instanceof HTMLInputElement) &&
          e.key === ' ')
      )
        return;
      if (e.key === '?' || e.key === '？') {
        e.preventDefault();
        if (!e.repeat) showHelp((v) => !v);
        return;
      }
      if (e.key === 'Escape') {
        if (!e.repeat && !help) leave();
        showHelp(false);
        return;
      }
      if (['b', 'c', 'arrowleft', 'arrowright', ' '].includes(e.key.toLowerCase())) showHelp(false);
      if (e.key.toLowerCase() === 'c' && !e.repeat) {
        e.preventDefault();
        setCompact(!compact);
      }
      if (e.key.toLowerCase() === 'b' && !e.repeat) {
        e.preventDefault();
        hide((v) => !v);
      }
      if (['ArrowLeft', 'ArrowRight', ' '].includes(e.key)) {
        e.preventDefault();
        move(e.key === 'ArrowLeft' ? -1 : 1);
      }
    }
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [track, index, exit, help, compact]);
  return (
    <div
      className="workspace presenter"
      onClick={(e) => {
        showHelp(false);
        // Pointer clicks should leave Space available for the next slide.
        if (
          e.detail &&
          (document.activeElement instanceof HTMLButtonElement ||
            document.activeElement instanceof HTMLInputElement)
        )
          document.activeElement.blur();
      }}
    >
      <header className="toolbar">
        <B kind="secondary" className="return-button" icon={ArrowLeft} onClick={leave}>
          返回课件讲堂
        </B>
        <strong className="return-title" title={lesson.title}>
          {lesson.title}
        </strong>
        <B
          kind="primary"
          icon={MonitorPlay}
          disabled={busy}
          onClick={() =>
            run(async () => {
              await queue.current;
              await callCommand('open_audience_window');
              await callCommand('arrange_meeting_split');
            })
          }
        >
          开启双窗并共享
        </B>
        <B
          className="mask-toggle"
          aria-pressed={mask}
          icon={EyeOff}
          kind={mask ? 'primary' : 'secondary'}
          onClick={() => hide((v) => !v)}
        >
          {mask ? '恢复学员画面' : '暂时遮住学员画面'}
        </B>
        <label>
          <input
            type="checkbox"
            aria-label="只讲 20 分钟精简版"
            disabled={!canCompact}
            checked={compact}
            onChange={(e) => setCompact(e.target.checked)}
          />
          只讲 20 分钟精简版
        </label>
        <label>
          <input type="checkbox" checked={show_ruby} onChange={(e) => setRuby(e.target.checked)} />
          注音
        </label>
        <div className="key-help">
          <B
            aria-label="演播快捷键"
            aria-expanded={help}
            aria-controls={help ? 'shortcut-sheet' : undefined}
            title="演播快捷键（?）"
            onClick={(e) => {
              e.stopPropagation();
              if (e.detail) e.currentTarget.blur();
              showHelp(!help);
            }}
          >
            ?
          </B>
        </div>
      </header>
      <div className="guide" role={error ? 'alert' : undefined}>
        {error
          ? '同步失败，请暂停会议共享并检查学员窗口。'
          : '在腾讯会议点「共享屏幕」→ 选「濠上 · 学员共享画面」窗口，不要共享整个桌面'}
      </div>
      <div className="stage-grid">
        <section className="stack">
          <div className="row between">
            <h2>学员画面</h2>
            <Timer />
            <div className="row">
              <B disabled={!index} onClick={() => move(-1)}>
                上一页
              </B>
              {Math.max(0, pos + 1)} / {visible.length}
              <B kind="primary" disabled={index >= track.length - 1} onClick={() => move(1)}>
                下一页
              </B>
            </div>
          </div>
          <Projection state={state} />
        </section>
        <aside className="stack">
          <h3>下一页预览</h3>
          {next ? (
            <SlideRenderer pageIndex={index} block={next} showRuby={show_ruby} />
          ) : (
            <p>本课结束</p>
          )}
          {help && (
            <section id="shortcut-sheet" className="shortcut-sheet" aria-label="演播快捷键速查">
              <h3>演播快捷键</h3>
              <div>
                <kbd>←</kbd>
                <kbd>→</kbd>
                <kbd>空格</kbd>翻页
              </div>
              <div>
                <kbd>B</kbd>暂遮观众屏
              </div>
              <div>
                <kbd>C</kbd>只看必讲内容
              </div>
              <div>
                <kbd>Esc</kbd>关闭速查卡 / 退出演播
              </div>
            </section>
          )}
        </aside>
        <div className="memo">
          <strong>
            <LockKeyhole size={18} /> 讲师备注 · 只有自己看得见
          </strong>
          {current && !isPublicBlock(current) && (
            <>
              <h3>仅讲师自己可见</h3>
              <p>
                {current.title}　{current.content}
              </p>
            </>
          )}
          <p className="prose">{current?.speaker_notes || '本页没有备注'}</p>
        </div>
      </div>
      {exit === 'leave' && (
        <Modal title="这堂课讲完了吗？" close={() => ask(undefined)}>
          <B kind="secondary" onClick={() => go({ page: 'slides', id: lesson.id })}>
            暂时退出，继续修改
          </B>
          <B kind="primary" onClick={() => ask('archive')}>
            已上完课，去归档
          </B>
        </Modal>
      )}
      {exit === 'archive' && (
        <ArchiveLessonModal
          lesson={lesson}
          count={blocks.length}
          close={() => ask('leave')}
          done={() => go({ page: 'lesson' })}
        />
      )}
    </div>
  );
}
