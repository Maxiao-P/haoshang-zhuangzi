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
    k === 'list_lessons'
      ? [{ ...detail.lesson, status: 'completed' }]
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
  fireEvent.change(await screen.findByLabelText('版式'), { target: { value: 'compare' } });
  fireEvent.focus(screen.getByLabelText('正文'));
  const body = screen.getByLabelText('正文');
  fireEvent.input(body, { target: { textContent: '从前---现在' } });
  fireEvent.blur(body);
  expect(container.querySelectorAll('.canvas .twins>div')).toHaveLength(2);
  fireEvent.change(screen.getByLabelText('版式'), { target: { value: 'plain' } });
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
