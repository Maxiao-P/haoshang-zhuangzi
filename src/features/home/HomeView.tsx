import { activeLessons, useLessonChanges } from '../lecture/useLessonChanges';
import { ArrowRight, BookOpen, NotebookPen, ShoppingBasket } from 'lucide-react';
import { bookRoute } from '../reader/bookPosition';
import { bookArt, chapterArt } from '../../assets/art/manifest';
import { B, useNav, useLoad, formatNoteSource, noteTypes } from '../../lib/ui';
import { callCommand, listLessonsWithPreview } from '../../lib/tauriApi';
import { useSettingsStore } from '../../stores/useSettingsStore';
import { Current } from '../lecture/LectureHallView';
import { HomeColophon } from '../../components/CreatorColophon';
function greeting() {
  const d = new Date(),
    h = d.getHours();
  const lunar = new Intl.DateTimeFormat('zh-CN-u-ca-chinese', {
    month: 'long',
    day: 'numeric',
  }).format(d);
  const terms =
    '小寒 大寒 立春 雨水 惊蛰 春分 清明 谷雨 立夏 小满 芒种 夏至 小暑 大暑 立秋 处暑 白露 秋分 寒露 霜降 立冬 小雪 大雪 冬至'.split(
      ' ',
    );
  const offsets = [
    0, 21208, 42467, 63836, 85337, 107014, 128867, 150921, 173149, 195551, 218072, 240693, 263343,
    285989, 308563, 331033, 353350, 375494, 397447, 419210, 440795, 462224, 483532, 504758,
  ];
  const term = offsets.filter(
    (t) =>
      Date.UTC(1900, 0, 6, 2, 5) + (d.getFullYear() - 1900) * 31556925974.7 + t * 60000 <=
      d.getTime(),
  ).length;
  return (
    (h < 6 ? '夜深了' : h < 12 ? '早安' : h < 18 ? '午安' : '晚上好') +
    '　·　农历' +
    lunar +
    '　·　' +
    terms[(term + 23) % 24]
  );
}
const lines = [
  '乘天地之正，而御六气之辩',
  '天地与我并生，万物与我为一',
  '依乎天理，游刃有余',
  '虚室生白，吉祥止止',
  '德不形者，物不能离也',
  '相濡以沫，不如相忘于江湖',
  '至人之用心若镜',
];

export function HomeView() {
  const { go, revision, open } = useNav(),
    last = useSettingsStore((s) => s.settings.last_passage_id);
  const { data, pending, reload } = useLoad(async () => {
    const [home, lessons, chapters] = await Promise.all([
      callCommand('get_home_summary'),
      listLessonsWithPreview(),
      callCommand('list_chapters'),
    ]);
    return { ...home, chapters, current_lesson: activeLessons(lessons)[0] };
  }, [revision]);
  useLessonChanges(reload);
  if (!data) return pending;
  const { last_chapter: c, last_passage: p, current_lesson: l } = data;
  const fresh = !last && (!l || l.id === 'demo') && !data.last_lesson_carryover;
  const excerpt = p.original.slice(0, 56);
  const text = excerpt.slice(
    0,
    excerpt.lastIndexOf('。') >= 18 ? excerpt.lastIndexOf('。') + 1 : excerpt.length,
  );
  return (
    <div className="home stack">
      <header className="scroll-art">
        <img
          fetchPriority="high"
          src={bookArt(
            data.last_book?.id === 'zhuangzi' ? 'zhuangzi' : data.last_book?.cover_key || c.book_id,
          )}
          alt=""
        />
        <div className="stack">
          <div className="eyebrow">{greeting()}</div>
          <h1>
            {c.title}{' '}
            {data.last_book?.title && data.last_book.title !== c.title && (
              <i className="seal book-seal">{data.last_book.title}</i>
            )}
            <i className="seal">{c.division}</i>
          </h1>
          <p>
            {text}
            {!text.endsWith('。') && text.length < p.original.length ? '…' : ''}
          </p>
          <div className="row">
            <B
              icon={BookOpen}
              kind="primary"
              onClick={() => go({ page: 'reader', chapter: c.id, id: p.id })}
            >
              {fresh ? '开始研读' : '继续研读'} <ArrowRight size={18} />
            </B>
            {!fresh && (
              <B kind="secondary" onClick={() => go({ page: 'studio', id: p.id })}>
                读懂这一段
              </B>
            )}
          </div>
          {fresh && (
            <div className="row actions">
              {l && (
                <B onClick={() => go({ page: 'slides', id: l.id })}>打开《庖丁解牛》示例课件</B>
              )}
              <B kind="secondary" onClick={() => go({ page: 'lesson', importDeck: true })}>
                导入以前的 PPT
              </B>
            </div>
          )}
        </div>
      </header>
      {data.books?.length > 1 && (
        <section className="home-library" aria-label="书房藏书">
          <div className="row between">
            <h2>书房藏书</h2>
            <B onClick={() => go({ page: 'shelf' })}>走进藏书架 →</B>
          </div>
          {data.books.map((book) => (
            <button
              key={book.id}
              className="paper-surface"
              disabled={!book.chapter_count}
              onClick={() => go(bookRoute(book.id, data.chapters))}
            >
              <img src={bookArt(book.cover_key || book.id)} alt="" />
              <strong>{book.title}</strong>
              <small>{book.chapter_count}篇</small>
            </button>
          ))}
        </section>
      )}
      <div className="home-bottom">
        <section className="stack">
          <div className="row between">
            <h2>本周正在准备</h2>
            <B onClick={() => go({ page: 'lesson' })}>课件讲堂 →</B>
          </div>
          {l ? (
            <Current lesson={l} reload={reload} home />
          ) : (
            <B kind="secondary" onClick={() => go({ page: 'lesson', create: true })}>
              ＋ 新建本周课件
            </B>
          )}
        </section>
        <section className="stack">
          <div className="row between">
            <h2>近日手记</h2>
            <B onClick={() => go({ page: 'notes' })}>全部手记 →</B>
          </div>
          <div className="paper-surface recent">
            {data.recent_notes.slice(0, 2).map((n) => (
              <button key={n.id} className="line" onClick={() => go({ page: 'notes', id: n.id })}>
                <small>
                  {noteTypes[n.note_type]}
                  {n.chapter_title && ` · ${formatNoteSource(n, true)}`}　·　
                  {new Date(n.updated_at).toLocaleDateString()}
                </small>
                <p>{n.title || n.content}</p>
              </button>
            ))}
            {!data.recent_notes.length && (
              <B icon={NotebookPen} onClick={() => open('quick')}>
                写下第一则感悟
              </B>
            )}
            <B icon={ShoppingBasket} onClick={() => go({ page: 'notes', id: 'basket' })}>
              本周备课篮　{data.basket_count} 条 →
            </B>
          </div>
        </section>
      </div>
      <section className="volumes stack">
        <h2 className="rule">案头常读 · 内篇七卷</h2>
        <div className="bookmarks">
          {data.chapters
            .filter((c) => c.book_id === 'zhuangzi' && c.division === '内篇')
            .map((c) => (
              <button
                key={c.id}
                className="paper-surface"
                onClick={() => go({ page: 'reader', chapter: c.id })}
              >
                <img src={chapterArt(c.id)} alt="" />
                <strong>
                  <i className="seal">{'一二三四五六七'[c.order_index - 1]}</i> {c.title}
                </strong>
                <span>{lines[c.order_index - 1]}</span>
                <small>已写 {c.interpretation_count} 段白话</small>
              </button>
            ))}
        </div>
      </section>
      <HomeColophon onOpenAbout={() => open('settings')} />
    </div>
  );
}
