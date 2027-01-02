import { useRef, useState, type KeyboardEvent } from 'react';
import { ArrowRight, Bookmark, BookOpen } from 'lucide-react';
import { ART, bookArt } from '../../assets/art/manifest';
import { callCommand } from '../../lib/tauriApi';
import { B, useLoad, useNav } from '../../lib/ui';
import { useSettingsStore } from '../../stores/useSettingsStore';
import type { Book, Chapter } from '../../types/contracts';
import { bookRoute, visitedChapters } from '../reader/bookPosition';
import { chineseNumber } from '../../lib/chineseNumber';
import './bookshelf.css';

const introductions: Record<string, string> = {
  zhuangzi: '从北冥的鲲鹏到梦中的蝴蝶，庄子借一个个寓言，邀人换个眼光看天地，也看自己心中的得失与自由。',
  daodejing: '水善利万物而不争。沿着老子笔下的水、山谷与婴儿，细读柔弱与刚强、有与无之间的道理。',
  daxue: '从明明德说起，由格物、致知一步步走向修身、齐家，看看日常的一念一行，如何与天下相连。',
  zhongyong: '喜怒哀乐未发之时，心是什么样子？从独处时的慎重读起，体会待人接物间恰到好处的分寸。',
  lunyu: '孔子与弟子谈学问、交朋友，也谈如何侍奉父母。循着这些简短的问答，听见杏坛上各有性情的声音。',
};

// Keep the full date range on the desk and a short seal on the binding.
const dynastySeals: Record<string, string> = {
  西周至春秋战国: '周代',
  西周至春秋: '两周',
  战国至西汉: '战国至汉',
};

function Binding() {
  return (
    <svg className="thread" viewBox="0 0 150 220" aria-hidden="true">
      {[17, 79, 141, 203].map((y) => <circle key={y} cx="136" cy={y} r="2.6" />)}
      <path d="M136 0V220 M136 17H150 M136 79H150 M136 141H150 M136 203H150" />
    </svg>
  );
}

function SectionNumber({ chapterId, passageId }: { chapterId: string; passageId: string }) {
  const { data } = useLoad(() => callCommand('get_chapter_detail', { chapterId }), [chapterId]);
  const passage = data?.passages.find((p) => p.id === passageId);
  return passage ? <> · 第{passage.order_index}节 {passage.section_title}</> : null;
}

function Desk({ book, books, chapters, visited }: {
  book: Book; books: Book[]; chapters: Chapter[]; visited: Set<string>;
}) {
  const { go } = useNav();
  const route = bookRoute(book.id, chapters);
  const chapter = chapters.find((c) => c.id === route.chapter);
  const explored = chapters.filter((c) => c.book_id === book.id && (
    visited.has(c.id) || (route.id && c.id === route.chapter) ||
    c.interpretation_count || c.annotation_count || c.note_count
  )).length;
  return (
    <aside className="shelf-desk" aria-label="案头书签">
      <div className="desk-scroll">
        {books.map((b) => (
          <img key={b.id} src={bookArt(b.cover_key || b.id)} alt="" data-visible={b.id === book.id} />
        ))}
      </div>
      <div aria-live="polite" aria-atomic="true">
        <h2 key={book.id}>{book.title} <i className="seal">{book.category}</i></h2>
        <p className="edition">{book.dynasty} · {book.author}</p>
        <h3>{book.subtitle}</h3>
        <div className="book-intro">
          {books.map((b) => (
            <p key={b.id} aria-hidden={b.id !== book.id}>{b.description.trim() || introductions[b.id]}</p>
          ))}
        </div>
        <p key={'tally-' + book.id} className="book-tally">
          <span title="按本机翻阅记录、书签、批注、白话与手记去重">涉猎 {explored} / {book.chapter_count} 篇</span>
          <span>已写 {book.interpretation_count} 段白话</span>
          <span>手记 {book.note_count} 则</span>
        </p>
        {chapter && (
          <p className="desk-position">
            <Bookmark size={18} aria-hidden="true" />
            {route.id ? '上次读至' : '从这里读起'}　{chapter.title}
            {route.id && <SectionNumber chapterId={chapter.id} passageId={route.id} />}
          </p>
        )}
      </div>
      <B kind="primary" icon={BookOpen} disabled={!chapter} onClick={() => go(route)}>
        翻开此书 · {route.id ? '继续研读' : '开始研读'} <ArrowRight size={19} />
      </B>
    </aside>
  );
}

export function BookshelfView() {
  const { go, revision } = useNav();
  const current = useSettingsStore((s) => s.settings.last_passage_id ? s.settings.last_book_id : undefined);
  const preferredColumn = useRef<number | null>(null);
  const [picked, select] = useState(current);
  const { data, pending } = useLoad(async () => {
    const [books, chapters] = await Promise.all([callCommand('list_books'), callCommand('list_chapters')]);
    return { books, chapters, visited: visitedChapters() };
  }, [revision]);
  if (!data) return pending;
  const { books, chapters, visited } = data;
  const tiers = [...new Set(books.map((b) => b.category))].map((category) =>
    books.filter((b) => b.category === category),
  );
  function navigate(event: KeyboardEvent<HTMLButtonElement>, row: number, column: number) {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const { key, currentTarget } = event;
    const book = tiers[row][column];
    if (key === 'Enter' || key === ' ') {
      event.preventDefault();
      if (!event.repeat && book.chapter_count) go(bookRoute(book.id, chapters));
      return;
    }
    const horizontal = key === 'ArrowRight' ? 1 : key === 'ArrowLeft' ? -1 : 0;
    const vertical = key === 'ArrowDown' ? 1 : key === 'ArrowUp' ? -1 : 0;
    if (!horizontal && !vertical) return;
    event.preventDefault();
    const order = tiers.flat();
    const tier = tiers[(row + vertical + tiers.length) % tiers.length];
    // Remember the column across shorter tiers so ↑ then ↓ returns to the same book.
    preferredColumn.current = horizontal ? null : preferredColumn.current ?? column;
    const next = horizontal
      ? order[(order.indexOf(book) + horizontal + order.length) % order.length]
      : tier[Math.min(preferredColumn.current ?? column, tier.length - 1)];
    select(next.id);
    currentTarget.closest('.shelf-rack')?.querySelectorAll('button')[order.indexOf(next)].focus();
  }
  const selected = books.find((b) => b.id === picked) ?? books[0];
  if (!selected) return <p>书架尚无藏书</p>;
  return (
    <div className="bookshelf">
      <header>
        <h1>书房藏书 <i className="seal">濠上</i></h1>
        <p>现藏{chineseNumber(books.length)}部典籍 · 共{chineseNumber(chapters.length)}篇　随手抽卷，静心研读</p>
      </header>
      <div className="shelf-rack">
        {tiers.map((tier, row) => {
          const { category } = tier[0];
          return (
            <section key={category} aria-label={category} className="shelf-tier">
              <h2>{category}</h2>
              {category === '道家' && <img className="shelf-landscape" src={ART.waitingBoat} alt="" />}
              {tier.map((book, column) => (
                <button
                  key={book.id}
                  className="bound-book"
                  tabIndex={selected.id === book.id ? 0 : -1}
                  onKeyDown={(event) => navigate(event, row, column)}
                  data-work={book.id}
                  aria-label={book.title}
                  aria-pressed={selected.id === book.id}
                  aria-current={current === book.id || undefined}
                  title={'双击翻开《' + book.title + '》'}
                  onClick={() => {
                    preferredColumn.current = null;
                    select(book.id);
                  }}
                  onDoubleClick={() => book.chapter_count && go(bookRoute(book.id, chapters))}
                >
                  <span className="silk-cover">
                    <img src={bookArt(book.cover_key || book.id)} alt="" />
                    <Binding />
                    <strong>{book.title}</strong>
                    <i aria-hidden="true">{dynastySeals[book.dynasty] ?? book.dynasty}</i>
                    {current === book.id && <span className="silk-ribbon">在读</span>}
                  </span>
                </button>
              ))}
              <div className="wood-board" />
            </section>
          );
        })}
        <p className="shelf-help">单击看简介，双击翻开　·　方向键选书，回车或空格翻开</p>
      </div>
      <Desk book={selected} books={books} visited={visited} chapters={chapters} />
    </div>
  );
}
