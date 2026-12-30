import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ReaderView } from '../features/reader/ReaderView';
import { ChapterGalleryModal } from '../features/reader/ChapterGalleryModal';
import { formatPassageTitle } from '../features/reader/useReadingAnchor';
import { previewCommand } from '../lib/browserPreview';
import type { Chapter, Commands, Note } from '../types/contracts';

const invoke = vi.hoisted(() => vi.fn());
vi.mock('@tauri-apps/api/core', () => ({ invoke }));
const chapters = previewCommand('list_chapters') as Chapter[];
beforeEach(() => {
  invoke.mockReset().mockImplementation(async (name: keyof Commands, args) => previewCommand(name, args));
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
      expect(formatPassageTitle('', '甲'.repeat(15) + char + '天地有大美')).not.toMatch(/[《『“（、，]$/);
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

async function reader() {
  const { container } = render(<ReaderView chapter="ch_01" />);
  await screen.findByText('第 1 节 · 北冥有鱼');
  const root = container.querySelector<HTMLElement>('.reading-roll')!;
  const parts = Array.from(root.querySelectorAll<HTMLElement>('.passage'));
  const active = () => parts.findIndex((p) => p.dataset.active === 'true') + 1;
  return { root, parts, active };
}

it('点击正文同步三处，选区、注音和内部操作不切段，菜单支持外点与 Escape', async () => {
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
  expect(document.querySelector('.toc [aria-current=true]')).toHaveTextContent('《齐谐》志怪');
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

it('手动模式、70px 点击保护、容器锚线、双向滞回和首尾兜底', async () => {
  const { root, parts, active } = await reader();
  Object.defineProperties(root, { clientHeight: { value: 500 }, scrollHeight: { value: 2500 } });
  vi.spyOn(root, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 100, 600, 500));
  parts.forEach((p, i) =>
    vi
      .spyOn(p, 'getBoundingClientRect')
      .mockImplementation(() => new DOMRect(0, 100 + 300 * i - root.scrollTop, 600, 300)),
  );
  async function scroll(top: number, expected: number) {
    root.scrollTop = top;
    fireEvent.scroll(root);
    await act(async () => {
      await new Promise(requestAnimationFrame);
    });
    expect(active()).toBe(expected);
  }
  fireEvent.click(parts[2]);
  await scroll(70, 3);
  await scroll(71, 1);
  await scroll(170, 1);
  await scroll(174, 2);
  await scroll(112, 2);
  await scroll(106, 1);
  fireEvent.click(screen.getByText('手动切换'));
  await scroll(2000, 1);
  fireEvent.click(screen.getByText('跟随滚动'));
  await scroll(1976, 8);
  await scroll(24, 1);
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

it('展卷完整渲染 33 幅画，按篇类筛选，搜索与简明目录共用结果', async () => {
  const onSelect = vi.fn(),
    onClose = vi.fn();
  render(
    <ChapterGalleryModal chapters={chapters} currentId="ch_01" onSelect={onSelect} onClose={onClose} />,
  );
  await screen.findAllByText(/手记 0/);
  const entries = () => document.querySelectorAll('.gallery-entry');
  expect(entries()).toHaveLength(33);
  expect(new Set([...document.images].map((img) => img.src)).size).toBe(33);
  for (const [name, count] of [
    ['内篇', 7],
    ['外篇', 15],
    ['杂篇', 11],
    ['全部', 33],
  ] as const) {
    fireEvent.click(screen.getByText(name + '(' + count + ')'));
    expect(entries()).toHaveLength(count);
  }
  fireEvent.change(screen.getByLabelText('搜索篇名'), { target: { value: '秋水' } });
  expect(entries()).toHaveLength(1);
  fireEvent.click(screen.getByText('简明目录'));
  expect(document.images).toHaveLength(0);
  fireEvent.click(screen.getByText('秋水'));
  expect(onSelect).toHaveBeenCalledWith('ch_17');
  expect(onClose).toHaveBeenCalledOnce();
});
