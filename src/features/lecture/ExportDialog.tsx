import { useState } from 'react';
import { B, Modal, useTask, toast } from '../../lib/ui';
import { callCommand, isTauriRuntime } from '../../lib/tauriApi';
import { exportLessonToPptx } from './pptxExport';
import type { LessonDetail } from '../../types/contracts';
export function ExportDialog({ detail, close }: { detail: LessonDetail; close: () => void }) {
  const [personal, set] = useState(false),
    [path, saved] = useState('');
  const { run, busy } = useTask();
  return (
    <Modal title="导出 PPTX" close={close}>
      <p>公开版只包含学员画面。留到下次的页面和私人提醒始终不导出。</p>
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
        disabled={busy}
        onClick={() =>
          run(async () => {
            const result = await exportLessonToPptx(detail.lesson, detail.blocks, {
              includeSpeakerNotes: personal,
            });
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
