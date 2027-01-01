import { plainSource, commentarySource, scholarSource } from './sources';
import { isPublicBlock, toPublicProjection } from './handoutExport';
import skill from '../../src-tauri/src/agent/skill.md?raw';
import type {
  AgentBridgeStatus,
  Version,
  Reference,
  Source,
  Args,
  LessonDetail,
  LinkedBlock,
  LessonPreview,
  AuditedPublicLesson,
} from '../types/contracts';
// Development only. Browser reading positions are isolated from the desktop database.
import raw from '../../src-tauri/data/zhuangzi_refs_33.json?raw';
import titlesRaw from '../../src-tauri/data/section_titles_162.json?raw';
import ruby from '../../src-tauri/data/ruby.tsv?raw';
import type { Book, Chapter, Commands, Note, Passage, Settings } from '../types/contracts';

type Reading = {
  ancient?: { author: string; source_title: string; content: string };
  original: string;
  plain_translation: string;
  commentary: string;
  scholars: { author: string; text: string }[];
  annotations: Passage['builtin_annotations'];
};
const source: (Pick<Chapter, 'id' | 'title' | 'order_index'> & {
  passages: Reading[];
  book?: string;
  division?: string;
})[] = JSON.parse(raw);
const titles: Record<string, string> = JSON.parse(titlesRaw);
const terms = ruby
  .trim()
  .split(/\r?\n/)
  .map((line) => {
    const [term, pinyin, gloss] = line.split(/\s+/);
    return { term, pinyin: pinyin.replaceAll('_', ' '), gloss };
  });

// Match the nine stable 养生主 anchors in seed_zhuangzi.rs.
const yang = source.find((c) => c.id === 'ch_03')!.passages;
const ending = yang.pop()!;
yang.at(-1)!.original += ending.original;
yang.at(-1)!.plain_translation += ending.plain_translation;
yang.at(-1)!.annotations.push(...ending.annotations);
yang.at(-1)!.commentary += '\n' + ending.commentary;
for (const part of ending.scholars) {
  const match = yang.at(-1)!.scholars.find((s) => s.author === part.author)!;
  match.text += '\n' + part.text;
}
yang[3].original = yang[3].original.replace(/^『……|』$/g, '');
yang.splice(4, 0, {
  original:
    '虽然，每至于族，吾见其难为，怵然为戒，视为止，行为迟。动刀甚微，謋然已解，如土委地。提刀而立，为之四顾，为之踌躇满志，善刀而藏之。',
  plain_translation:
    '即便如此，每逢筋骨交错的地方，我看出下刀不易，就警觉起来，目光停在那里，动作也慢下来。刀只轻轻一动，骨肉便豁然分开，像泥土一样散落在地。我提刀站定，环顾四周，心满意足，擦好刀收了起来。',
  commentary:
    '前文说游刃有余，这里却用一个「虽然」转折。庖丁并没有因熟练而轻忽眼前的难处。看定、放慢、轻动，到最后收刀，写出了他如何把握进退。',
  scholars: [],
  annotations: [{ term: '怵然', text: '警惕戒慎的样子。' }],
});
yang.splice(6, 0, {
  original:
    '公文轩见右师而惊曰：『是何人也？恶乎介也？天与，其人与？』曰：『天也，非人也。天之生是使独也，人之貌有与也。以是知其天也，非人也。』',
  plain_translation:
    '公文轩见到右师，惊讶地说：「这是什么人呀？怎么只有一只脚？是天生的，还是人为的？」回答说：「是天，不是人。天生他就让他独足，常人的形体则是双足相配。由此知道这是天的安排，不是人的作为。」',
  commentary:
    '公文轩从形貌的差异追问缘由，答话却把目光引向人所不能自主的遭际。读到这里，可以留意自己见到他人身体有异时，那一瞬间的惊讶。',
  scholars: [],
  annotations: [{ term: '右师', text: '官名，此处代指担任这一官职的人。' }],
});

const works = [
  ['zhuangzi', '庄子', '南华真经 · 三十三篇', '道家', '战国', '庄周'],
  ['daodejing', '道德经', '道经与德经选读', '道家', '春秋', '老子'],
  ['daxue', '大学', '三纲领选读', '四书', '先秦', '曾子学派'],
  ['zhongyong', '中庸', '首章选读', '四书', '战国', '子思'],
  ['lunyu', '论语', '学而与为政选读', '四书', '先秦', '孔子弟子及再传弟子'],
].map(([id, title, subtitle, category, dynasty, author]) => ({
  id,
  title,
  subtitle,
  category,
  dynasty,
  author,
}));

function sample(
  book: string,
  division: string,
  title: string,
  author: string,
  source_title: string,
  rows: [string, string, string, string, string][],
) {
  const order_index = source.filter((c) => c.book === book).length + 1;
  const id = book + '_' + String(order_index).padStart(2, '0');
  const passages = rows.map(([heading, original, plain_translation, commentary, content], i) => {
    titles[id + '_p' + String(i + 1).padStart(3, '0')] = heading;
    return {
      original,
      plain_translation,
      commentary,
      ancient: { author, source_title, content },
      annotations: [],
      scholars: [],
    };
  });
  source.push({ book, division, title, id, order_index, passages });
}
sample('daodejing', '道经', '第一章', '王弼', '《老子注》', [
  [
    '道可道',
    '道可道，非常道。名可名，非常名。',
    '能够说出的道，并非常恒的道。能够命名的名，并非常恒的名。',
    '开篇先问语言能说到哪里。',
    '可道之道，可名之名，指事造形，非其常也。',
  ],
  [
    '无名与有名',
    '无名天地之始，有名万物之母。',
    '无名是天地的开端，有名是万物的母亲。',
    '从未有形名处看万物的发生。',
    '凡有皆始于无，故未形无名之时，则为万物之始。',
  ],
]);
sample('daodejing', '德经', '第三十八章', '王弼', '《老子注》', [
  [
    '上德不德',
    '上德不德，是以有德。下德不失德，是以无德。',
    '德行深厚的人不自居有德，因而有德。德行浅的人处处要守住德的名目，反而无德。',
    '留意“不德”与“不失德”的差异。',
    '德者，得也。常得而无丧，利而无害，故以德为名焉。',
  ],
]);
sample('daxue', '经文', '大学', '朱熹', '《大学章句》', [
  [
    '大学之道',
    '大学之道，在明明德，在亲民，在止于至善。',
    '大学的宗旨，在于彰明美德，使人日新，达到至善的境地。',
    '三个“在”字依次提出全篇纲领。',
    '大学者，大人之学也。',
  ],
  [
    '知止而后有定',
    '知止而后有定，定而后能静，静而后能安，安而后能虑，虑而后能得。',
    '知道目标，心志便能安定，然后才能静心、安处、思虑周详，最终有所收获。',
    '从确立方向说到切身体会。',
    '止者，所当止之地，即至善之所在也。',
  ],
]);
sample('zhongyong', '经文', '中庸', '朱熹', '《中庸章句》', [
  [
    '天命之谓性',
    '天命之谓性，率性之谓道，修道之谓教。',
    '上天赋予的叫性，遵循本性叫道，修明这个道叫教。',
    '性、道、教三者层层相承。',
    '命，犹令也。性，即理也。',
  ],
]);
sample('lunyu', '语录', '学而', '朱熹', '《论语集注》', [
  [
    '学而时习之',
    '子曰：“学而时习之，不亦说乎？有朋自远方来，不亦乐乎？人不知而不愠，不亦君子乎？”',
    '孔子说，学了又时常练习，不也愉快吗？有朋友从远方来，不也快乐吗？别人不了解自己也不恼怒，不也是君子吗？',
    '三问从自学、交友说到个人修养。',
    '习，鸟数飞也。学之不已，如鸟数飞也。',
  ],
]);
sample('lunyu', '语录', '为政', '朱熹', '《论语集注》', [
  [
    '为政以德',
    '子曰：“为政以德，譬如北辰，居其所而众星共之。”',
    '孔子说，以德治理政事，就像北极星居于原位，群星围绕着它。',
    '用北辰与群星比喻德行的感召力。',
    '政之为言正也，所以正人之不正也。',
  ],
]);

const chapters: Chapter[] = source.map(
  ({ id, title, order_index, passages, book = 'zhuangzi', division }) => ({
    id,
    book_id: book,
    book_title: works.find((w) => w.id === book)!.title,
    title,
    order_index,
    division: division ?? (order_index <= 7 ? '内篇' : order_index <= 22 ? '外篇' : '杂篇'),
    passage_count: passages.length,
    interpretation_count: 0,
    annotation_count: 0,
  }),
);
const passages: Passage[] = source.flatMap((c) =>
  c.passages.map((r, i) => {
    const id = c.id + '_p' + String(i + 1).padStart(3, '0');
    return {
      id,
      order_index: i + 1,
      chapter_id: c.id,
      original: r.original,
      section_title: titles[id],
      builtin_plain: r.plain_translation,
      builtin_annotations: r.annotations,
      content_traditional: '',
      ruby_items: c.book
        ? r.original.includes('不亦说乎')
          ? [{ term: '说', pinyin: 'yuè', gloss: '同“悦”，愉快。' }]
          : []
        : terms.filter((t) => r.original.includes(t.term === '儵' ? '儵鱼' : t.term)),
      annotations: [],
      interpretation: null,
      reference_count: 0,
      note_count: 0,
    };
  }),
);
const key = 'haoshang.preview.position';
const settings: Settings = {
  theme: 'moon_white',
  font_size: 'standard',
  font_family: 'serif',
  line_height: 'standard',
  show_ruby: true,
  traditional: false,
  ai_base_url: '',
  ai_key_configured: false,
  ai_model: '',
  last_book_id: 'zhuangzi',
  last_chapter_id: 'ch_01',
  last_passage_id: null,
  ...JSON.parse(localStorage.getItem(key) ?? '{}'),
};
settings.book_positions ??= {
  zhuangzi: { chapter_id: settings.last_chapter_id, passage_id: settings.last_passage_id },
};
let notes: Note[] = [];
const versions = new Map<string, Version[]>();
function previewBooks(): Book[] {
  return works.map((work, i) => {
    const list = chapters.filter((c) => c.book_id === work.id);
    return {
      ...work,
      description: '',
      cover_key: i ? 'book_' + work.id : work.id,
      divisions: [...new Set(list.map((c) => c.division))],
      order_index: i + 1,
      enabled: true,
      is_builtin: true,
      chapter_count: list.length,
      passage_count: list.reduce((n, c) => n + c.passage_count, 0),
      interpretation_count: list.reduce((n, c) => n + c.interpretation_count, 0),
      note_count: list.reduce((n, c) => n + (c.note_count ?? 0), 0),
    };
  });
}
const books: Source[] = [];
const excerpts = new Map<string, Reference>();
function withSource(n: Note): Note {
  const p = passages.find((item) => item.id === n.passage_id);
  const chapter = chapters.find((c) => c.id === p?.chapter_id);
  return {
    ...n,
    book_id: chapter?.book_id ?? null,
    book_title: chapter?.book_title ?? null,
    chapter_id: p?.chapter_id ?? null,
    chapter_title: chapter?.title ?? null,
    passage_order_index: p?.order_index ?? null,
    section_title: p?.section_title ?? null,
  };
}
function recount() {
  for (const p of passages) p.note_count = notes.filter((n) => n.passage_id === p.id).length;
  for (const c of chapters) {
    const parts = passages.filter((p) => p.chapter_id === c.id);
    c.note_count = parts.reduce((sum, p) => sum + p.note_count, 0);
    c.interpretation_count = parts.filter((p) => p.interpretation?.content.trim()).length;
  }
}
function matchesNote(n: Note, q: string) {
  return [n.title, n.content, ...n.tags, n.book_title, n.chapter_title, n.section_title].some((s) =>
    s?.includes(q),
  );
}

const now = () => new Date().toISOString();
let bridge: AgentBridgeStatus = {
  enabled: false,
  running: false,
  port: null,
  base_url: null,
  token: null,
  discovery_path: '',
  recent_logs: [],
  scopes: {
    read_canon_and_templates: true,
    read_basket: true,
    read_my_interpretations: false,
    read_my_notes: false,
    write_new_drafts: true,
    update_existing_drafts: false,
  },
};
const library: LessonDetail[] = [];
function newLesson(
  input: Args<'create_lesson'>['input'],
  id: string = crypto.randomUUID(),
  pages: LinkedBlock[] = [],
): LessonDetail {
  const lesson: LessonDetail['lesson'] = {
    title: input.title,
    id,
    template: input.template,
    lesson_date: input.lesson_date || now().slice(0, 10),
    core_takeaway: input.core_takeaway ?? '',
    created_at: now(),
    updated_at: now(),
    revision: 1,
    status: 'draft',
    source: 'user',
    completed_at: null,
    snapshot_json: null,
    reflection_resonance: '',
    reflection_unclear: '',
    reflection_next: '',
  };
  const blocks = pages.map((b, i) => ({
    ...b,
    id: crypto.randomUUID(),
    lesson_id: id,
    order_index: i + 1,
  }));
  const d = { lesson, blocks };
  library.unshift(d);
  return d;
}
function page(lesson_id: string, order_index: number): LinkedBlock {
  return {
    id: crypto.randomUUID(),
    lesson_id,
    order_index,
    layout: 'plain',
    bg_theme: 'paper_plain',
    block_type: 'interpretation',
    priority: 'must',
    title: '',
    subtitle: '',
    content: '',
    speaker_notes: '',
    show_in_handout: true,
    passage_id: null,
    note_id: null,
    original: null,
    ruby_items: [],
    interpretation_content: null,
    note_content: null,
  };
}
const demo = newLesson({ title: '庖丁解牛', template: 'fable' }, 'demo');
demo.blocks.push(
  {
    ...page('demo', 1),
    layout: 'cover',
    bg_theme: 'distant_hills',
    title: '庖丁解牛',
    subtitle: '养生主 · 游刃有余',
  },
  {
    ...page('demo', 2),
    title: '一起想想',
    content: '生活中，你有没有过游刃有余的时刻？',
    priority: 'optional',
  },
  { ...page('demo', 3), title: '留一点空隙', content: '依乎天理，因其固然。' },
);
// Opt-in browser fixtures. This module is only imported by the Vite preview.
const previewData = new URLSearchParams(location.search).get('data');
if (previewData === 'empty') library.length = 0;
if (previewData === 'worst' || previewData === 'one' || previewData === '1000') {
  const reference = 'https://reading.example.org/archive/ZhuangziCriticalEdition/2026/ParallelReadingWithCommentariesAndTranslation/Passage001?edition=TraditionalChinese';
  const longTitle = '《庄子》内篇研读与历代注疏对照讲义（修订版）——' + reference;
  const worst = previewData === 'worst';
  if (worst) {
    demo.lesson.title = demo.blocks[0].title = longTitle;
    passages[0].section_title = longTitle;
    demo.blocks[1].content = reference;
  }
  notes = Array.from({ length: worst ? 3 : Number(previewData) || 1 }, (_, i) => ({
    id: 'preview-' + i, passage_id: i ? null : passages[0].id, annotation_id: null,
    note_type: i === 1 ? 'quote' : 'insight', in_weekly_basket: i === 0,
    title: worst ? [longTitle, '游', ''][i] : '读书札记 ' + (i + 1),
    content: worst && !i ? reference + '\n' + '同读逍遥游，记下关于大小之辨的讨论。'.repeat(90) : '北冥有鱼，其名为鲲。',
    tags: worst && !i ? [reference] : [], created_at: now(), updated_at: now(),
  }));
  recount();
}
function get(id: unknown, editable = false) {
  const d = library.find((d) => d.lesson.id === id);
  if (!d) throw Error('找不到课件');
  if (editable && d.lesson.status === 'completed') throw Error('已归档的课件不能修改');
  return d;
}
function changed(d: LessonDetail, action: 'created' | 'updated' | 'archived' = 'updated') {
  const l = d.lesson;
  l.updated_at = now();
  l.revision = (l.revision ?? 0) + 1;
  window.dispatchEvent(
    new CustomEvent('lesson:changed', {
      detail: { action, lessonId: l.id, title: l.title, source: l.source },
    }),
  );
  return structuredClone(d);
}
export function previewCommand(
  command: keyof Commands,
  args: Record<string, unknown> = {},
): unknown {
  const chapterId = args.chapterId ?? settings.last_chapter_id;
  const chapter = chapters.find((c) => c.id === chapterId);
  const parts = passages.filter((p) => p.chapter_id === chapterId);
  const latest = library
    .filter((d) => d.lesson.completed_at)
    .sort((a, b) => b.lesson.completed_at!.localeCompare(a.lesson.completed_at!))[0];
  switch (command) {
    case 'get_app_version':
      return '0.4.0';
    case 'get_agent_bridge_status':
      return structuredClone(bridge);
    case 'configure_agent_bridge': {
      const { enabled, scopes, rotateToken } = args as Args<'configure_agent_bridge'>;
      bridge = {
        ...bridge,
        scopes,
        enabled,
        running: enabled,
        port: enabled ? 17432 : null,
        base_url: enabled ? 'http://127.0.0.1:17432' : null,
        token: enabled ? (!rotateToken && bridge.token) || 'preview-' + crypto.randomUUID() : null,
      };
      return structuredClone(bridge);
    }
    case 'export_agent_skill_file': {
      const a = document.createElement('a');
      a.download = 'haoshang-ppt-agent-SKILL.md';
      a.href = 'data:text/markdown;charset=utf-8,' + encodeURIComponent(skill);
      a.click();
      return { path: a.download, prompt_snippet: '请先读取濠上 schema。' };
    }
    case 'list_external_decks':
      return [];
    case 'list_lessons_with_preview':
      return structuredClone(
        library.map(
          ({ lesson, blocks }) =>
            ({
              ...lesson,
              revision: lesson.revision ?? 1,
              source: lesson.source ?? 'user',
              block_count: blocks.length,
              cover_block: blocks.find(isPublicBlock) ?? blocks[0] ?? null,
            }) satisfies LessonPreview,
        ),
      );
    case 'get_lesson_detail':
      return structuredClone(get(args.lessonId));
    case 'create_lesson': {
      const input = args.input as Args<'create_lesson'>['input'];
      const carry = input.include_carryover
        ? latest?.blocks
            .filter((b) => b.priority === 'next_time')
            .map((b) => ({ ...b, priority: 'optional' as const }))
        : [];
      const d = newLesson(input, undefined, carry);
      if (input.template !== 'blank')
        d.blocks.unshift({ ...page(d.lesson.id, 0), layout: 'cover', title: input.title });
      return changed(d, 'created');
    }
    case 'duplicate_lesson': {
      const { lesson, blocks } = get(args.lessonId);
      return changed(
        newLesson(
          {
            ...lesson,
            title: String(args.newTitle || lesson.title + '（副本）'),
            lesson_date: undefined,
          },
          undefined,
          blocks,
        ),
        'created',
      );
    }
    case 'update_lesson': {
      const input = args.input as Args<'update_lesson'>['input'];
      const d = get(input.id, true);
      Object.assign(d.lesson, input);
      return changed(d);
    }
    case 'upsert_lesson_block': {
      const input = args.input as Args<'upsert_lesson_block'>['input'];
      const d = get(input.lesson_id, true);
      const b =
        d.blocks.find((b) => b.id === input.id) ?? page(input.lesson_id, d.blocks.length + 1);
      if (!d.blocks.includes(b)) d.blocks.push(b);
      Object.assign(b, {
        ...input,
        id: b.id,
        order_index: input.order_index ?? b.order_index,
        show_in_handout: input.block_type !== 'reminder' && input.show_in_handout,
      });
      changed(d);
      return { ...b };
    }
    case 'delete_lesson': {
      const draft = get(args.id, true);
      library.splice(library.indexOf(draft), 1);
      return null;
    }
    case 'delete_lesson_block': {
      const d = get(library.find((d) => d.blocks.some((b) => b.id === args.id))?.lesson.id, true);
      d.blocks = d.blocks.filter((b) => b.id !== args.id);
      changed(d);
      return null;
    }
    case 'reorder_lesson_blocks': {
      const d = get(args.lessonId, true);
      d.blocks = (args.blockIds as string[]).map((id, i) => ({
        ...d.blocks.find((b) => b.id === id)!,
        order_index: i + 1,
      }));
      changed(d);
      return null;
    }
    case 'save_lesson_reflection':
    case 'archive_lesson_with_reflection': {
      const archive = command === 'archive_lesson_with_reflection';
      const d = get(args.lessonId, archive);
      const l = d.lesson;
      l.reflection_resonance = String(args.resonance ?? l.reflection_resonance);
      l.reflection_unclear = String(args.unclear ?? l.reflection_unclear);
      l.reflection_next = String(args.nextPlan ?? l.reflection_next);
      if (!archive) {
        changed(d);
        return null;
      }
      l.status = 'completed';
      l.completed_at = now();
      l.snapshot_json = JSON.stringify(d);
      return changed(d, 'archived');
    }
    case 'get_audited_handout': {
      const { lesson, blocks } = get(args.lessonId);
      const pub = toPublicProjection(blocks);
      const hits = pub
        .filter((b) => [b.content, b.title, b.subtitle].join('').includes('〔受限示例〕'))
        .map((b) => ({
          block_index: blocks.findIndex((x) => x.id === b.id) + 1,
          title: b.title,
          source: '受限示例',
          fragment: '正文〔敏感片段已遮蔽〕',
        }));
      return {
        title: lesson.title,
        goal: lesson.core_takeaway,
        share_date: lesson.lesson_date,
        blocks: hits.length ? [] : pub,
        hidden_count: blocks.length - pub.length,
        blocked_matches: hits,
      } satisfies AuditedPublicLesson;
    }
    case 'sync_live_presentation':
    case 'close_audience_window':
      return null;
    case 'global_search': {
      const q = String(args.query).trim();
      const scoped = chapters.filter((c) => !args.bookId || c.book_id === args.bookId);
      const scope = new Map(scoped.map((c) => [c.id, c]));
      const rows = passages.filter((p) => scope.has(p.chapter_id));
      const ids = new Set(rows.map((p) => p.id));
      const linked = notes.map(withSource).filter((n) => !args.bookId || n.book_id === args.bookId);
      return {
        passages: rows.flatMap((p) => {
          const { book_id, book_title, title: chapter_title } = scope.get(p.chapter_id)!;
          return [p.original, p.section_title, chapter_title].some((s) => s.includes(q))
            ? [{ ...p, book_id, book_title, chapter_title }]
            : [];
        }),
        notes: linked.filter((n) => matchesNote(n, q)),
        interpretations: rows.flatMap((p) =>
          p.interpretation?.content.includes(q) ? [p.interpretation] : [],
        ),
        lessons: library
          .filter(
            (d) =>
              !args.bookId ||
              d.blocks.some(
                (b) =>
                  (b.passage_id && ids.has(b.passage_id)) || linked.some((n) => n.id === b.note_id),
              ),
          )
          .map((d) => d.lesson)
          .filter((l) => l.title.includes(q)),
      };
    }
    case 'toggle_note_basket':
      notes = notes.map((n) =>
        n.id === args.id ? { ...n, in_weekly_basket: !!args.inWeeklyBasket } : n,
      );
      return null;

    case 'get_app_settings':
      return { ...settings };
    case 'update_app_settings':
      Object.assign(settings, args.patch);
      return { ...settings };
    case 'list_books':
      return previewBooks();
    case 'list_chapters':
      return chapters.filter((c) => args.bookId == null || c.book_id === args.bookId);
    case 'create_reference_source': {
      const { author, bookTitle, sourceType } = args as Args<'create_reference_source'>;
      const book = {
        id: crypto.randomUUID(),
        author,
        book_title: bookTitle,
        source_type: sourceType,
      };
      books.push(book);
      return book;
    }
    case 'upsert_reference_entry': {
      const input = args.input as Args<'upsert_reference_entry'>['input'];
      const book = books.find((item) => item.id === input.source_id);
      if (!book) throw new Error('找不到书目');
      const entry = {
        ...book,
        page_ref: '',
        key_points: '',
        ...input,
        id: input.id ?? crypto.randomUUID(),
      };
      excerpts.set(entry.id, entry);
      return entry;
    }
    case 'update_reference_key_points': {
      const entry = excerpts.get(String(args.entryId));
      if (!entry) throw new Error('找不到书摘');
      entry.key_points = String(args.keyPoints);
      return null;
    }
    case 'save_interpretation': {
      const a = args as Args<'save_interpretation'>;
      const p = passages.find((p) => p.id === a.passageId);
      if (!p) throw new Error('找不到小节');
      p.interpretation = {
        passage_id: p.id,
        content: a.content,
        is_finalized: a.isFinalized,
        origin_type: a.originType,
        change_note: a.changeNote,
        updated_at: now(),
      };
      const history = versions.get(p.id) ?? [];
      const { updated_at, ...value } = p.interpretation;
      if (history[0]?.content === value.content) Object.assign(history[0], value);
      else history.unshift({ ...value, id: history.length + 1, created_at: updated_at });
      versions.set(p.id, history);
      recount();
      return p.interpretation;
    }
    case 'get_passage_studio': {
      const passage = passages.find((p) => p.id === args.passageId);
      if (!passage) throw new Error('找不到小节');
      const r = source.find((c) => c.id === passage.chapter_id)!.passages[passage.order_index - 1];
      return {
        passage,
        interpretation: passage.interpretation,
        builtin_references: [
          {
            kind: 'plain' as const,
            source_title: plainSource,
            content: r.plain_translation,
            author: '',
          },
          {
            kind: 'commentary' as const,
            source_title: commentarySource,
            content: r.commentary,
            author: '',
          },
          ...(r.ancient ? [{ kind: 'ancient_note' as const, ...r.ancient }] : []),
          ...r.scholars.map(({ author, text }) => ({
            kind: 'scholar_translation' as const,
            source_title: scholarSource(author),
            author,
            content: text,
          })),
        ].map((entry, index) => ({
          ...entry,
          id:
            passage.id +
            '_' +
            (entry.kind !== 'scholar_translation' ? entry.kind : 'scholar_' + (index - 2)),
          passage_id: passage.id,
          annotations: index < 2 ? r.annotations : [],
          export_allowed: false,
          ai_allowed: entry.kind !== 'scholar_translation',
          order_index: index + 1,
        })),
        reference_sources: [...books],
        reference_entries: [...excerpts.values()].filter((item) => item.passage_id === passage.id),
        versions: structuredClone(versions.get(passage.id) ?? []),
        notes: notes.filter((n) => n.passage_id === passage.id).map(withSource),
      } satisfies Commands['get_passage_studio']['result'];
    }
    case 'get_chapter_detail':
      return structuredClone({ chapter, passages: parts });
    case 'update_reading_position': {
      const passageId = args.passageId ?? null;
      if (!chapter || (passageId !== null && !parts.some((p) => p.id === passageId)))
        throw new Error('篇目与小节不匹配');
      const pos = {
        last_book_id: chapter.book_id,
        last_chapter_id: chapter.id,
        last_passage_id: passageId,
        book_positions: {
          ...settings.book_positions,
          [chapter.book_id]: { chapter_id: chapter.id, passage_id: passageId },
        },
      };
      localStorage.setItem(key, JSON.stringify(pos));
      Object.assign(settings, pos);
      return null;
    }
    case 'get_home_summary':
      return {
        books: previewBooks(),
        last_book: previewBooks().find((b) => b.id === chapter?.book_id),
        last_chapter: chapter,
        last_passage: parts.find((p) => p.id === settings.last_passage_id) ?? parts[0],
        recent_notes: notes.slice(0, 5).map(withSource),
        current_lesson: library.find((d) => d.lesson.status !== 'completed')?.lesson ?? null,
        last_lesson_carryover: latest
          ? {
              lesson_id: latest.lesson.id,
              title: latest.lesson.title,
              reflection_next: latest.lesson.reflection_next,
              blocks: latest.blocks.filter((b) => b.priority === 'next_time'),
            }
          : null,
        basket_count: notes.filter((n) => n.in_weekly_basket).length,
      };
    case 'list_notes': {
      const id = (args.filter as { passage_id?: string })?.passage_id;
      const filter = args.filter as Args<'list_notes'>['filter'];
      return notes
        .map(withSource)
        .filter(
          (n) =>
            (filter?.book_id == null || n.book_id === filter.book_id) &&
            (!id || n.passage_id === id) &&
            (!filter?.in_weekly_basket || n.in_weekly_basket) &&
            (!filter?.query || matchesNote(n, filter.query)),
        );
    }
    case 'delete_note':
      notes = notes.filter((n) => n.id !== args.id);
      recount();
      return null;
    case 'upsert_note': {
      const input = args.input as Commands['upsert_note']['args']['input'];
      const now = new Date().toISOString();
      const note = {
        title: '',
        tags: [],
        passage_id: null,
        in_weekly_basket: false,
        ...input,
        id: input.id ?? crypto.randomUUID(),
        annotation_id: null,
        created_at: now,
        updated_at: now,
      };
      notes = [note, ...notes.filter((n) => n.id !== note.id)];
      recount();
      return withSource(note);
    }
    case 'upsert_annotation': {
      const input = args.input as Commands['upsert_annotation']['args']['input'];
      const p = passages.find((p) => p.id === input.passage_id);
      if (!p) throw new Error('找不到小节');
      const item = {
        prefix_text: '',
        suffix_text: '',
        ...input,
        id: input.id ?? crypto.randomUUID(),
        resolution: {
          status: 'exact' as const,
          start_offset: input.start_offset,
          end_offset: input.end_offset,
        },
      };
      p.annotations = [...p.annotations.filter((a) => a.id !== item.id), item];
      return item;
    }
    case 'delete_annotation':
      for (const p of passages) p.annotations = p.annotations.filter((a) => a.id !== args.id);
      return null;
    case 'update_passage_section_title':
      passages.find((p) => p.id === args.passageId)!.section_title = String(args.sectionTitle);
      return null;
    default:
      throw new Error('此操作请在桌面版使用');
  }
}
