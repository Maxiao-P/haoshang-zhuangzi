import { flushAllPendingSaves } from '../lib/saveCoordinator';
import { create } from 'zustand';
import { callCommand, formatError, isTauriRuntime, listenUpdateProgress } from '../lib/tauriApi';
import type { UpdateCheckResult, UpdateProgress } from '../types/contracts';

interface UpdateState {
  currentVersion: string;
  checking: boolean;
  installing: boolean;
  result: UpdateCheckResult | null;
  progress: UpdateProgress | null;
  error: string;
  loadVersion: () => Promise<void>;
  checkUpdate: (silent?: boolean) => Promise<UpdateCheckResult | null>;
  installAndRestart: () => Promise<void>;
}

export const useUpdateStore = create<UpdateState>((set, get) => ({
  currentVersion: '0.3.4',
  checking: false,
  installing: false,
  result: null,
  progress: null,
  error: '',

  loadVersion: async () => {
    try {
      const v = await callCommand('get_app_version');
      if (v) set({ currentVersion: v });
    } catch {
      // keep fallback version
    }
  },

  checkUpdate: async (silent = false) => {
    if (get().checking || get().installing) return get().result;
    set({ checking: true, error: '' });
    try {
      const res = await callCommand('check_app_update');
      set({
        currentVersion: res.current_version || get().currentVersion,
        result: silent && res.status !== 'available' ? get().result : res,
        checking: false,
      });
      return res;
    } catch (e) {
      if (!silent) {
        set({
          checking: false,
          error: formatError(e),
        });
      } else {
        set({ checking: false });
      }
      return null;
    }
  },

  installAndRestart: async () => {
    if (get().installing) return;
    set({
      installing: true,
      error: '',
      progress: { stage: 'downloading', downloaded: 0, total: null, percent: 0 },
    });
    let unlisten: (() => void) | undefined;
    try {
      if (isTauriRuntime()) {
        unlisten = await listenUpdateProgress((p) => set({ progress: p }));
      }
      await flushAllPendingSaves();
      await callCommand('install_app_update_and_restart');
    } catch (e) {
      set({
        installing: false,
        progress: null,
        error: formatError(e),
      });
    } finally {
      unlisten?.();
    }
  },
}));
