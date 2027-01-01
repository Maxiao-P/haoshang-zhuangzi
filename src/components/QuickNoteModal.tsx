import { useEffect, useState } from 'react';
import { BookOpen, Save } from 'lucide-react';
import { B, Modal, formatNoteSource, noteTypes, toast, useTask, type Draft } from '../lib/ui';
import { callCommand } from '../lib/tauriApi';
import type { Note } from '../types/contracts';
export function NoteForm({
  note,
  passage,
  source = note && formatNoteSource(note),
  text = '',
  inline = false,
  cacheKey,
  onDraft,
  saved,
}: {
  cacheKey?: string;
  onDraft?: (dirty: boolean, saving: boolean, stored: boolean) => void;
  inline?: boolean;
  saved: (n: Note) => void;
} & Draft) {
  const [initial] = useState<
    (Pick<Note, 'title' | 'content'> & { type: string; basket: boolean }) | null
  >(() => {
    if (!cacheKey) return null;
    try {
      return JSON.parse(sessionStorage.getItem(cacheKey) ?? 'null');
    } catch {
      return null;
    }
  });
  const [title, setTitle] = useState(initial?.title ?? note?.title ?? '');
  const [content, set] = useState(initial?.content ?? note?.content ?? text),
    [type, choose] = useState(initial?.type ?? note?.note_type ?? 'insight'),
    [basket, toggle] = useState(initial?.basket ?? note?.in_weekly_basket ?? false);
  const { busy, run } = useTask();
  useEffect(() => {
    if (!cacheKey) {
      if (inline) onDraft?.(!!content, busy, false);
      return;
    }
    const dirty =
      title !== (note?.title ?? '') ||
      content !== (note?.content ?? text) ||
      type !== (note?.note_type ?? 'insight') ||
      basket !== (note?.in_weekly_basket ?? false);
    let stored = true;
    try {
      if (dirty) sessionStorage.setItem(cacheKey, JSON.stringify({ title, content, type, basket }));
      else sessionStorage.removeItem(cacheKey);
    } catch {
      stored = false;
    }
    onDraft?.(dirty, busy, stored);
  }, [title, content, type, basket, busy, cacheKey]);
  return (
    <form
      inert={busy}
      className={inline ? 'stack note-form' : 'stack note-form quick-sheet'}
      onKeyDown={(e) => {
        if (!inline || !(e.ctrlKey || e.metaKey) || e.altKey || e.key.toLowerCase() !== 's') return;
        e.preventDefault();
        e.stopPropagation();
        if (busy || e.repeat || e.nativeEvent.isComposing || e.keyCode === 229) return;
        if (!content.trim()) {
          toast('请先写下手记内容');
          return;
        }
        e.currentTarget.requestSubmit();
      }}
      onSubmit={(e) => {
        e.preventDefault();
        if (busy || !content.trim()) return;
        run(async () => {
          const n = await callCommand('upsert_note', {
            input: {
              id: note?.id,
              passage_id: note?.passage_id ?? passage ?? null,
              title,
              tags: note?.tags ?? [],
              note_type: type,
              content,
              in_weekly_basket: basket,
            },
          });
          if (inline) {
            set('');
            toggle(false);
          } else {
            set(note?.content ?? text);
            setTitle(note?.title ?? '');
            choose(note?.note_type ?? 'insight');
            toggle(note?.in_weekly_basket ?? false);
          }
          if (cacheKey)
            try {
              sessionStorage.removeItem(cacheKey);
            } catch {}
          toast('手记已保存');
          saved(n);
        });
      }}
    >
      {source && (
        <div className="note-source">
          <BookOpen size={17} aria-hidden />
          出自 · {source}
        </div>
      )}
      <div className="row note-kinds" role="group" aria-label="手记类型">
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
      {!inline && (
        <input
          className="input"
          aria-label="手记标题"
          placeholder="标题（选填）"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
        />
      )}
      <textarea
        className="textarea"
        data-initial-focus={!inline || undefined}
        aria-label="手记内容"
        rows={inline ? 4 : 7}
        placeholder="记下一句感悟、一个故事，或是一个问题…"
        value={content}
        onChange={(e) => set(e.target.value)}
      />
      <div className="row between note-save">
        <label>
          <input type="checkbox" checked={basket} onChange={(e) => toggle(e.target.checked)} />
          {inline ? '顺手' : ''}放进本周备课篮
        </label>
        <B type="submit" title="保存手记（Ctrl+S）" icon={Save} kind="primary" disabled={busy || !content.trim()}>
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
  const key = 'haoshang.quick.' + JSON.stringify([draft.note?.id, draft.passage, draft.text]);
  const [state, update] = useState({ dirty: false, saving: false, stored: true });
  const [asking, ask] = useState(false);
  function requestClose() {
    if (state.saving) return;
    if (state.dirty) ask(true);
    else close();
  }
  return (
    <Modal title={draft.note ? '编辑手记' : '随手记'} close={requestClose}>
      <NoteForm
        {...draft}
        cacheKey={key}
        onDraft={(dirty, saving, stored) => update({ dirty, saving, stored })}
        saved={saved}
      />
      {asking && (
        <Modal title="这则手记还没写完" close={() => ask(false)}>
          <p>
            {state.stored
              ? '先收起，下次在这里打开还能接着写。关闭软件前请记得保存。'
              : '暂时无法保留草稿，请先保存手记。'}
          </p>
          <div className="row">
            <B kind="primary" onClick={() => ask(false)}>
              继续写
            </B>
            <B disabled={!state.stored} onClick={close}>
              先收起（保留草稿）
            </B>
            <B
              className="ochre"
              onClick={() => {
                try {
                  sessionStorage.removeItem(key);
                } catch {}
                close();
              }}
            >
              放弃草稿
            </B>
          </div>
        </Modal>
      )}
    </Modal>
  );
}
