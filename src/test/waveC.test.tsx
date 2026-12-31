import { Materials } from '../features/lecture/Materials';
import { HomeView } from '../features/home/HomeView';
import { SlideStudioView } from '../features/lecture/SlideStudioView';
import type { LessonDetail, LessonPreview } from '../types/contracts';
import { act, render, screen, fireEvent, waitFor } from '@testing-library/react';
import { it, expect, vi, beforeEach } from 'vitest';
import { QuickNoteModal } from '../components/QuickNoteModal';
import { SettingsModal } from '../features/settings/SettingsModal';
import { registerPendingSave } from '../lib/saveCoordinator';
import { useUpdateStore } from '../stores/useUpdateStore';
import { previewCommand } from '../lib/browserPreview';
const { invoke } = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock('@tauri-apps/api/core', () => ({ invoke }));
beforeEach(() => {
  sessionStorage.clear();
  invoke.mockReset();
  useUpdateStore.setState({ installing: false, error: '' });
});
it('随手记关闭、遮罩、Esc 都先确认，收起后恢复，保存后清除', async () => {
  const close = vi.fn(),
    saved = vi.fn();
  const form = <QuickNoteModal draft={{}} close={close} saved={saved} />;
  const view = render(form);
  fireEvent.change(screen.getByLabelText('手记标题'), { target: { value: '心斋' } });
  fireEvent.change(screen.getByLabelText('手记内容'), { target: { value: '未完的思绪' } });
  fireEvent.click(screen.getByText('关闭'));
  fireEvent.click(screen.getByText('继续写'));
  fireEvent.mouseDown(document.querySelector('.modal-backdrop')!);
  fireEvent.click(screen.getByText('继续写'));
  fireEvent.keyDown(screen.getByLabelText('手记内容'), { key: 'Escape' });
  expect(close).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText('先收起（保留草稿）'));
  expect(close).toHaveBeenCalledOnce();
  view.unmount();
  render(form);
  expect(screen.getByDisplayValue('心斋')).toBeVisible();
  expect(screen.getByDisplayValue('未完的思绪')).toBeVisible();
  invoke.mockResolvedValue({});
  fireEvent.click(screen.getByText('保存手记'));
  await waitFor(() => expect(saved).toHaveBeenCalled());
  expect(sessionStorage.length).toBe(0);
});
it('开启本地协作、即时授权、复制本次令牌、轮换与导出说明', async () => {
  const writeText = vi.fn().mockResolvedValue(undefined);
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: { writeText },
  });
  invoke.mockImplementation(async (cmd, args) =>
    cmd === 'export_agent_skill_file' ? { path: '文档/SKILL.md' } : previewCommand(cmd, args),
  );
  render(<SettingsModal close={() => {}} />);
  fireEvent.click(screen.getByRole('button', { name: '外部 Agent 协作' }));
  const master = await screen.findByRole('switch', {
    name: /本地外部 AI 协作/,
  });
  expect(master).toHaveAttribute('aria-checked', 'false');
  expect(screen.getAllByRole('switch')).toHaveLength(7);
  fireEvent.click(master);
  const permission = await screen.findByRole('switch', {
    name: '我写的白话解读',
  });
  await waitFor(() => expect(master).toHaveAttribute('aria-checked', 'true'));
  expect(permission).not.toBeChecked();
  fireEvent.click(permission);
  await waitFor(() => expect(permission).toBeChecked());
  expect(invoke).toHaveBeenCalledWith(
    'configure_agent_bridge',
    expect.objectContaining({
      enabled: true,
      scopes: expect.objectContaining({
        read_my_interpretations: true,
        read_my_notes: false,
      }),
    }),
  );
  const copy = screen.getByText(/一键复制 Agent/);
  fireEvent.click(copy);
  await waitFor(() => expect(copy).toBeEnabled());
  const prompt = writeText.mock.calls[0][0];
  expect(document.body.textContent).not.toContain('preview-');
  for (const part of [
    'http://127.0.0.1:17432',
    'Bearer preview-',
    '/api/v1/schema',
    '/api/v1/basket',
    '本周正在备课',
  ])
    expect(prompt).toContain(part);
  fireEvent.click(screen.getByText('刷新临时令牌'));
  await waitFor(() => expect(copy).toBeEnabled());
  fireEvent.click(copy);
  await waitFor(() => expect(copy).toBeEnabled());
  expect(writeText.mock.calls[1][0]).not.toEqual(prompt);
  fireEvent.click(screen.getByText(/导出通用/));
  expect(await screen.findByText('文档/SKILL.md')).toBeVisible();
  fireEvent.click(master);
  await waitFor(() => expect(master).toHaveAttribute('aria-checked', 'false'));
  expect(copy).toBeDisabled();
});
it('更新等待所有写入，失败阻止重启，注销后可重试', async () => {
  let finish!: (v: boolean) => void;
  const off = registerPendingSave(
    () =>
      new Promise<boolean>((resolve) => {
        finish = resolve;
      }),
  );
  try {
    const updating = useUpdateStore.getState().installAndRestart();
    expect(invoke).not.toHaveBeenCalled();
    finish(false);
    await updating;
    expect(invoke).not.toHaveBeenCalled();
    expect(useUpdateStore.getState().error).toMatch(/未保存/);
  } finally {
    off();
  }
  await useUpdateStore.getState().installAndRestart();
  expect(invoke).toHaveBeenCalledWith('install_app_update_and_restart', undefined);
});

it('近日手记和备课篮显示简短出处，插入素材仍只使用正文', async () => {
  invoke.mockImplementation(async (cmd, args) => previewCommand(cmd, args));
  previewCommand('upsert_note', {
    input: {
      passage_id: 'ch_01_p002',
      note_type: 'insight',
      content: '观风',
      in_weekly_basket: true,
    },
  });
  const home = render(<HomeView />);
  expect(await screen.findByText(/逍遥游 · 第2节/)).toBeVisible();
  home.unmount();
  const insert = vi.fn();
  render(<Materials close={vi.fn()} insert={insert} />);
  expect(await screen.findByText(/逍遥游 · 第2节/)).toBeVisible();
  fireEvent.click(screen.getByText('放到幻灯片'));
  expect(insert).toHaveBeenCalledWith('观风', false, undefined);
});

it('今日书房收到外部更新后重取封面，不逐课读取详情', async () => {
  let title = '秋水';
  invoke.mockImplementation(async (cmd, args) => {
    if (cmd === 'list_lessons_with_preview') {
      const [demo] = previewCommand(cmd) as LessonPreview[];
      return [{ ...demo, title, source: 'agent' }];
    }
    return previewCommand(cmd, args);
  });
  render(<HomeView />);
  await screen.findByRole('heading', { name: title });
  title = '濠梁之辩';
  act(() => {
    window.dispatchEvent(
      new CustomEvent('lesson:changed', {
        detail: { action: 'updated', lessonId: 'demo', source: 'agent', title },
      }),
    );
  });
  expect(await screen.findByRole('heading', { name: title })).toBeVisible();
  expect(invoke.mock.calls.some(([k]) => k === 'get_lesson_detail')).toBe(false);
});
it('自然断句拆成相邻两页，保留背景、版式和私密状态，快照复制后独立可改', async () => {
  const draft = previewCommand('duplicate_lesson', { lessonId: 'demo' }) as LessonDetail;
  const lessonId = draft.lesson.id;
  invoke.mockImplementation(async (cmd, args) => previewCommand(cmd, args));
  const view = render(<SlideStudioView lessonId={lessonId} />);
  fireEvent.click(await screen.findByText('仅讲师可见'));
  const first = '天'.repeat(60) + '。',
    last = '地'.repeat(65);
  fireEvent.input(screen.getByLabelText('正文'), { target: { textContent: first + last } });
  fireEvent.click(screen.getByText('拆成两页'));
  await waitFor(() => expect(view.container.querySelectorAll('.frame')).toHaveLength(4));
  view.unmount();
  const frozen = previewCommand('archive_lesson_with_reflection', {
    lessonId,
    nextPlan: '接着讲天地',
  }) as LessonDetail;
  expect(frozen.blocks.slice(0, 2).map((b) => b.content)).toEqual([first, last]);
  for (const b of frozen.blocks.slice(0, 2))
    expect(b).toMatchObject({ layout: 'cover', bg_theme: 'distant_hills', show_in_handout: false });
  expect(previewCommand('get_audited_handout', { lessonId })).toMatchObject({ hidden_count: 2 });
  expect(() => previewCommand('update_lesson', { input: { id: lessonId, title: '改名' } })).toThrow();
  const copy = previewCommand('duplicate_lesson', { lessonId }) as LessonDetail;
  expect(copy.lesson.status).toBe('draft');
  expect(copy.blocks[0].id).not.toBe(frozen.blocks[0].id);
});
it('自动保存报错时中止更新，重试先写入再安装', async () => {
  let failed = true;
  invoke.mockImplementation(async (cmd, args) => {
    if (cmd === 'upsert_lesson_block' && failed) throw Error('本次写入失败');
    if (cmd === 'install_app_update_and_restart') return null;
    return previewCommand(cmd, args);
  });
  render(<SlideStudioView lessonId="demo" />);
  fireEvent.change(await screen.findByLabelText('讲师备注'), { target: { value: '最后一个字' } });
  await act(async () => {
    await useUpdateStore.getState().installAndRestart();
  });
  expect(useUpdateStore.getState().error).toMatch(/未保存/);
  expect(invoke.mock.calls.some(([cmd]) => cmd === 'install_app_update_and_restart')).toBe(false);
  failed = false;
  await act(async () => {
    await useUpdateStore.getState().installAndRestart();
  });
  expect(invoke.mock.calls.slice(-2).map(([cmd]) => cmd)).toEqual([
    'upsert_lesson_block',
    'install_app_update_and_restart',
  ]);
  expect(invoke.mock.calls.at(-2)?.[1].input.speaker_notes).toBe('最后一个字');
});
