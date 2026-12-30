import { useRef } from 'react';
import { Copy, ImageDown, Printer } from 'lucide-react';
import { Modal, useLoad, B, toast, useTask } from '../../lib/ui';
import {
  blockTypeLabel,
  formatWeChatHandoutText,
  exportHandoutLongImage,
} from '../../lib/handoutExport';
import { getAuditedHandout } from '../../lib/tauriApi';
import type { AuditedPublicLesson, LessonDetail } from '../../types/contracts';
import { InkFishEmblem } from '../../components/InkFishEmblem';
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
              {m.block_index ? '第 ' + m.block_index + ' 页' : '课程标题或目标'} · {m.title} · {m.source}
              　{readableFragment(m.fragment)}
            </p>
          ))}
        </div>
      )}
    </>
  );
}
export function HandoutPreviewModal({ lesson: original, close }: LessonDetail & { close: () => void }) {
  const ref = useRef<HTMLElement>(null),
    { data, pending } = useLoad(() => getAuditedHandout(original.id), [original.id]),
    { run, busy } = useTask();
  if (!data)
    return (
      <Modal title="学员讲义" close={close}>
        {pending}
      </Modal>
    );
  const lesson = { title: data.title, lesson_date: data.share_date, core_takeaway: data.goal };
  const pub = data.blocks,
    blocked = data.blocked_matches.length > 0,
    disabled = busy || blocked;
  return (
    <Modal title="学员讲义" close={close}>
      <AuditNotice report={data} />
      <div className="row">
        <B
          icon={Copy}
          kind="primary"
          disabled={disabled}
          onClick={() =>
            run(async () => {
              await navigator.clipboard.writeText(formatWeChatHandoutText(lesson, pub));
              toast('已复制到剪贴板');
            })
          }
        >
          一键复制微信群文字
        </B>
        <B
          icon={ImageDown}
          kind="secondary"
          disabled={disabled}
          onClick={() =>
            run(() => exportHandoutLongImage(ref.current!, '濠上-' + lesson.lesson_date + '.png'))
          }
        >
          保存宣纸风微信长图（PNG）
        </B>
        <B disabled={disabled} icon={Printer} kind="secondary" onClick={() => window.print()}>
          打印 / 导出 A4 PDF
        </B>
      </div>
      {!blocked && (
        <article className="handout-print-root stack pad" data-theme="moon_white" ref={ref}>
          <div>濠上 · 庄子分享讲义　{lesson.lesson_date}</div>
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
