import { useState } from 'react';
import { PanelRightClose, Plus, LockKeyhole } from 'lucide-react';
import { B, useLoad, formatNoteSource, noteTypes } from '../../lib/ui';
import { callCommand } from '../../lib/tauriApi';
import { useSettingsStore } from '../../stores/useSettingsStore';
import type { Passage } from '../../types/contracts';
export function Materials({
  close,
  insert,
}: {
  close: () => void;
  insert: (text: string, privateNote: boolean, p?: Passage) => void;
}) {
  const [tab, set] = useState(0),
    [chapter, pick] = useState(useSettingsStore.getState().settings.last_chapter_id),
    [query, search] = useState('');
  const chapters = useLoad(() => callCommand('list_chapters'));
  const source = useLoad(async () => {
    if (tab === 0 || tab === 3)
      return (
        await callCommand('list_notes', { filter: tab === 0 ? { in_weekly_basket: true } : {} })
      ).map((n) => ({
        text: n.content,
        name: [n.title || noteTypes[n.note_type], formatNoteSource(n, true)].filter(Boolean).join(' · '),
        personal: n.note_type === 'life_case',
        p: undefined as Passage | undefined,
      }));
    // Chapter reads move the backend bookmark. Restore it for material browsing.
    const { last_chapter_id, last_passage_id } = useSettingsStore.getState().settings;
    const data = await callCommand('get_chapter_detail', { chapterId: chapter });
    if (last_chapter_id !== chapter)
      await callCommand('update_app_settings', { patch: { last_chapter_id, last_passage_id } });
    return data.passages
      .map((p) => ({
        text: tab === 1 ? p.original : p.interpretation?.content || '',
        name: data.chapter.title + ' · ' + (p.section_title || '第 ' + p.order_index + ' 节'),
        personal: false,
        p: tab === 1 ? p : undefined,
      }))
      .filter((i) => i.text);
  }, [tab, chapter]);
  const items = source.data?.filter((i) => (i.name + i.text).includes(query));
  return (
    <aside className="materials">
      <div className="row between">
        <h3>备课素材</h3>
        <B aria-label="收起素材" icon={PanelRightClose} onClick={close} />
      </div>
      <div className="material-tabs">
        {['本周备课篮', '庄子原文', '我的白话', '全部手记'].map((v, i) => (
          <B
            key={i}
            kind={tab === i ? 'soft' : 'ghost'}
            onClick={() => {
              set(i);
              search('');
              source.set(undefined);
            }}
            disabled={tab === i}
          >
            {v}
          </B>
        ))}
      </div>
      {(tab === 1 || tab === 2) && (
        <select
          className="select"
          aria-label="篇目"
          value={chapter}
          onChange={(e) => {
            pick(e.target.value);
            source.set(undefined);
          }}
        >
          {chapters.data?.map((c) => (
            <option key={c.id} value={c.id}>
              {c.title}
            </option>
          ))}
        </select>
      )}
      <input
        className="input"
        placeholder="查找素材"
        value={query}
        onChange={(e) => search(e.target.value)}
      />
      {source.error || !items ? (
        source.pending
      ) : !items.length ? (
        <p className="quiet">这里还没有素材，试试其他篇目或分类。</p>
      ) : (
        items.map(({ text, name, personal, p }, i) => (
          <article key={i}>
            <strong className="ochre">{name}</strong>
            <p>{text}</p>
            <B icon={Plus} kind={personal ? 'ghost' : 'soft'} onClick={() => insert(text, false, p)}>
              放到幻灯片
            </B>
            <B icon={LockKeyhole} kind={personal ? 'ochre' : 'ghost'} onClick={() => insert(text, true)}>
              ＋ 放进讲师备注
            </B>
          </article>
        ))
      )}
    </aside>
  );
}
