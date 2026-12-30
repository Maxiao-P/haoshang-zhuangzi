import { B, Modal, useTask, toast } from '../../lib/ui';
import { archiveLessonWithReflection } from '../../lib/tauriApi';
import type { Lesson } from '../../types/contracts';
export function ArchiveLessonModal({
  lesson,
  count,
  close,
  done,
}: {
  lesson: Lesson;
  count: number;
  close: () => void;
  done: () => void;
}) {
  const { run, busy } = useTask();
  return (
    <Modal
      title="已上完课 · 归档"
      close={() => {
        if (!busy) close();
      }}
    >
      <strong>
        《{lesson.title}》　{lesson.lesson_date} · {count} 页
      </strong>
      <p>归档后会保存为只读往期课件，存入下方往期课件库，方便随时复盘或复制再备。</p>
      <form
        className="stack"
        inert={busy}
        onSubmit={(e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          const value = (key: string) => String(f.get(key) ?? '').trim();
          run(async () => {
            await archiveLessonWithReflection({
              lessonId: lesson.id,
              resonance: value('resonance'),
              unclear: value('unclear'),
              nextPlan: value('nextPlan'),
            });
            toast('已收入往期课件库');
            done();
          });
        }}
      >
        <h3>
          课后三句话 <small className="quiet">（选填）</small>
        </h3>
        {['本次大家最有共鸣的', '还要再讲透的', '下次想接着讲的'].map((label, i) => (
          <label key={label}>
            {label}
            <input
              className="input"
              name={['resonance', 'unclear', 'nextPlan'][i]}
              defaultValue={
                [lesson.reflection_resonance, lesson.reflection_unclear, lesson.reflection_next][i]
              }
            />
          </label>
        ))}
        <div className="row">
          <B kind="primary" type="submit" disabled={busy}>
            确认归档
          </B>
          <B onClick={close}>再想想</B>
        </div>
      </form>
    </Modal>
  );
}
