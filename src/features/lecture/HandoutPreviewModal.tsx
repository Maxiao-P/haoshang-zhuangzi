import { copyText } from '../../lib/copyText';
import { useState, useRef } from 'react';
import { Copy, FolderOpen, ImageDown, Printer } from 'lucide-react';
import { Modal, useLoad, B, toast, useTask } from '../../lib/ui';
import {
  groupMessage,
  blockTypeLabel,
  filterPublicBlocks,
  formatWeChatHandoutText,
  exportHandoutLongImage,
} from '../../lib/handoutExport';
import { callCommand, getAuditedHandout } from '../../lib/tauriApi';
import type { AuditedPublicLesson, LessonDetail } from '../../types/contracts';
import { InkFishEmblem } from '../../components/InkFishEmblem';
export function SavedExport({ path }: { path: string }) {
  const { run, busy } = useTask();
  return (
    <div className="saved-export row between">
      <span role="status">已保存至 {path}</span>
      <B
        kind="soft"
        icon={FolderOpen}
        disabled={busy}
        onClick={() => run(() => callCommand('open_folder_in_explorer', { path }))}
      >
        打开所在文件夹
      </B>
    </div>
  );
}

function readableFragment(fragment: string) {
  const labels: Record<string, string> = {
    content: '正文',
    title: '标题',
    subtitle: '副标题',
    goal: '课程目标',
    public_hint: '公开提示',
    lesson_date: '开课日期',
  };
  return fragment.replace(/^[a-z_]+(?=〔)/, (key) => labels[key] ?? '公开内容');
}
export function AuditNotice({ report }: { report: AuditedPublicLesson }) {
  return (
    <>
      <strong className="wash accent">
        已自动隐藏 {report.hidden_count} 页仅讲师可见或留到下次的内容。
      </strong>
      {!!report.blocked_matches.length && (
        <div role="alert" className="wash ochre">
          <strong>有些内容不适合公开，请用自己的大白话改写后再导出。</strong>
          {report.blocked_matches.map((m, i) => (
            <p key={i}>
              {m.block_index ? '第 ' + m.block_index + ' 页' : '课程标题或目标'} · {m.title} ·{' '}
              {m.source}　{readableFragment(m.fragment)}
            </p>
          ))}
        </div>
      )}
    </>
  );
}
export function HandoutPreviewModal({
  lesson: original,
  close,
}: LessonDetail & { close: () => void }) {
  const [path, saved] = useState('');
  const ref = useRef<HTMLElement>(null),
    { data, pending } = useLoad(() => getAuditedHandout(original.id), [original.id]),
    { run, busy } = useTask();
  if (!data)
    return (
      <Modal title="学员讲义" close={close}>
        {pending}
      </Modal>
    );
  const lesson = {
    title: data.title,
    lesson_date: data.share_date,
    core_takeaway: data.goal,
  };
  const pub = filterPublicBlocks(data.blocks),
    blocked = data.blocked_matches.length > 0,
    disabled = busy || blocked;
  const completed = original.status === 'completed';
  const label = completed ? '课后回顾' : '课前预告';
  const message = groupMessage(data, completed);
  function copy(text: string) {
    run(async () => {
      toast(await copyText(text) ? '已复制到剪贴板' : '复制未成功，请在预览中选中文字复制');
    });
  }
  return (
    <Modal title="学员讲义" close={close}>
      <AuditNotice report={data} />
      <div className="row handout-actions">
        <B
          icon={Copy}
          kind="primary"
          disabled={disabled}
          onClick={() => copy(formatWeChatHandoutText(lesson, pub))}
        >
          一键复制微信群文字
        </B>
        <B
          icon={ImageDown}
          kind="secondary"
          disabled={disabled}
          onClick={() =>
            run(async () => {
              saved(
                await exportHandoutLongImage(
                  ref.current!,
                  '濠上-' + lesson.lesson_date + '.png',
                  original.id,
                ),
              );
            })
          }
        >
          保存微信长图（PNG）
        </B>
        <B disabled={disabled} icon={Printer} kind="secondary" onClick={() => window.print()}>
          打印 / 导出 A4 PDF
        </B>
        {path && <SavedExport path={path} />}
      </div>
      {message && (
        <details className="wechat-copy group-message">
          <summary>微信群 · {label}</summary>
          <p className="prose">{message}</p>
          <div className="row between">
            <small>仅含公开内容 · {Array.from(message).length} 字符</small>
            <B icon={Copy} kind="soft" disabled={disabled} onClick={() => copy(message)}>
              复制{label}
            </B>
          </div>
        </details>
      )}
      {!blocked && (
        <details className="wechat-copy">
          <summary>预览微信群文字</summary>
          <p className="prose">{formatWeChatHandoutText(lesson, pub)}</p>
        </details>
      )}
      {!blocked && (
        <article className="handout-print-root stack pad" data-theme="moon_white" ref={ref}>
          <header className="row between">
            濠上 · 经典共读讲义<time>{lesson.lesson_date}</time>
          </header>
          <h1>{lesson.title}</h1>
          {lesson.core_takeaway && <p className="wash prose">今日核心　{lesson.core_takeaway}</p>}
          {pub.map((b) => (
            <section key={b.id}>
              <h3>{b.title || blockTypeLabel(b.block_type)}</h3>
              {b.subtitle && <p>{b.subtitle}</p>}
              <div className="prose">{b.content}</div>
            </section>
          ))}
          <footer>
            <InkFishEmblem />
            读有所会，言有所出 · 濠上
          </footer>
        </article>
      )}
    </Modal>
  );
}
