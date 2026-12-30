import { useEffect, useState, useLayoutEffect, useRef } from 'react';
import {
  BookOpen,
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
import { B, useNav, useLoad, fail, basket } from '../../lib/ui';
import { callCommand } from '../../lib/tauriApi';
import { useSettingsStore } from '../../stores/useSettingsStore';
import { RubyPassageText, anchorFor } from '../../components/RubyPassageText';
import type { Passage, Anchor, Annotation } from '../../types/contracts';
import { chapterArt } from '../../assets/art/manifest';
import { Annotations } from '../../components/Annotations';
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
function Section({ p, reload, focus }: { focus: () => void; p: Passage; reload: () => void }) {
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
    <section id={p.id} onClick={focus} onFocus={focus} className="passage stack">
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
        <div className="row between">
          <h3>{p.section_title || '第 ' + p.order_index + ' 节'}</h3>
          <details className="more">
            <summary aria-label="更多">···</summary>
            <div className="stack">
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
                  onClick={() => callCommand('delete_annotation', { id: a.id }).then(reload).catch(fail)}
                >
                  {labels[a.mark_type]} · {a.selected_text.slice(0, 8)}
                  {a.resolution.status === 'needs_confirmation' ? '（待确认）' : ''}
                </B>
              ))}
            </div>
          </details>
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
  const { go, revision } = useNav(),
    [active, setActive] = useState(id),
    [companion, showCompanion] = useState(true),
    [visible, toggle] = useState(true),
    [division, choose] = useState('');
  const { updateSettings } = useSettingsStore();
  const { data, pending, reload } = useLoad(async () => {
    const pos = chapter
      ? { chapter, id }
      : id
        ? {
            chapter: (await callCommand('get_passage_studio', { passageId: id })).passage.chapter_id,
            id,
          }
        : await callCommand('get_home_summary').then((h) => ({
            chapter: h.last_chapter.id,
            id: h.last_passage.id,
          }));
    const [chapters, detail] = await Promise.all([
      callCommand('list_chapters'),
      callCommand('get_chapter_detail', { chapterId: pos.chapter }),
    ]);
    return { ...detail, chapters, target: pos.id };
  }, [revision]);
  const timer = useRef(0);
  const target = useRef<string | undefined>(undefined);
  const jump = (p: string) => {
    setActive(p);
    target.current = p;
    document.getElementById(p)?.scrollIntoView({
      behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
      block: 'start',
    });
  };
  const chapterId = data?.chapter.id;
  useEffect(() => {
    if (!chapterId) return;
    const sections = Array.from(document.querySelectorAll<HTMLElement>('.passage'));
    const root = document.querySelector('.reading-roll')!;

    function remember() {
      const top = Math.max(0, root.getBoundingClientRect().top);
      const focus = top + Math.min(180, innerHeight / 3);
      const requested = sections.find(
        (s) =>
          s.id === target.current &&
          s.getBoundingClientRect().top < innerHeight &&
          s.getBoundingClientRect().bottom > top,
      );
      const p =
        requested ?? sections.filter((s) => s.getBoundingClientRect().top <= focus).pop() ?? sections[0];
      target.current = undefined;
      if (p) setActive(p.id);
    }
    function scroll() {
      clearTimeout(timer.current);
      timer.current = window.setTimeout(remember, 150);
    }
    if (data?.target && data.target !== sections[0]?.id) {
      target.current = data.target;
      document.getElementById(data.target)?.scrollIntoView();
    }
    if (!target.current) remember();
    else scroll();
    root.addEventListener('scroll', scroll);
    window.addEventListener('scroll', scroll);
    return () => {
      root.removeEventListener('scroll', scroll);
      window.removeEventListener('scroll', scroll);
      clearTimeout(timer.current);
    };
  }, [chapterId]);
  const current =
    data?.passages.find((p) => p.id === active) ??
    data?.passages.find((p) => p.id === data.target) ??
    data?.passages[0];
  const currentId = current?.id;
  useEffect(() => {
    if (chapterId && currentId)
      updateSettings({ last_chapter_id: chapterId, last_passage_id: currentId }).catch(fail);
  }, [chapterId, currentId, updateSettings]);
  if (!data) return pending;
  const div = division || data.chapter.division;
  return (
    <div className="reader">
      <aside className={visible ? 'toc' : 'folded'}>
        <B icon={PanelLeft} onClick={() => toggle(!visible)}>
          {visible ? '收起目录' : '展开目录'}
        </B>
        {visible && (
          <>
            <div className="row actions">
              {['内篇', '外篇', '杂篇'].map((v, i) => (
                <B key={v} kind={div === v ? 'soft' : 'ghost'} onClick={() => choose(v)}>
                  {v}({[7, 15, 11][i]})
                </B>
              ))}
            </div>
            <div className="chapter-list">
              {data.chapters
                .filter((c) => c.division === div)
                .map((c) => (
                  <B
                    key={c.id}
                    kind={data.chapter.id === c.id ? 'soft' : 'ghost'}
                    onClick={() => go({ page: 'reader', chapter: c.id })}
                  >
                    {c.title}
                    {c.interpretation_count > 0 && <span className="ink-dot" aria-label="已写白话" />}
                  </B>
                ))}
            </div>
            <h3>
              <BookOpen size={18} /> {data.chapter.title}
            </h3>
            {data.passages.map((p) => (
              <button
                className="line"
                aria-current={currentId === p.id}
                key={p.id}
                onClick={() => jump(p.id)}
              >
                {p.order_index}　{p.section_title || p.original.slice(0, 12)}
              </button>
            ))}
          </>
        )}
      </aside>
      <article className="reading-roll">
        <header className="scroll-art">
          <img data-chapter={data.chapter.id} src={chapterArt(data.chapter.id)} alt="" />
          <div>
            <h1>
              {data.chapter.title} <i className="seal">{data.chapter.division}</i>
            </h1>
          </div>
        </header>
        {data.passages.map((p) => (
          <Section
            key={p.id}
            p={p}
            reload={reload}
            focus={() => {
              clearTimeout(timer.current);
              target.current = undefined;
              setActive(p.id);
            }}
          />
        ))}
      </article>
      {current && (
        <aside className={companion ? 'companion' : 'companion collapsed'}>
          <B icon={PanelRight} aria-expanded={companion} onClick={() => showCompanion(!companion)}>
            {companion ? '收起伴读' : '展开伴读'}
          </B>
          {companion && <Companion key={current.id} p={current} />}
        </aside>
      )}
    </div>
  );
}

function Companion({ p }: { p: Passage }) {
  const { go, open, revision } = useNav();
  const notes = useLoad(() => callCommand('list_notes', { filter: { passage_id: p.id } }), [revision]);
  return (
    <div className="stack">
      <h2>随读白话与本段笔记</h2>
      <h3 className="ochre">{p.section_title || '第 ' + p.order_index + ' 节'}</h3>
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
      {notes.data?.map((n) => (
        <button className="line prose" key={n.id} onClick={() => open('quick', { note: n })}>
          <strong className="accent">{n.title || '本段手记'}</strong>
          <p>{n.content}</p>
        </button>
      )) ?? notes.pending}
    </div>
  );
}
