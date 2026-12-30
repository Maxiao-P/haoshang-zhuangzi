import { AuditNotice } from './HandoutPreviewModal';
import { useState } from 'react';
import { B, useLoad, Modal, useTask, toast } from '../../lib/ui';
import { callCommand, getAuditedHandout, isTauriRuntime } from '../../lib/tauriApi';
import { exportLessonToPptx } from './pptxExport';
import type { LessonDetail } from '../../types/contracts';
export function ExportDialog({ detail, close }: { detail: LessonDetail; close: () => void }) {
  const [personal, set] = useState(false),
    [path, saved] = useState('');
  const { run, busy } = useTask();
  const { data, pending } = useLoad(() => getAuditedHandout(detail.lesson.id));
  return (
    <Modal title="导出 PPTX" close={close}>
      <p>公开版只包含学员画面。留到下次的页面和私人提醒始终不导出。</p>
      {data ? <AuditNotice report={data} /> : pending}
      <label>
        <input
          type="checkbox"
          checked={personal}
          disabled={busy}
          onChange={(e) => {
            set(e.target.checked);
            saved('');
          }}
        />
        导出含讲师备注的自用版
      </label>
      <B
        kind="primary"
        disabled={busy || !data || !!data.blocked_matches.length}
        onClick={() =>
          run(async () => {
            if (!data || data.blocked_matches.length) return;
            const notes = personal
              ? new Map(detail.blocks.map((b) => [b.id, b.speaker_notes]))
              : undefined;
            const pages = data.blocks.map((b) => ({ ...b, speaker_notes: notes?.get(b.id) }));
            const result = await exportLessonToPptx(
              {
                ...detail.lesson,
                title: data.title,
                core_takeaway: data.goal,
                lesson_date: data.share_date,
              },
              pages,
              {
                includeSpeakerNotes: personal,
              },
            );
            if (isTauriRuntime()) saved(result);
            toast('课件已导出');
          })
        }
      >
        {busy ? '正在生成…' : personal ? '保存自用版' : '保存公开版'}
      </B>
      {path && (
        <>
          <p>{path}</p>
          <B onClick={() => run(() => callCommand('open_file_in_default_app', { path }))}>
            用 PowerPoint 打开
          </B>
        </>
      )}
    </Modal>
  );
}
