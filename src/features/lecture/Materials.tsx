import { PaperSelect } from '../../components/PaperSelect';
import { useState } from 'react';
import { PanelRightClose, Plus, LockKeyhole } from 'lucide-react';
import { B, useLoad, formatNoteSource, noteTypes } from '../../lib/ui';
import { callCommand, listBooks, listChapters } from '../../lib/tauriApi';
import { useSettingsStore } from '../../stores/useSettingsStore';
import type { Passage } from '../../types/contracts';

type Props = {
  close: () => void;
  insert: (text: string, privateNote: boolean, p?: Passage) => void;
};
const tabs = ['备课篮', '原文', '我的白话', '手记'] as const;
type Tab = (typeof tabs)[number];

export function Materials({ close, insert }: Props) {
  const settings = useSettingsStore((s) => s.settings);
  const [tab, setTab] = useState<Tab>('备课篮');
  const [book, setBook] = useState(settings.last_book_id || 'zhuangzi');
  const [chapter, pick] = useState(settings.last_chapter_id);
  const books = useLoad(listBooks);
  const chapters = useLoad(
    async () => ({ book, rows: book ? await listChapters(book) : [] }),
    [book],
  );
  const rows = chapters.data?.book === book ? chapters.data.rows : undefined;
  const byChapter = tab === '原文' || tab === '我的白话';
  const selected = byChapter
    ? (rows?.find((c) => c.id === chapter)?.id ?? rows?.[0]?.id)
    : undefined;
  const scope = tab === '备课篮' ? '' : book;
  return (
    <aside className="materials">
      <div className="row between">
        <h3>备课素材</h3>
        <B aria-label="收起素材" icon={PanelRightClose} onClick={close} />
      </div>
      <div className="tabs material-tabs">
        {tabs.map((t) => (
          <button
            key={t}
            aria-label={t === '备课篮' ? '本周备课篮' : t}
            aria-pressed={tab === t}
            onClick={() => {
              if (!book && t !== '手记') setBook(settings.last_book_id || 'zhuangzi');
              setTab(t);
            }}
          >
            {t}
          </button>
        ))}
      </div>
      {tab !== '备课篮' &&
        (books.error ? (
          books.pending
        ) : (
          <div className="material-scope">
            <PaperSelect
              aria-label="典籍"
              value={book}
              onChange={(value) => {
                setBook(value);
                pick(settings.book_positions?.[value]?.chapter_id ?? '');
              }}
              options={[
                ...(tab === '手记' ? [{ value: '', label: '全部手记' }] : []),
                ...(books.data ?? []).map((b) => ({ value: b.id, label: b.title })),
              ]}
            />
            {byChapter && (
              <PaperSelect
                aria-label="篇目"
                value={selected}
                onChange={pick}
                options={(rows ?? []).map((c) => ({ value: c.id, label: c.title }))}
              />
            )}
          </div>
        ))}
      {byChapter && !selected ? (
        rows ? (
          <p>本书暂无篇目</p>
        ) : (
          chapters.pending
        )
      ) : (
        <Excerpts
          key={[tab, scope, selected].join(':')}
          tab={tab}
          book={scope}
          chapter={selected}
          insert={insert}
        />
      )}
    </aside>
  );
}

// Each source has its own lifetime so a late response can never insert a previous book.
function Excerpts({
  tab,
  book,
  chapter,
  insert,
}: {
  tab: Tab;
  book: string;
  chapter?: string;
  insert: Props['insert'];
}) {
  const [query, search] = useState('');
  const source = useLoad(async () => {
    if (!chapter) {
      const filter = tab === '备课篮' ? { in_weekly_basket: true } : book ? { book_id: book } : {};
      return (await callCommand('list_notes', { filter })).map((n) => ({
        text: n.content,
        name: [n.title || noteTypes[n.note_type], formatNoteSource(n, true)]
          .filter(Boolean)
          .join(' · '),
        personal: n.note_type === 'life_case',
        p: undefined as Passage | undefined,
      }));
    }
    const data = await callCommand('get_chapter_detail', { chapterId: chapter });
    return data.passages
      .map((p) => ({
        text: tab === '原文' ? p.original : p.interpretation?.content || '',
        name: data.chapter.title + ' · ' + (p.section_title || '第 ' + p.order_index + ' 节'),
        personal: false,
        p: tab === '原文' ? p : undefined,
      }))
      .filter((i) => i.text.trim());
  });
  const items = source.data?.filter((i) => (i.name + i.text).includes(query.trim()));
  return (
    <>
      <input
        className="input"
        type="search"
        aria-label="查找素材"
        placeholder="查找素材"
        value={query}
        onChange={(e) => search(e.target.value)}
      />
      <div className="excerpts">
        {source.error || !items ? (
          source.pending
        ) : !items.length ? (
          <p className="quiet">
            {query
              ? '没有找到匹配的素材。'
              : tab === '备课篮'
                ? '备课篮还是空的。选「原文」从五部典籍中摘录，或从手记里选材。'
                : '这里还没有素材，试试其他篇目或分类。'}
          </p>
        ) : (
          items.map(({ text, name, personal, p }, i) => (
            <article key={i}>
              <strong className="ochre">{name}</strong>
              <p>{text}</p>
              <div className="row">
                <B
                  icon={Plus}
                  kind={personal ? 'ghost' : 'soft'}
                  onClick={() => insert(text, false, p)}
                >
                  放到幻灯片
                </B>
                <B
                  icon={LockKeyhole}
                  kind={personal ? 'ochre' : 'ghost'}
                  onClick={() => insert(text, true)}
                >
                  放进讲师备注
                </B>
              </div>
            </article>
          ))
        )}
      </div>
    </>
  );
}
