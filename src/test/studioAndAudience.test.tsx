import { act, render, screen, fireEvent, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { RubyPassageText } from '../components/RubyPassageText';
import { TranslateStudio } from '../features/studio/TranslateStudio';
import { App } from '../App';
import { previewCommand } from '../lib/browserPreview';
import type { Commands } from '../types/contracts';
import { AudienceWindow } from '../features/lecture/AudienceWindow';
import type { LivePresentationState, Studio, PublicBlock } from '../types/contracts';
const { invoke, listen } = vi.hoisted(() => ({ invoke: vi.fn(), listen: vi.fn() }));
vi.mock('@tauri-apps/api/core', () => ({ invoke }));
vi.mock('@tauri-apps/api/event', () => ({ listen }));
const ruby_items = [{ term: '鲲', pinyin: 'kūn', gloss: '传说中的大鱼' }];
const studio: Studio = {
  builtin_references: [],
  passage: {
    builtin_plain: '',
    builtin_annotations: [],
    id: 'p',
    chapter_id: 'c',
    section_title: '大鱼',
    order_index: 1,
    original: '𠮷鲲与鲲。',
    content_traditional: '𠮷鯤與鯤。',
    ruby_items,
    annotations: [],
    interpretation: null,
    note_count: 0,
    reference_count: 1,
  },
  interpretation: null,
  reference_sources: [],
  reference_entries: [
    {
      id: 'r',
      source_id: 's',
      passage_id: 'p',
      book_title: '参考书',
      author: '某',
      source_type: 'book',
      page_ref: '1',
      content: '这是参考全文',
      key_points: '大与小',
    },
  ],
  notes: [],
  versions: [],
};
beforeEach(() => {
  vi.resetAllMocks();
  invoke.mockImplementation(async (cmd: string) =>
    cmd === 'get_passage_studio' ? studio : cmd === 'list_chapters' || cmd === 'list_notes' ? [] : null,
  );
});
afterEach(() => localStorage.removeItem('haoshang.studio.referenceTab'));

it('在体会栏按 Ctrl+S 只提交一次手记，空白、输入法和长按不误交', async () => {
  render(<TranslateStudio passageId="p" />);
  fireEvent.click(await screen.findByText('宽屏三栏'));
  const note = await screen.findByLabelText('手记内容');
  const save = { ctrlKey: true, key: 's' };
  const writes = () => invoke.mock.calls.filter(([cmd]) => cmd === 'upsert_note');
  fireEvent.keyDown(note, save);
  fireEvent.change(note, { target: { value: '读至此处' } });
  fireEvent.keyDown(note, { ...save, isComposing: true });
  fireEvent.keyDown(note, { ...save, repeat: true });
  expect(writes()).toHaveLength(0);
  fireEvent.keyDown(note, save);
  await waitFor(() => expect(note).toHaveValue(''));
  expect(writes()).toHaveLength(1);
  expect(writes()[0][1].input.content).toBe('读至此处');
});

it('连续切节等待白话和要点，失败或体会未保存留在原节，保留书写布局与书签', async () => {
  const scroll = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
  let failed = true;
  let release!: () => void;
  const delay = new Promise<void>((resolve) => { release = resolve; });
  invoke.mockImplementation(async (cmd: keyof Commands, args) => {
    if (cmd === 'save_interpretation') {
      if (failed) throw new Error('写入失败');
      await delay;
    }
    return previewCommand(cmd, args);
  });
  try {
    render(<App />);
    fireEvent.click(screen.getByText('研读经典'));
    fireEvent.click(await screen.findByText('去读懂这一段 →'));
    fireEvent.click(await screen.findByText('宽屏三栏'));
    const writer = await screen.findByLabelText('我的白话');
    const next = screen.getByLabelText('下一节');
    expect(next.title).toContain('齐谐');
    expect(screen.getByLabelText('上一节')).toBeDisabled();
    fireEvent.change(writer, { target: { value: '我读到了鲲' } });
    fireEvent.change(screen.getByLabelText('我记下的要点'), { target: { value: '变化' } });
    fireEvent.click(next);
    await screen.findByText('保存失败，点击重试');
    expect(writer).toHaveValue('我读到了鲲');
    failed = false;
    const note = screen.getByLabelText('手记内容');
    fireEvent.change(note, { target: { value: '未完' } });
    fireEvent.keyDown(note, { altKey: true, key: 'ArrowDown' });
    await screen.findByText(/体会还没保存/);
    expect(note).toHaveValue('未完');
    fireEvent.change(note, { target: { value: '' } });
    fireEvent.keyDown(writer, { altKey: true, key: 'ArrowDown' });
    await act(async () => {});
    expect(writer).toBeInTheDocument();
    await act(async () => release());
    await screen.findByText(/第2节 · 《齐谐》志怪/);
    expect(screen.getByLabelText('我的白话')).toHaveValue('');
    expect(invoke).toHaveBeenCalledWith('upsert_note', {
      input: expect.objectContaining({ passage_id: 'ch_01_p001', content: '变化' }),
    });
    fireEvent.click(screen.getByLabelText('上一节'));
    await screen.findByDisplayValue('我读到了鲲');
    expect(invoke).toHaveBeenCalledWith('update_reading_position', {
      chapterId: 'ch_01', passageId: 'ch_01_p002',
    });
  } finally {
    scroll.mockRestore();
  }
});

it.each([
  ['古注参考', 'ancient_note'],
  ['名家对照', 'scholar_translation'],
  ['章旨与详解', 'commentary'],
])('进入下一节保留%s，缺少古注或名家时临时回退', async (label, kind) => {
  invoke.mockImplementation(async (cmd, args) => {
    if (cmd !== 'get_passage_studio') return [];
    const id = args.passageId;
    return {
      ...studio,
      passage: { ...studio.passage, id, builtin_plain: '白话' + id },
      builtin_references: id === 'missing' ? [] : [
        { id: 'one', kind, source_title: '参考书', content: '资料' + id, annotations: [], ai_allowed: false },
      ],
    };
  });
  const { rerender } = render(<TranslateStudio passageId="first" />);
  fireEvent.click(await screen.findByText(label));
  rerender(<TranslateStudio passageId="second" />);
  expect(await screen.findByText('资料second')).toBeVisible();
  if (kind !== 'commentary') {
    rerender(<TranslateStudio passageId="missing" />);
    expect(await screen.findByText('白话missing')).toBeVisible();
    rerender(<TranslateStudio passageId="third" />);
    expect(await screen.findByText('资料third')).toBeVisible();
  }
  fireEvent.click(screen.getByText('通俗白话'));
  rerender(<TranslateStudio passageId="last" />);
  expect(await screen.findByText('白话last')).toBeVisible();
});

it('按每分钟约 180 字实时估算口述，空白、标点不计，生僻字只计一次', async () => {
  render(<TranslateStudio passageId="p" focus />);
  const writer = await screen.findByLabelText('我的白话');
  const write = (value: string) => fireEvent.change(writer, { target: { value } });
  expect(screen.queryByText(/口述约/)).toBeNull();
  write('𠮷，鲲。');
  expect(screen.getByText('2 字 · 口述约 10 秒')).toBeVisible();
  write('鱼'.repeat(86));
  expect(screen.getByText('86 字 · 口述约 30 秒')).toBeVisible();
  write('鱼'.repeat(180));
  expect(screen.getByText('180 字 · 口述约 1 分')).toBeVisible();
  write('鱼'.repeat(240));
  expect(screen.getByText('240 字 · 口述约 1 分 20 秒')).toBeVisible();
  write('  \n');
  expect(screen.queryByText(/口述约/)).toBeNull();
});

it('生僻字有注音，可点读释义，也可隐藏注音', () => {
  const { container, rerender } = render(<RubyPassageText passage={studio.passage} showRuby />);
  expect(container.querySelector('ruby rt')).toHaveTextContent('kūn');
  fireEvent.click(container.querySelector('ruby')!);
  expect(screen.getByRole('tooltip')).toHaveTextContent('传说中的大鱼');
  rerender(<RubyPassageText passage={studio.passage} showRuby={false} />);
  expect(container.querySelector('rt')).toBeNull();
});
it('繁体划选排除注音，保留重复词第二处的 UTF-16 位置', () => {
  const onSelection = vi.fn();
  const { container } = render(
    <RubyPassageText traditional passage={studio.passage} onSelection={onSelection} />,
  );
  const range = document.createRange();
  range.selectNodeContents(container.querySelectorAll('ruby')[1]);
  window.getSelection()!.removeAllRanges();
  window.getSelection()!.addRange(range);
  fireEvent.mouseUp(container.querySelector('.zhuangzi-original')!);
  expect(onSelection.mock.calls[0][0]).toEqual({
    selected_text: '鲲',
    prefix_text: '𠮷鲲与',
    suffix_text: '。',
    start_offset: 4,
    end_offset: 5,
  });
  window.getSelection()!.removeAllRanges();
});
it('合上参考保留新要点，体会独立保存，白话停笔后自动保存', async () => {
  render(<TranslateStudio passageId="p" />);
  expect(await screen.findByText('这是参考全文')).toBeVisible();
  fireEvent.change(screen.getByLabelText('我记下的要点'), { target: { value: '大小之辨' } });
  fireEvent.click(screen.getByText('合上参考，用自己的话说 →'));
  expect(await screen.findByText('大小之辨', { selector: 'p' })).toBeVisible();
  expect(screen.queryByText('这是参考全文')).toBeNull();
  expect(invoke).toHaveBeenCalledWith('update_reference_key_points', {
    entryId: 'r',
    keyPoints: '大小之辨',
  });
  fireEvent.change(screen.getByLabelText('我的白话'), { target: { value: '北方有条大鱼' } });
  fireEvent.change(screen.getByLabelText('手记内容'), { target: { value: '想到小时候' } });
  fireEvent.click(screen.getByText('保存手记'));
  await waitFor(() =>
    expect(invoke).toHaveBeenCalledWith('upsert_note', {
      input: expect.objectContaining({ passage_id: 'p', content: '想到小时候', note_type: 'insight' }),
    }),
  );
  expect(invoke.mock.calls.filter((c) => c[0] === 'save_interpretation')).toHaveLength(0);
  await waitFor(
    () =>
      expect(invoke).toHaveBeenCalledWith('save_interpretation', {
        passageId: 'p',
        content: '北方有条大鱼',
        originType: 'autosave',
        changeNote: '',
        isFinalized: false,
      }),
    { timeout: 2000 },
  );
  expect(screen.getByLabelText('我的白话')).toHaveValue('北方有条大鱼');
});
const block: PublicBlock = {
  id: 'b',
  title: '原文',
  content: '鲲',
  layout: 'original',
  subtitle: '',
  bg_theme: 'paper_plain',
  block_type: 'original',
  ruby_items,
  priority: 'must',
  show_in_handout: true,
};
it('缺少密钥时提示离线可用，采用口语建议前先保存原话', async () => {
  invoke.mockImplementation(async (cmd: string, args) => {
    if (cmd === 'get_passage_studio') return studio;
    if (cmd === 'invoke_ai_assistant')
      return args.request.action === 'polish_oral'
        ? { ok: true, content: '从前有一条大鱼' }
        : { ok: false, code: 'missing_api_key' };
    return [];
  });
  render(<TranslateStudio passageId="p" />);
  fireEvent.click(await screen.findByText('合上参考，用自己的话说 →'));
  fireEvent.click(await screen.findByText('帮我解释字词'));
  expect(await screen.findByText(/离线研读不受影响/)).toBeVisible();
  fireEvent.change(screen.getByLabelText('我的白话'), { target: { value: '有鱼' } });
  fireEvent.click(screen.getByText('帮我说得更口语自然'));
  fireEvent.click(await screen.findByText(/^采用建议/));
  await waitFor(() =>
    expect(
      invoke.mock.calls.filter((c) => c[0] === 'save_interpretation').map((c) => c[1].content),
    ).toEqual(['有鱼', '从前有一条大鱼']),
  );
  expect(screen.getByLabelText('我的白话')).toHaveValue('从前有一条大鱼');
});
const initial: LivePresentationState = {
  is_masked: false,
  lesson_id: 'l',
  lesson_title: '逍遥游',
  core_takeaway: '自由',
  current_index: 0,
  compact_20min: false,
  show_ruby: true,
  theme: 'warm_paper',
  font_scale: 1.2,
  visible_blocks: [block],
};
it('学员先监听再拉取，跟随翻页并拒绝私人内容', async () => {
  const off = vi.fn();
  listen.mockResolvedValue(off);
  invoke.mockResolvedValue(initial);
  const { unmount } = render(<AudienceWindow />);
  expect(await screen.findByText('kūn')).toBeVisible();
  expect(listen).toHaveBeenCalledWith('lesson:sync-slide', expect.any(Function));
  expect(invoke).toHaveBeenCalledWith('get_live_presentation_state', undefined);
  expect(listen.mock.invocationCallOrder[0]).toBeLessThan(invoke.mock.invocationCallOrder[0]);
  expect(document.documentElement.dataset.theme).toBe('warm_paper');
  function emit(b: PublicBlock) {
    act(() => listen.mock.calls[0][1]({ payload: { ...initial, visible_blocks: [b] } }));
  }
  emit({ ...block, content: '下一张' });
  expect(screen.getByText('下一张')).toBeVisible();
  for (const patch of [
    { block_type: 'reminder' },
    { show_in_handout: false },
    { priority: 'next_time' as const },
  ]) {
    emit({ ...block, ...patch, title: '私密标题', content: '家人隐私' });
    expect(screen.queryByText(/家人隐私|私密标题/)).toBeNull();
  }
  unmount();
  expect(off).toHaveBeenCalledOnce();
});
it('拉取期间收到更新，迟到的旧状态不会覆盖新画面', async () => {
  let resolve!: (s: LivePresentationState) => void;
  listen.mockResolvedValue(vi.fn());
  invoke.mockReturnValue(
    new Promise<LivePresentationState>((r) => {
      resolve = r;
    }),
  );
  render(<AudienceWindow />);
  await waitFor(() => expect(invoke).toHaveBeenCalled());
  await act(async () => {
    listen.mock.calls[0][1]({
      payload: { ...initial, visible_blocks: [{ ...block, content: '最新一节' }] },
    });
    resolve(initial);
  });
  expect(screen.getByText('最新一节')).toBeVisible();
});

it('盗跖默认可读且名家译文永不进入助教请求', async () => {
  const plain = '孔子和柳下季是朋友，柳下季的弟弟名叫盗跖。';
  const data = {
    ...studio,
    reference_entries: [],
    passage: {
      ...studio.passage,
      original: '孔子与柳下季为友，柳下季之弟名曰盗跖。',
      builtin_plain: plain,
    },
    builtin_references: [
      {
        id: 'a',
        kind: 'plain',
        content: plain,
        ai_allowed: true,
        annotations: [{ term: '跖', text: '人名' }],
      },
      {
        id: 'b',
        kind: 'scholar_translation',
        author: '陈鼓应',
        content: '学者本机译文',
        ai_allowed: false,
      },
      { id: 'c', kind: 'commentary', content: '受限注释', ai_allowed: false },
    ],
  };
  invoke.mockImplementation(async (k) =>
    k === 'get_passage_studio' ? data : k === 'invoke_ai_assistant' ? { ok: true, content: '回答' } : [],
  );
  render(<TranslateStudio passageId="p" />);
  expect(await screen.findByText(plain)).toBeVisible();
  expect(screen.getByText('人名')).toBeVisible();
  expect(screen.queryByPlaceholderText('书名')).toBeNull();
  fireEvent.click(screen.getByText('名家对照'));
  expect(screen.getByText('学者本机译文')).toBeVisible();
  fireEvent.click(screen.getByText('合上参考，用自己的话说 →'));
  fireEvent.click(await screen.findByText('对比参考异同'));
  await screen.findByText('回答');
  const request = invoke.mock.calls.find((c) => c[0] === 'invoke_ai_assistant')![1];
  expect(request.request.content).toBe(plain);
  expect(JSON.stringify(request)).not.toMatch(/陈鼓应|学者本机译文|受限注释/);
});
it('遮屏事件先到时，迟到的开讲状态不能揭开待机画面', async () => {
  let resolve!: (s: LivePresentationState) => void;
  listen.mockResolvedValue(vi.fn());
  invoke.mockReturnValue(
    new Promise<LivePresentationState>((r) => {
      resolve = r;
    }),
  );
  render(<AudienceWindow />);
  await waitFor(() => expect(invoke).toHaveBeenCalled());
  await act(async () => {
    listen.mock.calls[0][1]({ payload: { ...initial, is_masked: true } });
    resolve(initial);
  });
  expect(screen.getByText(/静候开讲/)).toBeVisible();
  expect(screen.queryByText('鲲')).toBeNull();
});

it('学员翻页区分方向，遮屏保留扁舟图层并立即移除正文', async () => {
  listen.mockResolvedValue(vi.fn());
  invoke.mockResolvedValue(initial);
  const { container } = render(<AudienceWindow />);
  await screen.findByText('kūn');
  const boat = container.querySelector('.boat');
  const turn = () => container.querySelector('.slide')?.getAttribute('data-turn');
  const visible_blocks = [block, { ...block, id: 'second', title: '第二页' }];
  function sync(current_index: number, is_masked = false) {
    const payload = { ...initial, visible_blocks, current_index, is_masked };
    act(() => listen.mock.calls[0][1]({ payload }));
  }
  expect(turn()).toBe('first');
  const slide = container.querySelector('.slide');
  sync(1);
  expect(container.querySelector('.slide')).toBe(slide);
  expect(turn()).toBe('forward');
  sync(0);
  expect(turn()).toBe('back');
  sync(0, true);
  expect(container.querySelector('.slide')).toBeNull();
  expect(boat).toHaveAttribute('aria-hidden', 'false');
  sync(1);
  expect(container.querySelector('.boat')).toBe(boat);
  expect(boat).toHaveAttribute('aria-hidden', 'true');
  expect(turn()).toBe('first');
});

it('笺批可另存本节私人手记，并追加要点，不能重复采纳', async () => {
  invoke.mockImplementation(async (cmd) => {
    if (cmd === 'get_passage_studio') return studio;
    if (cmd === 'invoke_ai_assistant') return { ok: true, content: '鲲是大鱼' };
    if (cmd === 'upsert_note') return { id: 'new' };
    return [];
  });
  render(<TranslateStudio passageId="p" />);
  fireEvent.click(await screen.findByText('合上参考，用自己的话说 →'));
  fireEvent.click(await screen.findByText('帮我解释字词'));
  fireEvent.click(await screen.findByText('存为手记'));
  expect(await screen.findByText('已存手记')).toBeDisabled();
  expect(invoke).toHaveBeenCalledWith('upsert_note', { input: expect.objectContaining({
    passage_id: 'p', tags: ['AI 助教'], content: '鲲是大鱼', in_weekly_basket: false,
  }) });
  fireEvent.click(screen.getByText('添入要点'));
  expect(screen.getByText('已添入要点')).toBeDisabled();
  expect(screen.getAllByText(/鲲是大鱼/).length).toBeGreaterThan(1);
});

it('口语润色拒绝夹带改过标点的本机译文片段', async () => {
  invoke.mockImplementation(async (cmd) => cmd === 'get_passage_studio' ? {
    ...studio, builtin_references: [{ id: 'private', kind: 'scholar_translation',
      ai_allowed: false, content: '北方的大海里，有一条鱼叫做鲲。', annotations: [] }],
  } : []);
  render(<TranslateStudio passageId="p" />);
  fireEvent.click(await screen.findByText('合上参考，用自己的话说 →'));
  fireEvent.change(await screen.findByLabelText('我的白话'), { target: { value: '这里的大海里 有一条鱼叫做鲲' } });
  await act(async () => { fireEvent.click(screen.getByText('帮我说得更口语自然')); });
  expect(invoke.mock.calls.some(([cmd]) => cmd === 'invoke_ai_assistant')).toBe(false);
});
