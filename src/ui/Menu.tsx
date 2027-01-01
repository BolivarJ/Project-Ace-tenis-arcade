import gsap from 'gsap';
import { useLayoutEffect, useRef } from 'react';
import { sound } from '../audio/sound.ts';
import { useApp, usePrefs, useTr, type Screen } from '../game/store.ts';

/** The menu is half a tennis court: every option is one of its real areas, and the ball lands on the one in focus. */
export function Menu() {
  const t = useTr(), go = useApp((s) => s.go), lang = usePrefs((s) => s.lang), set = usePrefs((s) => s.set);
  const court = useRef<HTMLDivElement>(null), ball = useRef<HTMLDivElement>(null), shadow = useRef<HTMLDivElement>(null);
  const areas: { id: Screen; label: string; hint: string; area: string }[] = [
    { id: 'multiplayer', label: t('Multiplayer', 'Multijugador'), hint: t('Two phones, one screen', 'Dos celulares, una pantalla'), area: 'sl' },
    { id: 'training', label: t('Training', 'Entrenar'), hint: t('Find your timing', 'Encuentra tu ritmo'), area: 'sr' },
    { id: 'play', label: t('Play', 'Jugar'), hint: t('You against the computer', 'Tú contra el computador'), area: 'bk' },
    { id: 'custom', label: t('Customization', 'Personalizar'), hint: '', area: 'al' },
    { id: 'settings', label: t('Settings', 'Ajustes'), hint: '', area: 'ar' },
  ];

  const moveTo = (el: HTMLElement, first = false) => {
    const x = el.offsetLeft + el.offsetWidth / 2, y = el.offsetTop + el.offsetHeight * (el.dataset.area === 'bk' ? 0.24 : el.dataset.area?.startsWith('a') ? 0.16 : 0.26);
    const b = ball.current!, s = shadow.current!;
    gsap.killTweensOf([b, s]);
    if (first || usePrefs.getState().reducedMotion) { gsap.set([b, s], { x, y }); gsap.set(b, { '--h': '0px' }); return; }
    gsap.to([b, s], { x, y, duration: 0.34, ease: 'none' });
    gsap.timeline().to(b, { '--h': '64px', duration: 0.17, ease: 'power2.out' }).to(b, { '--h': '0px', duration: 0.17, ease: 'power2.in' }).to(b, { '--h': '16px', duration: 0.1, ease: 'power2.out' }).to(b, { '--h': '0px', duration: 0.1, ease: 'power2.in' });
  };
  useLayoutEffect(() => {
    const play = court.current!.querySelector<HTMLElement>('[data-area="bk"]')!;
    moveTo(play, true);
    play.focus({ preventScroll: true });
  }, []);

  return (
    <main className="menu" data-screen>
      <header className="menu-title">
        <h1>Project Ace</h1>
        <p>{t('Your phone is the racket.', 'Tu celular es la raqueta.')}</p>
      </header>
      <div className="court-tilt">
        <nav className="court" ref={court} aria-label={t('Menu', 'Menú')}>
          <div className="court-net" aria-hidden />
          {areas.map((a) => (
            <button key={a.id} data-area={a.area} style={{ gridArea: a.area }} className="area" onClick={() => go(a.id)}
              onPointerEnter={(e) => e.currentTarget.focus({ preventScroll: true })} onFocus={(e) => { moveTo(e.currentTarget); sound.hover(); }}>
              <span className="area-label">{a.label}</span>
              {a.hint && <span className="area-hint">{a.hint}</span>}
            </button>
          ))}
          <div className="menu-shadow" ref={shadow} aria-hidden />
          <div className="menu-ball" ref={ball} aria-hidden><i /></div>
        </nav>
      </div>
      <button className="lang" onClick={() => set({ lang: lang === 'es' ? 'en' : 'es' })}>{lang === 'es' ? 'English' : 'Español'}</button>
    </main>
  );
}
