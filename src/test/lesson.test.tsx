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
    expect(events()[4]).toMatchObject({ theme: 'night_ink', show_ruby: false, compact_20min: true }),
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
  const inputs = invoke.mock.calls.filter((c) => c[0] === 'upsert_lesson_block').map((c) => c[1].input);
  expect(inputs).toHaveLength(3);
  expect(inputs[0]).toMatchObject({ lesson_id: 'new', block_type: 'life_case', show_in_handout: false });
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
        : detail,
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
  expect(screen.getByText(/谈一谈濠梁/)).toBeVisible();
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
  expect(useToastStore.getState().items.at(-1)?.message).toBe('外部 AI 已为你准备好一份新课件《濠梁》');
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
it('公开审核命中后禁用文字、长图与打印，不渲染原始讲义', async () => {
  invoke.mockResolvedValue({
    blocks: [],
    hidden_count: 2,
    blocked_matches: [{ block_index: 3, title: '故事', source: '受限来源', fragment: '敏感片段已遮蔽' }],
  });
  render(<HandoutPreviewModal {...detail} close={() => {}} />);
  expect(await screen.findByText(/第 3 页.*故事.*受限来源.*敏感片段/)).toBeVisible();
  expect(invoke).toHaveBeenCalledWith('get_audited_handout', { lessonId: 'l' });
  expect(screen.getByText(/隐藏 2 页/)).toBeVisible();
  for (const label of [/一键复制/, /PNG/, /A4/]) expect(screen.getByText(label)).toBeDisabled();
  expect(document.querySelector('.handout-print-root')).toBeNull();
});
it('微信和预览只取审核结果', async () => {
  const writeText = vi.fn().mockResolvedValue(undefined);
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
  invoke.mockResolvedValue({
    title: '审核课程',
    goal: '审核目标',
    share_date: '2026-10-01',
    blocks: [{ ...base, content: '审核正文' }],
    hidden_count: 3,
    blocked_matches: [],
  });
  render(<HandoutPreviewModal {...detail} close={() => {}} />);
  fireEvent.click(await screen.findByText(/一键复制/));
  await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
  expect(writeText.mock.calls[0][0]).toContain('审核正文');
  expect(writeText.mock.calls[0][0]).not.toMatch(/秋水|讲师私密|一起想一想/);
  expect(document.querySelector('.handout-print-root')).toHaveTextContent('审核目标');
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
