import { useState } from 'react';
import { B, Modal, useLoad } from '../../lib/ui';
import { callCommand } from '../../lib/tauriApi';
import { chapterArt } from '../../assets/art/manifest';
import type { Chapter } from '../../types/contracts';

const divisions = ['内篇', '外篇', '杂篇'];
type GalleryProps = {
  chapters: Chapter[];
  currentId: string;
  onSelect: (chapterId: string) => void;
  onClose: () => void;
};

export function ChapterGalleryModal({ chapters, currentId, onSelect, onClose }: GalleryProps) {
  const [division, choose] = useState('全部');
  const [query, search] = useState('');
  const [compact, setCompact] = useState(false);
  const counts = useLoad(async () => {
    const totals = new Map<string, number>();
    // Seeded passage IDs use <chapter>_pNNN. Count linked notes, never annotations.
    for (const note of await callCommand('list_notes', {})) {
      const id = note.passage_id?.replace(/_p\d+$/, '');
      if (id) totals.set(id, (totals.get(id) ?? 0) + 1);
    }
    return totals;
  });
  const matches = chapters.filter(
    (c) => (division === '全部' || division === c.division) && c.title.includes(query.trim()),
  );
  function entry(c: Chapter) {
    return (
      <button
        key={c.id}
        className="gallery-entry"
        aria-current={c.id === currentId}
        onClick={() => {
          onClose();
          onSelect(c.id);
        }}
      >
        {!compact && (
          <span className="gallery-painting">
            <img src={chapterArt(c.id)} loading="lazy" alt="" />
            <span>翻开此篇</span>
          </span>
        )}
        <span className="gallery-caption">
          {compact ? (
            <small>{String(c.order_index).padStart(2, '0')}</small>
          ) : (
            <i className="seal">{c.division}</i>
          )}
          <strong>{c.title}</strong>
          {c.id === currentId && <small className="reading-stamp">正在研读</small>}
        </span>
        {!compact && (
          <span className="gallery-progress">
            共 {c.passage_count} 节　白话 {c.interpretation_count}　手记{' '}
            {counts.data ? (counts.data.get(c.id) ?? 0) : '…'}
          </span>
        )}
      </button>
    );
  }
  return (
    <Modal title="展卷 · 庄子三十三篇" close={onClose}>
      <div className="gallery-tools row">
        <div className="reader-switch" role="group" aria-label="篇类">
          {['全部', ...divisions].map((d) => (
            <B key={d} aria-pressed={division === d} onClick={() => choose(d)}>
              {d}({d === '全部' ? chapters.length : chapters.filter((c) => c.division === d).length})
            </B>
          ))}
        </div>
        <input
          className="input flex"
          type="search"
          placeholder="搜索篇名"
          aria-label="搜索篇名"
          value={query}
          onChange={(e) => search(e.target.value)}
        />
        <div className="reader-switch" role="group" aria-label="目录视图">
          <B aria-pressed={!compact} onClick={() => setCompact(false)}>
            画卷视图
          </B>
          <B aria-pressed={compact} onClick={() => setCompact(true)}>
            简明目录
          </B>
        </div>
      </div>
      {counts.error && counts.pending}
      <div key={division + query + compact} className={compact ? 'gallery-index' : 'gallery-grid'}>
        {!matches.length && <p role="status">没有找到这一篇，请换个篇名或篇类。</p>}
        {compact
          ? divisions.map((d) => {
              const group = matches.filter((c) => c.division === d);
              return group.length ? (
                <section key={d}>
                  <h3>{d}</h3>
                  {group.map(entry)}
                </section>
              ) : null;
            })
          : matches.map(entry)}
      </div>
    </Modal>
  );
}
