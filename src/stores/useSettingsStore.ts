import { create } from 'zustand';
import { callCommand } from '../lib/tauriApi';
import type { Settings } from '../types/contracts';

const DEFAULT_SETTINGS: Settings = {
  last_chapter_id: 'ch_03',
  last_passage_id: null,
  theme: 'moon_white',
  font_size: 'standard',
  font_family: 'serif',
  line_height: 'standard',
  show_ruby: true,
  traditional: false,
  ai_base_url: 'https://api.openai.com/v1',
  ai_model: 'gpt-4o-mini',
  ai_key_configured: false,
};

export function applySettingsToDocument(settings: Pick<Settings, 'theme' | 'font_size' | 'font_family' | 'line_height'>) {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.setAttribute('data-theme', settings.theme || 'moon_white');
  root.setAttribute('data-font-size', settings.font_size || 'standard');
  root.setAttribute('data-font-family', settings.font_family || 'serif');
  root.setAttribute('data-line-height', settings.line_height || 'standard');
}

interface SettingsState {
  settings: Settings;
  loaded: boolean;
  loadSettings: () => Promise<void>;
  updateSettings: (
    patch: Partial<Omit<Settings, 'ai_key_configured'>> & { ai_api_key?: string },
  ) => Promise<Settings>;
}

export const useSettingsStore = create<SettingsState>((set, get) => ({
  settings: DEFAULT_SETTINGS,
  loaded: false,
  loadSettings: async () => {
    try {
      const s = await callCommand('get_app_settings');
      applySettingsToDocument(s);
      set({ settings: s, loaded: true });
    } catch {
      applySettingsToDocument(get().settings);
      set({ loaded: true });
    }
  },
  updateSettings: async (patch) => {
    const updated = await callCommand('update_app_settings', { patch });
    applySettingsToDocument(updated);
    set({ settings: updated, loaded: true });
    return updated;
  },
}));
