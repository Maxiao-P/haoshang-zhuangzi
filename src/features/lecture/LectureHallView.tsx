import { PaperSelect } from '../../components/PaperSelect';
import { ArchiveLessonModal } from './ArchiveLessonModal';
import { activeLessons, useLessonChanges } from './useLessonChanges';
import { useState } from 'react';
import { Plus, Upload, Play, PenLine, BookOpen, Search, Trash2, Copy } from 'lucide-react';
import { B, useLoad, useNav, useTask, Modal, toast, type Route } from '../../lib/ui';
import { callCommand, listLessonsWithPreview } from '../../lib/tauriApi';
import { ART, chapterArt } from '../../assets/art/manifest';
import { SlideRenderer } from './SlideRenderer';
import { createLesson } from './lessonData';
import { asData } from './pptxExport';
import { ExportDialog } from './ExportDialog';
import { HandoutPreviewModal } from './HandoutPreviewModal';
import type { LessonPreview, Lesson, ExternalDeck, LessonDetail } from '../../types/contracts';

type Archive = LessonPreview | ExternalDeck;
const date = (a: Archive) => ('file_type' in a ? a.deck_date : a.lesson_date);
const prompts = ['哪句话最有共鸣？', '哪里还没讲清楚？', '下次想接着讲什么？'];
const captions = ['共鸣', '存疑', '下回'];
const reflections = (a: Archive) =>
  [a.reflection_resonance, a.reflection_unclear, a.reflection_next].map(t => t?.trim() || '');
const reviewed = (a: Archive) => reflections(a).some(Boolean);

function MarginNote({ record, query }: { record: Archive; query: string }) {
  const lines = reflections(record);
  const term = query.trim().toLowerCase();
  let i = term ? lines.findIndex(line => line.toLowerCase().includes(term)) : -1;
  if (i < 0) i = lines[2] ? 2 : lines.findIndex(Boolean);
  if (i < 0) return null;
  const start = Math.max(0, lines[i].toLowerCase().indexOf(term) - 8);
  return <span className="margin-note">
    <b>{captions[i]}</b><span>{start > 0 && '…'}{lines[i].slice(start)}</span>
  </span>;
}
function Cover({ lesson }: { lesson: LessonPreview }) {
  return lesson.cover_block ? (
    <SlideRenderer block={{ ...lesson.cover_block, ruby_items: [] }} />
  ) : (
    <div className="book" aria-hidden="true">
      濠上 · 经典共读
    </div>
  );
}
export function Current({
  lesson,
  home = false,
  reload,
}: {
  lesson: LessonPreview;
  home?: boolean;
  reload: () => void;
}) {
  const { go } = useNav();
  const [archive, show] = useState(false);
  const { run, busy } = useTask();
  const edit = () => go({ page: 'slides', id: lesson.id });
  return (
    <article className={home ? 'current manuscript' : 'current manuscript-sheet'}>
      <button className="preview" aria-label={'编辑课件《' + lesson.title + '》'} onClick={edit}>
        <Cover lesson={lesson} />
      </button>
      <div className="description stack">
        <div className="eyebrow">
          {lesson.lesson_date}　 ·　 {lesson.block_count} 页{' '}
          {lesson.source === 'agent' && <span className="pill pill-accent">AI 协作草稿</span>}
        </div>
        <h3>{lesson.title}</h3>
        {lesson.core_takeaway && <p className="quiet">{lesson.core_takeaway}</p>}
        <div className="row">
          <B kind="primary" icon={PenLine} onClick={edit}>
            继续备课
          </B>
          <B
            kind="secondary"
            disabled={!lesson.block_count}
            icon={Play}
            onClick={() => go({ page: 'present', id: lesson.id })}
          >
            {home ? '开始讲课' : '播放并共享'}
          </B>
          <B kind="ghost" onClick={() => show(true)}>
            ✓ 已上完课 · 归档
          </B>
          {!home && lesson.status !== 'completed' && (
            <B
              className="discard"
              icon={Trash2}
              aria-label={'删除草稿《' + lesson.title + '》'}
              title="删除草稿"
              disabled={busy}
              onClick={() => {
                if (!confirm('删除草稿《' + lesson.title + '》及全部页面？此操作无法撤销。'))
                  return;
                run(async () => {
                  await callCommand('delete_lesson', { id: lesson.id });
                  reload();
                });
              }}
            />
          )}
        </div>
      </div>
      {archive && (
        <ArchiveLessonModal
          lesson={lesson}
          count={lesson.block_count}
          close={() => show(false)}
          done={() => {
            show(false);
            reload();
          }}
        />
      )}
    </article>
  );
}
export function LectureHallView({ route }: { route?: Route }) {
  const { go } = useNav(),
    { busy, run } = useTask();
  const { data, pending, reload } = useLoad(async () => {
    const [all, old] = await Promise.all([
      listLessonsWithPreview(),
      callCommand('list_external_decks'),
    ]);
    return {
      active: activeLessons(all),
      next: all
        .filter((l) => l.status === 'completed')
        .sort((a, b) => (b.completed_at ?? '').localeCompare(a.completed_at ?? ''))[0]
        ?.reflection_next?.trim(),
      library: [...all.filter((l) => l.status === 'completed'), ...old].sort((a, b) =>
        date(b).localeCompare(date(a)),
      ),
    };
  });
  useLessonChanges(reload);
  const catalogue = useLoad(async () => {
    const [books, chapters] = await Promise.all([callCommand('list_books'), callCommand('list_chapters')]);
    const titles = new Map(books.map(b => [b.id, b.title]));
    return new Map(chapters.map(c => [c.id, [titles.get(c.book_id), c.title].filter(Boolean).join(' · ')]));
  });
  const source = (a: Archive) => 'file_type' in a && a.chapter_id
    ? catalogue.data?.get(a.chapter_id) : undefined;
  const [filter, set] = useState(0),
    [q, search] = useState(''),
    [modal, show] = useState(route?.importDeck ? 'import' : route?.create ? 'create' : ''),
    [id, pick] = useState(route?.id),
    [file, choose] = useState<File>();
  function close() {
    show('');
    pick(undefined);
    choose(undefined);
  }
  function select(files: FileList | null) {
    if (!files?.length) return;
    const file = files[0];
    if (files.length > 1) return toast('一次请只选一份课件。');
    if (!file.size) return toast('这份文件是空的，请重新选择。');
    if (/\.ppt$/i.test(file.name)) return toast('请先用 PowerPoint 另存为 PPTX 或 PDF。');
    if (file && file.size > 80 * 1024 * 1024) return toast('这份课件有些大，请选一份不超过 80 MB 的文件。');
    if (!/\.(pdf|pptx)$/i.test(file.name)) return toast('请选择 PPTX 或 PDF 文件');
    choose(file);
    show('import');
  }
  const selected = data?.library.find((a) => a.id === id);
  const list = data?.library.filter(
    (a) =>
      [true, !('file_type' in a), 'file_type' in a, reviewed(a)][filter] &&
      [a.title, date(a), source(a), 'file_type' in a ? a.file_type : '', 'summary' in a ? a.summary : a.core_takeaway, ...reflections(a)]
        .join(' ')
        .toLowerCase()
        .includes(q.trim().toLowerCase()),
  );
  return (
    <div
      className="hall stack"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        if ((!modal || modal === 'import') && !selected) select(e.dataTransfer.files);
      }}
    >
      <header className="scroll-art">
        <img src={ART.hallBanner} alt="" />
        <div>
          <h1>
            课件讲堂 <i className="seal">濠上</i>
          </h1>
          <div className="row">
            <B icon={Upload} kind="secondary" onClick={() => show('import')}>
              导入旧 PPT / PDF
            </B>
            <B kind="primary" icon={Plus} onClick={() => show('create')}>
              新建课件
            </B>
          </div>
        </div>
      </header>
      <div className="library-body stack">
        <h2 className="rule">本周正在准备</h2>
        {!data ? (
          pending
        ) : data.active.length ? (
          <>
            <div className="active-books lead-book">
              <Current key={data.active[0].id} lesson={data.active[0]} reload={reload} />
            </div>
            {data.active.length > 1 && (
              <>
                <h3 className="quiet">其他备课草稿</h3>
                <div className="active-books">
                  {data.active.slice(1).map((l) => (
                    <Current key={l.id} lesson={l} reload={reload} />
                  ))}
                </div>
              </>
            )}
          </>
        ) : (
          <B onClick={() => show('create')}>从一张新课件开始 →</B>
        )}
        <div className="row between library">
          <h2>往期课件库</h2>
          <div className="row actions steps">
            {['全部', '濠上制作', '导入的老课件', '已复盘'].map((v, i) => (
              <B key={i} aria-pressed={filter === i} onClick={() => set(i)}>
                {v}
              </B>
            ))}
          </div>
          <label className="lookup">
            <Search size={18} />
            <input
              type="search"
              aria-label="搜索课件"
              placeholder="搜篇目、日期、复盘"
              value={q}
              onChange={(e) => search(e.target.value)}
            />
          </label>
        </div>
        <div className="shelf">
          {list?.map((a) => (
            <article key={a.id}>
              <button className="shelf-cover" onClick={() => pick(a.id)}>
                <div className="cover-frame">
                  {'file_type' in a ? (
                    <div
                      className="book"
                      style={{ backgroundImage: 'url(' + chapterArt(a.chapter_id) + ')' }}
                    >
                      <span>{a.title}</span>
                      <small className="deck-format">{a.file_type.toUpperCase()}</small>
                    </div>
                  ) : (
                    <Cover lesson={a} />
                  )}
                </div>
                <h3>
                  {!('file_type' in a) && <i className="seal">已讲</i>} {a.title}
                </h3>
                <small>
                  {date(a)}　·　
                  {'file_type' in a
                    ? a.file_type.toUpperCase()
                    : '濠上制作 · ' + a.block_count + ' 页'}{' '}
                  {reviewed(a) && ' · 已复盘'}
                </small>
                {source(a) && <span className="archive-source">{source(a)}</span>}
                <MarginNote record={a} query={q} />
              </button>
              {!('file_type' in a) && (
                <B
                  icon={Copy}
                  disabled={busy}
                  onClick={() =>
                    run(async () =>
                      go({
                        page: 'slides',
                        id: (await callCommand('duplicate_lesson', { lessonId: a.id })).lesson.id,
                      }),
                    )
                  }
                >
                  复制为新草稿
                </B>
              )}
            </article>
          ))}
        </div>
        {list && !list.length && (
          <div className="empty" role="status">
            {q || filter ? (
              <>
                <p className="quiet">没找到这份课件。可以换个词，或看看全部课件。</p>
                <B kind="soft" onClick={() => { search(''); set(0); }}>查看全部课件</B>
              </>
            ) : (
              <>
                <p className="quiet">讲完一课，归档后就能在这里重温。以前的课件也可以收进来。</p>
                <B kind="soft" onClick={() => show('import')}>导入 PPTX 或 PDF</B>
              </>
            )}
          </div>
        )}
      </div>
      {modal === 'create' && (
        <Modal title="新建课件" close={close}>
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              run(async () => {
                const title = String(f.get('title')).trim();
                if (!title) return;
                const id = await createLesson(
                  {
                    title,
                    template: f.get('template') as Lesson['template'],
                    lesson_date: String(f.get('date')) || undefined,
                    include_carryover: f.has('carry'),
                  },
                  f.has('plan') ? data?.next : undefined,
                );
                go({ page: 'slides', id });
              });
            }}
          >
            <label>
              课件标题
              <input className="input" name="title" required placeholder="课件标题" />
            </label>
            <input className="input" type="date" name="date" aria-label="开课日期" />
            <PaperSelect
              aria-label="课件模板"
              name="template"
              options={[
                { value: 'blank', label: '空白课件' },
                { value: 'fable', label: '读寓言' },
                { value: 'quote', label: '读金句' },
                { value: 'life_topic', label: '生活话题' },
              ]}
            />
            {data?.next && (
              <label className="wash">
                <input type="checkbox" name="plan" />
                带入讲师提醒 · 上次想接着讲的「{data.next}」
              </label>
            )}
            <label>
              <input type="checkbox" name="carry" />
              接上上次「留到下次」的内容
            </label>
            <B type="submit" disabled={busy} kind="primary">
              开始备课
            </B>
          </form>
        </Modal>
      )}
      {modal === 'import' && (
        <Modal title="导入旧 PPT / PDF" close={close}>
          <label className="deck-drop">
            <Upload aria-hidden size={24} />
            <strong>{file ? file.name : '选择文件，或拖到这里'}</strong>
            <small>{file ? (file.size < 1048576 ? Math.ceil(file.size / 1024) + ' KB'
              : (file.size / 1048576).toFixed(1) + ' MB') + '　·　重新选择'
              : 'PPTX 或 PDF　·　每次一份，最大 80 MB'}</small>
            <input type="file" accept=".pptx,.pdf" aria-label="选择旧课件"
              onChange={(e) => { select(e.target.files); e.target.value = ''; }} />
          </label>
          {!catalogue.data && catalogue.pending}
          {file && (
            <External
              key={file.name + file.size + file.lastModified}
              catalogue={catalogue.data}
              file={file}
              done={() => {
                reload();
                close();
              }}
            />
          )}
        </Modal>
      )}
      {selected && (
        <Modal title={selected.title} close={close}>
          {'file_type' in selected && !catalogue.data && catalogue.pending}
          <Reflection key={selected.id} record={selected} done={reload} />
          {'file_type' in selected ? (
            <External
              catalogue={catalogue.data}
              deck={selected}
              done={() => {
                close();
                reload();
              }}
            />
          ) : (
            <Frozen lessonId={selected.id} />
          )}
        </Modal>
      )}
    </div>
  );
}
function External({ file, deck, done, catalogue }: { catalogue?: Map<string, string>; file?: File; deck?: ExternalDeck; done: () => void }) {
  const { busy, run } = useTask();
  return (
    <form
      className="stack deck-record"
      onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget),
          field = (k: string) => String(data.get(k) || '').trim();
        const info = {
          title: field('title'),
          chapterId: field('chapter'),
          deckDate: field('date') || undefined,
          summary: field('summary'),
        };
        run(async () => {
          if (file)
            await callCommand('import_external_deck_bytes', {
              ...info,
              chapterId: info.chapterId || undefined,
              fileName: file.name,
              bytesBase64: (await asData(file)).split(',')[1],
            });
          else if (deck) await callCommand('update_external_deck', { ...info, id: deck.id });
          toast('课件已保存');
          done();
        });
      }}
    >
      {deck && (
        <B
          kind="primary"
          icon={BookOpen}
          onClick={() => run(() => callCommand('open_external_deck_file', { id: deck.id }))}
        >
          用 PowerPoint / 阅读器打开原件
        </B>
      )}
      <label>
        标题
        <input
          className="input"
          name="title"
          required
          defaultValue={deck?.title ?? file?.name.replace(/\.[^.]+$/, '')}
        />
      </label>
      <label>
        日期
        <input className="input" type="date" name="date" defaultValue={deck?.deck_date} />
      </label>
      <label>
        关联篇目
        <PaperSelect
          aria-label="关联篇目"
          name="chapter"
          defaultValue={deck?.chapter_id ?? ''}
          options={[
            { value: '', label: '不关联' },
            ...Array.from(catalogue ?? [], ([value, label]) => ({ value, label })),
          ]}
        />
      </label>
      <textarea
        name="summary"
        className="textarea"
        aria-label="课件摘要" placeholder="一句话记下这次讲了什么（选填）"
        defaultValue={deck?.summary}
      />
      <div className="row">
        <B kind="primary" type="submit" disabled={busy || !catalogue}>
          {file ? '导入归档' : '保存资料'}
        </B>
        {deck && (
          <B
            disabled={busy}
            onClick={() => {
              if (confirm('确认删除归档的课件和复盘？'))
                run(async () => {
                  await callCommand('delete_external_deck', { id: deck.id });
                  done();
                });
            }}
          >
            删除课件
          </B>
        )}
      </div>
    </form>
  );
}
function Reflection({ record, done }: { record: Archive; done: () => void }) {
  const { run, busy } = useTask();
  const [editing, edit] = useState(false);
  const lines = reflections(record);
  if (!editing && !reviewed(record)) return <B icon={PenLine} onClick={() => edit(true)}>写课后复盘</B>;
  if (!editing) return (
    <section className="after-class">
      <div className="row between">
        <h3>课后三句话</h3>
        <B icon={PenLine} onClick={() => edit(true)}>修改复盘</B>
      </div>
      <dl>{lines.map((line, i) => line && (
        <div key={i}><dt>{captions[i]}</dt><dd>{line}</dd></div>
      ))}</dl>
    </section>
  );
  return (
    <form
      className="stack"
      onSubmit={(e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget),
          values = {
            resonance: String(f.get('a')),
            unclear: String(f.get('b')),
            nextPlan: String(f.get('c')),
          };
        run(async () => {
          if ('file_type' in record)
            await callCommand('save_external_deck_reflection', { id: record.id, ...values });
          else await callCommand('save_lesson_reflection', { lessonId: record.id, ...values });
          edit(false);
          toast('复盘已保存');
          done();
        });
      }}
    >
      <h3>课后三句话</h3>
      {prompts.map((v, i) => (
        <label key={v}>{v}
          <textarea className="input" rows={2} name={'abc'[i]} defaultValue={lines[i]} />
        </label>
      ))}
      <B type="submit" kind="secondary" disabled={busy}>
        保存复盘
      </B>
      <B disabled={busy} onClick={() => edit(false)}>取消修改</B>
    </form>
  );
}
function Frozen({ lessonId }: { lessonId: string }) {
  const { data, pending } = useLoad<LessonDetail>(() =>
    callCommand('get_lesson_detail', { lessonId }),
  );
  const [i, pick] = useState(0),
    [modal, set] = useState(''),
    { go } = useNav(),
    { run, busy } = useTask();
  const close = () => set('');
  if (!data) return pending;
  return (
    <>
      {data.blocks[i] && (
        <>
          <SlideRenderer pageIndex={i} block={data.blocks[i]} />
          <div className="row">
            <B disabled={!i} onClick={() => pick(i - 1)}>
              上一页
            </B>
            {i + 1} / {data.blocks.length}
            <B disabled={i + 1 >= data.blocks.length} onClick={() => pick(i + 1)}>
              下一页
            </B>
          </div>
        </>
      )}
      <div className="row">
        <B onClick={() => set('hand')}>预览讲义</B>
        <B onClick={() => set('ppt')}>导出 PPTX</B>
        <B
          kind="primary"
          disabled={busy}
          onClick={() =>
            run(async () =>
              go({
                page: 'slides',
                id: (await callCommand('duplicate_lesson', { lessonId })).lesson.id,
              }),
            )
          }
        >
          复制一份重新备课
        </B>
      </div>
      {modal === 'hand' && <HandoutPreviewModal {...data} close={close} />}
      {modal === 'ppt' && <ExportDialog detail={data} close={close} />}
    </>
  );
}
