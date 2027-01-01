import { lazy, Suspense, useEffect, useState } from 'react';
import { sound } from '../audio/sound.ts';
import { CHARACTERS, characterById } from '../engine/characters.ts';
import { session, type Source } from '../game/session.ts';
import { useApp, usePrefs, useTr, type Volumes } from '../game/store.ts';
import { LOOKS, OUTFITS } from '../render/looks.ts';
import { THEMES } from '../render/themes.ts';
import { Choice, Panel, Toggle } from './kit.tsx';
import { Lobby } from './Lobby.tsx';

const Preview = lazy(() => import('./Preview.tsx').then((m) => ({ default: m.Preview })));

function CharacterPicker({ index, label }: { index: 0 | 1; label: string }) {
  const t = useTr(), chars = usePrefs((s) => s.chars), set = usePrefs((s) => s.set);
  return (
    <fieldset className="choice">
      <legend>{label}</legend>
      <div className="choice-row chars">
        {CHARACTERS.map((c) => (
          <label key={c.id} className={chars[index] === c.id ? 'on' : ''}>
            <input type="radio" name={`char${index}`} checked={chars[index] === c.id} onChange={() => { const n: [string, string] = [...chars]; n[index] = c.id; set({ chars: n }); }} />
            <i className="face" style={{ background: LOOKS[c.id]!.skin, borderTopColor: LOOKS[c.id]!.hairColor }} aria-hidden />
            <b>{c.name}</b><small>{t(c.en, c.es)}</small>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
function CourtPicker() {
  const t = useTr(), court = usePrefs((s) => s.court), set = usePrefs((s) => s.set);
  return (
    <fieldset className="choice">
      <legend>{t('Court', 'Cancha')}</legend>
      <div className="choice-row courts">
        {(Object.keys(THEMES) as (keyof typeof THEMES)[]).map((k) => (
          <label key={k} className={court === k ? 'on' : ''}>
            <input type="radio" name="court" checked={court === k} onChange={() => set({ court: k })} />
            <i className="swatch" style={{ background: THEMES[k].court, borderColor: THEMES[k].apron }} aria-hidden />
            <b>{THEMES[k].venue}</b><small>{t(THEMES[k].enNote, THEMES[k].esNote)}</small>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
function FormatPicker() {
  const t = useTr(), format = usePrefs((s) => s.format), set = usePrefs((s) => s.set);
  return <Choice label={t('Match length', 'Duración')} value={format} onChange={(v) => set({ format: v })} options={[
    { id: 'quick', label: t('One game', 'Un juego'), note: '~2 min' }, { id: 'short', label: t('First to 3', 'A 3 juegos'), note: '~7 min' },
    { id: 'set', label: t('One set', 'Un set'), note: '~15 min' }, { id: 'full', label: t('Best of 3 sets', 'Al mejor de 3 sets'), note: '~40 min' }]} />;
}
function DevicePicker() {
  const t = useTr(), device = usePrefs((s) => s.device), set = usePrefs((s) => s.set);
  return <Choice label={t('Your racket', 'Tu raqueta')} value={device} onChange={(v) => set({ device: v })} options={[
    { id: 'phone', label: t('Phone', 'Celular'), note: t('Swing it for real', 'Golpea de verdad') }, { id: 'keyboard', label: t('Keyboard', 'Teclado'), note: t('To try things out', 'Para probar') }]} />;
}
const launch = (mode: 'cpu' | 'versus' | 'training', sources: [Source, Source]) => {
  const p = usePrefs.getState();
  session.start({ mode, sources, surface: p.court, chars: p.chars, outfits: p.outfits });
};

export function Play() {
  const t = useTr(), device = usePrefs((s) => s.device), level = usePrefs((s) => s.level), set = usePrefs((s) => s.set);
  const [lobby, setLobby] = useState(false);
  if (lobby) return <Panel title={t('Connect your phone', 'Conecta tu celular')} back={() => setLobby(false)}><Lobby needed={1} onStart={(s) => launch('cpu', [s[0]!, 'cpu'])} /></Panel>;
  return (
    <Panel title={t('Against the computer', 'Contra el computador')} wide foot={<button className="btn" onClick={() => (device === 'phone' ? setLobby(true) : launch('cpu', ['keyboard', 'cpu']))}>{device === 'phone' ? t('Connect phone', 'Conectar celular') : t('Start match', 'Empezar partido')}</button>}>
      <CharacterPicker index={0} label={t('You', 'Tú')} />
      <CharacterPicker index={1} label={t('Opponent', 'Rival')} />
      <CourtPicker />
      <div className="cols">
        <Choice label={t('Difficulty', 'Dificultad')} value={level} onChange={(v) => set({ level: v })} options={[{ id: 'easy', label: t('Easy', 'Fácil') }, { id: 'medium', label: t('Medium', 'Media') }, { id: 'hard', label: t('Hard', 'Difícil') }]} />
        <DevicePicker />
      </div>
      <FormatPicker />
    </Panel>
  );
}

export function Training() {
  const t = useTr(), device = usePrefs((s) => s.device);
  const [lobby, setLobby] = useState(false);
  if (lobby) return <Panel title={t('Connect your phone', 'Conecta tu celular')} back={() => setLobby(false)}><Lobby needed={1} onStart={(s) => launch('training', [s[0]!, 'cpu'])} /></Panel>;
  return (
    <Panel title={t('Training', 'Entrenamiento')} foot={<button className="btn" onClick={() => (device === 'phone' ? setLobby(true) : launch('training', ['keyboard', 'cpu']))}>{device === 'phone' ? t('Connect phone', 'Conectar celular') : t('Start training', 'Empezar entrenamiento')}</button>}>
      <p className="lead">{t('The machine feeds you balls. Swing when the white ring closes on the ball, and aim for the marked zone. It speeds up as your streak grows.', 'La máquina te lanza pelotas. Golpea cuando el anillo blanco se cierre sobre la pelota y apunta a la zona marcada. Acelera a medida que crece tu racha.')}</p>
      <CharacterPicker index={0} label={t('You', 'Tú')} />
      <DevicePicker />
      <CourtPicker />
    </Panel>
  );
}

export function Multiplayer() {
  const t = useTr(), [open, setOpen] = useState(!!session.link);
  return (
    <Panel title={t('Multiplayer', 'Multijugador')} wide foot={open ? undefined : <button className="btn" onClick={() => setOpen(true)}>{t('Create room', 'Crear sala')}</button>}>
      {open ? <Lobby needed={2} onStart={(s) => launch('versus', [s[0]!, s[1]!])} onClosed={() => setOpen(false)} /> : (
        <>
          <p className="lead">{t('This computer shows the court. Each player scans a code and swings their own phone.', 'Este computador muestra la cancha. Cada jugador escanea un código y juega con su propio celular.')}</p>
          <CharacterPicker index={0} label={t('Player 1', 'Jugador 1')} />
          <CharacterPicker index={1} label={t('Player 2', 'Jugador 2')} />
          <CourtPicker /><FormatPicker />
        </>
      )}
    </Panel>
  );
}

export function Custom() {
  const t = useTr(), { chars, outfits, set } = usePrefs();
  const [who, setWho] = useState<0 | 1>(0);
  const c = characterById(chars[who]);
  const bars = [[t('Power', 'Potencia'), c.stats.power], [t('Speed', 'Velocidad'), c.stats.speed], [t('Control', 'Control'), c.stats.control], [t('Spin', 'Efecto'), c.stats.spin], [t('Reach', 'Alcance'), c.stats.reach]] as const;
  return (
    <Panel title={t('Customization', 'Personalizar')} wide>
      <div className="tabs" role="tablist">{([0, 1] as const).map((i) => <button key={i} role="tab" aria-selected={who === i} className={`p${i}`} onClick={() => setWho(i)}>{t('Player', 'Jugador')} {i + 1}</button>)}</div>
      <div className="custom">
        <div className="custom-view"><Suspense fallback={null}><Preview char={chars[who]} outfit={outfits[who]} /></Suspense><strong>{c.name}</strong></div>
        <div>
          <CharacterPicker index={who} label={t('Character', 'Personaje')} />
          <fieldset className="choice"><legend>{t('Kit', 'Uniforme')}</legend>
            <div className="choice-row kits">{OUTFITS.map((o, i) => (
              <label key={o.en} className={outfits[who] === i ? 'on' : ''}>
                <input type="radio" name="kit" checked={outfits[who] === i} onChange={() => { const n: [number, number] = [...outfits]; n[who] = i; set({ outfits: n }); }} />
                <i className="kit" style={{ background: `linear-gradient(${o.shirt} 0 58%, ${o.shorts} 58%)`, borderColor: o.trim }} aria-hidden /><b>{t(o.en, o.es)}</b>
              </label>))}</div>
          </fieldset>
          <dl className="stats">{bars.map(([n, v]) => <div key={n}><dt>{n}</dt><dd><i style={{ width: `${Math.min(100, Math.max(8, (v - 0.75) * 170))}%` }} /></dd></div>)}</dl>
        </div>
      </div>
    </Panel>
  );
}

export function Settings() {
  const t = useTr(), p = usePrefs();
  const names: Record<keyof Volumes, string> = { master: t('Overall', 'General'), sfx: t('Ball and racket', 'Pelota y raqueta'), crowd: t('Crowd', 'Público'), music: t('Music', 'Música'), ui: t('Menus and points', 'Menús y puntos'), umpire: t('Umpire voice', 'Voz del juez') };
  return (
    <Panel title={t('Settings', 'Ajustes')} wide>
      <div className="cols">
        <section>
          <h2>{t('Sound', 'Sonido')}</h2>
          {(Object.keys(names) as (keyof Volumes)[]).map((k) => (
            <div className="volume" key={k}>
              <label htmlFor={`v-${k}`}>{names[k]}</label>
              <input id={`v-${k}`} type="range" min="0" max="1" step="0.05" value={p.volumes[k]} disabled={!!p.muted[k]}
                onChange={(e) => p.set({ volumes: { ...p.volumes, [k]: Number(e.target.value) } })} onPointerUp={() => (k === 'umpire' ? sound.say(t('Fifteen, love', 'Quince, nada')) : k === 'crowd' ? sound.cheer(0.3) : sound.hit(20, false, 0))} />
              <button aria-pressed={!!p.muted[k]} onClick={() => p.set({ muted: { ...p.muted, [k]: !p.muted[k] } })}>{p.muted[k] ? t('Muted', 'Silenciado') : t('Mute', 'Silenciar')}</button>
            </div>
          ))}
        </section>
        <section>
          <h2>{t('Picture', 'Imagen')}</h2>
          <Choice label={t('Graphics', 'Gráficos')} value={p.quality} onChange={(quality) => p.set({ quality })} options={[{ id: 'auto', label: t('Automatic', 'Automático') }, { id: 'low', label: t('Low', 'Bajo') }, { id: 'medium', label: t('Medium', 'Medio') }, { id: 'high', label: t('High', 'Alto') }]} />
          <Choice label={t('Split screen', 'Pantalla dividida')} value={p.split} onChange={(split) => p.set({ split })} options={[{ id: 'columns', label: t('Side by side', 'Lado a lado') }, { id: 'rows', label: t('One above the other', 'Una sobre otra') }]} />
          <Choice label={t('Language', 'Idioma')} value={p.lang} onChange={(lang) => p.set({ lang })} options={[{ id: 'en', label: 'English' }, { id: 'es', label: 'Español' }]} />
          <Toggle label={t('Timing ring', 'Anillo de ritmo')} note={t('Shows when to swing', 'Muestra cuándo golpear')} value={p.timingRing} onChange={(timingRing) => p.set({ timingRing })} />
          <Toggle label={t('Reduce motion', 'Reducir movimiento')} note={t('Calmer camera and effects', 'Cámara y efectos más tranquilos')} value={p.reducedMotion} onChange={(reducedMotion) => p.set({ reducedMotion })} />
        </section>
      </div>
      <p className="lead keys">{t('Keyboard: Space or F forehand, G backhand, R lob, T smash, Shift for power, WASD to run and aim. Player 2: Enter or K, L, I, O and the arrows. F2 opens network diagnostics.', 'Teclado: Espacio o F derecha, G revés, R globo, T remate, Shift para potencia, WASD para correr y apuntar. Jugador 2: Enter o K, L, I, O y las flechas. F2 abre el diagnóstico de red.')}</p>
      <p><a href="./motion-lab/">{t('Open the motion lab', 'Abrir el laboratorio de movimiento (en inglés)')}</a></p>
    </Panel>
  );
}

export function Results() {
  const t = useTr(), r = useApp((s) => s.result), go = useApp((s) => s.go);
  useEffect(() => { if (!r) go('menu'); }, [r, go]);
  if (!r) return null;
  const rows: [string, (i: 0 | 1) => string | number][] = [
    [t('Points won', 'Puntos ganados'), (i) => r.stats[i]!.points], [t('Aces', 'Saques directos'), (i) => r.stats[i]!.aces], [t('Winners', 'Tiros ganadores'), (i) => r.stats[i]!.winners],
    [t('Perfect hits', 'Golpes perfectos'), (i) => `${r.stats[i]!.perfect} / ${r.stats[i]!.hits}`], [t('Fastest shot', 'Tiro más rápido'), (i) => `${Math.round(r.stats[i]!.topSpeed)} km/h`],
  ];
  return (
    <main className={`results w${r.winner}`} data-screen>
      <h1>{r.youWon === false ? t(`${r.names[r.winner]} wins. Rematch?`, `Gana ${r.names[r.winner]}. ¿Revancha?`) : t(`${r.names[r.winner]} wins`, `Gana ${r.names[r.winner]}`)}</h1>
      <p className="final">{r.history.map((h, i) => <span key={i}>{h[0]}<i>-</i>{h[1]}</span>)}</p>
      <table><thead><tr><th scope="col" className="p0">{r.names[0]}</th><td /><th scope="col" className="p1">{r.names[1]}</th></tr></thead>
        <tbody>{rows.map(([n, f]) => <tr key={n}><td>{f(0)}</td><th scope="row">{n}</th><td>{f(1)}</td></tr>)}</tbody></table>
      <div className="row"><button className="btn" autoFocus onClick={() => session.restart()}>{t('Rematch', 'Revancha')}</button><button className="btn ghost" onClick={() => { session.exit(); go('menu'); }}>{t('Main menu', 'Menú principal')}</button></div>
    </main>
  );
}
