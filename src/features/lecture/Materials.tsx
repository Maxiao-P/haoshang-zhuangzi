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
          <div>
            <p>这本书还没有篇目，先翻翻手记吧。</p>
            <B onClick={() => { setBook(''); setTab('手记'); }}>查看全部手记</B>
          </div>
        ) : (
          chapters.pending
        )
      ) : (
        <Excerpts
          key={[tab, scope, selected].join(':')}
          tab={tab}
          book={scope}
          chapter={selected}
          browse={() => {
            if (tab === '原文') {
              setBook('');
              setTab('手记');
            } else {
              if (!book) setBook(settings.last_book_id || 'zhuangzi');
              setTab('原文');
            }
          }}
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
  browse,
}: {
  browse: () => void;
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
          <div className="empty" role="status">
            <p className="quiet">
              {query.trim() ? '没找到这段素材，试试只搜几个字。'
                : {
                    备课篮: '备课篮还是空的。先挑一段原文，和大家一起读吧。',
                    原文: '这一篇还没有原文，可以先从手记里挑几句。',
                    我的白话: '这一篇还没写过白话，先看看原文吧。',
                    手记: '这里还没有手记，可以先从原文里选一句。',
                  }[tab]}
            </p>
            <B kind="soft" onClick={query.trim() ? () => search('') : browse}>
              {query.trim() ? '清空搜索' : tab === '原文' ? '查看全部手记' : '去选原文'}
            </B>
          </div>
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
