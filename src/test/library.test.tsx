import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { App } from '../App';
import { ART, bookArt, chapterArt } from '../assets/art/manifest';
import { previewCommand } from '../lib/browserPreview';
import { formatNoteSource } from '../lib/ui';
import { ancientSource } from '../lib/sources';
import type { Commands } from '../types/contracts';

const invoke = vi.hoisted(() => vi.fn());
vi.mock('@tauri-apps/api/core', () => ({ invoke }));
beforeEach(() => {
  vi.stubGlobal('scrollTo', vi.fn());
  invoke
    .mockReset()
    .mockImplementation(async (cmd: keyof Commands, args) => previewCommand(cmd, args));
});
afterEach(() => {
  vi.unstubAllGlobals();
});

it('按书名和封面键选画，保留庄子篇画与兜底', () => {
  expect(bookArt('zhuangzi')).toBe(ART.haoshangHero);
  expect(bookArt(null)).toBe(ART.shanye);
  expect(chapterArt('ch_01', 'zhuangzi')).toBe(ART.xiaoyao);
  for (const [id, art] of Object.entries({
    daodejing: ART.bookDaodejing,
    daxue: ART.bookDaxue,
    zhongyong: ART.bookZhongyong,
    lunyu: ART.bookLunyu,
  })) {
    expect(bookArt('book_' + id)).toBe(art);
    expect(chapterArt(id + '_01')).toBe(art);
    expect(chapterArt('first', id)).toBe(art);
  }
});

it('书架切换时保留卷轴、重置篇类，立即返回也能续读各书小节', async () => {
  render(<App />);
  const shelf = await screen.findByLabelText('书房藏书');
  fireEvent.click(within(shelf).getByText('道德经'));
  const toc = await screen.findByLabelText('道德经目录');
  const roll = document.querySelector('.reading-roll');
  expect(within(toc).getByText('道经 · 1篇')).toBeVisible();
  expect(within(toc).getByText('德经 · 1篇')).toBeVisible();
  fireEvent.click(within(screen.getByLabelText('篇类')).getByText('道经'));
  expect(toc.querySelectorAll('button')).toHaveLength(1);
  fireEvent.click(screen.getByText('下一节'));
  fireEvent.click(screen.getByText('《道德经》'));
  const dialog = screen.getByRole('dialog', { name: '书房书架' });
  expect(dialog.querySelector('[aria-current=true]')).toHaveTextContent('道德经');
  expect(within(dialog).getByText('四书')).toBeVisible();
  fireEvent.click(within(dialog).getByText('大学'));
  await screen.findByLabelText('大学目录');
  expect(screen.queryByLabelText('篇类')).toBeNull();
  expect(document.querySelector('.reading-roll')).toBe(roll);
  expect(document.querySelector('.passage[data-active=true]')).toHaveAttribute(
    'id',
    'daxue_01_p001',
  );
  fireEvent.click(screen.getByText('《大学》'));
  fireEvent.click(within(screen.getByRole('dialog')).getByText('道德经'));
  await screen.findByText('第 2 节 · 无名与有名');
  expect(screen.getByText('全部')).toHaveAttribute('aria-pressed', 'true');
  fireEvent.click(screen.getByText('今日书房'));
  await screen.findByText('继续研读');
  expect(screen.getByText(/上次研读 · 道德经 · 第一章 · 第2节 无名与有名/)).toBeVisible();
  expect(within(screen.getByLabelText('书房藏书')).getByText('道德经').closest('button')).toHaveAttribute('aria-current', 'true');
  expect(document.querySelector('.home header img')).toHaveAttribute('src', ART.bookDaodejing);
  fireEvent.click(within(screen.getByLabelText('书房藏书')).getByText('道德经'));
  await screen.findByText('第 2 节 · 无名与有名');
});

it('古注单列并显示作者出处，无名家译文时不留空页签', async () => {
  render(<App />);
  fireEvent.click(within(await screen.findByLabelText('书房藏书')).getByText('大学'));
  fireEvent.click(await screen.findByText('去读懂这一段 →'));
  fireEvent.click(await screen.findByText('古注参考'));
  await screen.findByText('大学 · 第1节 · 大学之道');
  expect(screen.queryByText('名家对照')).toBeNull();
  expect(screen.getByText('古注来源 · 朱熹 · 《大学章句》')).toBeVisible();
  expect(screen.getByText('大学者，大人之学也。')).toBeVisible();
  fireEvent.click(screen.getByText('章旨与详解'));
  expect(screen.queryByText('大学者，大人之学也。')).toBeNull();
  expect(ancientSource({ author: '', source_title: '《老子注》' })).toBe('《老子注》');
});

it('手记来源区分典籍、去重同名篇并兼容旧数据', () => {
  const part = { chapter_title: '学而', passage_order_index: 1, section_title: '时习' };
  expect(formatNoteSource(part)).toBe('《学而》· 第1节 时习');
  expect(formatNoteSource({ ...part, book_title: '论语' })).toBe('《论语·学而》· 第1节 时习');
  expect(formatNoteSource({ ...part, book_title: '论语' }, true)).toBe('论语·学而 · 第1节');
  expect(formatNoteSource({ ...part, book_title: '大学', chapter_title: '大学' })).toBe(
    '《大学》· 第1节',
  );
});

it('手记和全局搜索按书过滤，命中项可跳转到对应原文', async () => {
  for (const [passage_id, content] of [
    ['lunyu_01_p001', '温习'],
    ['daxue_01_p001', '明德'],
  ])
    previewCommand('upsert_note', { input: { passage_id, content, note_type: 'insight' } });
  render(<App />);
  fireEvent.click(screen.getByText('我的手记'));
  await screen.findByText('明德');
  fireEvent.click(await screen.findByRole('combobox', { name: '按典籍筛选手记' }));
  fireEvent.click(screen.getByRole('option', { name: '论语' }));
  await waitFor(() => expect(screen.queryByText('明德')).toBeNull());
  expect(screen.getByText(/出自 · 《论语·学而》/)).toBeVisible();
  expect(invoke).toHaveBeenCalledWith('list_notes', { filter: { book_id: 'lunyu' } });
  fireEvent.click(screen.getByText('搜索'));
  fireEvent.change(screen.getByLabelText('关键词'), { target: { value: '学' } });
  fireEvent.click(within(await screen.findByLabelText('按典籍搜索')).getByText('论语'));
  const hit = await screen.findByText('《论语·学而》 · 学而时习之');
  expect(invoke).toHaveBeenCalledWith('global_search', { query: '学', bookId: 'lunyu' });
  expect(screen.getByText('原文 · 1')).toBeVisible();
  fireEvent.click(hit);
  await screen.findByLabelText('论语目录');
});

it('藏书架按类陈列，选书只更新案头，翻开后可从换书弹窗回架续读', async () => {
  render(<App />);
  fireEvent.click(screen.getByRole('button', { name: '藏书架' }));
  const dao = within(await screen.findByRole('region', { name: '道家' }));
  const four = within(screen.getByRole('region', { name: '四书' }));
  expect(dao.getAllByRole('button').map((b) => b.getAttribute('aria-label'))).toEqual(['庄子', '道德经']);
  expect(four.getAllByRole('button').map((b) => b.getAttribute('aria-label'))).toEqual(['大学', '中庸', '论语']);
  const desk = within(screen.getByLabelText('案头书签'));
  fireEvent.click(four.getByRole('button', { name: '论语' }));
  expect(desk.getByText('学而与为政选读')).toBeVisible();
  fireEvent.click(dao.getByRole('button', { name: '道德经' }));
  expect(desk.getByText('道经与德经选读')).toBeVisible();
  fireEvent.click(desk.getByRole('button', { name: /翻开此书/ }));
  await screen.findByLabelText('道德经目录');
  fireEvent.click(within(screen.getByLabelText('道德经目录')).getByText('第一章'));
  await waitFor(() => expect(document.querySelector('.passage[data-active=true]')).toHaveAttribute('id', 'daodejing_01_p001'));
  fireEvent.click(screen.getByText('下一节'));
  fireEvent.click(screen.getByText('《道德经》'));
  fireEvent.click(screen.getByText('前往藏书架总览 →'));
  await screen.findByText(/上次读至.*第一章.*第2节/);
  fireEvent.click(screen.getByRole('button', { name: /翻开此书 · 继续研读/ }));
  await screen.findByText('第 2 节 · 无名与有名');
});

it('首页进入总览，双击书册直接研读', async () => {
  render(<App />);
  fireEvent.click(await screen.findByText('走进藏书架 →'));
  fireEvent.doubleClick(await screen.findByRole('button', { name: '论语' }));
  await screen.findByLabelText('论语目录');
});

it.each(['Enter', ' '])('从首页横廊入架，方向键跨层抽书并按 %s 翻开', async (key) => {
  render(<App />);
  const gallery = within(await screen.findByRole('region', { name: '书房藏书' }));
  for (const title of ['庄子', '道德经', '大学', '中庸', '论语']) {
    expect(gallery.getByText(title).closest('button')).toBeEnabled();
  }
  fireEvent.click(gallery.getByRole('button', { name: '走进藏书架 →' }));
  const dao = within(await screen.findByRole('region', { name: '道家' }));
  const first = dao.getByRole('button', { name: '庄子' });
  fireEvent.click(first);
  first.focus();
  for (const [arrow, name] of [
    ['ArrowRight', '道德经'], ['ArrowDown', '中庸'], ['ArrowRight', '论语'],
    ['ArrowUp', '道德经'], ['ArrowLeft', '庄子'], ['ArrowDown', '大学'],
  ]) {
    fireEvent.keyDown(document.activeElement!, { key: arrow });
    const book = screen.getByRole('button', { name });
    expect(book).toHaveFocus();
    expect(book).toHaveAttribute('aria-pressed', 'true');
    expect(book.tabIndex).toBe(0);
  }
  fireEvent.keyDown(document.activeElement!, { key });
  await screen.findByLabelText('大学目录');
});
