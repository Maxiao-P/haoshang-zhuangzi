import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { App } from '../App';
import { NotesView } from '../features/notes/NotesView';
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

it('无标签时隐藏快筛，无 Clipboard API 时通过临时文本框复制手札', async () => {
  vi.stubGlobal('navigator', {});
  const copy = vi.fn(() => {
    expect(document.querySelector('textarea')?.value).toContain('清晨散步');
    return true;
  });
  Object.defineProperty(document, 'execCommand', { configurable: true, value: copy });
  invoke.mockImplementation(async (cmd) => cmd === 'list_notes' ? [{
    id: 'one', note_type: 'life_case', title: '', content: '清晨散步', tags: [],
    updated_at: '2026-12-01T08:00:00Z',
  }] : []);
  try {
    render(<NotesView />);
    fireEvent.click(await screen.findByText('复制手札'));
    expect(screen.queryByText('常用标签')).toBeNull();
    expect(copy).toHaveReturnedWith(true);
    expect(document.querySelector('textarea')).toBeNull();
  } finally {
    Reflect.deleteProperty(document, 'execCommand');
  }
});

it('常用标签按频次取前八，精确匹配叠加类型，复制只含所见手记与出处', async () => {
  const writeText = vi.fn();
  vi.stubGlobal('navigator', { clipboard: { writeText } });
  const base = {
    note_type: 'insight', title: '晨间随感', updated_at: '2026-12-01T08:00:00Z',
    book_title: '庄子', chapter_title: '养生主', passage_order_index: 3,
    scholar_translation: '受限译文',
  };
  const rows = [
    { ...base, id: 'a', tags: ['晨读', '养生'], content: '留一点余地' },
    { ...base, id: 'b', tags: ['晨读'], note_type: 'question', content: '何为有间' },
    { ...base, id: 'c', tags: ['晨读会', ...'甲乙丙丁戊己庚辛'], content: '其他手记' },
  ];
  invoke.mockImplementation(async (cmd) => cmd === 'list_notes' ? rows : []);
  render(<NotesView />);
  const chips = within(await screen.findByLabelText('常用标签')).getAllByRole('button');
  expect(chips).toHaveLength(8);
  expect(chips[0]).toHaveTextContent('#晨读');
  fireEvent.click(screen.getAllByText('#晨读')[1]);
  expect(chips[0]).toHaveAttribute('aria-pressed', 'true');
  expect(screen.queryByText('其他手记')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: /读书感悟/ }));
  fireEvent.click(screen.getByText('复制手札'));
  await waitFor(() => expect(writeText).toHaveBeenCalledOnce());
  const text = writeText.mock.calls[0][0];
  expect(text).toMatch(/2026年12月1日[\s\S]*【读书感悟】晨间随感\n留一点余地\n.*《庄子·养生主》· 第3节/);
  expect(text).not.toMatch(/何为有间|其他手记|受限译文/);
  fireEvent.click(screen.getByText('当前标签：#晨读'));
  expect(screen.getByText('其他手记')).toBeVisible();
  fireEvent.click(chips[0]);
  fireEvent.click(chips[0]);
  expect(screen.queryByText('当前标签：#晨读')).toBeNull();
});

it.each([
  ['＋ 新建本周课件', '新建课件'],
  ['导入以前的 PPT', '导入旧 PPT / PDF'],
])('首页无草稿时可从待写讲稿进入%s', async (action, title) => {
  invoke.mockImplementation(async (cmd: keyof Commands, args) =>
    cmd === 'list_lessons_with_preview' ? [] : previewCommand(cmd, args),
  );
  render(<App />);
  expect(await screen.findByText('本周尚无待讲课件')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: action }));
  expect(await screen.findByRole('dialog', { name: title })).toBeVisible();
});

it.each([
  ['zhuangzi', '庄子', 7],
  ['daxue', '大学', 4],
  ['zhongyong', '中庸', 4],
  ['daodejing', '道德经', 7],
  ['lunyu', '论语', 7],
  ['mengzi', '孟子', 7],
  ['shijing', '诗经', 7],
  ['shangshu', '尚书', 5],
  ['liji', '礼记', 7],
  ['zhouyi', '周易', 7],
  ['chunqiu', '春秋', 6],
] as const)('案头常读按%s的篇序排列并最多展示七篇', async (book_id, book_title, count) => {
  const home = previewCommand('get_home_summary') as Commands['get_home_summary']['result'];
  const chapters = Array.from({ length: count < 7 ? count : 9 }, (_, i) => ({
    ...home.last_chapter, book_id, book_title, id: book_id + i, title: '篇目' + i,
    division: i < 7 ? '内篇' : '外篇', order_index: i + 1, interpretation_count: i,
  }));
  invoke.mockImplementation(async (cmd: keyof Commands, args) => {
    if (cmd === 'get_home_summary') return { ...home, last_chapter: chapters[0] };
    if (cmd === 'list_chapters') return [...chapters].reverse();
    return previewCommand(cmd, args);
  });
  render(<App />);
  const heading = await screen.findByText('案头常读 · ' + (book_id === 'zhuangzi' ? '庄子内篇七卷' : book_title + '精选'));
  const cards = within(heading.parentElement!).getAllByRole('button');
  expect(cards).toHaveLength(count);
  cards.forEach((card, i) => {
    expect(card).toHaveTextContent('篇目' + i);
    expect(card).toHaveTextContent('已写 ' + i + ' 段白话');
  });
});

it('浏览器预览和桌面书库篇数、节数一致，各书首节均可读', () => {
  const books = previewCommand('list_books') as Commands['list_books']['result'];
  const chapters = previewCommand('list_chapters') as Commands['list_chapters']['result'];
  expect(books).toHaveLength(11);
  expect(chapters).toHaveLength(120);
  expect(books.reduce((sum, b) => sum + b.passage_count, 0)).toBe(1135);
  for (const book of books) {
    const chapterId = chapters.find((c) => c.book_id === book.id)!.id;
    const detail = previewCommand('get_chapter_detail', { chapterId }) as Commands['get_chapter_detail']['result'];
    expect(detail.passages[0].original.trim()).toBeTruthy();
  }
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
    mengzi: ART.bookMengzi,
    shijing: ART.bookShijing,
    shangshu: ART.bookShangshu,
    liji: ART.bookLiji,
    zhouyi: ART.bookZhouyi,
    chunqiu: ART.bookChunqiu,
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
  expect(within(toc).getByText('道经 · 4篇')).toBeVisible();
  expect(within(toc).getByText('德经 · 5篇')).toBeVisible();
  fireEvent.click(within(screen.getByLabelText('篇类')).getByText('道经'));
  expect(toc.querySelectorAll('button')).toHaveLength(4);
  fireEvent.click(screen.getByText('下一节'));
  fireEvent.click(screen.getByText('《道德经》'));
  const dialog = screen.getByRole('dialog', { name: '书房书架' });
  expect(dialog.querySelector('[aria-current=true]')).toHaveTextContent('道德经');
  expect(within(dialog).getByText('四书')).toBeVisible();
  fireEvent.click(within(dialog).getByText('大学'));
  await screen.findByLabelText('大学目录');
  expect(within(screen.getByLabelText('篇类')).getByText('经文')).toBeVisible();
  expect(document.querySelector('.reading-roll')).toBe(roll);
  expect(document.querySelector('.passage[data-active=true]')).toHaveAttribute(
    'id',
    'daxue_p_01_01',
  );
  fireEvent.click(screen.getByText('《大学》'));
  fireEvent.click(within(screen.getByRole('dialog')).getByText('道德经'));
  await screen.findByText('第 2 节 · 第二章 · 美恶相生');
  expect(screen.getByText('全部')).toHaveAttribute('aria-pressed', 'true');
  fireEvent.click(screen.getByText('今日书房'));
  await screen.findByText('继续研读');
  expect(screen.getByText(/上次研读 · 道德经 · 道经 · 一至十章 · 第2节 第二章 · 美恶相生/)).toBeVisible();
  expect(within(screen.getByLabelText('书房藏书')).getByText('道德经').closest('button')).toHaveAttribute('aria-current', 'true');
  expect(document.querySelector('.home header img')).toHaveAttribute('src', ART.bookDaodejing);
  fireEvent.click(within(screen.getByLabelText('书房藏书')).getByText('道德经'));
  await screen.findByText('第 2 节 · 第二章 · 美恶相生');
});

it('古注单列并显示作者出处，无名家译文时不留空页签', async () => {
  render(<App />);
  fireEvent.click(within(await screen.findByLabelText('书房藏书')).getByText('大学'));
  fireEvent.click(await screen.findByText('去读懂这一段 →'));
  fireEvent.click(await screen.findByText('古注参考'));
  await screen.findByText('大学 · 经一章 · 大学之道 · 第1节 · 经一章（上）· 三纲领');
  expect(screen.queryByText('名家对照')).toBeNull();
  expect(screen.getByText('古注来源 · 朱熹 · 《大学章句》')).toBeVisible();
  expect(screen.getByText(/大学者，大人之学也。/)).toBeVisible();
  fireEvent.click(screen.getByText('章旨与详解'));
  expect(screen.queryByText(/大学者，大人之学也。/)).toBeNull();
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
    ['lunyu_p_01_01', '温习'],
    ['daxue_p_01_01', '明德'],
  ])
    previewCommand('upsert_note', { input: { passage_id, content, note_type: 'insight' } });
  render(<App />);
  fireEvent.click(screen.getByText('我的手记'));
  await screen.findByText('明德');
  fireEvent.click(await screen.findByRole('combobox', { name: '按典籍筛选手记' }));
  fireEvent.click(screen.getByRole('option', { name: '论语' }));
  await waitFor(() => expect(screen.queryByText('明德')).toBeNull());
  expect(screen.getByText(/出自 · 《论语·学而第一》/)).toBeVisible();
  expect(invoke).toHaveBeenCalledWith('list_notes', { filter: { book_id: 'lunyu' } });
  fireEvent.click(screen.getByText('搜索'));
  expect(screen.getByText('从一句原文开始')).toBeVisible();
  fireEvent.change(screen.getByLabelText('关键词'), { target: { value: '有朋自远方来' } });
  fireEvent.click(within(await screen.findByLabelText('按典籍搜索')).getByText('论语'));
  const hit = await screen.findByText('《论语·学而第一》 · 第一章 · 学而时习之');
  expect(invoke).toHaveBeenCalledWith('global_search', { query: '有朋自远方来', bookId: 'lunyu' });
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
  expect(four.getAllByRole('button').map((b) => b.getAttribute('aria-label'))).toEqual(['大学', '中庸', '论语', '孟子']);
  const five = within(screen.getByRole('region', { name: '五经' }));
  expect(five.getAllByRole('button').map((b) => b.getAttribute('aria-label'))).toEqual(['诗经', '尚书', '礼记', '周易', '春秋']);
  const desk = within(screen.getByLabelText('案头书签'));
  fireEvent.click(four.getByRole('button', { name: '论语' }));
  expect(desk.getByText('四书 · 二十篇全本')).toBeVisible();
  fireEvent.click(dao.getByRole('button', { name: '道德经' }));
  expect(desk.getByText('王弼本 · 八十一章')).toBeVisible();
  fireEvent.click(desk.getByRole('button', { name: /翻开此书/ }));
  await screen.findByLabelText('道德经目录');
  fireEvent.click(within(screen.getByLabelText('道德经目录')).getByText('道经 · 一至十章'));
  await waitFor(() => expect(document.querySelector('.passage[data-active=true]')).toHaveAttribute('id', 'daodejing_p_01_01'));
  fireEvent.click(screen.getByText('下一节'));
  fireEvent.click(screen.getByText('《道德经》'));
  fireEvent.click(screen.getByText('前往藏书架总览 →'));
  await screen.findByText(/上次读至.*道经 · 一至十章.*第2节/);
  fireEvent.click(screen.getByRole('button', { name: /翻开此书 · 继续研读/ }));
  await screen.findByText('第 2 节 · 第二章 · 美恶相生');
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
  for (const title of ['庄子', '道德经', '大学', '中庸', '论语', '孟子', '诗经', '尚书', '礼记', '周易', '春秋']) {
    expect(gallery.getByText(title).closest('button')).toBeEnabled();
  }
  fireEvent.click(gallery.getByRole('button', { name: '走进藏书架 →' }));
  const dao = within(await screen.findByRole('region', { name: '道家' }));
  const first = dao.getByRole('button', { name: '庄子' });
  fireEvent.click(first);
  first.focus();
  for (const [arrow, name] of [
    ['ArrowRight', '道德经'], ['ArrowDown', '中庸'], ['ArrowRight', '论语'],
    ['ArrowRight', '孟子'], ['ArrowDown', '周易'], ['ArrowRight', '春秋'], ['ArrowUp', '孟子'],
    ['ArrowDown', '春秋'], ['ArrowUp', '孟子'], ['ArrowUp', '道德经'], ['ArrowLeft', '庄子'], ['ArrowDown', '大学'],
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

it('备课篮按类别复制手记与出处，排除篮外手记和参考资料', async () => {
  const writeText = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal('navigator', { clipboard: { writeText } });
  for (const [note_type, content] of [
    ['question', '何以为乐？'],
    ['life_case', '老友相聚'],
    ['insight', '日用之间'],
    ['quote', '有朋自远方来，不亦乐乎？'],
  ]) {
    previewCommand('upsert_note', {
      input: { note_type, content, in_weekly_basket: true, passage_id: 'lunyu_p_01_01' },
    });
  }
  previewCommand('upsert_note', { input: { note_type: 'insight', content: '私人手记' } });
  render(<App />);
  fireEvent.click(screen.getByText('我的手记'));
  await screen.findByText('私人手记');
  expect(screen.queryByText('复制分享提纲')).toBeNull();
  fireEvent.click(screen.getByText('本周备课篮'));
  fireEvent.click(screen.getByText('复制分享提纲'));
  const source = '   ——《论语·学而第一》· 第1节 第一章 · 学而时习之';
  expect(writeText).toHaveBeenCalledWith([
    '本周共读 · 分享提纲',
    '【金句原文】\n1. 有朋自远方来，不亦乐乎？\n' + source,
    '【读书感悟】\n1. 日用之间\n' + source,
    '【生活案例】\n1. 老友相聚\n' + source,
    '【讨论提问】\n1. 何以为乐？\n' + source,
  ].join('\n\n'));
  expect(await screen.findByText(/已复制 4 条备课提纲/)).toBeVisible();
  expect(invoke.mock.calls.some(([cmd]) => cmd === 'get_passage_studio')).toBe(false);
  fireEvent.click(screen.getByText('去备课 →'));
  await waitFor(() => expect(document.querySelector('.page-lesson')).toBeInTheDocument());
});

it('没有剪贴板 API 时用临时文本框复制，失败后清理并提示', async () => {
  vi.stubGlobal('navigator', {});
  const copy = vi.fn(() => false);
  Object.defineProperty(document, 'execCommand', { configurable: true, value: copy });
  try {
    previewCommand('upsert_note', {
      input: { note_type: 'fable', content: '鲲鹏', in_weekly_basket: true },
    });
    render(<App />);
    fireEvent.click(screen.getByText('我的手记'));
    fireEvent.click(await screen.findByText('本周备课篮'));
    fireEvent.click(await screen.findByText('复制分享提纲'));
    await screen.findByText(/复制未成功/);
    expect(copy).toHaveBeenCalledWith('copy');
    expect(document.querySelector('textarea')).toBeNull();
  } finally {
    Reflect.deleteProperty(document, 'execCommand');
  }
});

it('Ctrl+K 字面高亮四组结果，方向键跨组，输入法确认不跳转，回车直达', async () => {
  const keyword = '时习[.]';
  invoke.mockImplementation(async (cmd: keyof Commands, args) => cmd === 'global_search' ? {
    passages: [{ id: 'lunyu_p_01_01', chapter_id: 'lunyu_ch_01', original: keyword, chapter_title: '学而' }],
    interpretations: [{ passage_id: 'lunyu_p_01_01', content: '我的白话' + keyword }],
    notes: [{ id: 'memo', title: '', tags: [], content: '随笔' + keyword }],
    lessons: [{ id: 'lesson', title: keyword, lesson_date: '2026-12-31' }],
  } : previewCommand(cmd, args));
  render(<App />);
  await screen.findByLabelText('书房藏书');
  fireEvent.keyDown(window, { ctrlKey: true, key: 'k' });
  const input = screen.getByLabelText('关键词');
  fireEvent.change(input, { target: { value: keyword } });
  const rows = await screen.findAllByRole('option');
  expect(rows).toHaveLength(4);
  for (const row of rows) expect(row.querySelector('mark')?.textContent).toBe(keyword);
  fireEvent.keyDown(input, { key: 'ArrowUp' });
  expect(rows[3]).toHaveAttribute('aria-selected', 'true');
  fireEvent.mouseMove(rows[0]);
  fireEvent.keyDown(input, { key: 'ArrowDown' });
  expect(rows[1]).toHaveAttribute('aria-selected', 'true');
  expect(input).toHaveFocus();
  fireEvent.keyDown(input, { key: 'Enter', isComposing: true });
  expect(input).toHaveFocus();
  fireEvent.keyDown(input, { key: 'Enter' });
  expect(screen.queryByRole('dialog')).toBeNull();
  await waitFor(() => expect(invoke).toHaveBeenCalledWith('get_passage_studio', { passageId: 'lunyu_p_01_01' }));
});

it('中文组词期间不查库，搜索失败可保留原词重试', async () => {
  let count = 0;
  invoke.mockImplementation(async (cmd: keyof Commands, args) => {
    if (cmd === 'global_search' && ++count === 1) throw new Error('暂时不可用');
    return previewCommand(cmd, args);
  });
  render(<App />);
  await screen.findByLabelText('书房藏书');
  fireEvent.keyDown(window, { ctrlKey: true, key: 'k' });
  const input = screen.getByLabelText('关键词');
  fireEvent.compositionStart(input);
  fireEvent.change(input, { target: { value: 'xiao' } });
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 180)); });
  expect(count).toBe(0);
  fireEvent.change(input, { target: { value: '逍遥' } });
  fireEvent.compositionEnd(input);
  fireEvent.click(await screen.findByText('重新搜索'));
  expect(input).toHaveValue('逍遥');
  expect(input).toHaveFocus();
  await screen.findAllByRole('option');
  expect(count).toBe(2);
});

it('本周只挑几则，预览和剪贴板逐字一致，不动篮内外手记', async () => {
  const writeText = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal('navigator', { clipboard: { writeText } });
  const rows = ['濠梁之乐', '私人案例', '篮外'].map((content, i) => ({
    id: String(i), content, title: '', note_type: 'insight', in_weekly_basket: i !== 2,
    updated_at: '2026-12-01T08:00:00Z', tags: [], scholar_translation: '仅限本机',
  }));
  invoke.mockImplementation(async cmd => cmd === 'list_notes' ? rows : []);
  render(<NotesView id="basket" />);
  fireEvent.click(await screen.findByText('挑几则分享'));
  const dialog = within(screen.getByRole('dialog'));
  expect(dialog.getByText('复制所选提纲')).toBeDisabled();
  expect(dialog.getAllByRole('checkbox')).toHaveLength(2);
  fireEvent.click(dialog.getByText('濠梁之乐'));
  fireEvent.click(dialog.getByText('预览提纲'));
  const expected = '本周共读 · 分享提纲\n\n【读书感悟】\n1. 濠梁之乐';
  expect(dialog.getByText(/本周共读/).textContent).toBe(expected);
  fireEvent.click(dialog.getByText('返回挑选'));
  expect(dialog.getByRole('checkbox', { name: /濠梁/ })).toBeChecked();
  fireEvent.click(dialog.getByText('复制所选提纲'));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(writeText).toHaveBeenCalledWith(expected);
  expect(invoke.mock.calls.every(([cmd]) => cmd.startsWith('list_'))).toBe(true);
  fireEvent.click(screen.getByText('挑几则分享'));
  expect(screen.getByText('复制所选提纲')).toBeDisabled();
});

it('长篮预览从头读，来回切换仍留在原来的挑选位置', async () => {
  invoke.mockImplementation(async cmd => cmd === 'list_notes' ? ['秋水', '逍遥游'].map(id => ({
    id, content: id.repeat(300), title: '', tags: [], note_type: 'quote', in_weekly_basket: true,
    updated_at: '2026-12-01T08:00:00Z',
  })) : []);
  render(<NotesView id="basket" />);
  fireEvent.click(await screen.findByText('挑几则分享'));
  fireEvent.click(screen.getAllByRole('checkbox')[1]);
  const list = () => screen.getByRole('dialog').querySelector('.share-leaves')!;
  list().scrollTop = 840;
  for (let i = 0; i < 2; i++) {
    fireEvent.click(screen.getByText('预览提纲'));
    expect(screen.getByRole('region', { name: '所选分享提纲' }).scrollTop).toBe(0);
    list().scrollTop = 120;
    fireEvent.click(screen.getByText('返回挑选'));
    expect(list().scrollTop).toBe(840);
    expect(screen.getAllByRole('checkbox')[1]).toBeChecked();
  }
});

it('挑选分享时按 Escape 退出，不复制、不更改手记', async () => {
  const writeText = vi.fn();
  vi.stubGlobal('navigator', { clipboard: { writeText } });
  invoke.mockImplementation(async cmd => cmd === 'list_notes' ? ['秋水', '逍遥游'].map(id => ({
    id, content: id, title: '', tags: [], note_type: 'quote', in_weekly_basket: true,
    updated_at: '2026-12-01T08:00:00Z',
  })) : []);
  render(<NotesView id="basket" />);
  fireEvent.click(await screen.findByText('挑几则分享'));
  fireEvent.click(screen.getAllByRole('checkbox')[0]);
  fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
  expect(writeText).not.toHaveBeenCalled();
  expect(screen.getByText('秋水')).toBeVisible();
  expect(screen.getByText('逍遥游')).toBeVisible();
});
