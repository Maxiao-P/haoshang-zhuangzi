import { ReadingDraft } from '../lecture/ReadingDraft';
import { plainSource } from '../../lib/sources';
import { memo, useEffect, useMemo, useState, useLayoutEffect, useRef } from 'react';
import {
  BookOpen,
  Maximize2,
  Minimize2,
  Copy,
  Ellipsis,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  LocateFixed,
  PanelLeft,
  PanelRight,
  PenLine,
  Heart,
  CircleHelp,
  Plus,
  X,
  MessageCircle,
  Save,
  NotebookPen,
} from 'lucide-react';
import { B, Modal, useBeforeLeave, useNav, passageSource, fail, basket, toast } from '../../lib/ui';
import { copyText } from '../../lib/copyText';
import { chineseNumber } from '../../lib/chineseNumber';
import { PaperSelect } from '../../components/PaperSelect';
import { callCommand } from '../../lib/tauriApi';
import { bookRoute, useBookPosition } from './bookPosition';
import { ReadingPopover } from '../../components/ReadingPopover';
import { RubyPassageText, anchorFor } from '../../components/RubyPassageText';
import { useChapter } from './useChapter';
import { formatPassageTitle, useReadingAnchor } from './useReadingAnchor';
import type { Note, Passage, Anchor, Annotation } from '../../types/contracts';
import { bookArt, chapterArt } from '../../assets/art/manifest';
import { Annotations } from '../../components/Annotations';
export { formatPassageTitle } from './useReadingAnchor';

type Selection = { marks?: Annotation[]; anchor: Anchor; rect: DOMRect };
const labels = { favorite: '喜欢', unclear: '没想明白', to_share: '想讲给大家' };
function title(p: Pick<Passage, 'section_title' | 'original'>) {
  return formatPassageTitle(p.section_title, p.original);
}

async function copyChapter(
  book: string,
  chapter: string,
  passages: Pick<Passage, 'section_title' | 'original' | 'interpretation'>[],
) {
  const sections: string[] = [];
  for (const p of passages) {
    const content = p.interpretation?.content.trim();
    if (!content) continue;
    sections.push(`${chineseNumber(sections.length + 1)}、${title(p)}\n${p.original}\n白话：${content}`);
  }
  if (!sections.length) return;
  const copied = await copyText([`《${book} · ${chapter}》我的白话`, ...sections].join('\n\n'));
  toast(copied ? `已复制本篇 ${sections.length} 段我的白话` : '复制未成功，请检查剪贴板权限后重试');
}

const Section = memo(function Section({
  bookTitle,
  chapterTitle,
  p,
  reload,
  focus,
  active,
}: {
  bookTitle: string;
  chapterTitle: string;
  active: boolean;
  focus: (id: string) => void;
  p: Passage;
  reload: () => void;
}) {
  const { go, open } = useNav(),
    [expanded, expand] = useState(false),
    [editing, edit] = useState(false),
    [sel, select] = useState<Selection>();
  useEffect(() => {
    if (!sel) return;
    const hide = () => select(undefined);
    const scroll = (e: Event) => {
      if (!(e.target instanceof Element && e.target.closest('.selection'))) hide();
    };
    const outside = (e: PointerEvent) => {
      if (!(e.target as Element).closest('.selection')) hide();
    };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('scroll', scroll, true);
    const escape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') hide();
    };
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('scroll', scroll, true);
      document.removeEventListener('keydown', escape);
    };
  }, [sel]);
  const [menu, setMenu] = useState(false);
  const more = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!menu) return;
    function outside(e: Event) {
      if (!more.current?.contains(e.target as Node)) setMenu(false);
    }
    function escape(e: KeyboardEvent) {
      if (e.key !== 'Escape') return;
      setMenu(false);
      more.current?.querySelector('button')?.focus({ preventScroll: true });
    }
    document.addEventListener('click', outside);
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('click', outside);
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', escape);
    };
  }, [menu]);
  async function mark(mark_type: Annotation['mark_type'], a = anchorFor(p.original)) {
    select(undefined);
    window.getSelection()?.removeAllRanges();
    await callCommand('upsert_annotation', { input: { ...a, passage_id: p.id, mark_type } });
    reload();
  }
  const studio = (quote?: string) =>
    go({ page: 'studio', id: p.id, quote, focus: expanded && !quote });
  const write = (text?: string) => {
    select(undefined);
    open('quick', {
      passage: p.id,
      source: passageSource(chapterTitle, p, bookTitle),
      text: text ? '「' + text + '」\n' : '',
    });
  };
  return (
    <section
      id={p.id}
      data-active={active}
      onClick={(e) => {
        if (
          (e.target as Element).closest(
            'button, form, details, .more, ruby, .ruby-word, .selection, [role="tooltip"], a',
          ) ||
          window.getSelection()?.toString().trim()
        )
          return;
        focus(p.id);
      }}
      className="passage stack"
    >
      {editing ? (
        <form
          className="row"
          onSubmit={(e) => {
            e.preventDefault();
            const sectionTitle = String(new FormData(e.currentTarget).get('title')).trim();
            callCommand('update_passage_section_title', { passageId: p.id, sectionTitle })
              .then(() => {
                edit(false);
                reload();
              })
              .catch(fail);
          }}
        >
          <input
            className="input flex"
            name="title"
            aria-label="小节标题"
            defaultValue={p.section_title}
          />
          <B type="submit" icon={Save}>
            保存
          </B>
          <B onClick={() => edit(false)}>取消</B>
        </form>
      ) : (
        <div className="passage-head">
          <div className="passage-label">
            <span>第 {p.order_index} 节</span>
            <span className="reading-stamp" aria-hidden={!active}>
              正在伴读
            </span>
            <span className="passage-hint" aria-hidden>
              点击在右侧伴读
            </span>
          </div>
          <h3>{title(p)}</h3>
          <div className="more" ref={more}>
            <button aria-label="更多操作" aria-expanded={menu} onClick={() => setMenu(!menu)}>
              <Ellipsis size={18} strokeWidth={1.7} />
            </button>
            {menu && (
              <div className="stack" onClick={() => setMenu(false)}>
                <B onClick={() => edit(true)}>改小节名</B>
                <B icon={Heart} onClick={() => mark('favorite').catch(fail)}>
                  喜欢本段
                </B>
                <B icon={CircleHelp} onClick={() => mark('unclear').catch(fail)}>
                  没想明白
                </B>
                {p.annotations.map((a) => (
                  <B
                    key={a.id}
                    kind="secondary"
                    icon={X}
                    aria-label={'移除标注 ' + a.selected_text}
                    onClick={() =>
                      callCommand('delete_annotation', { id: a.id }).then(reload).catch(fail)
                    }
                  >
                    {labels[a.mark_type]} · {a.selected_text.slice(0, 8)}
                    {a.resolution.status === 'needs_confirmation' ? '（待确认）' : ''}
                  </B>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
      <RubyPassageText passage={p}
        onMarks={(marks, rect) => select({ marks, anchor: marks[0], rect })}
        onSelection={(anchor, rect) => select({ anchor, rect })} />
      {sel && (
        <ReadingPopover rect={sel.rect}>
          {sel.marks ? sel.marks.map(a => (
            <div key={a.id} className="brush-note">
              <p><strong>{labels[a.mark_type]}</strong>「{a.selected_text}」</p>
              <div className="row">
                <B icon={PenLine} onClick={() => write(a.selected_text)}>写感悟</B>
                <B icon={Plus} onClick={() => {
                  select(undefined);
                  basket(p.id, a.selected_text).then(reload).catch(fail);
                }}>放入备课篮</B>
                <B icon={X} onClick={() => {
                  select(undefined);
                  callCommand('delete_annotation', { id: a.id }).then(reload).catch(fail);
                }}>取消标注</B>
              </div>
            </div>
          )) : <>
          {(['favorite', 'unclear', 'to_share'] as const).map((m, i) => (
            <B
              key={m}
              icon={[Heart, CircleHelp, MessageCircle][i]}
              onClick={() => mark(m, sel.anchor).catch(fail)}
            >
              {labels[m]}
            </B>
          ))}
          <B icon={PenLine} onClick={() => write(sel.anchor.selected_text)}>
            写感悟
          </B>
          <B icon={NotebookPen} onClick={() => studio(sel.anchor.selected_text)}>
            用自己的话说
          </B>
          <B
            icon={Plus}
            onClick={() => {
              select(undefined);
              basket(p.id, sel.anchor.selected_text).then(reload).catch(fail);
            }}
          >
            放入备课篮
          </B>
          </>}
        </ReadingPopover>
      )}
      {p.interpretation?.content && (
        <details className="wash">
          <summary>我的白话</summary>
          <p className="zhuangzi-plain prose">{p.interpretation.content}</p>
        </details>
      )}
      <div className="row actions">
        <B icon={BookOpen} aria-expanded={expanded} onClick={() => expand(!expanded)}>
          {expanded ? '收起白话与注解' : '看白话与注解'}
        </B>
        <B icon={PenLine} onClick={() => write()}>
          写下感悟
        </B>
        <B icon={Plus} onClick={() => basket(p.id, p.original).then(reload).catch(fail)}>
          备课篮
        </B>
      </div>
      {expanded && (
        <div className="unfold stack">
          {p.builtin_plain && <div className="source-credit">译文来源 · {plainSource}</div>}
          <p className="zhuangzi-plain">{p.builtin_plain}</p>
          <Annotations items={p.builtin_annotations} />
          <div className="row">
            <B kind="primary" onClick={() => studio()}>
              合上白话，用自己的话说 →
            </B>
            <B onClick={() => go({ page: 'studio', id: p.id })}>读懂这一段</B>
          </div>
        </div>
      )}
    </section>
  );
});
export function ReaderView({ chapter, id }: { chapter?: string; id?: string }) {
  const { go, revision } = useNav();
  const [draft, setDraft] = useState('');
  const [shelf, setShelf] = useState(false);
  const [division, choose] = useState('全部');
  const [visible, toggle] = useState(() => !window.matchMedia?.('(max-width: 940px)').matches);
  const [companion, showCompanion] = useState(true);
  const [drawer, showDrawer] = useState(false);
  const [media] = useState(() => window.matchMedia?.('(width < 1360px)'));
  const [narrow, setNarrow] = useState(!!media?.matches);
  useEffect(() => {
    function resize() {
      setNarrow(!!media?.matches);
      showDrawer(false);
    }
    const stacked = window.matchMedia?.('(max-width: 940px)');
    const stack = () => toggle(!stacked?.matches);
    stacked?.addEventListener?.('change', stack);
    media?.addEventListener?.('change', resize);
    return () => {
      stacked?.removeEventListener?.('change', stack);
      media?.removeEventListener?.('change', resize);
    };
  }, [media]);

  const { data, pending, reload, error } = useChapter(chapter, id, revision);
  const chapterId = data?.chapter.id;
  const { roll, active, panelId, pick, jump, follow, setFollow } = useReadingAnchor(chapterId, data?.target);
  const current =
    data?.passages.find((p) => p.id === panelId) ??
    data?.passages.find((p) => p.id === data.target) ??
    data?.passages[0];
  const currentId = data?.passages.find((p) => p.id === active)?.id ?? current?.id;
  const index = current && data ? data.passages.indexOf(current) : -1;
  const previous = data?.passages[index - 1];
  const next = data?.passages[index + 1];
  const toc = useRef<HTMLElement>(null);
  const bookId = data?.chapter.book_id;
  const savePosition = useBookPosition(data?.chapter, currentId);
  useBeforeLeave(savePosition);
  const [zen, setZen] = useState(false);
  const anchor = useRef<{ node: Element; top: number; fraction: number } | null>(null);
  const soften = useRef(false);
  function toggleZen(pointer = false) {
    const root = roll.current;
    if (!root) return;
    soften.current = pointer && !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    // Keep the same line of the visible original when the columns reflow.
    if (root.scrollTop > 0) {
      const line = root.getBoundingClientRect().top + root.clientHeight * 0.28;
      const node = Array.from(root.querySelectorAll('.zhuangzi-original'))
        .find((el) => el.getBoundingClientRect().bottom >= line);
      if (node) {
        const rect = node.getBoundingClientRect();
        const top = Math.max(line, rect.top);
        anchor.current = { node, top, fraction: (top - rect.top) / (rect.height || 1) };
      }
    }
    setZen((value) => !value);
  }
  useLayoutEffect(() => {
    if (soften.current) {
      roll.current?.animate?.([{ opacity: 0.86 }, { opacity: 1 }], {
        duration: 170, easing: 'cubic-bezier(.23, 1, .32, 1)',
      });
      soften.current = false;
    }
    const saved = anchor.current;
    anchor.current = null;
    if (!saved || !roll.current || !saved.node.isConnected) return;
    const rect = saved.node.getBoundingClientRect();
    roll.current.scrollTop += rect.top + rect.height * saved.fraction - saved.top;
  }, [zen]);
  useLayoutEffect(() => choose('全部'), [bookId]);

  useLayoutEffect(() => {
    if (chapterId && division !== '全部' && data?.chapter.division !== division) choose('全部');
  }, [chapterId]);

  useLayoutEffect(() => {
    const list = toc.current;
    const row = list?.querySelector('[aria-current="page"]');
    if (!list || !row) return;
    const bounds = list.getBoundingClientRect();
    const rect = row.getBoundingClientRect();
    if (rect.top < bounds.top) list.scrollTop += rect.top - bounds.top;
    else if (rect.bottom > bounds.bottom) list.scrollTop += rect.bottom - bounds.bottom;
  }, [chapterId, visible, division, zen]);

  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (e.defaultPrevented || e.isComposing) return;
      if (!e.altKey && !e.ctrlKey && !e.metaKey && !e.repeat &&
          (e.key.toLowerCase() === 'f' || (zen && e.key === 'Escape')) &&
          !(e.target instanceof Element && e.target.closest('input, textarea, select, [contenteditable]')) &&
          !document.querySelector('[role="dialog"], [role="listbox"], .more > div, [role="tooltip"]')) {
        e.preventDefault();
        toggleZen();
        return;
      }
      if (
        !e.altKey ||
        e.ctrlKey ||
        e.metaKey ||
        e.shiftKey ||
        (e.target instanceof Element &&
          e.target.closest('input, textarea, select, [contenteditable]')) ||
        Array.from(document.querySelectorAll('[role="dialog"]')).some(
          (dialog) => !dialog.querySelector('.companion-body'),
        )
      )
        return;
      if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
      e.preventDefault();
      const target = e.key === 'ArrowUp' ? previous : next;
      if (target) jump(target.id);
    }
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [previous, next, jump, zen]);

  const retry = error ? (
    <div role="alert">
      暂时无法翻开此篇<B onClick={reload}>重试</B>
    </div>
  ) : null;
  if (!data) return retry ?? pending;
  const { chapters, passages, books } = data;
  const divisions = [...new Set(chapters.map((c) => c.division))];
  const multiple = divisions.length > 1;
  // While a fetch is in flight, continue turning from the requested chapter.
  const requested = !error && chapter ? chapters.findIndex((c) => c.id === chapter) : -1;
  const at = requested >= 0 ? requested : chapters.findIndex((c) => c.id === chapterId);
  const turn = (chapter: string) => {
    go({ page: 'reader', chapter });
  };
  const prevChapter = chapters[at - 1];
  const nextChapter = chapters[at + 1];
  const turns = (footer = false) => (
    <nav
      className={footer ? 'chapter-end' : 'chapter-turn'}
      aria-label={footer ? '篇末翻篇' : '篇首翻篇'}
    >
      {!footer && (
        <B icon={zen ? Minimize2 : Maximize2} onClick={(e) => toggleZen(e.detail > 0)}
          title={zen ? '退出静读（Esc / F）' : '专注静读（F）'}>
          {zen ? '退出静读' : '专注静读'}
        </B>
      )}
      {!footer && !zen && current && (
        <B icon={NotebookPen} onClick={() => setDraft(current.id)}>从本篇备课</B>
      )}
      {!footer && passages.some((p) => p.interpretation?.content.trim()) && (
        <B
          icon={Copy}
          className="copy-chapter"
          onClick={() => copyChapter(data.chapter.book_title, data.chapter.title, passages)}
        >
          复制本篇白话
        </B>
      )}
      {prevChapter && (
        <B key="prev" onClick={() => turn(prevChapter.id)} title={prevChapter.title}>
          <ChevronLeft size={16} />
          上一篇{footer && ' · 《' + prevChapter.title + '》'}
        </B>
      )}
      {nextChapter && (
        <B key="next" className="turn-next" onClick={() => turn(nextChapter.id)} title={nextChapter.title}>
          {footer && '《' + nextChapter.title + '》 · '}下一篇
          <ChevronRight size={16} />
        </B>
      )}
    </nav>
  );
  const panel = current && (
    <Companion
      bookTitle={data.chapter.book_title}
      chapterTitle={data.chapter.title}
      p={current}
      passages={passages}
      jump={jump}
      follow={follow}
      setFollow={setFollow}
      previous={previous && (() => jump(previous.id))}
      next={next && (() => jump(next.id))}
      locate={() => {
        showDrawer(false);
        jump(current.id);
      }}
    />
  );
  return (
    <div className={zen ? 'reader zen' : 'reader'}>
      {draft && <ReadingDraft book={data.chapter.book_title} chapter={data.chapter.title}
        passages={passages} initial={draft} close={() => setDraft('')} />}
      {!zen && <aside className={visible ? 'toc' : 'folded'}>
        <div className="toc-head">
          {visible && (
            <B
              className="book-switch"
              aria-haspopup="dialog"
              aria-expanded={shelf}
              onClick={() => setShelf(true)}
            >
              《{data.chapter.book_title}》 <ChevronDown size={16} aria-hidden />
            </B>
          )}
          <B icon={PanelLeft} aria-expanded={visible} onClick={() => toggle(!visible)}>
            {visible ? '收起目录' : '展开目录'}
          </B>
        </div>
        {shelf && (
          <Modal title="书房书架" close={() => setShelf(false)}>
            {[...new Set(books.map((b) => b.category))].map((category) => (
              <section key={category} className="canon-category">
                <h3 className="rule ochre">{category}</h3>
                <div className="canon-grid">
                  {books
                    .filter((b) => b.category === category)
                    .map((book) => {
                      const current = book.id === bookId;
                      const items = data.catalog.filter((c) => c.book_id === book.id);
                      const notes = items.every((c) => c.note_count != null)
                        ? items.reduce((n, c) => n + (c.note_count ?? 0), 0)
                        : book.note_count;
                      return (
                        <button
                          key={book.id}
                          aria-current={current || undefined}
                          disabled={!book.chapter_count}
                          onClick={() => {
                            setShelf(false);
                            choose('全部');
                            if (!current) go(bookRoute(book.id, data.catalog));
                          }}
                        >
                          <img src={bookArt(book.cover_key || book.id)} alt="" />
                          <strong>
                            {book.title}
                            {current && <small>在读</small>}
                          </strong>
                          <span>{book.subtitle}</span>
                          <small>
                            {book.dynasty} · {book.author}
                          </small>
                          <small>
                            {book.chapter_count}篇 · 已记 {notes} 则 · 白话{' '}
                            {book.interpretation_count} 段
                          </small>
                        </button>
                      );
                    })}
                </div>
              </section>
            ))}
            <B onClick={() => go({ page: 'shelf' })}>前往藏书架总览 →</B>
          </Modal>
        )}
        {visible && (
          <>
            {multiple && (
              <div className="reader-switch" role="group" aria-label="篇类">
                {['全部', ...divisions].map((d) => (
                  <B key={d} aria-pressed={division === d} onClick={() => choose(d)}>
                    {d}
                  </B>
                ))}
              </div>
            )}
            <nav ref={toc} aria-label={data.chapter.book_title + '目录'}>
              {divisions.map((d) => {
                if (division !== '全部' && division !== d) return null;
                const group = chapters.filter((c) => c.division === d);
                return (
                  <section key={d}>
                    {multiple && division === '全部' && (
                      <h3>
                        {d} · {group.length}篇
                      </h3>
                    )}
                    {group.map((c) => (
                      <button
                        key={c.id}
                        className="chapter-row"
                        aria-current={chapterId === c.id ? 'page' : undefined}
                        onClick={() => turn(c.id)}
                      >
                        <span className="chapter-thumb">
                          <img src={chapterArt(c.id, c.book_id)} loading="lazy" alt="" />
                        </span>
                        <span>
                          <strong>{c.title}</strong>
                          <small>
                            {c.passage_count}节
                            {!!(c.interpretation_count || c.note_count) && ' · 已记'}
                          </small>
                        </span>
                      </button>
                    ))}
                  </section>
                );
              })}
            </nav>
          </>
        )}
      </aside>}
      <article className="reading-roll" ref={roll}>
        {retry}
        <div className="chapter-leaf">
          <header className="scroll-art">
            <img data-chapter={chapterId} src={chapterArt(chapterId, bookId)} alt="" />
            <div>
              <h1>
                {data.chapter.title} <i className="seal">{data.chapter.division}</i>
              </h1>
              {turns()}
            </div>
          </header>
          {passages.map((p) => (
            <Section
              bookTitle={data.chapter.book_title}
              chapterTitle={data.chapter.title}
              key={p.id}
              p={p}
              reload={reload}
              active={p.id === currentId}
              focus={pick}
            />
          ))}
          {turns(true)}
        </div>
      </article>
      {!zen && current &&
        (narrow ? (
          <>
            <B
              className="companion-open"
              aria-haspopup="dialog"
              aria-expanded={drawer}
              icon={PanelRight}
              kind="secondary"
              onClick={() => showDrawer(true)}
            >
              打开伴读{' '}
              <span>
                第 {current.order_index} 节 · {title(current)}
              </span>
            </B>
            {drawer && (
              <Modal drawer title="随读书签" close={() => showDrawer(false)}>
                {panel}
              </Modal>
            )}
          </>
        ) : (
          <aside className={companion ? 'companion' : 'companion collapsed'}>
            <B
              icon={PanelRight}
              aria-expanded={companion}
              onClick={() => showCompanion(!companion)}
            >
              {companion ? '收起伴读' : '展开伴读'}
            </B>
            {companion && panel}
          </aside>
        ))}
    </div>
  );
}

type CompanionProps = {
  passages: Passage[];
  jump: (id: string) => void;
  bookTitle: string;
  chapterTitle: string;
  p: Passage;
  follow: boolean;
  setFollow: (value: boolean) => void;
  previous?: () => void;
  next?: () => void;
  locate: () => void;
};

function Companion({
  passages,
  jump,
  bookTitle,
  chapterTitle,
  p,
  follow,
  setFollow,
  previous,
  next,
  locate,
}: CompanionProps) {
  const { go, open, revision } = useNav();
  const cache = useRef(new Map<string, { count: number; notes: Note[] }>());
  const [result, setResult] = useState<{ id: string; notes?: Note[]; error?: boolean }>();
  const body = useRef<HTMLDivElement>(null);
  const options = useMemo(() => passages.map((item, i) => ({
    value: item.id,
    label: (
      <span className="section-entry">
        <span>{i + 1}</span>
        <span>{title(item)}</span>
        {item.interpretation?.content.trim() && (
          <i role="img" aria-label="已写白话" title="已写白话" />
        )}
      </span>
    ),
  })), [passages]);
  const notes = result?.id === p.id ? result.notes : cache.current.get(p.id)?.notes;
  useLayoutEffect(() => {
    if (body.current) body.current.scrollTop = 0;
  }, [p.id]);
  useEffect(() => {
    cache.current.clear();
  }, [revision]);
  useEffect(() => {
    const { id, note_count: count } = p;
    const hit = cache.current.get(id);
    if (hit && hit.count === count) {
      setResult({ id, notes: hit.notes });
      return;
    }
    let live = true;
    callCommand('list_notes', { filter: { passage_id: id } })
      .then((items) => {
        if (!live) return;
        cache.current.set(id, { count, notes: items });
        setResult({ id, notes: items });
      })
      .catch(() => {
        if (live) setResult({ id, error: true });
      });
    return () => {
      live = false;
    };
  }, [p.id, p.note_count, revision]);
  return (
    <div className="companion-inner">
      <div className="companion-tools">
        <PaperSelect
          key={p.chapter_id}
          aria-label="本篇小节目录"
          triggerLabel={`第 ${passages.indexOf(p) + 1} / ${passages.length} 节`}
          options={options}
          value={p.id}
          onChoose={jump}
        />
        <div className="reader-switch" role="group" aria-label="伴读方式">
          <B aria-pressed={follow} onClick={() => setFollow(true)}>
            跟随滚动
          </B>
          <B aria-pressed={!follow} onClick={() => setFollow(false)}>
            手动切换
          </B>
        </div>
      </div>
      <div className="reader-turn" role="group" aria-label="伴读定位">
        <B disabled={!previous} onClick={previous}>
          <ChevronLeft size={16} />
          上一节
        </B>
        <B onClick={locate}>
          <LocateFixed size={16} />
          定位到原文
        </B>
        <B disabled={!next} onClick={next}>
          下一节
          <ChevronRight size={16} />
        </B>
      </div>
      <div className="stack companion-body" ref={body}>
        <div className="stack companion-copy" key={p.id}>
          <h3 className="ochre" aria-live="polite">
            第 {p.order_index} 节 · {title(p)}
          </h3>
          {p.builtin_plain && <div className="source-credit">译文来源 · {plainSource}</div>}
          <p className="zhuangzi-plain prose">{p.builtin_plain || '本段暂无白话'}</p>
          <div className="row actions">
            <B kind="soft" onClick={() => go({ page: 'studio', id: p.id })}>
              去读懂这一段 →
            </B>
            <B
              icon={PenLine}
              onClick={() =>
                open('quick', { passage: p.id, source: passageSource(chapterTitle, p, bookTitle) })
              }
            >
              记一条感悟
            </B>
          </div>
          {p.interpretation?.content && (
            <>
              <h3>我的白话</h3>
              <p className="prose zhuangzi-plain">{p.interpretation.content}</p>
            </>
          )}
          <Annotations items={p.builtin_annotations} />
          {notes?.map((n) => (
            <button className="line prose" key={n.id} onClick={() => open('quick', { note: n })}>
              <strong className="accent">{n.title || '本段手记'}</strong>
              <p>{n.content}</p>
            </button>
          )) ?? <p>{result?.id === p.id && result.error ? '暂时无法读取手记' : '正在翻阅手记…'}</p>}
        </div>
      </div>
    </div>
  );
}
