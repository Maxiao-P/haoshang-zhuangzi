import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { SettingsModal } from '../features/settings/SettingsModal';
import { useUpdateStore } from '../stores/useUpdateStore';

const { invoke, listen } = vi.hoisted(() => ({ invoke: vi.fn(), listen: vi.fn() }));
vi.mock('@tauri-apps/api/core', () => ({ invoke }));
vi.mock('@tauri-apps/api/event', () => ({ listen }));

describe('内置检查更新与自动重启', () => {
  beforeEach(() => {
    invoke.mockReset();
    listen.mockReset();
    useUpdateStore.setState({
      currentVersion: '0.2.0',
      checking: false,
      installing: false,
      result: null,
      progress: null,
      error: '',
    });
  });

  it('检查到新版本后展示更新说明并支持一键更新并自动重启', async () => {
    invoke.mockImplementation((cmd: string) => {
      if (cmd === 'get_app_version') return Promise.resolve('0.2.0');
      if (cmd === 'check_app_update')
        return Promise.resolve({
          status: 'available',
          current_version: '0.2.0',
          latest_version: '0.3.0',
          date: '2026-12-30',
          notes: '新增语音口述与更多细节打磨',
          message: '发现新版本 v0.3.0',
        });
      if (cmd === 'install_app_update_and_restart') return Promise.resolve(null);
      return Promise.resolve(null);
    });

    render(<SettingsModal close={vi.fn()} />);

    fireEvent.click(screen.getByRole('button', { name: '检查更新' }));

    expect(await screen.findByText('发现新版本 v0.3.0')).toBeVisible();
    expect(screen.getByText('新增语音口述与更多细节打磨')).toBeVisible();

    fireEvent.click(screen.getByRole('button', { name: '立即更新并自动重启' }));
    await waitFor(() => expect(invoke).toHaveBeenCalledWith('install_app_update_and_restart', undefined));
  });
});
