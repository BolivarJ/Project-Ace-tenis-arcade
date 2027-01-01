import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { SurfaceId } from '../engine/constants.ts';
import type { FormatId } from '../engine/score.ts';

export type Screen = 'menu' | 'play' | 'multiplayer' | 'training' | 'custom' | 'settings' | 'match' | 'results';
export type Lang = 'en' | 'es';
export type Quality = 'auto' | 'low' | 'medium' | 'high';
export type Volumes = Record<'master' | 'sfx' | 'crowd' | 'music' | 'ui' | 'umpire', number>;
export type Level = 'easy' | 'medium' | 'hard';
export type Device = 'phone' | 'keyboard';

interface Prefs {
  lang: Lang; quality: Quality; volumes: Volumes; muted: Partial<Record<keyof Volumes, boolean>>;
  split: 'columns' | 'rows'; timingRing: boolean; reducedMotion: boolean;
  chars: [string, string]; outfits: [number, number]; court: SurfaceId; format: FormatId; level: Level; device: Device;
  set: (p: Partial<Omit<Prefs, 'set'>>) => void;
}
export const usePrefs = create<Prefs>()(
  persist(
    (set) => ({
      lang: navigator.language.startsWith('es') ? 'es' : 'en', quality: 'auto',
      volumes: { master: 0.8, sfx: 0.9, crowd: 0.55, music: 0.4, ui: 0.6, umpire: 0.7 }, muted: {},
      split: 'columns', timingRing: true, reducedMotion: matchMedia('(prefers-reduced-motion: reduce)').matches,
      chars: ['mara', 'kofi'], outfits: [0, 1], court: 'hard', format: 'short', level: 'medium', device: 'phone',
      set: (p) => set(p),
    }),
    { name: 'ace:prefs', version: 1 },
  ),
);
export const tr = (en: string, es: string) => (usePrefs.getState().lang === 'es' ? es : en);
/** Re-renders on language change. */
export const useTr = () => { usePrefs((s) => s.lang); return tr; };

export interface Callout { id: number; text: string; sub?: string; tone: 'big' | 'note'; player?: number }
export interface Hud {
  names: [string, string]; points: [string, string]; games: [number, number]; sets: [number, number]; history: [number, number][];
  server: 0 | 1; tiebreak: boolean; note: string; rally: number;
  /** who must serve, for on-screen guidance */ serving: number | null; secondServe: boolean;
  training: { hits: number; streak: number; best: number; points: number; perfect: number } | null;
}
export const EMPTY_HUD: Hud = {
  names: ['', ''], points: ['0', '0'], games: [0, 0], sets: [0, 0], history: [], server: 0, tiebreak: false, note: '', rally: 0, serving: null, secondServe: false, training: null,
};
export interface Result { winner: 0 | 1; names: [string, string]; history: [number, number][]; stats: PlayerStats[]; youWon: boolean | null }
export interface PlayerStats { hits: number; perfect: number; topSpeed: number; aces: number; winners: number; points: number; longest: number }

interface App {
  screen: Screen; paused: null | 'user' | 'phone'; countdown: number; hud: Hud; callouts: Callout[]; result: Result | null; diagnostics: boolean; slow: '' | 'slow' | 'software' | 'dismissed';
  /** Bumped per match so the scene rebuilds for its court and characters. */ matchId: number;
  go: (s: Screen) => void;
  set: (p: Partial<Omit<App, 'go' | 'set'>>) => void;
}
export const useApp = create<App>()((set) => ({
  screen: 'menu', paused: null, countdown: 0, hud: EMPTY_HUD, callouts: [], result: null, matchId: 0,
  slow: '', diagnostics: new URLSearchParams(location.search).has('debug'),
  go: (screen) => set({ screen }),
  set: (p) => set(p),
}));
