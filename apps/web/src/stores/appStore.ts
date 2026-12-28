import { create } from 'zustand';
import type { SelectedEntity } from '../types';

export type ThemeMode = 'dark' | 'light' | 'system';

interface AppState {
  theme: ThemeMode;
  reducedMotion: boolean;
  maskPaths: boolean;
  commandPaletteOpen: boolean;
  selectedEntity: SelectedEntity | null;
  inspectorOpen: boolean;
  wsConnected: boolean;
  lastEventAt: string | null;
  liveTick: number;
  replayMode: boolean;
  replayTimestamp: string | null;
  replaySnapshot: any | null;
  setTheme: (t: ThemeMode) => void;
  setReducedMotion: (v: boolean) => void;
  setMaskPaths: (v: boolean) => void;
  setCommandPaletteOpen: (v: boolean) => void;
  selectEntity: (e: SelectedEntity | null) => void;
  setInspectorOpen: (v: boolean) => void;
  setWsConnected: (v: boolean) => void;
  bumpLiveTick: (ts: string) => void;
  setReplay: (enabled: boolean, snapshot?: any | null) => void;
}

const applyTheme = (mode: ThemeMode) => {
  const resolved =
    mode === 'system'
      ? window.matchMedia('(prefers-color-scheme: light)').matches
        ? 'light'
        : 'dark'
      : mode;
  document.documentElement.setAttribute('data-theme', resolved);
};

const initialTheme = (localStorage.getItem('ns-theme') as ThemeMode) || 'dark';
if (typeof window !== 'undefined') applyTheme(initialTheme);

export const useAppStore = create<AppState>((set) => ({
  theme: initialTheme,
  reducedMotion: localStorage.getItem('ns-reduced-motion') === 'true',
  maskPaths: false,
  commandPaletteOpen: false,
  selectedEntity: null,
  inspectorOpen: false,
  wsConnected: false,
  lastEventAt: null,
  liveTick: 0,
  replayMode: false,
  replayTimestamp: null,
  replaySnapshot: null,
  setTheme: (t) => {
    localStorage.setItem('ns-theme', t);
    applyTheme(t);
    set({ theme: t });
  },
  setReducedMotion: (v) => {
    localStorage.setItem('ns-reduced-motion', String(v));
    set({ reducedMotion: v });
  },
  setMaskPaths: (v) => set({ maskPaths: v }),
  setCommandPaletteOpen: (v) => set({ commandPaletteOpen: v }),
  selectEntity: (e) => set({ selectedEntity: e, inspectorOpen: !!e }),
  setInspectorOpen: (v) => set({ inspectorOpen: v }),
  setWsConnected: (v) => set({ wsConnected: v }),
  bumpLiveTick: (ts) => set((s) => ({ liveTick: s.liveTick + 1, lastEventAt: ts })),
  setReplay: (enabled, snapshot = null) =>
    set({
      replayMode: enabled,
      replaySnapshot: snapshot,
      replayTimestamp: snapshot?.captured_at || null,
    }),
}));

export function redactPath(path: string, mask: boolean): string {
  if (!mask || !path) return path;
  return path.replace(/([A-Za-z]:\\Users\\)[^\\]+/i, '$1[USER]').replace(/(\/home\/)[^/]+/i, '$1[USER]');
}
