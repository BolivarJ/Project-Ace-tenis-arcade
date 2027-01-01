import { session } from './session.ts';
import { useApp } from './store.ts';

/** Tabs left open keep running old code. Reload them when a newer build is live, but only from the menu and with no room open. */
export function watchForUpdates() {
  if (!__BUILD__) return;
  const check = async () => {
    const idle = () => useApp.getState().screen === 'menu' && !session.link && document.visibilityState === 'visible';
    if (!idle()) return;
    try {
      const { build } = (await (await fetch(`./version.json?${Date.now()}`, { cache: 'no-store' })).json()) as { build: string };
      // Once per build, in case a cache still serves the old page.
      if (build === __BUILD__ || sessionStorage.getItem('ace:build') === build || !idle()) return;
      sessionStorage.setItem('ace:build', build);
      location.reload();
    } catch { /* offline: try again later */ }
  };
  document.addEventListener('visibilitychange', () => void check());
  setInterval(() => void check(), 120_000);
  useApp.subscribe((s, old) => { if (s.screen === 'menu' && old.screen !== 'menu') void check(); });
}
