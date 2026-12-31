import { SavedExport, AuditNotice } from './HandoutPreviewModal';
import { useState } from 'react';
import { B, useLoad, Modal, useTask, toast } from '../../lib/ui';
import { callCommand, getAuditedHandout, isTauriRuntime } from '../../lib/tauriApi';
import { filterPublicBlocks } from '../../lib/handoutExport';
import { exportLessonToPptx } from './pptxExport';
import type { LessonDetail } from '../../types/contracts';
export function ExportDialog({ detail, close }: { detail: LessonDetail; close: () => void }) {
  const [path, saved] = useState('');
  const { run, busy } = useTask();
  const { data, pending } = useLoad(() => getAuditedHandout(detail.lesson.id));
  const pages = data ? filterPublicBlocks(data.blocks) : [];
  return (
    <Modal title="导出 PPTX" close={close}>
      {data && !data.blocked_matches.length && (
        <header className="lesson-inscription">
          <i className="seal">公开</i>
          <div>
            <h3>{data.title}</h3>
            <small>
              {data.share_date} · {pages.length} 页
            </small>
          </div>
        </header>
      )}
      <p>只导出学员能看到的画面。讲师备注、私人提醒和留到下次的页面都不会放进课件。</p>
      {data ? <AuditNotice report={data} /> : pending}
      {data && !data.blocked_matches.length && !pages.length && (
        <B kind="soft" onClick={close}>回到课件，选一页给学员看</B>
      )}
      <B
        kind="primary"
        disabled={busy || !pages.length || !data || !!data.blocked_matches.length}
        onClick={() =>
          run(async () => {
            if (!data || data.blocked_matches.length) return;
            const result = await exportLessonToPptx(
              {
                ...detail.lesson,
                title: data.title,
                core_takeaway: data.goal,
                lesson_date: data.share_date,
              },
              pages,
            );
            if (isTauriRuntime()) saved(result);
            toast('课件已导出');
          })
        }
      >
        {busy ? '正在生成…' : '保存公开版'}
      </B>
      {path && (
        <>
          <SavedExport path={path} />
          <B onClick={() => run(() => callCommand('open_file_in_default_app', { path }))}>
            用 PowerPoint 打开
          </B>
        </>
      )}
    </Modal>
  );
}
