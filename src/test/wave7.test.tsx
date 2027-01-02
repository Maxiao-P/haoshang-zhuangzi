import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { ReadingSettingsDrawer } from '../components/ReadingSettingsDrawer';
import { SettingsModal } from '../features/settings/SettingsModal';
import { previewCommand } from '../lib/browserPreview';
import { HandoutPreviewModal } from '../features/lecture/HandoutPreviewModal';
import { useSettingsStore } from '../stores/useSettingsStore';
import type { LessonDetail } from '../types/contracts';

const { invoke } = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock('@tauri-apps/api/core', () => ({ invoke }));
vi.mock('html-to-image', () => ({ toPng: async () => 'data:image/png;base64,YQ==' }));

it('纸样、字形、字号、行距同步到正文，拨片更新试读文字', async () => {
  invoke.mockImplementation(async (_, { patch }) => ({
    ...useSettingsStore.getState().settings,
    ...patch,
  }));
  render(<ReadingSettingsDrawer close={vi.fn()} />);
  for (const [name, key, value] of [
    ['墨夜', 'theme', 'night_ink'],
    ['黑体', 'fontFamily', 'sans'],
    ['特大', 'fontSize', 'xlarge'],
    ['宽松', 'lineHeight', 'relaxed'],
  ]) {
    const b = screen.getByRole('button', { name });
    fireEvent.click(b);
    await waitFor(() => expect(b).toHaveAttribute('aria-pressed', 'true'));
    expect(document.documentElement.dataset[key]).toBe(value);
  }
  fireEvent.click(screen.getByRole('switch', { name: '生僻字轻注音' }));
  await waitFor(() => expect(screen.queryByText('kūn')).toBeNull());
  fireEvent.click(screen.getByRole('switch', { name: '显示繁体字' }));
  expect(await screen.findByText('鯤')).toBeVisible();
});

it('关于与更新展示经典寄语、预览版本和常用快捷键', async () => {
  expect(previewCommand('get_app_version')).toBe('0.6.0');
  invoke.mockResolvedValue('0.6.0');
  render(<SettingsModal close={vi.fn()} />);
  expect(await screen.findByText(/陪妈妈从容读经典、欢喜做分享/)).toBeVisible();
  const card = screen.getByRole('region', { name: '常用快捷键' });
  for (const pair of ['Ctrl+K搜索书房', 'Alt+↑/↓切换小节', 'Ctrl+S立即保存', '←/→书架挑书', '?演播快捷键'])
    expect(card).toHaveTextContent(pair);
  fireEvent.click(screen.getByText('常规与备份'));
  expect(card).not.toBeInTheDocument();
});

it('设置首屏保留更新与藏书票，切换分区保留未提交的模型名', async () => {
  invoke.mockResolvedValue('0.6.0');
  render(<SettingsModal close={vi.fn()} />);
  expect(await screen.findByText('v0.6.0')).toBeVisible();
  expect(screen.getByText('马小屁')).toBeVisible();
  const ai = screen.getByRole('button', { name: 'AI 助教' });
  fireEvent.click(ai);
  fireEvent.change(screen.getByLabelText('模型名'), { target: { value: 'local' } });
  fireEvent.click(screen.getByText('常规与备份'));
  expect(screen.getByText(/一键备份/)).toBeVisible();
  fireEvent.click(ai);
  expect(screen.getByLabelText('模型名')).toHaveValue('local');
});

it('桌面长图绑定审核课件，打开文件夹使用后端返回路径', async () => {
  vi.stubGlobal('__TAURI_INTERNALS__', {});
  try {
    const path = 'D:/文档/濠上课件/讲义.png';
    invoke
      .mockResolvedValueOnce({
        title: '秋水',
        share_date: '2026-12-31',
        goal: '',
        blocks: [],
        hidden_count: 0,
        blocked_matches: [],
      })
      .mockResolvedValueOnce(path);
    const detail = { lesson: { id: 'lesson7' }, blocks: [] } as unknown as LessonDetail;
    render(<HandoutPreviewModal {...detail} close={vi.fn()} />);
    fireEvent.click(await screen.findByText(/PNG/));
    const folder = await screen.findByText('打开所在文件夹');
    expect(invoke).toHaveBeenCalledWith(
      'save_exported_file',
      expect.objectContaining({
        lessonId: 'lesson7',
        filename: '濠上-2026-12-31.png',
        bytesBase64: 'YQ==',
      }),
    );
    fireEvent.click(folder);
    await waitFor(() => expect(folder).toBeEnabled());
    expect(invoke).toHaveBeenCalledWith('open_folder_in_explorer', { path });
  } finally {
    vi.unstubAllGlobals();
  }
});
