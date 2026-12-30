import { useRef } from 'react';
import { Copy, ImageDown, Printer } from 'lucide-react';
import { Modal, B, toast, useTask } from '../../lib/ui';
import {
  filterPublicBlocks,
  blockTypeLabel,
  formatWeChatHandoutText,
  exportHandoutLongImage,
} from '../../lib/handoutExport';
import type { LessonDetail } from '../../types/contracts';
import { InkFishEmblem } from '../../components/InkFishEmblem';
export function HandoutPreviewModal({ lesson, blocks, close }: LessonDetail & { close: () => void }) {
  const ref = useRef<HTMLElement>(null),
    pub = filterPublicBlocks(blocks),
    { run, busy } = useTask();
  return (
    <Modal title="学员讲义" close={close}>
      <strong className="wash accent">
        已为您自动隐藏 {blocks.length - pub.length} 页非公开内容或下次课素材，下方即学员实际收到的讲义
      </strong>
      <div className="row">
        <B
          icon={Copy}
          kind="primary"
          disabled={busy}
          onClick={() =>
            run(async () => {
              await navigator.clipboard.writeText(formatWeChatHandoutText(lesson, blocks));
              toast('已复制到剪贴板');
            })
          }
        >
          一键复制微信群文字
        </B>
        <B
          icon={ImageDown}
          kind="secondary"
          disabled={busy}
          onClick={() =>
            run(() => exportHandoutLongImage(ref.current!, '濠上-' + lesson.lesson_date + '.png'))
          }
        >
          保存宣纸风微信长图（PNG）
        </B>
        <B icon={Printer} kind="secondary" onClick={() => window.print()}>
          打印 / 导出 A4 PDF
        </B>
      </div>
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
    </Modal>
  );
}
