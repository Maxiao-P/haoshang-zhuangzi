import { useState } from 'react';
import { History, RotateCcw } from 'lucide-react';
import { B } from '../../lib/ui';
import type { Studio } from '../../types/contracts';

const origins: Record<string, string> = {
  manual: '自己写的',
  autosave: '自动保存',
  ai_polish: '采用 AI 建议',
  restore: '恢复旧版',
};

type Draft = Studio['versions'][number];

// Compare code points. Bound the table for long pasted manuscripts.
export function compareDrafts(old: string, current: string) {
  const a = Array.from(old), b = Array.from(current);
  const n = a.length, m = b.length;
  if (n * m > 400000 || !n || !m) return { before: old, after: current };
  const stride = m + 1;
  const lengths = new Uint32Array((n + 1) * stride);
  for (let i = n - 1; i >= 0; i--)
    for (let j = m - 1; j >= 0; j--) {
      const k = i * stride + j;
      lengths[k] = a[i] === b[j] ? 1 + lengths[k + stride + 1]
        : Math.max(lengths[k + stride], lengths[k + 1]);
    }
  const before = [], after = [];
  let i = 0, j = 0;
  while (i < n || j < m) {
    const k = i * stride + j;
    if (a[i] === b[j]) {
      before.push(a[i++]);
      after.push(b[j++]);
    } else if (j === m || (i < n && lengths[k + stride] >= lengths[k + 1])) {
      before.push(<del key={i}>{a[i++]}</del>);
    } else after.push(<ins key={j}>{b[j++]}</ins>);
  }
  return { before, after };
}

export function DraftHistory({ versions, value, final, restore }: {
  versions: Draft[];
  value: string;
  final: boolean;
  restore: (v: Draft) => void;
}) {
  const [id, choose] = useState<Draft['id']>();
  const v = versions.find(item => item.id === id) ?? versions.find(item => item.content !== value) ?? versions[0];
  const [open, toggle] = useState(false);
  const same = v?.content === value;
  const diff = open && v && !same && compareDrafts(v.content, value);
  return (
    <details className="draft-history" onToggle={e => toggle(e.currentTarget.open)}>
      <summary><History size={18} /> 以前的我怎么理解</summary>
      {!v ? <p>写下白话后，这里会留下每一版。</p> : open && (
        <article className="collation stack">
          <select className="input" aria-label="选择旧稿" value={v.id}
            onChange={e => choose(versions[e.target.selectedIndex].id)}>
            {versions.map((item, index) => (
              <option key={item.id} value={item.id}>
                第 {versions.length - index} 稿 · {new Date(item.created_at).toLocaleString()} · {item.change_note || origins[item.origin_type] || item.origin_type}
              </option>
            ))}
          </select>
          <div>
            <strong>旧稿{v.is_finalized && ' · 已定稿'}</strong>
            {v.change_note && <p>{v.change_note}</p>}
            <p className="prose">{diff ? diff.before : v.content}</p>
          </div>
          <div>
            <strong>当前稿{final && ' · 已定稿'}</strong>
            <p className="prose">{diff ? diff.after || '尚未落笔' : '两稿正文相同'}</p>
          </div>
          {(!same || final !== v.is_finalized) && <div className="row">
            <B icon={RotateCcw} onClick={() => restore(v)}>恢复旧版</B>
            <small>保留当前正文，沿用旧稿定稿状态</small>
          </div>}
        </article>
      )}
    </details>
  );
}
