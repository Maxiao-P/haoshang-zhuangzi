import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { beforeEach, it, expect, vi } from 'vitest';
import { PresenterView } from '../features/lecture/PresenterView';
import { createLesson } from '../features/lecture/lessonData';
import { useSettingsStore } from '../stores/useSettingsStore';
import type { LessonDetail, LinkedBlock, LivePresentationState } from '../types/contracts';
const { invoke } = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock('@tauri-apps/api/core', () => ({ invoke }));
const base: LinkedBlock = {
  id: 'a',
  order_index: 1,
  speaker_notes: '讲师私密',
  lesson_id: 'l',
  title: '开场',
  content: '一起想一想',
  priority: 'must',
  show_in_handout: true,
  layout: 'quote',
  subtitle: '',
  bg_theme: 'paper_plain',
  block_type: 'quote',
  note_id: null,
  passage_id: null,
  note_content: '关联隐私',
  original: null,
  ruby_items: [],
  interpretation_content: null,
};
const detail: LessonDetail = {
  lesson: {
    id: 'l',
    title: '秋水',
    lesson_date: '2026-12-30',
    status: 'draft',
    template: 'blank',
    created_at: '',
    updated_at: '',
    completed_at: null,
    reflection_next: '',
    reflection_unclear: '',
    reflection_resonance: '',
    core_takeaway: '从容',
    snapshot_json: null,
  },
  blocks: [
    base,
    {
      ...base,
      id: 'b',
      order_index: 2,
      title: '个人提醒',
      block_type: 'reminder',
      content: '别忘了喝水',
    },
    { ...base, id: 'c', order_index: 3, priority: 'optional', content: '补充说明' },
    { ...base, id: 'd', order_index: 4, priority: 'next_time', content: '下周再说' },
  ],
};
beforeEach(() => {
  vi.resetAllMocks();
  invoke.mockImplementation(async (cmd: string) => (cmd === 'get_lesson_detail' ? detail : null));
});
it('翻到私人提醒时维持上一张公开画面，精简、主题与注音变化也同步', async () => {
  render(<PresenterView lessonId="l" />);
  const events = () =>
    invoke.mock.calls
      .filter((c) => c[0] === 'sync_live_presentation')
      .map((c) => c[1].state as LivePresentationState);
  await waitFor(() => expect(events()).toHaveLength(1));
  expect(events()[0].visible_blocks.map((b) => b.id)).toEqual(['a', 'c']);
  fireEvent.keyDown(window, { key: 'ArrowRight' });
  await screen.findByText('仅讲师自己可见');
  await waitFor(() => expect(events()).toHaveLength(2));
  expect(events()[1].current_index).toBe(0);
  fireEvent.keyDown(window, { key: ' ', code: 'Space' });
  await waitFor(() => expect(events()[2]?.current_index).toBe(1));
  fireEvent.click(screen.getByLabelText('只讲 20 分钟精简版'));
  await waitFor(() => expect(events()[3]?.visible_blocks.map((b) => b.id)).toEqual(['a']));
  act(() =>
    useSettingsStore.setState((s) => ({
      settings: { ...s.settings, theme: 'night_ink', show_ruby: false },
    })),
  );
  await waitFor(() =>
    expect(events()[4]).toMatchObject({
      theme: 'night_ink',
      show_ruby: false,
      compact_20min: true,
    }),
  );
  expect(JSON.stringify(events())).not.toMatch(/个人提醒|喝水|下周再说|关联隐私/);
});
it('模板生活案例默认私密，课后计划以私人提醒加入，旧课遗留不复用主键', async () => {
  invoke.mockImplementation(async (cmd: string) =>
    cmd === 'create_lesson'
      ? { lesson: { id: 'new' }, blocks: [{ ...base, lesson_id: 'new', block_type: 'life_case' }] }
      : cmd === 'list_notes'
        ? []
        : null,
  );
  await createLesson({ template: 'life_topic', title: '新课' }, '私人计划', detail);
  const inputs = invoke.mock.calls
    .filter((c) => c[0] === 'upsert_lesson_block')
    .map((c) => c[1].input);
  expect(inputs).toHaveLength(3);
  expect(inputs[0]).toMatchObject({
    lesson_id: 'new',
    block_type: 'life_case',
    show_in_handout: false,
  });
  expect(inputs[1]).toMatchObject({
    lesson_id: 'new',
    id: undefined,
    priority: 'optional',
    content: '下周再说',
  });
  expect(inputs[2]).toMatchObject({
    lesson_id: 'new',
    block_type: 'reminder',
    content: '私人计划',
    show_in_handout: false,
  });
  expect(JSON.stringify(inputs)).not.toContain('关联隐私');
});

import { SlideStudioView } from '../features/lecture/SlideStudioView';
import { LectureHallView } from '../features/lecture/LectureHallView';
import { ExportDialog } from '../features/lecture/ExportDialog';
import { layouts } from '../features/lecture/SlideRenderer';
import { exportLessonToPptx } from '../features/lecture/pptxExport';
import JSZip from 'jszip';
it('编辑画布与讲师备注独立保存，切页前完成写入', async () => {
  const { container } = render(<SlideStudioView lessonId="l" />);
  const title = await screen.findByRole('textbox', { name: '标题' });
  fireEvent.input(title, { target: { textContent: '新开场' } });
  fireEvent.change(screen.getByLabelText('讲师备注'), { target: { value: '秘密提示' } });
  expect(container.querySelector('.canvas .slide')).toHaveTextContent('新开场');
  expect(container.querySelector('.canvas .slide')).not.toHaveTextContent('秘密提示');
  fireEvent.click(container.querySelectorAll('.frame')[1]);
  await waitFor(() =>
    expect(invoke).toHaveBeenCalledWith('upsert_lesson_block', {
      input: expect.objectContaining({
        title: '新开场',
        content: '一起想一想',
        speaker_notes: '秘密提示',
      }),
    }),
  );
  await waitFor(() => expect(screen.getByLabelText('标题')).toHaveTextContent('个人提醒'));
});
it('讲堂并列展示归档课件和导入文件，支持筛选', async () => {
  invoke.mockImplementation(async (k) =>
    k === 'list_lessons_with_preview'
      ? [{ ...detail.lesson, status: 'completed', cover_block: base, block_count: 4 }]
      : k === 'list_external_decks'
        ? [{ id: 'pdf', title: '旧课本', file_type: 'pdf', deck_date: '2025-01-01' }]
        : [],
  );
  render(<LectureHallView />);
  expect(await screen.findByText('秋水')).toBeVisible();
  expect(screen.getAllByText('旧课本').length).toBeGreaterThan(0);
  fireEvent.click(screen.getByText('导入的老课件'));
  expect(screen.queryByText('秋水')).toBeNull();
});
it('标准宽屏 PPTX 嵌入图片与可编辑文本，检查全部 XML 和自用备注', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => ({
      ok: true,
      blob: async () =>
        new Blob(
          [
            Uint8Array.from(
              atob(
                'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
              ),
              (c) => c.charCodeAt(0),
            ),
          ],
          { type: 'image/png' },
        ),
    })),
  );
  try {
    for (const includeSpeakerNotes of [false, true]) {
      const result = await exportLessonToPptx(
        detail.lesson,
        [...detail.blocks, { ...base, show_in_handout: false, content: '隐藏故事' }],
        { includeSpeakerNotes, download: false },
      );
      const zip = await JSZip.loadAsync(result, { base64: true });
      expect(zip.file('ppt/presentation.xml')).toBeTruthy();
      expect(zip.file(/^ppt\/slides\/slide\d+\.xml$/)).toHaveLength(2);
      expect(zip.file(/^ppt\/media\/.*\.png$/).length).toBeGreaterThan(0);
      const xml = (await Promise.all(zip.file(/\.xml$/).map((f) => f.async('string')))).join('');
      expect(xml).toContain('<a:t>一起想一想</a:t>');
      expect(xml).not.toMatch(/next_time|speaker_notes|下周再说|个人提醒|喝水|隐藏故事|关联隐私/);
      expect(xml.includes('讲师私密')).toBe(includeSpeakerNotes);
    }
    const kinds = Object.keys(layouts) as LinkedBlock['layout'][];
    const pages = kinds.map((layout) => ({
      ...base, layout, subtitle: '小引',
      content: layout === 'compare' ? '左栏---右栏' : '共读',
    }));
    const long = '一段很长的原文'.repeat(60);
    const result = await exportLessonToPptx(detail.lesson, [
      ...pages, { ...base, content: long },
    ], { download: false });
    const zip = await JSZip.loadAsync(result, { base64: true });
    const read = (i: number) => zip.file('ppt/slides/slide' + (i + 1) + '.xml')!.async('string');
    for (const [index, layout] of kinds.entries()) {
      const xml = await read(index);
      expect(xml).toContain('经典共读');
      expect(xml).toContain(layouts[layout]);
      expect(xml).toContain('Noto Serif SC');
      expect(xml).toContain('895538');
      expect(xml).toContain(layout === 'question' ? '254B40' : layout === 'cover' ? '645545' : '272A26');
      expect(xml).not.toContain('---');
      if (layout === 'compare') {
        expect(xml).toMatch(/左栏.*右栏/s);
        expect(xml).toContain('B19E87');
      }
    }
    const xml = await read(kinds.length);
    const doc = new DOMParser().parseFromString(xml, 'application/xml');
    const body = Array.from(doc.getElementsByTagName('p:sp')).find((el) => el.textContent === long)!;
    expect(Number(body.getElementsByTagName('a:rPr')[0].getAttribute('sz'))).toBeLessThan(4896);
    const y = Number(body.getElementsByTagName('a:off')[0].getAttribute('y'));
    const h = Number(body.getElementsByTagName('a:ext')[0].getAttribute('cy'));
    expect(y).toBeGreaterThanOrEqual(6858000 * 0.14);
    expect(y + h).toBeLessThanOrEqual(6858000 * 0.87 + 1);
  } finally {
    vi.unstubAllGlobals();
  }
});
it('对照页编辑后分栏，再切换版式不遗留重复内容', async () => {
  const { container } = render(<SlideStudioView lessonId="l" />);
  fireEvent.click(await screen.findByRole('combobox', { name: '版式' }));
  fireEvent.click(screen.getByRole('option', { name: '对照思考' }));
  fireEvent.focus(screen.getByLabelText('正文'));
  const body = screen.getByLabelText('正文');
  fireEvent.input(body, { target: { textContent: '从前---现在' } });
  fireEvent.blur(body);
  expect(container.querySelectorAll('.canvas .twins>div')).toHaveLength(2);
  fireEvent.click(screen.getByRole('combobox', { name: '版式' }));
  fireEvent.click(screen.getByRole('option', { name: '白话讲解' }));
  expect(screen.getByLabelText('正文').textContent).toBe('从前---现在');
});
it('拖入旧课件按二进制内容归档，不传本机文件路径', async () => {
  invoke.mockResolvedValue([]);
  const { container } = render(<LectureHallView />);
  fireEvent.drop(container.querySelector('.hall')!, {
    dataTransfer: { files: [new File(['%PDF'], '旧书.pdf')] },
  });
  fireEvent.click(await screen.findByRole('button', { name: '导入归档' }));
  await waitFor(() =>
    expect(invoke).toHaveBeenCalledWith(
      'import_external_deck_bytes',
      expect.objectContaining({ fileName: '旧书.pdf', title: '旧书', bytesBase64: 'JVBERg==' }),
    ),
  );
});

import { HandoutPreviewModal } from '../features/lecture/HandoutPreviewModal';
import { useToastStore } from '../stores/useToastStore';
import { flushAllPendingSaves } from '../lib/saveCoordinator';
it('从本周卡片带复盘归档、承接计划，外部草稿实时入列且不逐课请求详情', async () => {
  const preview = { ...detail.lesson, block_count: 4, cover_block: base };
  let rows = [preview];
  invoke.mockImplementation(async (cmd, args) => {
    if (cmd === 'list_lessons_with_preview') return rows;
    if (cmd === 'archive_lesson_with_reflection') {
      rows = [{ ...preview, status: 'completed', reflection_next: args.nextPlan }];
      return detail;
    }
    return [];
  });
  render(<LectureHallView />);
  fireEvent.click(await screen.findByText(/已上完课 · 归档/));
  fireEvent.change(screen.getByLabelText('下次想接着讲的'), { target: { value: '谈一谈濠梁' } });
  fireEvent.click(screen.getByText('确认归档'));
  expect(await screen.findByText('已讲')).toBeVisible();
  expect(screen.queryByText('继续备课')).toBeNull();
  expect(invoke).toHaveBeenCalledWith('archive_lesson_with_reflection', {
    lessonId: 'l',
    resonance: '',
    unclear: '',
    nextPlan: '谈一谈濠梁',
  });
  expect(screen.getByText('复制为新草稿')).toBeVisible();
  fireEvent.click(screen.getByText('新建课件'));
  expect(screen.getByText(/带入讲师提醒.*谈一谈濠梁/)).toBeVisible();
  fireEvent.click(screen.getByText('关闭'));
  rows = [...rows, { ...preview, source: 'agent', id: 'new', title: '濠梁' }];
  act(() => {
    window.dispatchEvent(
      new CustomEvent('lesson:changed', {
        detail: { action: 'created', source: 'agent', lessonId: 'new', title: '濠梁' },
      }),
    );
  });
  expect(await screen.findByText('AI 协作草稿')).toBeVisible();
  expect(useToastStore.getState().items.at(-1)?.message).toBe(
    '外部 AI 已为你准备好一份新课件《濠梁》',
  );
  expect(invoke.mock.calls.some(([k]) => k === 'get_lesson_detail')).toBe(false);
});
it('精简模式保留当前页、跳至后续必讲页、末尾回落到最后必讲页，B 遮屏', async () => {
  const blocks = ['must', 'must', 'optional', 'must', 'optional'].map((priority, i) => ({
    ...base,
    priority,
    id: String(i),
    speaker_notes: '备注' + i,
  }));
  invoke.mockImplementation(async (cmd) =>
    cmd === 'get_lesson_detail' ? { lesson: detail.lesson, blocks } : null,
  );
  render(<PresenterView lessonId="l" />);
  const mode = await screen.findByLabelText('只讲 20 分钟精简版');
  const next = () => fireEvent.keyDown(window, { key: 'ArrowRight' });
  next();
  fireEvent.click(mode);
  expect(screen.getByText('备注1')).toBeVisible();
  fireEvent.click(mode);
  next();
  fireEvent.click(mode);
  expect(screen.getByText('备注3')).toBeVisible();
  fireEvent.click(mode);
  next();
  fireEvent.click(mode);
  expect(screen.getByText('备注3')).toBeVisible();
  fireEvent.keyDown(window, { key: 'b' });
  expect(screen.getByText('恢复学员画面')).toBeVisible();
  fireEvent.keyDown(window, { key: 'B' });
  fireEvent.click(screen.getByText('返回课件讲堂'));
  fireEvent.click(screen.getByText('已上完课，去归档'));
  expect(screen.getByText('确认归档')).toBeVisible();
});
it('受限译文不能保存为 PPTX，导出窗口不提供讲师备注开关', async () => {
  invoke.mockResolvedValue({
    blocks: [base],
    hidden_count: 0,
    blocked_matches: [{ block_index: 1, title: '故事', source: '受限来源', fragment: '已遮蔽' }],
  });
  render(<ExportDialog detail={detail} close={() => {}} />);
  await screen.findByRole('alert');
  expect(screen.getByText('保存公开版')).toBeDisabled();
  expect(screen.queryByRole('switch')).toBeNull();
  fireEvent.click(screen.getByText('保存公开版'));
  expect(invoke.mock.calls.map(([cmd]) => cmd)).not.toContain('save_exported_file');
  expect(invoke).toHaveBeenCalledWith('get_audited_handout', { lessonId: 'l' });
});

it('公开审核命中后禁用文字、长图与打印，不渲染原始讲义', async () => {
  invoke.mockResolvedValue({
    blocks: [],
    hidden_count: 2,
    blocked_matches: [
      { block_index: 3, title: '故事', source: '受限来源', fragment: '敏感片段已遮蔽' },
    ],
  });
  render(<HandoutPreviewModal {...detail} close={() => {}} />);
  expect(await screen.findByText(/第 3 页.*故事.*受限来源.*敏感片段/)).toBeVisible();
  expect(invoke).toHaveBeenCalledWith('get_audited_handout', { lessonId: 'l' });
  expect(screen.getByText(/隐藏 2 页/)).toBeVisible();
  for (const label of [/一键复制/, /PNG/, /A4/]) expect(screen.getByText(label)).toBeDisabled();
  expect(document.querySelector('.handout-print-root')).toBeNull();
  expect(screen.queryByText(/课前预告|课后回顾/)).toBeNull();
});
it('微信和预览只取审核结果', async () => {
  const writeText = vi.fn().mockResolvedValue(undefined);
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
  invoke.mockResolvedValue({
    title: '审核课程',
    goal: '审核目标',
    share_date: '2026-10-01',
    blocks: [{ ...base, content: '审核正文' }, ...detail.blocks.slice(1)],
    hidden_count: 3,
    blocked_matches: [],
  });
  render(<HandoutPreviewModal {...detail} close={() => {}} />);
  fireEvent.click(await screen.findByText(/一键复制/));
  await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
  expect(writeText.mock.calls[0][0]).toContain('审核正文');
  expect(writeText.mock.calls[0][0]).not.toMatch(/秋水|讲师私密|一起想一想/);
  expect(document.querySelector('.handout-print-root')).toHaveTextContent('审核目标');
  expect(document.querySelector('.handout-print-root')).not.toHaveTextContent(/喝水|下周再说/);
});
it('锁定页面、留到下次并将长文移入备注，立即落盘时保留原备注', async () => {
  render(<SlideStudioView lessonId="l" />);
  fireEvent.click(await screen.findByText('仅讲师可见'));
  fireEvent.click(screen.getByText('留到下次'));
  const first = '解'.repeat(100) + '。',
    last = '牛'.repeat(90);
  fireEvent.input(screen.getByLabelText('正文'), { target: { textContent: first + last } });
  fireEvent.click(screen.getByText('移入讲师备注'));
  await act(async () => {
    await flushAllPendingSaves();
  });
  expect(invoke).toHaveBeenCalledWith('upsert_lesson_block', {
    input: expect.objectContaining({
      content: first,
      speaker_notes: '讲师私密\n' + last,
      priority: 'next_time',
      show_in_handout: false,
    }),
  });
});

it('跨书切章取原文、自己的白话和本书手记，保留对照版式与私人备注', async () => {
  invoke.mockImplementation(async (cmd, args) => {
    switch (cmd) {
      case 'get_lesson_detail':
        return { ...detail, blocks: [{ ...base, layout: 'compare', content: '庄子原句' }] };
      case 'list_books':
        return [
          { id: 'zhuangzi', title: '庄子' },
          { id: 'lunyu', title: '论语' },
        ];
      case 'list_chapters':
        return args.bookId === 'lunyu'
          ? [
              { id: 'xue', title: '学而' },
              { id: 'zheng', title: '为政' },
            ]
          : [{ id: 'zz', title: '逍遥游' }];
      case 'get_chapter_detail':
        return {
          chapter: { title: args.chapterId },
          passages: [
            {
              id: args.chapterId,
              order_index: 1,
              original: args.chapterId === 'zheng' ? '为政以德' : '另一篇原文',
              interpretation: { content: '我写的白话' },
              builtin_plain: '内置译文',
              scholars: [{ text: '受限学者译文' }],
            },
          ],
        };
      case 'list_notes':
        return args.filter.book_id === 'lunyu' ? [{ title: '心得', content: '论语手记' }] : [];
      default:
        return null;
    }
  });
  const { container } = render(<SlideStudioView lessonId="l" />);
  await screen.findByLabelText('正文');
  if (!container.querySelector('.materials')) fireEvent.click(screen.getByText('选材'));
  fireEvent.click(await screen.findByText('原文'));
  const choose = async (name: string, value: string) => {
    const selector = await screen.findByRole('combobox', { name });
    await waitFor(() => expect(selector).toBeEnabled());
    fireEvent.click(selector);
    fireEvent.click(await screen.findByRole('option', { name: value }));
  };
  await choose('典籍', '论语');
  await choose('篇目', '为政');
  await screen.findByText('为政以德');
  fireEvent.click(screen.getByText('放到幻灯片'));
  expect(container.querySelector('.canvas .twins > div:last-child')).toHaveTextContent('为政以德');
  fireEvent.click(screen.getByText('我的白话'));
  await screen.findByText('我写的白话');
  expect(container).not.toHaveTextContent(/受限学者译文|内置译文/);
  fireEvent.click(screen.getByText('放到幻灯片'));
  fireEvent.click(screen.getByText('手记'));
  await screen.findByText('论语手记');
  fireEvent.click(screen.getByText('放进讲师备注'));
  await act(async () => {
    await flushAllPendingSaves();
  });
  expect(invoke).toHaveBeenCalledWith('upsert_lesson_block', {
    input: expect.objectContaining({
      content: '庄子原句\n为政以德\n我写的白话',
      layout: 'compare',
      speaker_notes: '讲师私密\n论语手记',
    }),
  });
  expect(
    invoke.mock.calls.some(([cmd]) =>
      ['update_app_settings', 'update_reading_position'].includes(cmd),
    ),
  ).toBe(false);
});

it('演播速查卡支持问号与按钮，Esc 先关卡片，C 与翻页立即收起', async () => {
  render(<PresenterView lessonId="l" />);
  const help = await screen.findByRole('button', { name: '演播快捷键' });
  const key = (key: string) => fireEvent.keyDown(window, { key });
  key('?');
  expect(screen.getByText('暂遮观众屏')).toBeVisible();
  key('?');
  expect(help).toHaveAttribute('aria-expanded', 'false');
  fireEvent.click(help);
  key('ArrowRight');
  expect(screen.getByText('仅讲师自己可见')).toBeVisible();
  expect(screen.queryByText('暂遮观众屏')).toBeNull();
  key('?');
  key('Escape');
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(help).toHaveAttribute('aria-expanded', 'false');
  key('?');
  key('c');
  expect(screen.getByLabelText('只讲 20 分钟精简版')).toBeChecked();
  expect(help).toHaveAttribute('aria-expanded', 'false');
  key('C');
  expect(screen.getByLabelText('只讲 20 分钟精简版')).not.toBeChecked();
});

it('主机忙时跳过未发送的过期翻页，直接送出遮屏', async () => {
  const sent: LivePresentationState[] = [];
  let release!: () => void;
  const pending = new Promise<void>(resolve => { release = resolve; });
  invoke.mockImplementation(async (cmd, args) => {
    if (cmd === 'get_lesson_detail') return detail;
    if (cmd === 'sync_live_presentation') {
      sent.push(args.state);
      if (sent.length === 1) await pending;
    }
  });
  render(<PresenterView lessonId="l" />);
  await waitFor(() => expect(sent).toHaveLength(1));
  fireEvent.keyDown(window, { key: 'ArrowRight' });
  fireEvent.keyDown(window, { key: 'ArrowRight' });
  fireEvent.keyDown(window, { key: 'b' });
  await act(async () => { release(); });
  expect(sent).toHaveLength(2);
  expect(sent[1]).toMatchObject({ is_masked: true, visible_blocks: [] });
  fireEvent.keyDown(window, { key: 'b' });
  await waitFor(() => expect(sent[2]).toMatchObject({ current_index: 1, is_masked: false }));
});

it('演播节奏在 15 和 20 分钟变更，暂停不累计，重置清除提示', async () => {
  render(<PresenterView lessonId="l" />);
  const start = await screen.findByText('开始计时');
  const reminder = screen.getByRole('status');
  expect(reminder).toBeEmptyDOMElement();
  vi.useFakeTimers();
  try {
    fireEvent.click(start);
    const advance = (ms: number) =>
      act(() => {
        vi.advanceTimersByTime(ms);
      });
    advance(899700);
    expect(screen.queryByText('临近尾声')).toBeNull();
    advance(300);
    expect(screen.getByText('临近尾声')).toBe(reminder);
    fireEvent.click(screen.getByText('暂停'));
    advance(300000);
    expect(screen.getByText('15:00')).toBeVisible();
    fireEvent.click(start);
    advance(300000);
    expect(screen.getByText('已满 20 分钟')).toBeVisible();
    fireEvent.click(screen.getByText('重置'));
    expect(screen.getByText('00:00')).toBeVisible();
    expect(screen.queryByText('已满 20 分钟')).toBeNull();
  } finally {
    vi.useRealTimers();
  }
});

it('删除入口仅对未归档草稿开放，必须确认', async () => {
  invoke.mockImplementation(async (cmd) =>
    cmd === 'list_lessons_with_preview'
      ? [
          detail.lesson,
          { ...detail.lesson, id: 'frozen', title: '已结课', status: 'completed' },
        ].map((l) => ({ ...l, cover_block: base, block_count: 1 }))
      : [],
  );
  const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);
  try {
    render(<LectureHallView />);
    const remove = await screen.findByRole('button', { name: /删除草稿/ });
    fireEvent.click(remove);
    expect(invoke).not.toHaveBeenCalledWith('delete_lesson', expect.anything());
    fireEvent.click(remove);
    await waitFor(() => expect(invoke).toHaveBeenCalledWith('delete_lesson', { id: 'l' }));
  } finally {
    confirm.mockRestore();
  }
});

it('已完成课件从制作台直接进入时仍只读', async () => {
  invoke.mockResolvedValue({ ...detail, lesson: { ...detail.lesson, status: 'completed' } });
  render(<SlideStudioView lessonId="l" />);
  expect(await screen.findByText(/本课已归档/)).toBeVisible();
  expect(screen.queryByRole('textbox')).toBeNull();
  expect(screen.queryByText('新建一页')).toBeNull();
  expect(invoke).toHaveBeenCalledTimes(1);
});

it('往期课件按复盘检索，阅读与修改分开，取消不写入', async () => {
  invoke.mockImplementation(async k => k === 'list_lessons_with_preview'
    ? [{ ...detail.lesson, status: 'completed', reflection_unclear: '如何读秋水', reflection_next: '海若' }]
    : k === 'get_lesson_detail' ? detail : []);
  render(<LectureHallView />);
  fireEvent.change(await screen.findByLabelText('搜索课件'), { target: { value: '如何读' } });
  fireEvent.click(await screen.findByText('如何读秋水'));
  fireEvent.click(screen.getByText('修改复盘'));
  fireEvent.change(screen.getByLabelText('哪里还没讲清楚？'), { target: { value: '未定' } });
  fireEvent.click(screen.getByText('取消修改'));
  expect(screen.queryByDisplayValue('未定')).toBeNull();
  fireEvent.click(screen.getByText('修改复盘'));
  expect(screen.getByLabelText('哪里还没讲清楚？')).toHaveValue('如何读秋水');
  fireEvent.change(screen.getByLabelText('哪里还没讲清楚？'), { target: { value: '一行\n二行' } });
  fireEvent.click(screen.getByText('保存复盘'));
  await waitFor(() => expect(invoke).toHaveBeenCalledWith('save_lesson_reflection',
    expect.objectContaining({ unclear: '一行\n二行', nextPlan: '海若' })));
});

import { ReadingDraft, excerpt } from '../features/lecture/ReadingDraft';
import type { Passage } from '../types/contracts';

function outline(origin = 'manual') {
  const p = { id: 'fish', order_index: 1, original: '北冥有鱼。', section_title: '鲲鹏',
    interpretation: { origin_type: origin, is_finalized: true, content: '我的定稿' },
    builtin_references: [{ content: '受限译文' }] } as unknown as Passage;
  invoke.mockImplementation(async k => k === 'list_notes'
    ? [{ passage_id: 'fish', in_weekly_basket: true, content: '私密往事' }]
    : k === 'create_lesson' ? { lesson: detail.lesson, blocks: [] } : base);
  render(<ReadingDraft initial="fish" passages={[p]} chapter="逍遥游" book="庄子" close={() => {}} />);
}
it('共读草稿只投递四页白名单字段，不取建议、学者译文或默认手记', async () => {
  outline('ai_polish');
  await screen.findByText(/私密往事/);
  expect(screen.queryByText(/手动定稿/)).toBeNull();
  fireEvent.click(screen.getByText('生成 4 页草稿'));
  await waitFor(() => expect(invoke.mock.calls.filter(([k]) => k === 'upsert_lesson_block')).toHaveLength(4));
  expect(JSON.stringify(invoke.mock.calls)).not.toMatch(/受限译文|我的定稿|私密往事|get_passage_detail/);
});
it('手动定稿需勾选，手记只写入讲师备注', async () => {
  outline();
  fireEvent.click(await screen.findByLabelText(/私密往事/));
  fireEvent.click(screen.getByLabelText(/手动定稿/));
  fireEvent.click(screen.getByText('生成 5 页草稿'));
  const pages = () => invoke.mock.calls.filter(([k]) => k === 'upsert_lesson_block').map(([, a]) => a.input);
  await waitFor(() => expect(pages()).toHaveLength(5));
  expect(pages()[2].content).toBe('我的定稿');
  expect(pages()[3].speaker_notes).toBe('私密往事');
  expect(JSON.stringify(pages().map(({ speaker_notes, ...page }) => page))).not.toMatch(/私密往事|受限译文/);
});
it('长原文优先在句读处收束，保留完整生僻字', () => {
  expect(excerpt('北冥有鱼。' + '鲲'.repeat(100))).toBe('北冥有鱼。……');
  expect(excerpt('𠮷'.repeat(100))).toBe('𠮷'.repeat(86) + '……');
});

it('缩略图方向键与首尾键只改变选页，焦点跟随且操作区固定', async () => {
  const { container } = render(<SlideStudioView lessonId="l" />);
  await screen.findByLabelText('上移');
  const rail = container.querySelector('.film header');
  const frames = container.querySelectorAll('.frame');
  for (const [from, key, to] of [[0, 'ArrowDown', 1], [1, 'End', 3], [3, 'Home', 0]] as const) {
    fireEvent.keyDown(frames[from], { key });
    await waitFor(() => expect(frames[to]).toHaveFocus());
    expect(frames[to]).toHaveAttribute('aria-current', 'page');
    expect(container.querySelector('.film header')).toBe(rail);
  }
  fireEvent.keyDown(frames[0], { key: 'ArrowUp', altKey: true });
  expect(invoke.mock.calls.some(([k]) => k === 'reorder_lesson_blocks')).toBe(false);
});
it('Alt 调序先保存讲师备注，移动后仍选中原页', async () => {
  let blocks = detail.blocks;
  invoke.mockImplementation(async (k, args) => {
    if (k === 'get_lesson_detail') return { ...detail, blocks };
    if (k === 'reorder_lesson_blocks') blocks = args.blockIds.map((id: string) => blocks.find(b => b.id === id));
  });
  const { container } = render(<SlideStudioView lessonId="l" />);
  fireEvent.change(await screen.findByLabelText('讲师备注'), { target: { value: '先保存' } });
  fireEvent.keyDown(container.querySelector('.frame')!, { key: 'ArrowDown', altKey: true });
  await waitFor(() => expect(container.querySelectorAll('.frame')[1]).toHaveFocus());
  expect(blocks.map(b => b.id)).toEqual(['b', 'a', 'c', 'd']);
  const calls = invoke.mock.calls.map(([k]) => k);
  expect(calls.filter(k => ['upsert_lesson_block', 'reorder_lesson_blocks'].includes(k)))
    .toEqual(['upsert_lesson_block', 'reorder_lesson_blocks']);
});

it.each(['draft', 'completed'] as const)('微信群短笺按课程状态生成且只取公开问题 %s', async status => {
  const writeText = vi.fn().mockResolvedValue(undefined);
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
  invoke.mockResolvedValue({
    title: '逍遥游', goal: '从小与大说起', share_date: '2027-01-01',
    blocks: [
      { ...base, block_type: 'question', priority: 'next_time', content: '留待下周' },
      { ...base, block_type: 'question', show_in_handout: false, content: '私密问题' },
      { ...base, block_type: 'question', content: '谁更自在？' },
    ],
    hidden_count: 2, blocked_matches: [],
  });
  render(<HandoutPreviewModal {...detail} lesson={{ ...detail.lesson, status }} close={() => {}} />);
  const label = status === 'draft' ? '课前预告' : '课后回顾';
  fireEvent.click(await screen.findByText('微信群 · ' + label));
  fireEvent.click(screen.getByText('复制' + label));
  await waitFor(() => expect(writeText).toHaveBeenCalledOnce());
  const text = writeText.mock.calls[0][0];
  expect(text).toBe(document.querySelector('.group-message p')?.textContent);
  expect(text).toContain('2027-01-01（周五）');
  expect(text).toContain('谁更自在？');
  expect(text).not.toMatch(/私密|下周|秋水/);
  expect(invoke.mock.calls.map(([cmd]) => cmd)).toEqual(['get_audited_handout']);
});

it('旧课件按书名、篇目及格式查找，结果保留出处', async () => {
  invoke.mockImplementation(async cmd => {
    if (cmd === 'list_books') return [{ id: 'b', title: '论语' }];
    if (cmd === 'list_chapters') return [{ id: 'c', book_id: 'b', title: '学而' }];
    if (cmd === 'list_external_decks') return [{ id: 'd', file_type: 'pdf', chapter_id: 'c', title: '温习', deck_date: '2026' }];
    return [];
  });
  render(<LectureHallView />);
  await screen.findByText('论语 · 学而');
  for (const value of ['庄子', '论语', '学而', 'PDF']) {
    fireEvent.change(screen.getByLabelText('搜索课件'), { target: { value } });
    expect(!!screen.queryByText('论语 · 学而')).toBe(value !== '庄子');
  }
});

it('多份或空文件不打开归档表单', async () => {
  invoke.mockResolvedValue([]);
  const { container } = render(<LectureHallView />);
  await screen.findByText('从一张新课件开始 →');
  const file = new File(['%PDF'], '旧课.pdf');
  for (const files of [[file, file], [new File([], '空.pdf')]]) {
    fireEvent.drop(container.querySelector('.hall')!, { dataTransfer: { files } });
    expect(screen.queryByText('导入归档')).toBeNull();
  }
});
