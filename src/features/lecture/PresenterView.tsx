import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, MonitorPlay, EyeOff, LockKeyhole } from 'lucide-react';
import { B, useLoad, useNav, fail, useTask, useBeforeLeave } from '../../lib/ui';
import { isPublicBlock, toPublicProjection } from '../../lib/handoutExport';
import { callCommand } from '../../lib/tauriApi';
import { useSettingsStore } from '../../stores/useSettingsStore';
import { SlideRenderer } from './SlideRenderer';
import { Waiting } from './AudienceWindow';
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
    <div className="row">
      <strong>
        {[Math.floor(seconds / 60), seconds % 60].map((n) => String(n).padStart(2, '0')).join(':')}
      </strong>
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
  const { data, pending } = useLoad(() => callCommand('get_lesson_detail', { lessonId }), [lessonId]);
  const { go } = useNav();
  return data ? (
    <Stage {...data} />
  ) : (
    <>
      <B onClick={() => go({ page: 'lesson' })}>返回课件讲堂</B>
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
    queue.current = queue.current
      .catch(() => {})
      .then(() => callCommand('sync_live_presentation', { state }));
    queue.current.then(
      () => warn(false),
      (e) => {
        warn(true);
        fail(e);
      },
    );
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
  function move(n: number) {
    set((i) => Math.max(0, Math.min(i + n, track.length - 1)));
  }
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (
        e.target instanceof HTMLInputElement ||
        (e.target instanceof HTMLButtonElement && e.key === ' ')
      )
        return;
      if (['ArrowLeft', 'ArrowRight', ' '].includes(e.key)) {
        e.preventDefault();
        move(e.key === 'ArrowLeft' ? -1 : 1);
      }
    }
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [track.length]);
  return (
    <div className="workspace">
      <header className="toolbar">
        <B icon={ArrowLeft} onClick={() => go({ page: 'lesson' })}>
          返回课件讲堂
        </B>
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
        <B icon={EyeOff} kind={mask ? 'primary' : 'secondary'} onClick={() => hide(!mask)}>
          {mask ? '恢复学员画面' : '暂时遮住学员画面'}
        </B>
        <label>
          <input
            type="checkbox"
            checked={compact}
            onChange={(e) => {
              short(e.target.checked);
              set(0);
            }}
          />
          只讲 20 分钟精简版
        </label>
        <label>
          <input type="checkbox" checked={show_ruby} onChange={(e) => setRuby(e.target.checked)} />
          注音
        </label>
        <Timer />
      </header>
      <div className="guide">
        {error
          ? '同步失败，请暂停会议共享并检查学员窗口。'
          : '在腾讯会议点「共享屏幕」→ 选「濠上 · 学员共享画面」窗口，不要共享整个桌面'}
      </div>
      <div className="stage-grid">
        <section className="stack">
          <div className="row between">
            <h2>学员画面</h2>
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
          {state.is_masked ? (
            <Waiting title={lesson.title} />
          ) : (
            <SlideRenderer block={visible[pos]} showRuby={show_ruby} />
          )}
        </section>
        <aside className="stack">
          <h3>下一页</h3>
          {next ? <SlideRenderer block={next} showRuby={show_ruby} /> : <p>本课结束</p>}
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
    </div>
  );
}
