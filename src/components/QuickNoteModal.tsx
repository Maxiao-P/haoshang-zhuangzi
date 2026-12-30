import { useState } from 'react';
import { Save } from 'lucide-react';
import { B, Modal, noteTypes, toast, useTask, type Draft } from '../lib/ui';
import { callCommand } from '../lib/tauriApi';
import type { Note } from '../types/contracts';
export function NoteForm({
  note,
  passage,
  text = '',
  inline = false,
  saved,
}: { inline?: boolean; saved: (n: Note) => void } & Draft) {
  const [content, set] = useState(note?.content ?? text),
    [type, choose] = useState(note?.note_type ?? 'insight'),
    [basket, toggle] = useState(note?.in_weekly_basket ?? false);
  const { busy, run } = useTask();
  return (
    <form
      className="stack"
      onSubmit={(e) => {
        e.preventDefault();
        run(async () => {
          const n = await callCommand('upsert_note', {
            input: {
              id: note?.id,
              passage_id: note?.passage_id ?? passage ?? null,
              title: note?.title ?? '',
              tags: note?.tags ?? [],
              note_type: type,
              content,
              in_weekly_basket: basket,
            },
          });
          set('');
          toggle(false);
          toast('手记已保存');
          saved(n);
        });
      }}
    >
      <div className="row">
        {Object.entries(noteTypes)
          .filter(([k]) => !inline || !['quote', 'fable'].includes(k))
          .map(([k, v]) => (
            <B
              key={k}
              aria-pressed={type === k}
              kind={type === k ? 'soft' : 'ghost'}
              onClick={() => choose(k)}
            >
              {v}
            </B>
          ))}
      </div>
      <textarea
        className="textarea"
        aria-label="手记内容"
        rows={inline ? 4 : 7}
        placeholder="记下一句感悟、一个故事，或是一个问题…"
        value={content}
        onChange={(e) => set(e.target.value)}
      />
      <div className="row between">
        <label>
          <input type="checkbox" checked={basket} onChange={(e) => toggle(e.target.checked)} />
          {inline ? '顺手' : ''}放进本周备课篮
        </label>
        <B type="submit" icon={Save} kind="primary" disabled={busy || !content.trim()}>
          保存手记
        </B>
      </div>
    </form>
  );
}
export function QuickNoteModal({
  draft,
  close,
  saved,
}: {
  draft: Draft;
  close: () => void;
  saved: () => void;
}) {
  return (
    <Modal title={draft.note ? '编辑手记' : '随手记'} close={close}>
      <NoteForm {...draft} saved={saved} />
    </Modal>
  );
}
