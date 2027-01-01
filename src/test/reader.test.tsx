import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ReaderView } from '../features/reader/ReaderView';
import { App } from '../App';
import { formatPassageTitle, useReadingAnchor } from '../features/reader/useReadingAnchor';
import { previewCommand } from '../lib/browserPreview';
import { useToastStore } from '../stores/useToastStore';
import type { Chapter, Commands, Note } from '../types/contracts';

const invoke = vi.hoisted(() => vi.fn());
vi.mock('@tauri-apps/api/core', () => ({ invoke }));
const chapters = previewCommand('list_chapters', { bookId: 'zhuangzi' }) as Chapter[];
beforeEach(() => {
  invoke
    .mockReset()
    .mockImplementation(async (name: keyof Commands, args) => previewCommand(name, args));
});
afterEach(() => {
  window.getSelection()?.removeAllRanges();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('小节标题', () => {
  it('优先保留策划标题，在完整句读处收束', () => {
    expect(formatPassageTitle(' 《齐谐》志怪 ', '原文')).toBe('《齐谐》志怪');
    expect(formatPassageTitle('', '《齐谐》者，志怪者也。《齐谐》之言曰...')).toBe(
      '《齐谐》者，志怪者也',
    );
    for (const char of '《『“（、，') {
      expect(formatPassageTitle(' ', '甲乙丙丁' + char)).toBe('甲乙丙丁');
      expect(formatPassageTitle('', '甲'.repeat(15) + char + '天地有大美')).not.toMatch(
        /[《『“（、，]$/,
      );
    }
  });
});

it('预览有 162 个小节标题，读取其他篇目不会移动显式书签', () => {
  const detail = (chapterId: string) =>
    previewCommand('get_chapter_detail', { chapterId }) as Commands['get_chapter_detail']['result'];
  const all = chapters.flatMap((c) => detail(c.id).passages);
  expect(all).toHaveLength(162);
  expect(all.every((p) => p.section_title)).toBe(true);
  previewCommand('update_reading_position', { chapterId: 'ch_03', passageId: 'ch_03_p009' });
  detail('ch_01');
  expect(previewCommand('get_home_summary')).toMatchObject({ last_passage: { id: 'ch_03_p009' } });
  expect(() =>
    previewCommand('update_reading_position', { chapterId: 'ch_01', passageId: 'ch_03_p009' }),
  ).toThrow();
  previewCommand('update_reading_position', { chapterId: 'ch_01' });
  expect(previewCommand('get_home_summary')).toMatchObject({ last_passage: { id: 'ch_01_p001' } });
});

it('静读保留卷轴节点和两栏各自状态，输入时不抢快捷键', async () => {
  const { root } = await reader();
  fireEvent.click(screen.getByText('收起目录'));
  root.scrollTop = 380;
  fireEvent.click(screen.getByText('专注静读'));
  expect(screen.queryByText('展开目录')).toBeNull();
  expect(screen.queryByText('收起伴读')).toBeNull();
  expect(document.querySelector('.reading-roll')).toBe(root);
  expect(root.scrollTop).toBe(380);
  fireEvent.keyDown(window, { key: 'Escape' });
  expect(screen.getByText('展开目录')).toBeVisible();
  fireEvent.click(screen.getByText('收起伴读'));
  fireEvent.click(screen.getAllByLabelText('更多操作')[0]);
  fireEvent.click(screen.getByText('改小节名'));
  fireEvent.keyDown(screen.getByLabelText('小节标题'), { key: 'f' });
  expect(screen.getByText('专注静读')).toBeVisible();
  fireEvent.click(screen.getByText('取消'));
  fireEvent.keyDown(window, { key: 'f' });
  expect(screen.getByText('退出静读')).toBeVisible();
  fireEvent.keyDown(window, { key: 'F' });
  expect(screen.getByText('展开伴读')).toBeVisible();
  expect(screen.getByText('展开目录')).toBeVisible();
});

it('窄屏静读时收起伴读入口，退出后可打开抽屉', async () => {
  vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('1360') }));
  await reader();
  fireEvent.keyDown(window, { key: 'f' });
  expect(screen.queryByText('打开伴读')).toBeNull();
  fireEvent.keyDown(window, { key: 'Escape' });
  const button = await screen.findByText('打开伴读');
  expect(button).toHaveAttribute('aria-haspopup', 'dialog');
  await act(async () => { fireEvent.click(button); });
  expect(button).toHaveAttribute('aria-expanded', 'true');
});

async function reader() {
  const { container } = render(<ReaderView chapter="ch_01" />);
  await screen.findByText('第 1 节 · 北冥有鱼');
  const root = container.querySelector<HTMLElement>('.reading-roll')!;
  const parts = Array.from(root.querySelectorAll<HTMLElement>('.passage'));
  const active = () => parts.findIndex((p) => p.dataset.active === 'true') + 1;
  return { root, parts, active };
}

it('点击正文同步伴读，选区、注音和内部操作不切段，菜单支持外点与 Escape', async () => {
  const { parts, active } = await reader();
  const second = within(parts[1]);
  const menu = second.getByLabelText('更多操作');
  expect(menu.querySelector('svg')).toHaveAttribute('width', '18');
  fireEvent.click(menu);
  expect(second.getByText('改小节名')).toBeVisible();
  fireEvent.keyDown(document, { key: 'Escape' });
  expect(menu).toHaveAttribute('aria-expanded', 'false');
  fireEvent.click(menu);
  fireEvent.click(document.body);
  expect(menu).toHaveAttribute('aria-expanded', 'false');
  fireEvent.click(parts[1].querySelector('.ruby-word')!);
  fireEvent.click(second.getByText('看白话与注解'));
  const text = parts[1].querySelector('.zhuangzi-original')!;
  window.getSelection()!.selectAllChildren(text);
  fireEvent.click(text);
  expect(active()).toBe(1);
  window.getSelection()!.removeAllRanges();
  const panel = document.querySelector('.companion-body');
  fireEvent.click(text);
  expect(active()).toBe(2);
  expect(document.querySelector('.toc [aria-current=page]')).toHaveTextContent('逍遥游');
  expect(document.querySelector('.companion-body')).toBe(panel);
  expect(panel).toHaveTextContent('第 2 节 · 《齐谐》志怪');
  await waitFor(() =>
    expect(invoke).toHaveBeenCalledWith('update_reading_position', {
      chapterId: 'ch_01',
      passageId: 'ch_01_p002',
    }),
  );
  expect(invoke.mock.calls.filter(([name]) => name === 'update_reading_position')).toHaveLength(1);
});

it('同篇异步重建段落后仅测量新节点', async () => {
  function Roll({ version }: { version: number }) {
    const { roll, active } = useReadingAnchor('same');
    return (
      <article ref={roll} data-active={active}>
        <div key={version}>
          <section className="passage" id="first" />
          <section className="passage" id={'second-' + version} />
        </div>
      </article>
    );
  }
  const { container, rerender } = render(<Roll version={1} />);
  const root = container.querySelector('article')!;
  const stale = vi.spyOn(root.querySelector('section')!, 'getBoundingClientRect');
  rerender(<Roll version={2} />);
  Object.defineProperties(root, { clientHeight: { value: 500 }, scrollHeight: { value: 1000 } });
  root.querySelectorAll('section').forEach((p, i) =>
    vi.spyOn(p, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 500 * i - 450, 600, 500)),
  );
  root.scrollTop = 450;
  fireEvent.scroll(root);
  await waitFor(() => expect(root.dataset.active).toBe('second-2'));
  expect(stale).not.toHaveBeenCalled();
});

async function shortReader() {
  invoke.mockImplementation(async (name: keyof Commands, args) => {
    const result = previewCommand(name, args);
    if (name !== 'get_chapter_detail') return result;
    const detail = result as Commands['get_chapter_detail']['result'];
    return { ...detail, passages: detail.passages.slice(0, 6) };
  });
  const { root, parts, active } = await reader();
  Object.defineProperties(root, { clientHeight: { value: 500 }, scrollHeight: { value: 920 } });
  vi.spyOn(root, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 100, 600, 500));
  parts.forEach((p, i) =>
    vi.spyOn(p, 'getBoundingClientRect')
      .mockImplementation(() => new DOMRect(0, 200 + 120 * i - root.scrollTop, 600, 120)),
  );
  Object.assign(root, { scrollTo: vi.fn(({ top }: ScrollToOptions) => { root.scrollTop = top!; }) });
  async function scroll(top: number) {
    root.scrollTop = top;
    fireEvent.scroll(root);
    await act(async () => { await new Promise(requestAnimationFrame); });
    return active();
  }
  return { root, parts, active, scroll };
}

it('小节目录支持取消、外点、跳转和重新定位当前节', async () => {
  const { root, active } = await shortReader();
  const trigger = screen.getByRole('combobox', { name: '本篇小节目录' });
  expect(trigger).toHaveTextContent('第 1 / 6 节');
  expect(screen.queryByText('复制本篇白话')).toBeNull();
  fireEvent.click(trigger);
  expect(screen.getAllByRole('option')).toHaveLength(6);
  fireEvent.keyDown(trigger, { key: 'Escape' });
  expect(screen.queryByRole('listbox')).toBeNull();
  fireEvent.click(trigger);
  fireEvent.pointerDown(document.body);
  expect(trigger).toHaveAttribute('aria-expanded', 'false');
  fireEvent.click(trigger);
  fireEvent.click(screen.getByRole('option', { name: /齐谐/ }));
  expect(root.scrollTo).toHaveBeenCalledWith({ top: 110, behavior: 'smooth' });
  expect(active()).toBe(2);
  expect(trigger).toHaveTextContent('第 2 / 6 节');
  expect(await screen.findByText('第 2 节 · 《齐谐》志怪')).toBeVisible();
  fireEvent.click(trigger);
  fireEvent.click(screen.getByRole('option', { selected: true }));
  expect(root.scrollTo).toHaveBeenCalledTimes(2);
});

it('长篇目录用 End 和回车直达第 40 节，焦点留在进度按钮时仍能用 Alt 切段', async () => {
  invoke.mockImplementation(async (name: keyof Commands, args) => {
    const result = previewCommand(name, args);
    if (name !== 'get_chapter_detail' || args.chapterId !== 'ch_01') return result;
    const detail = result as Commands['get_chapter_detail']['result'];
    const passages = Array.from({ length: 40 }, (_, i) => ({
      ...detail.passages[0], id: 'part-' + i, order_index: i + 1,
    }));
    return { ...detail, passages };
  });
  const { active } = await reader();
  const trigger = screen.getByLabelText('本篇小节目录');
  trigger.focus();
  fireEvent.click(trigger);
  fireEvent.keyDown(trigger, { key: 'End' });
  fireEvent.keyDown(trigger, { key: 'Enter' });
  expect(trigger).toHaveTextContent('第 40 / 40 节');
  expect(active()).toBe(40);
  fireEvent.keyDown(trigger, { key: 'ArrowUp', altKey: true });
  expect(active()).toBe(39);
  expect(await screen.findByText('第 39 节 · 北冥有鱼')).toBeVisible();
});

it.each([true, false])('只复制有自写白话的小节，排除内置及学者译文，Clipboard API = %s', async (api) => {
  invoke.mockImplementation(async (name: keyof Commands, args) => {
    const result = previewCommand(name, args);
    if (name !== 'get_chapter_detail') return result;
    const detail = result as Commands['get_chapter_detail']['result'];
    return { ...detail, passages: detail.passages.slice(0, 3).map((p, i) => ({
      ...p, original: '原文' + i, section_title: ['北冥有鱼', '略', '鹏飞'][i],
      interpretation: { content: [' 我写的甲 ', '  ', '我写的乙'][i] },
      builtin_plain: '内置译文',
      builtin_references: [{ kind: 'scholar_translation', content: '受限学者译文' }],
    })) };
  });
  const writeText = vi.fn();
  vi.stubGlobal('navigator', { clipboard: api ? { writeText } : undefined });
  const exec = Object.getOwnPropertyDescriptor(document, 'execCommand');
  Object.defineProperty(document, 'execCommand', { configurable: true, value: (cmd: string) => {
    expect(cmd).toBe('copy');
    writeText(document.querySelector('textarea')?.value);
    return true;
  } });
  try {
    await reader();
    fireEvent.click(screen.getByLabelText('本篇小节目录'));
    expect(screen.getAllByLabelText('已写白话')).toHaveLength(2);
    fireEvent.pointerDown(document.body);
    fireEvent.click(screen.getByText('复制本篇白话'));
    await waitFor(() => expect(useToastStore.getState().items.at(-1)?.message)
      .toBe('已复制本篇 2 段我的白话'));
    expect(writeText.mock.calls).toEqual([[
      '《庄子 · 逍遥游》我的白话\n\n一、北冥有鱼\n原文0\n白话：我写的甲\n\n二、鹏飞\n原文2\n白话：我写的乙',
    ]]);
    expect(document.querySelector('textarea')).toBeNull();
    expect(invoke.mock.calls.some(([cmd]) => cmd === 'get_passage_studio')).toBe(false);
  } finally {
    if (exec) Object.defineProperty(document, 'execCommand', exec);
    else Reflect.deleteProperty(document, 'execCommand');
    useToastStore.setState({ items: [] });
  }
});

it('六个短节在有限的滚动空间内双向逐节激活', async () => {
  const { scroll } = await shortReader();
  const trace: number[] = [];
  for (let top = 0; top <= 420; top += 15) {
    const id = await scroll(top);
    if (id !== trace.at(-1)) trace.push(id);
  }
  expect(trace).toEqual([1, 2, 3, 4, 5, 6]);
  for (let top = 420; top >= 0; top -= 15) {
    const id = await scroll(top);
    if (id !== trace.at(-1)) trace.push(id);
  }
  expect(trace.slice(6)).toEqual([5, 4, 3, 2, 1]);
});

it('跳至短节后继续滚动，交界处小幅折返保持选段', async () => {
  const { root, scroll } = await shortReader();
  fireEvent.click(screen.getByText('下一节'));
  expect(root.scrollTo).toHaveBeenCalledWith({ top: 110, behavior: 'smooth' });
  fireEvent(root, new Event('scrollend'));
  expect(await scroll(170)).toBe(2);
  expect(await scroll(185)).toBe(2);
  expect(await scroll(225)).toBe(3);
  for (const pos of [203, 195, 205, 190]) expect(await scroll(pos)).toBe(3);
  expect(await scroll(178)).toBe(2);
});

it('点击保护不会在向下滚动时倒退，手动模式冻结选择', async () => {
  const { parts, scroll } = await shortReader();
  fireEvent.click(parts[2]);
  for (const pos of [2, 56, 90, 160, 235]) expect(await scroll(pos)).toBe(3);
  expect(await scroll(315)).toBe(4);
  fireEvent.click(screen.getByText('手动切换'));
  expect(await scroll(420)).toBe(4);
  fireEvent.click(screen.getByText('跟随滚动'));
  expect(await scroll(418)).toBe(6);
  expect(await scroll(0)).toBe(1);
});

it('合并的大幅滚轮逐帧跟进，只为稳定后的末节读取手记', async () => {
  const { root, active } = await shortReader();
  const frames: FrameRequestCallback[] = [];
  vi.spyOn(window, 'requestAnimationFrame').mockImplementation((fn) => frames.push(fn));
  vi.spyOn(performance, 'now').mockReturnValue(100);
  fireEvent.wheel(root, { deltaY: 420 });
  root.scrollTop = 420;
  fireEvent.scroll(root);
  for (const expected of [2, 3, 4, 5, 6]) {
    act(() => frames.shift()!(100));
    expect(active()).toBe(expected);
  }
  expect(document.querySelector('.companion-copy h3')).toHaveTextContent('第 1 节');
  await waitFor(() => expect(document.querySelector('.companion-copy h3')).toHaveTextContent('第 6 节'));
  await waitFor(() => expect(invoke.mock.calls.filter(([name]) => name === 'list_notes')
    .map(([, args]) => args.filter.passage_id)).toEqual(['ch_01_p001', 'ch_01_p006']));
});

it('跳转中途忽略旧 scrollend，滚轮可立即接管，静止后无 scrollend 也会解锁', async () => {
  const { root, scroll } = await shortReader();
  fireEvent.click(screen.getByText('下一节'));
  expect(await scroll(20)).toBe(2);
  fireEvent(root, new Event('scrollend'));
  expect(await scroll(30)).toBe(2);
  fireEvent.wheel(root, { deltaY: -20 });
  expect(await scroll(10)).toBe(1);
  fireEvent.click(screen.getByText('下一节'));
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 450)); });
  expect(await scroll(230)).toBe(3);
});

it('跳转锁、快捷键、输入焦点保护及过期手记响应', async () => {
  let resolve!: (notes: Partial<Note>[]) => void;
  const pending = new Promise<Partial<Note>[]>((r) => {
    resolve = r;
  });
  invoke.mockImplementation(async (name: keyof Commands, args) => {
    if (name === 'list_notes')
      return args.filter.passage_id === 'ch_01_p002' ? pending : [{ id: 'one', content: '当前手记' }];
    return previewCommand(name, args);
  });
  const { parts, root, active } = await reader();
  await screen.findByText('当前手记');
  fireEvent.keyDown(window, { key: 'ArrowDown', altKey: true });
  expect(active()).toBe(2);
  fireEvent.scroll(root);
  await act(async () => {
    await new Promise(requestAnimationFrame);
  });
  expect(active()).toBe(2);
  fireEvent.click(screen.getByText('下一节'));
  await act(async () => resolve([{ id: 'old', content: '过期手记' }]));
  expect(active()).toBe(3);
  expect(screen.queryByText('过期手记')).toBeNull();
  fireEvent.click(within(parts[2]).getByLabelText('更多操作'));
  fireEvent.click(screen.getByText('改小节名'));
  fireEvent.keyDown(screen.getByLabelText('小节标题'), { key: 'ArrowUp', altKey: true });
  expect(active()).toBe(3);
  fireEvent.click(screen.getByText('取消'));
  fireEvent.click(screen.getByText('上一节'));
  fireEvent.keyDown(window, { key: 'ArrowUp', altKey: true });
  expect(active()).toBe(1);
  expect(
    invoke.mock.calls.filter(
      ([name, a]) => name === 'list_notes' && a.filter.passage_id === 'ch_01_p001',
    ),
  ).toHaveLength(1);
});

it('窄屏可开启伴读抽屉，Escape 或遮罩收起', async () => {
  vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('1360') }));
  render(<ReaderView chapter="ch_01" />);
  const trigger = await screen.findByText('打开伴读');
  fireEvent.click(trigger);
  fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
  expect(screen.queryByRole('dialog')).toBeNull();
  fireEvent.click(trigger);
  fireEvent.mouseDown(screen.getByRole('dialog').parentElement!);
  expect(screen.queryByRole('dialog')).toBeNull();
});

it('目录直接陈列三十三幅宋画，按篇类筛选', async () => {
  await reader();
  const nav = screen.getByLabelText('庄子目录');
  expect(screen.queryByText(/展卷/)).toBeNull();
  expect(new Set(Array.from(nav.querySelectorAll('img'), (img) => img.src)).size).toBe(33);
  for (const title of ['内篇 · 7篇', '外篇 · 15篇', '杂篇 · 11篇'])
    expect(within(nav).getByText(title)).toBeVisible();
  const filter = within(screen.getByLabelText('篇类'));
  for (const [name, count] of [
    ['内篇', 7],
    ['外篇', 15],
    ['杂篇', 11],
    ['全部', 33],
  ] as const) {
    fireEvent.click(filter.getByText(name));
    expect(nav.querySelectorAll('button')).toHaveLength(count);
  }
});

async function enterReader() {
  vi.stubGlobal('scrollTo', vi.fn());
  previewCommand('update_reading_position', { chapterId: 'ch_01' });
  render(<App />);
  fireEvent.click(screen.getByText('研读经典'));
  return screen.findByLabelText('庄子目录');
}

it('保存书签期间返回研读，旧导航完成后不会把读者带走', async () => {
  let release!: () => void;
  const slow = new Promise<void>((done) => { release = done; });
  invoke.mockImplementation(async (name: keyof Commands, args) => {
    if (name === 'update_reading_position') await slow;
    return previewCommand(name, args);
  });
  await enterReader();
  fireEvent.click(screen.getByText('我的手记'));
  fireEvent.click(screen.getByText('研读经典'));
  await act(async () => release());
  expect(document.querySelector('.page-reader')).toBeInTheDocument();
});

it('首篇连翻时保留翻篇焦点，跳过仍在加载的中间篇', async () => {
  let release!: () => void;
  const slow = new Promise<void>((done) => { release = done; });
  invoke.mockImplementation(async (name: keyof Commands, args) => {
    if (name === 'get_chapter_detail' && args.chapterId === 'ch_02') await slow;
    return previewCommand(name, args);
  });
  await enterReader();
  const next = screen.getByText('下一篇');
  next.focus();
  fireEvent.click(next);
  expect(next).toHaveAttribute('title', '养生主');
  fireEvent.click(next);
  const heading = () => document.querySelector('.reading-roll h1');
  await waitFor(() => expect(heading()).toHaveTextContent('养生主'));
  await act(async () => release());
  expect(heading()).toHaveTextContent('养生主');
  expect(next).toHaveFocus();
});

it('缓存翻篇保留目录、卷轴和伴读，慢请求不会覆盖新篇', async () => {
  let release!: () => void;
  const slow = new Promise<void>((resolve) => {
    release = resolve;
  });
  invoke.mockImplementation(async (name: keyof Commands, args) => {
    if (name === 'get_chapter_detail' && args.chapterId === 'ch_17') await slow;
    return previewCommand(name, args);
  });
  const nav = await enterReader();
  const panel = document.querySelector('.companion');
  const roll = document.querySelector('.reading-roll')!;
  const loads = (name: string) => invoke.mock.calls.filter(([cmd]) => cmd === name).length;
  const count = loads('list_chapters');
  fireEvent.click(screen.getByText('手动切换'));
  nav.scrollTop = 36;
  roll.scrollTop = 900;
  fireEvent.click(screen.getByText('下一篇'));
  expect(roll.querySelector('h1')).toHaveTextContent('齐物论');
  expect(roll.scrollTop).toBe(0);
  expect(nav.scrollTop).toBe(36);
  expect(nav.querySelector('[aria-current=page]')).toHaveTextContent('齐物论');
  fireEvent.click(within(nav).getByText('秋水'));
  expect(roll.querySelector('h1')).toHaveTextContent('齐物论');
  expect(screen.queryByText('正在翻开书页…')).toBeNull();
  fireEvent.click(within(nav).getByText('逍遥游'));
  await act(async () => release());
  expect(roll.querySelector('h1')).toHaveTextContent('逍遥游');
  expect(screen.getByLabelText('庄子目录')).toBe(nav);
  expect(document.querySelector('.companion')).toBe(panel);
  expect(screen.getByText('手动切换')).toHaveAttribute('aria-pressed', 'true');
  expect(loads('list_chapters')).toBe(count);
  expect(
    invoke.mock.calls.filter(([cmd, a]) => cmd === 'get_chapter_detail' && a.chapterId === 'ch_02'),
  ).toHaveLength(1);
});

it('原节写感悟、编辑、搜索及从手记回到同一节', async () => {
  await enterReader();
  const label = '出自 · 《庄子·逍遥游》· 第2节 《齐谐》志怪';
  fireEvent.click(screen.getAllByText('写下感悟')[1]);
  expect(within(screen.getByRole('dialog')).getByText(label)).toBeVisible();
  fireEvent.change(screen.getByLabelText('手记内容'), { target: { value: '水击三千里' } });
  fireEvent.click(screen.getByText('保存手记'));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  fireEvent.click(screen.getByText('我的手记'));
  await screen.findByText(label);
  fireEvent.change(screen.getByLabelText('筛选手记'), { target: { value: '逍遥游' } });
  expect(previewCommand('global_search', { query: '齐谐' })).toMatchObject({
    notes: [{ chapter_id: 'ch_01', passage_order_index: 2 }],
  });
  fireEvent.click(screen.getByText('编辑'));
  expect(within(screen.getByRole('dialog')).getByText(label)).toBeVisible();
  fireEvent.click(screen.getByText('关闭'));
  fireEvent.click(screen.getByText(label));
  await screen.findByText('第 2 节 · 《齐谐》志怪');
  expect(document.querySelector('.passage[data-active=true]')).toHaveAttribute('id', 'ch_01_p002');
  expect(invoke.mock.calls.some(([cmd]) => cmd === 'get_passage_studio')).toBe(false);
});

it('点按原文眉批，能读回选句并单独取消', async () => {
  const { parts } = await reader();
  fireEvent.click(within(parts[0]).getByLabelText('更多操作'));
  fireEvent.click(screen.getByText('喜欢本段'));
  await waitFor(() => expect(parts[0].querySelector('[data-brush]')).toBeTruthy());
  fireEvent.click(parts[0].querySelector('[data-brush]')!);
  const panel = within(screen.getByLabelText('划词操作'));
  expect(panel.getByText(/「北冥有鱼/)).toBeVisible();
  expect(panel.getByText('放入备课篮')).toBeVisible();
  fireEvent.click(panel.getByText('取消标注'));
  await waitFor(() => expect(parts[0].querySelector('[data-brush]')).toBeNull());
});
