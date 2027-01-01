import { useLayoutEffect, useRef, useState } from 'react';
import { Copy } from 'lucide-react';
import { B, Modal, formatNoteSource, noteTypes, useTask } from '../../lib/ui';
import type { Note } from '../../types/contracts';
import { copyOutline, outline } from './outline';

export function ShareSelection({ notes, close }: { notes: Note[]; close: () => void }) {
  const [picked, setPicked] = useState(new Set<string>());
  const [preview, showPreview] = useState(false);
  const leaves = useRef<HTMLDivElement>(null);
  const position = useRef(0);
  useLayoutEffect(() => {
    if (leaves.current) leaves.current.scrollTop = preview ? 0 : position.current;
  }, [preview]);
  const { busy, run } = useTask();
  const selected = notes.filter(n => picked.has(n.id));
  function toggle(id: string) {
    const next = new Set(picked);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setPicked(next);
  }
  return (
    <Modal title="挑几则分享" close={close}>
      <div className="row between">
        <span role="status">已选 {selected.length} / {notes.length} 则</span>
        <B disabled={!selected.length || busy} onClick={() => {
            if (!preview) position.current = leaves.current?.scrollTop ?? 0;
            showPreview(!preview);
          }}>
          {preview ? '返回挑选' : '预览提纲'}
        </B>
      </div>
      {preview ? (
        <div ref={leaves} role="region" aria-label="所选分享提纲" className="share-leaves prose" tabIndex={0}>{outline(selected)}</div>
      ) : (
        <div ref={leaves} className="share-leaves">
          {notes.map(n => (
            <label key={n.id}>
              <input type="checkbox" checked={picked.has(n.id)} disabled={busy} onChange={() => toggle(n.id)} />
              <span>
                <small>{[noteTypes[n.note_type], formatNoteSource(n)].filter(Boolean).join('　·　')}</small>
                {n.title && <strong>{n.title}</strong>}
                <span className="prose">{n.content}</span>
              </span>
            </label>
          ))}
        </div>
      )}
      <div className="row between">
        <small className="quiet">只复制勾选的手记，备课篮保持原样。</small>
        <B kind="primary" icon={Copy} disabled={!selected.length || busy}
          onClick={() => run(async () => { if (await copyOutline(selected)) close(); })}>
          复制所选提纲
        </B>
      </div>
    </Modal>
  );
}
