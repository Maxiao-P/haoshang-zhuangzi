import { Archive } from 'lucide-react';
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
      <header className="lesson-inscription">
        <i className="seal">课毕</i>
        <div>
          <h3>{lesson.title}</h3>
          <small className="quiet">
            {lesson.lesson_date} · {count} 页
          </small>
        </div>
      </header>
      <form
        className="stack reflection-sheet"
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
        <div className="note-leaves">
          {['本次大家最有共鸣的', '还要再讲透的', '下次想接着讲的'].map((label, i) => (
            <label key={label}>
              <span aria-hidden="true">{['共鸣', '存疑', '续讲'][i]}</span>
              {label}
              <textarea
                aria-label={label}
                rows={4}
                name={['resonance', 'unclear', 'nextPlan'][i]}
                defaultValue={
                  [lesson.reflection_resonance, lesson.reflection_unclear, lesson.reflection_next][
                    i
                  ]
                }
              />
            </label>
          ))}
        </div>
        <div className="row between">
          <p className="quiet">
            收入往期课件库后，原稿只读、不可删除。
            <br />
            随时可以复盘，或复制一份重新备课。
          </p>
          <div className="row">
            <B onClick={close}>再想想</B>
            <B icon={Archive} kind="primary" type="submit" disabled={busy}>
              确认归档
            </B>
          </div>
        </div>
      </form>
    </Modal>
  );
}
