import gsap from 'gsap';
import { lazy, Suspense, useEffect, useLayoutEffect, useRef, type ReactNode } from 'react';
import { sound } from '../audio/sound.ts';
import { session } from '../game/session.ts';
import { useApp, usePrefs, useTr } from '../game/store.ts';
import { Diagnostics } from './Diagnostics.tsx';
import { Hud } from './Hud.tsx';
import { Menu } from './Menu.tsx';
import { Custom, Multiplayer, Play, Results, Settings, Training } from './Screens.tsx';

// three.js is the heaviest part: the menu is interactive before it arrives.
const Stage = lazy(() => import('../render/Stage.tsx').then((m) => ({ default: m.Stage })));

const SCREENS = { menu: Menu, play: Play, multiplayer: Multiplayer, training: Training, custom: Custom, settings: Settings, match: Hud, results: Results };

export function App() {
  const screen = useApp((s) => s.screen), lang = usePrefs((s) => s.lang), diagnostics = useApp((s) => s.diagnostics);
  const t = useTr(), slow = useApp((s) => s.slow);
  useEffect(() => { document.documentElement.lang = lang; }, [lang]);
  useEffect(() => {
    const unlock = () => sound.unlock();
    const click = (e: MouseEvent) => { const b = (e.target as HTMLElement).closest('button'); if (b && !b.disabled) (b.dataset.sound === 'back' ? sound.back() : sound.click()); };
    const keys = (e: KeyboardEvent) => {
      unlock();
      const a = useApp.getState();
      if (e.key === 'F2') a.set({ diagnostics: !a.diagnostics });
      if (e.key === 'Escape' && a.screen !== 'match' && a.screen !== 'menu') document.querySelector<HTMLButtonElement>('[data-back]')?.click();
    };
    addEventListener('pointerdown', unlock); addEventListener('click', click); addEventListener('keydown', keys);
    return () => { removeEventListener('pointerdown', unlock); removeEventListener('click', click); removeEventListener('keydown', keys); };
  }, []);
  const Current = SCREENS[screen];
  return (
    <>
      <Suspense fallback={<div className="stage stage-empty" />}><Stage /></Suspense>
      <Wipe k={screen}><Current /></Wipe>
      {diagnostics && <Diagnostics />}
      {(slow === 'slow' || slow === 'software') && screen !== 'match' && <aside className="slow" role="status"><p>{slow === 'software' ? t('This browser is not using your graphics card. Turn on hardware acceleration in its settings and restart it.', 'Este navegador no está usando tu tarjeta gráfica. Activa la aceleración por hardware en su configuración y reinícialo.') : t('The game is running slowly here. Check that the browser has hardware acceleration on and no performance limits or battery saver.', 'El juego va lento aquí. Revisa que el navegador tenga activada la aceleración por hardware y no tenga límites de rendimiento ni ahorro de batería.')}</p><button onClick={() => useApp.getState().set({ slow: 'dismissed' })}>{t('Got it', 'Entendido')}</button></aside>}
    </>
  );
}

/** Screen change: a chalk line is drawn across, and the new screen opens from it. */
function Wipe({ k, children }: { k: string; children: ReactNode }) {
  const root = useRef<HTMLDivElement>(null), line = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (usePrefs.getState().reducedMotion) return;
    const c = gsap.context(() => {
      gsap.timeline()
        .fromTo(line.current, { scaleX: 0, opacity: 1, transformOrigin: 'left' }, { scaleX: 1, duration: 0.24, ease: 'power3.in' })
        .to(line.current, { scaleX: 0, transformOrigin: 'right', duration: 0.3, ease: 'power3.out' })
        .fromTo('[data-screen]', { clipPath: 'inset(50% 0% 50% 0%)' }, { clipPath: 'inset(0% 0% 0% 0%)', duration: 0.34, ease: 'power3.out', clearProps: 'clipPath' }, 0.16);
    }, root);
    return () => c.revert();
  }, [k]);
  return <div ref={root} className="layer">{children}<div ref={line} className="wipe" /></div>;
}
void session;
