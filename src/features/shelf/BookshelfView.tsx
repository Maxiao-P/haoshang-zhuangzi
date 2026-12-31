import { useState } from 'react';
import { ArrowRight, Bookmark, BookOpen } from 'lucide-react';
import { ART, bookArt } from '../../assets/art/manifest';
import { callCommand } from '../../lib/tauriApi';
import { B, useLoad, useNav } from '../../lib/ui';
import { useSettingsStore } from '../../stores/useSettingsStore';
import type { Book, Chapter } from '../../types/contracts';
import { bookRoute } from '../reader/bookPosition';
import './bookshelf.css';

const introductions: Record<string, string> = {
  zhuangzi: '从北冥的鲲鹏到梦中的蝴蝶，庄子借一个个寓言，邀人换个眼光看天地，也看自己心中的得失与自由。',
  daodejing: '水善利万物而不争。沿着老子笔下的水、山谷与婴儿，细读柔弱与刚强、有与无之间的道理。',
  daxue: '从明明德说起，由格物、致知一步步走向修身、齐家，看看日常的一念一行，如何与天下相连。',
  zhongyong: '喜怒哀乐未发之时，心是什么样子？从独处时的慎重读起，体会待人接物间恰到好处的分寸。',
  lunyu: '孔子与弟子谈学问、交朋友，也谈如何侍奉父母。循着这些简短的问答，听见杏坛上各有性情的声音。',
};
function count(n: number) {
  const digit = '零一二三四五六七八九';
  if (n < 10) return digit[n];
  if (n >= 100) return String(n);
  return (n < 20 ? '' : digit[Math.floor(n / 10)]) + '十' + (n % 10 ? digit[n % 10] : '');
}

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
  return passage ? <> · 第{passage.order_index}节</> : null;
}

function Desk({ book, chapters }: { book: Book; chapters: Chapter[] }) {
  const { go } = useNav();
  const route = bookRoute(book.id, chapters);
  const chapter = chapters.find((c) => c.id === route.chapter);
  return (
    <aside className="shelf-desk" aria-label="案头书签">
      <img src={bookArt(book.cover_key || book.id)} alt="" />
      <div aria-live="polite" aria-atomic="true">
        <h2>{book.title} <i className="seal">{book.category}</i></h2>
        <p className="edition">{book.dynasty} · {book.author}</p>
        <h3>{book.subtitle}</h3>
        <p className="book-intro">{book.description.trim() || introductions[book.id]}</p>
        <p className="book-tally">
          <span>{route.id && chapter ? '读至第 ' + chapter.order_index + ' 篇 / 共' : '共'} {book.chapter_count} 篇</span>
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
  const current = useSettingsStore((s) => s.settings.last_book_id);
  const [picked, select] = useState(current);
  const { data, pending } = useLoad(async () => {
    const [books, chapters] = await Promise.all([callCommand('list_books'), callCommand('list_chapters')]);
    return { books, chapters };
  }, [revision]);
  if (!data) return pending;
  const { books, chapters } = data;
  const selected = books.find((b) => b.id === picked) ?? books[0];
  if (!selected) return <p>书架尚无藏书</p>;
  return (
    <div className="bookshelf">
      <header>
        <h1>书房藏书 <i className="seal">濠上</i></h1>
        <p>现藏{count(books.length)}部典籍 · 共{count(chapters.length)}篇　随手抽卷，静心研读</p>
      </header>
      <div className="shelf-rack">
        {[...new Set(books.map((b) => b.category))].map((category) => (
          <section key={category} aria-label={category} className="shelf-tier">
            <h2>{category}</h2>
            {category === '道家' && <img className="shelf-landscape" src={ART.waitingBoat} alt="" />}
            {books.filter((b) => b.category === category).map((book) => (
              <button
                key={book.id}
                className="bound-book"
                data-work={book.id}
                aria-label={book.title}
                aria-pressed={selected.id === book.id}
                aria-current={current === book.id || undefined}
                title={'双击翻开《' + book.title + '》'}
                onClick={() => select(book.id)}
                onDoubleClick={() => book.chapter_count && go(bookRoute(book.id, chapters))}
              >
                <span className="silk-cover">
                  <img src={bookArt(book.cover_key || book.id)} alt="" />
                  <Binding />
                  <strong>{book.title}</strong>
                  <i aria-hidden="true">{book.dynasty}</i>
                  {current === book.id && <span className="silk-ribbon">在读</span>}
                </span>
              </button>
            ))}
            {category === '四书' && <div className="future-book"><span>孟子 · 五经</span><span>待入架</span></div>}
            <div className="wood-board" />
          </section>
        ))}
        <p className="shelf-help">单击看简介，双击翻开书册</p>
      </div>
      <Desk book={selected} chapters={chapters} />
    </div>
  );
}
