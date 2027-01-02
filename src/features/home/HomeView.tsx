import { activeLessons, useLessonChanges } from '../lecture/useLessonChanges';
import { ArrowRight, BookOpen, NotebookPen, ShoppingBasket } from 'lucide-react';
import { bookRoute } from '../reader/bookPosition';
import { ART, bookArt, chapterArt } from '../../assets/art/manifest';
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
  return [h < 6 ? '夜深了' : h < 12 ? '早安' : h < 18 ? '午安' : '晚上好', '农历' + lunar, terms[(term + 23) % 24]];
}
const lines: Record<string, string[]> = {
  zhuangzi: [
    '乘天地之正，而御六气之辩',
    '天地与我并生，万物与我为一',
    '依乎天理，游刃有余',
    '虚室生白，吉祥止止',
    '德不形者，物不能离也',
    '相濡以沫，不如相忘于江湖',
    '至人之用心若镜',
  ],
  daxue: ['在明明德，在亲民，在止于至善', '苟日新，日日新，又日新', '所谓诚其意者，毋自欺也', '上老老而民兴孝'],
  zhongyong: ['天命之谓性，率性之谓道', '君子之道费而隐', '自诚明，谓之性', '大哉圣人之道'],
  daodejing: [
    '道可道，非常道', '三十辐共一毂', '孔德之容，惟道是从', '夫佳兵者，不祥之器',
    '上德不德，是以有德', '为学日益，为道日损', '其政闷闷，其民淳淳',
  ],
  lunyu: [
    '学而时习之，不亦说乎', '为政以德，譬如北辰', '八佾舞于庭', '里仁为美',
    '虽在缧绁之中，非其罪也', '雍也可使南面', '述而不作，信而好古',
  ],
  mengzi: ['何必曰利', '与民同乐', '养浩然之气', '得道者多助', '道性善，言必称尧舜', '富贵不能淫', '不以规矩，不能成方圆'],
  shijing: ['关关雎鸠，在河之洲', '泛彼柏舟，亦泛其流', '彼黍离离，彼稷之苗', '陟彼岵兮，瞻望父兮', '月出皎兮，佼人僚兮', '呦呦鹿鸣，食野之苹', '鸿雁于飞，肃肃其羽'],
  shangshu: ['尧舜如何择贤', '随山刊木，奠高山大川', '听商王誓师与迁都', '惟人，万物之灵', '敬明乃罚'],
  liji: ['毋不敬，俨若思', '曾子易箦', '顺时而取，节用有度', '教学相长', '凡音之起，由人心生也', '大道之行也，天下为公', '礼，时为大'],
  zhouyi: ['潜龙勿用', '小往大来', '雷电噬嗑', '山上有泽', '扬于王庭', '火在水上', '天尊地卑，乾坤定矣'],
  chunqiu: ['春，王正月', '长勺之战', '晋楚争衡', '诸侯会盟', '子罕不受玉', '鲁国的暮年'],
};

export function HomeView() {
  const { go, revision, open } = useNav(),
    last = useSettingsStore((s) => s.settings.last_passage_id);
  const { data, pending, reload } = useLoad(async () => {
    const [home, lessons, chapters] = await Promise.all([
      callCommand('get_home_summary'),
      listLessonsWithPreview(),
      callCommand('list_chapters'),
    ]);
    // Resolve the local font subsets that set the seal and seasonal rule positions.
    const season = greeting();
    const { last_chapter: c, last_passage: p } = home;
    if (document.fonts) {
      await Promise.allSettled([
        document.fonts.load('600 1em "Noto Serif SC"', [c.title, c.book_title, c.division].join(' ')),
        document.fonts.load('400 1em "Noto Serif SC"', season.join(' · ') + p.original.slice(0, 48)),
        document.fonts.load('400 1em "Noto Sans SC"', [c.book_title, c.title, p.section_title, '上次研读 · 第1节'].join(' ')),
      ]);
    }
    return { ...home, season, chapters, current_lesson: activeLessons(lessons)[0] };
  }, [revision]);
  useLessonChanges(reload);
  if (!data) return pending;
  const { last_chapter: c, last_passage: p, current_lesson: l } = data;
  const fresh = !last && l?.id === 'demo' && !data.last_lesson_carryover;
  const inner = c.book_id === 'zhuangzi';
  const volumes = data.chapters
    .filter((chapter) => chapter.book_id === c.book_id && (!inner || chapter.division === '内篇'))
    .sort((a, b) => a.order_index - b.order_index)
    .slice(0, 7);
  const source = [c.book_title || data.last_book?.title, c.title]
    .filter((title, i, all) => title && all.indexOf(title) === i).join(' · ');
  const excerpt = Array.from(p.original).slice(0, 48).join('');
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
          <div className="season">{data.season.map((part, i) => (
            <span key={i}>{i > 0 && '·　'}{part}</span>
          ))}</div>
          <h1>
            {c.title.replace(/（[^）]*章）$/, '')}{' '}
            <i className="seal book-seal">{data.last_book?.title || c.book_title}</i>
            <i className="seal">{c.division}</i>
          </h1>
          <div className="reading-source">
            {last ? '上次研读' : '开卷'} · {source} · 第{p.order_index}节 {p.section_title}
          </div>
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
              {last ? '继续研读' : '开始研读'} <ArrowRight size={18} />
            </B>
            <B kind="secondary" onClick={() => go({ page: 'studio', id: p.id })}>
              读懂这一段
            </B>
          </div>
          {fresh && (
            <div className="row actions">
              <B onClick={() => go({ page: 'slides', id: l.id })}>打开《庖丁解牛》示例课件</B>
              <B kind="secondary" onClick={() => go({ page: 'lesson', importDeck: true })}>
                导入以前的 PPT
              </B>
            </div>
          )}
        </div>
      </header>
      {data.books?.length > 1 && (
        <section className="home-library" aria-label="书房藏书">
          <h2>书房藏书</h2>
          <div className="book-slips">
            {data.books.map((book, i) => (
              <button
                key={book.id}
                className="book-slip"
                data-work={book.id}
                data-group-start={i > 0 && book.category !== data.books[i - 1].category || undefined}
                aria-current={last && book.id === c.book_id ? true : undefined}
                disabled={!book.chapter_count}
                onClick={() => go(bookRoute(book.id, data.chapters))}
              >
                <strong>{book.title}</strong>
                <small>{last && book.id === c.book_id ? '在读' : book.chapter_count + ' 篇'}</small>
              </button>
            ))}
          </div>
          <B onClick={() => go({ page: 'shelf' })}>走进藏书架 →</B>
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
            <div className="current manuscript">
              <div className="blank-slide">
                <img src={ART.slideHills} alt="" />
                <h3>本周尚无待讲课件</h3>
              </div>
              <div className="description stack">
                <p className="quiet">把读到的原文、白话与手记放进来，就能排成一页页 16:9 讲稿。</p>
                <div className="row">
                  <B kind="primary" onClick={() => go({ page: 'lesson', create: true })}>
                    ＋ 新建本周课件
                  </B>
                  <B kind="secondary" onClick={() => go({ page: 'lesson', importDeck: true })}>
                    导入以前的 PPT
                  </B>
                </div>
              </div>
            </div>
          )}
        </section>
        <section className="stack">
          <div className="row between">
            <h2>近日手记</h2>
            <B onClick={() => go({ page: 'notes' })}>全部手记 →</B>
          </div>
          <div className="recent">
            {data.recent_notes.slice(0, 2).map((n) => (
              <button key={n.id} className="line" onClick={() => go({ page: 'notes', id: n.id })}>
                <small>
                  <time dateTime={n.updated_at}>
                    {new Date(n.updated_at).toLocaleDateString('zh-CN', { month: 'long', day: 'numeric' })}
                  </time>
                  {noteTypes[n.note_type]}
                  {n.chapter_title && ` · ${formatNoteSource(n, true)}`}
                </small>
                <p>{n.title || n.content}</p>
              </button>
            ))}
            {!data.recent_notes.length && (
              <>
                <p className="quiet">读到喜欢的一句，随手记在这里。</p>
                <B icon={NotebookPen} onClick={() => open('quick')}>写一则手记</B>
              </>
            )}
            <B icon={ShoppingBasket} onClick={() => go({ page: 'notes', id: 'basket' })}>
              本周备课篮 · {data.basket_count} 条 →
            </B>
          </div>
        </section>
      </div>
      <section className="volumes stack">
        <h2 className="rule">案头常读 · {inner ? '庄子内篇七卷' : c.book_title + '精选'}</h2>
        <div className="bookmarks" data-work={c.book_id}>
          {volumes.map((c) => (
            <button
              key={c.id}
              className="paper-surface"
              onClick={() => go({ page: 'reader', chapter: c.id })}
            >
              <img src={chapterArt(c.id, c.book_id)} alt="" />
              <strong>
                <i className="seal">{'一二三四五六七'[c.order_index - 1]}</i> {c.title}
              </strong>
              <span>
                {c.title === '第三十八章' && c.book_id === 'daodejing'
                  ? '上德不德，是以有德'
                  : lines[c.book_id]?.[c.order_index - 1] ?? c.division}
              </span>
              <small>已写 {c.interpretation_count} 段白话</small>
            </button>
          ))}
        </div>
      </section>
      <HomeColophon onOpenAbout={() => open('settings')} />
    </div>
  );
}
