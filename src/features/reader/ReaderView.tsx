import { useEffect, useState, useLayoutEffect, useRef } from 'react';
import {
  BookOpen,
  Ellipsis,
  ChevronLeft,
  ChevronRight,
  ScrollText,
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
import { B, Modal, useNav, useLoad, fail, basket } from '../../lib/ui';
import { callCommand, updateReadingPosition } from '../../lib/tauriApi';
import { useSettingsStore } from '../../stores/useSettingsStore';
import { RubyPassageText, anchorFor } from '../../components/RubyPassageText';
import { ChapterGalleryModal } from './ChapterGalleryModal';
import { formatPassageTitle, useReadingAnchor } from './useReadingAnchor';
import type { Note, Passage, Anchor, Annotation } from '../../types/contracts';
import { chapterArt } from '../../assets/art/manifest';
import { Annotations } from '../../components/Annotations';
export { formatPassageTitle } from './useReadingAnchor';

type Selection = { anchor: Anchor; rect: DOMRect };
const labels = { favorite: '喜欢', unclear: '没想明白', to_share: '想讲给大家' };
function SelectionBar({ rect, children }: { rect: DOMRect; children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = ref.current!;
    el.style.left = Math.max(8, Math.min(innerWidth - el.offsetWidth - 8, rect.left)) + 'px';
    el.style.top =
      Math.max(
        8,
        rect.top > el.offsetHeight + 10
          ? rect.top - el.offsetHeight - 8
          : Math.min(innerHeight - el.offsetHeight - 8, rect.bottom + 8),
      ) + 'px';
  }, [rect]);
  return (
    <div ref={ref} className="selection row" onMouseDown={(e) => e.preventDefault()}>
      {children}
    </div>
  );
}
function title(p: Passage) {
  return formatPassageTitle(p.section_title, p.original);
}

function Section({
  p,
  reload,
  focus,
  active,
}: {
  active: boolean;
  focus: () => void;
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
    const outside = (e: PointerEvent) => {
      if (!(e.target as Element).closest('.selection')) hide();
    };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('scroll', hide, true);
    document.addEventListener('keydown', hide);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('scroll', hide, true);
      document.removeEventListener('keydown', hide);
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
  const studio = (quote?: string) => go({ page: 'studio', id: p.id, quote, focus: expanded && !quote });
  const write = (text?: string) => {
    select(undefined);
    open('quick', { passage: p.id, text: text ? '「' + text + '」\n' : '' });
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
        focus();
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
      <RubyPassageText passage={p} onSelection={(anchor, rect) => select({ anchor, rect })} />
      {sel && (
        <SelectionBar rect={sel.rect}>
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
        </SelectionBar>
      )}
      {p.interpretation?.content && (
        <details className="wash">
          <summary>我的白话</summary>
          <p className="zhuangzi-plain prose">{p.interpretation.content}</p>
        </details>
      )}
      <div className="row actions">
        <B icon={BookOpen} kind="soft" aria-expanded={expanded} onClick={() => expand(!expanded)}>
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
}
export function ReaderView({ chapter, id }: { chapter?: string; id?: string }) {
  const { go, revision } = useNav();
  const [gallery, showGallery] = useState(false);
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

  // A revision refreshes content without re-resolving the home bookmark.
  const opened = useRef<{ chapter: string; id?: string } | undefined>(undefined);
  const { data, pending, reload } = useLoad(async () => {
    let pos = opened.current;
    if (chapter) pos = { chapter, id };
    else if (id) {
      const studio = await callCommand('get_passage_studio', { passageId: id });
      pos = { chapter: studio.passage.chapter_id, id };
    } else if (!pos) {
      const home = await callCommand('get_home_summary');
      pos = { chapter: home.last_chapter.id, id: home.last_passage.id };
      opened.current = pos;
    }
    const [chapters, detail] = await Promise.all([
      callCommand('list_chapters'),
      callCommand('get_chapter_detail', { chapterId: pos.chapter }),
    ]);
    return { ...detail, chapters, target: pos.id };
  }, [revision, chapter, id]);
  const chapterId = data?.chapter.id;
  const { roll, active, pick, jump, follow, setFollow } = useReadingAnchor(chapterId, data?.target);
  const current =
    data?.passages.find((p) => p.id === active) ??
    data?.passages.find((p) => p.id === data.target) ??
    data?.passages[0];
  const currentId = current?.id;
  const index = current && data ? data.passages.indexOf(current) : -1;
  const previous = data?.passages[index - 1];
  const next = data?.passages[index + 1];
  const toc = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!chapterId || !currentId) return;
    const timer = window.setTimeout(() => {
      updateReadingPosition(chapterId, currentId)
        .then(() => {
          useSettingsStore.setState((s) => ({
            settings: {
              ...s.settings,
              last_chapter_id: chapterId,
              last_passage_id: currentId,
            },
          }));
        })
        .catch(fail);
    }, 400);
    return () => clearTimeout(timer);
  }, [chapterId, currentId]);

  useLayoutEffect(() => {
    const list = toc.current;
    const row = list?.querySelector('[aria-current="true"]');
    if (!list || !row) return;
    const bounds = list.getBoundingClientRect();
    const rect = row.getBoundingClientRect();
    if (rect.top < bounds.top) list.scrollTop += rect.top - bounds.top;
    else if (rect.bottom > bounds.bottom) list.scrollTop += rect.bottom - bounds.bottom;
  }, [currentId, visible]);

  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (
        !e.altKey ||
        e.ctrlKey ||
        e.metaKey ||
        e.shiftKey ||
        (e.target instanceof Element && e.target.closest('input, textarea, select, [contenteditable]')) ||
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
  }, [previous, next, jump]);

  if (!data) return pending;
  const { chapters, passages } = data;
  const at = chapters.findIndex((c) => c.id === chapterId);
  const turn = (chapter: string) => {
    if (chapter !== chapterId) go({ page: 'reader', chapter });
  };
  const panel = current && (
    <Companion
      p={current}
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
    <div className="reader">
      <aside className={visible ? 'toc' : 'folded'}>
        <B icon={PanelLeft} aria-expanded={visible} onClick={() => toggle(!visible)}>
          {visible ? '收起目录' : '展开目录'}
        </B>
        {visible && (
          <>
            <div className="chapter-vignette">
              <img alt="" src={chapterArt(chapterId)} />
              <h2>
                {data.chapter.title} <i className="seal">{data.chapter.division}</i>
              </h2>
              <div className="reader-turn">
                <B disabled={!chapters[at - 1]} onClick={() => turn(chapters[at - 1].id)}>
                  <ChevronLeft size={16} />
                  上一篇
                </B>
                <B disabled={!chapters[at + 1]} onClick={() => turn(chapters[at + 1].id)}>
                  下一篇
                  <ChevronRight size={16} />
                </B>
              </div>
            </div>
            <B className="gallery-open" icon={ScrollText} kind="soft" onClick={() => showGallery(true)}>
              展卷 · 浏览三十三篇
            </B>
            <nav ref={toc} aria-label="本篇小节">
              {passages.map((p) => (
                <button
                  className="line"
                  aria-current={currentId === p.id}
                  key={p.id}
                  onClick={() => {
                    if (window.innerWidth <= 940) toggle(false);
                    jump(p.id);
                  }}
                >
                  <span>{String(p.order_index).padStart(2, '0')}</span>
                  {title(p)}
                </button>
              ))}
            </nav>
          </>
        )}
      </aside>
      <article className="reading-roll" ref={roll}>
        <header className="scroll-art">
          <img data-chapter={chapterId} src={chapterArt(chapterId)} alt="" />
          <div>
            <h1>
              {data.chapter.title} <i className="seal">{data.chapter.division}</i>
            </h1>
            <B icon={ScrollText} onClick={() => showGallery(true)}>
              展卷
            </B>
          </div>
        </header>
        {passages.map((p) => (
          <Section
            key={p.id}
            p={p}
            reload={reload}
            active={p.id === currentId}
            focus={() => pick(p.id)}
          />
        ))}
      </article>
      {current &&
        (narrow ? (
          <>
            <B
              className="companion-open"
              icon={PanelRight}
              kind="primary"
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
            <B icon={PanelRight} aria-expanded={companion} onClick={() => showCompanion(!companion)}>
              {companion ? '收起伴读' : '展开伴读'}
            </B>
            {companion && panel}
          </aside>
        ))}
      {gallery && (
        <ChapterGalleryModal
          chapters={chapters}
          currentId={data.chapter.id}
          onClose={() => showGallery(false)}
          onSelect={turn}
        />
      )}
    </div>
  );
}

type CompanionProps = {
  p: Passage;
  follow: boolean;
  setFollow: (value: boolean) => void;
  previous?: () => void;
  next?: () => void;
  locate: () => void;
};

function Companion({ p, follow, setFollow, previous, next, locate }: CompanionProps) {
  const { go, open, revision } = useNav();
  const cache = useRef(new Map<string, { count: number; notes: Note[] }>());
  const [result, setResult] = useState<{ id: string; notes?: Note[]; error?: boolean }>();
  const body = useRef<HTMLDivElement>(null);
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
      <div className="reader-switch" role="group" aria-label="伴读方式">
        <B aria-pressed={follow} onClick={() => setFollow(true)}>
          跟随滚动
        </B>
        <B aria-pressed={!follow} onClick={() => setFollow(false)}>
          手动切换
        </B>
      </div>
      <div className="reader-turn">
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
        <h3 className="ochre" aria-live="polite">
          第 {p.order_index} 节 · {title(p)}
        </h3>
        <p className="zhuangzi-plain prose">{p.builtin_plain || '本段暂无白话'}</p>
        <div className="row actions">
          <B kind="soft" onClick={() => go({ page: 'studio', id: p.id })}>
            去读懂这一段 →
          </B>
          <B icon={PenLine} onClick={() => open('quick', { passage: p.id })}>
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
  );
}
