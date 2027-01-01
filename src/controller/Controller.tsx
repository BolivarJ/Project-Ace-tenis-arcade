import { useEffect, useRef, useState, type FormEvent, type PointerEvent as PE } from 'react';
import { Feedback, Swing, SWING_NAMES, type FeedbackKind, type SwingType } from '../../shared/protocol.ts';
import { CODE_LENGTH, isCode, normaliseCode, type Hand, type PhoneGameState, type RoomError } from '../../shared/room.ts';
import { MotionPipeline } from '../motion/pipeline.ts';
import { PhoneSensors, type SensorState } from '../motion/sensors.ts';
import { ControllerLink } from '../net/controller-link.ts';
import { buzz, goFullscreen, keepAwake, thwack, unlockAudio } from './device.ts';

const params = new URLSearchParams(location.search);
// The code carries the game's language, so phone and screen always match.
const es = (params.get('l') ?? navigator.language).startsWith('es');
const t = (en: string, esText: string) => (es ? esText : en);
document.documentElement.lang = es ? 'es' : 'en';

interface Saved { name: string; hand: Hand; sensitivity: number; vibrate: boolean }
const load = (): Saved => { try { return { name: '', hand: 'right', sensitivity: 1, vibrate: true, ...JSON.parse(localStorage.getItem('ace:racket') ?? '{}') }; } catch { return { name: '', hand: 'right', sensitivity: 1, vibrate: true }; } };

const ERRORS: Record<RoomError, string> = {
  'not-found': t('That room does not exist or has closed. Check the code on the computer.', 'Esa sala no existe o ya se cerró. Revisa el código en el computador.'),
  full: t('That room already has all its players.', 'Esa sala ya tiene a todos sus jugadores.'),
  closed: t('The computer closed the room.', 'El computador cerró la sala.'),
  kicked: t('The computer removed this phone from the room.', 'El computador quitó este celular de la sala.'),
  replaced: t('This racket was opened in another tab. Keep only one open.', 'Esta raqueta se abrió en otra pestaña. Deja solo una abierta.'),
  'bad-token': t('That room cannot be joined.', 'No es posible entrar a esa sala.'), 'rate-limited': t('Too many attempts. Wait a minute.', 'Demasiados intentos. Espera un minuto.'),
};
const SENSOR_HELP: Partial<Record<SensorState, string>> = {
  insecure: t('This page was opened without https, and browsers only share motion over https.', 'Esta página se abrió sin https, y los navegadores solo comparten el movimiento con https.'),
  unsupported: t('This browser does not offer motion sensors.', 'Este navegador no ofrece sensores de movimiento.'),
  denied: t('Motion access was denied. On iPhone, close this tab, scan the code again and tap Allow. On Android, allow motion sensors in the site settings.', 'Se negó el acceso al movimiento. En iPhone, cierra esta pestaña, escanea de nuevo el código y toca Permitir. En Android, permite los sensores de movimiento en la configuración del sitio.'),
  'no-data': t('The browser is not sending any motion readings.', 'El navegador no está enviando lecturas de movimiento.'),
  'no-gyro': t('This phone has no gyroscope, which swing detection needs.', 'Este celular no tiene giroscopio, necesario para detectar los golpes.'),
};
const GESTURES: Record<SwingType, string> = { 1: t('Forehand', 'Derecha'), 2: t('Backhand', 'Revés'), 3: t('Smash', 'Remate'), 4: t('Lob', 'Globo'), 5: t('Serve', 'Saque'), 6: t('Toss', 'Lanzamiento') };
const RESULT: Record<FeedbackKind, string> = { 1: t('Perfect', 'Perfecto'), 2: t('Good', 'Bien'), 3: t('Early', 'Pronto'), 4: t('Late', 'Tarde'), 5: t('Missed', 'Fallaste'), 6: t('Your point', 'Punto tuyo'), 7: t('Their point', 'Punto rival') };

type Step = 'code' | 'safety' | 'calibrate' | 'play';

export function Controller() {
  const [code, setCode] = useState(() => normaliseCode(params.get('r') ?? ''));
  const [step, setStep] = useState<Step>(isCode(code) ? 'safety' : 'code');
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(load);
  const [touch, setTouch] = useState(false);
  const [sensor, setSensor] = useState<SensorState>('idle');
  const [progress, setProgress] = useState(0);
  const [menu, setMenu] = useState(false);
  const [game, setGame] = useState<PhoneGameState>({ screen: 'lobby', serve: false, score: '' });
  const [flash, setFlash] = useState<{ id: number; text: string; sub: string; power: number } | null>(null);
  const [direct, setDirect] = useState<'' | 'trying' | 'failed' | 'denied'>('');
  const [, redraw] = useState(0);
  const link = useRef<ControllerLink | null>(null);
  const saveRef = useRef(saved); saveRef.current = saved;
  const sensors = useRef<PhoneSensors>(null!); sensors.current ??= new PhoneSensors();
  const pipe = useRef<MotionPipeline>(null!); pipe.current ??= new MotionPipeline({}, 'right', sensors.current.invertedHint);
  const needle = useRef<HTMLDivElement>(null), flashId = useRef(0);

  // --- connection: opened early so the seat is taken while the player reads the safety note
  useEffect(() => {
    if (step === 'code' || link.current) return;
    const l = new ControllerLink(code, { relayOnly: params.has('relay') });
    link.current = l;
    l.onChange = () => redraw((n) => n + 1);
    l.onGame = (g) => { setGame(g); pipe.current.detector.setMode(g.serve ? 'serve' : 'rally', !!g.tossed); if (g.serve && !g.tossed) buzzIf(40); };
    l.onFeedback = (f) => {
      if (f <= Feedback.LATE) { thwack(f === Feedback.PERFECT); buzzIf(f === Feedback.PERFECT ? [45, 30, 45] : 35); } else if (f === Feedback.POINT_WON) buzzIf([60, 60, 60]);
      setFlash((x) => ({ id: ++flashId.current, text: RESULT[f], sub: f <= Feedback.LATE && x ? x.text : '', power: f <= Feedback.LATE && x ? x.power : 0 }));
    };
    l.onFatal = (e) => { link.current = null; setError(ERRORS[e]); setStep('code'); setGame({ screen: 'lobby', serve: false, score: '' }); };
    l.setProfile({ name: saveRef.current.name, hand: saveRef.current.hand });
  }, [step, code]);
  const buzzIf = (p: number | number[]) => { if (saveRef.current.vibrate) buzz(p); };

  useEffect(() => {
    localStorage.setItem('ace:racket', JSON.stringify(saved));
    pipe.current.detector.hand = saved.hand;
    pipe.current.detector.config.sensitivity = saved.sensitivity;
    link.current?.setProfile({ name: saved.name, hand: saved.hand });
  }, [saved]);

  // --- the hot path. Sensor event -> detector -> network happens synchronously; the screen updates afterwards.
  useEffect(() => {
    const s = sensors.current, p = pipe.current;
    s.onState = setSensor;
    s.onSample = (raw) => {
      const d = p.push(raw);
      const l = link.current;
      if (d) {
        l?.swing({ type: d.type, power: d.power, direction: d.direction, confidence: d.confidence, ageMs: Math.max(0, performance.now() - d.peakAt), timestamp: d.peakAt });
        show(d.type, d.power);
      }
      if (p.calibrated && l) { l.pose(p.detector.orientation.q, p.detector.state.omega); if (needle.current) needle.current.style.transform = `scaleX(${Math.min(1, p.detector.state.omega / 20).toFixed(3)})`; }
    };
    p.onCalibration = (v, r) => { setProgress(v); if (r?.ok) { buzzIf(60); setStep('play'); } };
    return () => s.stop();
  }, []);
  const show = (type: SwingType, power: number) => {
    buzzIf(type === Swing.TOSS ? 15 : 20);
    setFlash({ id: ++flashId.current, text: GESTURES[type], sub: '', power: type === Swing.TOSS ? 0 : power });
  };

  // Page gestures would steal the swipe pad and scroll the racket away.
  useEffect(() => {
    const stop = (e: TouchEvent) => { if (!(e.target as HTMLElement).closest('input, .scroll')) e.preventDefault(); };
    document.addEventListener('touchmove', stop, { passive: false });
    return () => document.removeEventListener('touchmove', stop);
  }, []);

  const enable = async () => {
    unlockAudio();
    const asking = sensors.current.start(); // must run inside the tap
    void goFullscreen(); void keepAwake();
    if ((await asking) === 'active') { setTouch(false); recalibrate(); }
  };
  const recalibrate = () => { setProgress(0); setMenu(false); pipe.current.startCalibration(1000); setStep('calibrate'); };
  const useTouch = () => { unlockAudio(); void goFullscreen(); void keepAwake(); sensors.current.stop(); setTouch(true); setStep('play'); };
  const goDirect = async () => {
    const l = link.current; if (!l) return;
    setDirect('trying');
    if ((await l.goDirect()) === 'denied') { setDirect('denied'); return; }
    for (let i = 0; i < 26 && l.transport !== 'p2p'; i++) await new Promise((r) => setTimeout(r, 500));
    setDirect(l.transport === 'p2p' ? '' : 'failed');
  };
  const leave = () => { link.current?.leave(); link.current = null; setMenu(false); setError(''); setCode(''); setStep('code'); setGame({ screen: 'lobby', serve: false, score: '' }); };
  const submit = (e: FormEvent) => { e.preventDefault(); if (isCode(code)) { setError(''); setStep('safety'); } };

  const l = link.current, me = l?.room?.players.find((p) => p.slot === l.slot);
  const status = !l ? '' : l.status === 'reconnecting' && l.transport === 'none' ? t('Reconnecting', 'Reconectando') : l.slot < 0 ? t('Connecting', 'Conectando') : !l.room?.hostConnected && l.transport === 'none' ? t('Waiting for the computer', 'Esperando al computador') : l.transport === 'p2p' ? t('Direct', 'Directa') : t('Via server', 'Vía servidor');
  const bad = !!l && (l.transport === 'none' || l.status === 'reconnecting');

  if (step === 'code') return (
    <form className="sheet" onSubmit={submit}>
      <h1>{t('Join a room', 'Entrar a una sala')}</h1>
      {error && <p className="alert" role="alert">{error}</p>}
      <label>{t('Room code', 'Código de sala')}<input className="code" value={code} onChange={(e) => setCode(normaliseCode(e.target.value))} maxLength={CODE_LENGTH} autoCapitalize="characters" autoComplete="off" autoCorrect="off" spellCheck={false} placeholder="AB2C9" /></label>
      <button className="go" disabled={!isCode(code)}>{t('Join', 'Entrar')}</button>
    </form>
  );

  return (
    <div className={`pad p${Math.max(0, l?.slot ?? 0)}`}>
      <header>
        <b className="who">{l && l.slot >= 0 ? saved.name || `${t('Player', 'Jugador')} ${l.slot + 1}` : '...'}</b>
        <span className={`link${bad ? ' bad' : ''}`} role="status"><i /><span className="word">{status}</span>{l?.stats.rtt != null && !bad && <em>{Math.round(l.stats.rtt)} ms</em>}</span>
        {step === 'play' && <button onClick={() => setMenu(!menu)} aria-expanded={menu}>{menu ? t('Close', 'Cerrar') : t('Options', 'Opciones')}</button>}
      </header>

      {step === 'safety' && (
        <section className="sheet scroll">
          <h1>{t('Hold on tight', 'Sujeta bien el celular')}</h1>
          <ul className="safety">
            <li>{t('Use a wrist strap or a case with good grip.', 'Usa una correa de muñeca o una funda con buen agarre.')}</li>
            <li>{t('Keep two metres clear of people, lamps and screens.', 'Deja dos metros libres de personas, lámparas y pantallas.')}</li>
            <li>{t('Swing smoothly. Speed counts, force does not.', 'Golpea con suavidad. Cuenta la velocidad, no la fuerza.')}</li>
          </ul>
          <div className="duo">
            <label>{t('Name', 'Nombre')}<input value={saved.name} maxLength={14} onChange={(e) => setSaved({ ...saved, name: e.target.value })} placeholder={`${t('Player', 'Jugador')} ${(l?.slot ?? 0) + 1}`} /></label>
            <HandPicker value={saved.hand} onChange={(hand) => setSaved({ ...saved, hand })} />
          </div>
          {SENSOR_HELP[sensor] && <p className="alert" role="alert">{SENSOR_HELP[sensor]} {t('You can still play by swiping on the screen.', 'Aun así puedes jugar deslizando el dedo en la pantalla.')}</p>}
          <button className="go" onClick={() => void enable()}>{SENSOR_HELP[sensor] ? t('Try motion again', 'Reintentar movimiento') : t('Turn on motion', 'Activar movimiento')}</button>
          {SENSOR_HELP[sensor] && <button className="alt" onClick={useTouch}>{t('Play with swipes', 'Jugar deslizando')}</button>}
        </section>
      )}

      {step === 'calibrate' && (
        <section className="sheet center">
          <div className="phone-pose" aria-hidden><i /></div>
          <h1>{t('Point the phone at the screen and hold still', 'Apunta el celular a la pantalla y no lo muevas')}</h1>
          <p>{t('Hold it by the bottom edge, like a racket handle, with the top edge facing the computer.', 'Tómalo por el borde inferior, como el mango de una raqueta, con el borde superior hacia el computador.')}</p>
          <div className="bar"><i style={{ transform: `scaleX(${progress})` }} /></div>
        </section>
      )}

      {step === 'play' && !menu && (
        <section className="racket" onPointerDown={(e) => { if (!touch && game.screen === 'play' && game.serve && !game.tossed && !(e.target as HTMLElement).closest('button')) { link.current?.swing({ type: Swing.TOSS, power: 0.5, direction: 0, confidence: 1, ageMs: 0, timestamp: performance.now() }); show(Swing.TOSS, 0); } }}>
          {touch && <SwipePad serve={game.serve} hand={saved.hand} onSwing={(type, power, direction, ageMs) => { link.current?.swing({ type, power, direction, confidence: 1, ageMs, timestamp: performance.now() }); show(type, power); }} />}
          <div className="strings" aria-hidden />
          {flash && <div key={flash.id} className="flash" role="status"><b>{flash.text}</b>{flash.sub && <span>{flash.sub}</span>}{flash.power > 0 && <i style={{ transform: `scaleX(${flash.power})` }} />}</div>}
          <p className="say">
            {bad ? t('Connection lost. Trying again on its own.', 'Conexión perdida. Reintentando sola.')
              : game.screen === 'paused' ? t('Paused', 'En pausa')
              : game.screen === 'over' ? (game.won ? t('You won', 'Ganaste') : t('Match over', 'Fin del partido'))
              : game.screen === 'lobby' ? (me?.ready ? t('Ready. Look at the computer.', 'Listo. Mira el computador.') : t('Try a few swings, then tap Ready', 'Haz unos golpes de prueba y toca Listo'))
              : game.serve ? (touch ? t('Swipe up to toss, then down to serve', 'Desliza arriba para lanzar y abajo para sacar') : game.tossed ? t('Now swing', 'Ahora golpea') : t('Your serve: raise the phone or tap here to toss the ball', 'Tu saque: levanta el celular o toca aquí para lanzar la pelota'))
              : game.score}
          </p>
          {game.screen === 'lobby' && !bad && <button className={`go${me?.ready ? ' off' : ''}`} onClick={() => l?.ready(!me?.ready)}>{me?.ready ? t('Not ready yet', 'Todavía no') : t('Ready', 'Listo')}</button>}
          {!touch && <div className="meter" aria-hidden><i ref={needle} /></div>}
        </section>
      )}

      {menu && (
        <section className="sheet scroll">
          {!touch ? <button className="go" onClick={recalibrate}>{t('Recalibrate', 'Recalibrar')}</button> : <button className="go" onClick={() => { setMenu(false); setStep('safety'); }}>{t('Use motion instead', 'Usar movimiento')}</button>}
          <HandPicker value={saved.hand} onChange={(hand) => setSaved({ ...saved, hand })} />
          <label>{t('Sensitivity', 'Sensibilidad')}<input type="range" min="0.6" max="1.7" step="0.05" value={saved.sensitivity} onChange={(e) => setSaved({ ...saved, sensitivity: Number(e.target.value) })} /><small>{t('Right: small swings are enough. Left: only big swings count.', 'Derecha: bastan golpes cortos. Izquierda: solo cuentan los amplios.')}</small></label>
          {l?.transport === 'relay' && !!navigator.mediaDevices && <div className="direct"><p>{direct === 'failed' ? t('No direct link was possible. The game makes up for the delay. For the best link, connect the phone to the same router as the computer.', 'No se logró la conexión directa. El juego compensa el retraso. Para la mejor conexión, usa el mismo router que el computador.') : direct === 'denied' ? t('Permission was not given, so the game keeps going through the server.', 'No se dio el permiso, así que el juego sigue pasando por el servidor.') : t('Your swings travel through a distant server. A direct link is much faster. The browser only allows it after microphone permission; the microphone is switched off at once and nothing is recorded.', 'Tus golpes viajan por un servidor lejano. La conexión directa es mucho más rápida. El navegador solo la permite tras dar permiso de micrófono; el micrófono se apaga al instante y no se graba nada.')}</p><button className="alt" disabled={direct === 'trying'} onClick={() => void goDirect()}>{direct === 'trying' ? t('Connecting', 'Conectando') : t('Try a direct link', 'Probar conexión directa')}</button></div>}
          {'vibrate' in navigator && <label className="check"><input type="checkbox" checked={saved.vibrate} onChange={(e) => setSaved({ ...saved, vibrate: e.target.checked })} />{t('Vibration', 'Vibración')}</label>}
          <p className="facts">{touch ? t('Swipe mode', 'Modo deslizar') : `${t('Motion sensor', 'Sensor de movimiento')}: ${sensor === 'active' ? `${Math.round(sensors.current.rate)} Hz` : t('not sending', 'sin datos')}`}. {t('Jitter', 'Variación')}: {l?.stats.rtt == null ? '-' : `${l.stats.jitter.toFixed(1)} ms`}</p>
          <button className="leave" onClick={leave}>{t('Disconnect', 'Desconectar')}</button>
        </section>
      )}
    </div>
  );
}

function HandPicker({ value, onChange }: { value: Hand; onChange: (h: Hand) => void }) {
  return <fieldset className="hand"><legend>{t('Racket hand', 'Mano de la raqueta')}</legend>{(['left', 'right'] as const).map((h) => <label key={h} className={value === h ? 'on' : ''}><input type="radio" name="hand" checked={value === h} onChange={() => onChange(h)} />{h === 'left' ? t('Left', 'Izquierda') : t('Right', 'Derecha')}</label>)}</fieldset>;
}

/** Fallback only, for phones without usable sensors: one swipe is one swing. */
function SwipePad({ serve, hand, onSwing }: { serve: boolean; hand: Hand; onSwing: (t: SwingType, power: number, dir: number, ageMs: number) => void }) {
  const at = useRef<{ id: number; x: number; y: number; t: number; fired: boolean } | null>(null);
  const move = (e: PE) => {
    const s = at.current;
    if (!s || s.id !== e.pointerId || s.fired) return;
    const dx = e.clientX - s.x, dy = e.clientY - s.y, d = Math.hypot(dx, dy), min = Math.min(innerWidth, innerHeight) * 0.11;
    if (d < min) return;
    s.fired = true; // fires mid-swipe: waiting for the finger to lift would add latency
    const power = Math.min(1, Math.max(0.15, d / Math.max(8, e.timeStamp - s.t) / 2.2));
    // The player meant the moment the flick began, not the moment it was recognised.
    const age = Math.min(90, Math.max(0, e.timeStamp - s.t)) * 0.7;
    const vertical = Math.abs(dy) > Math.abs(dx) * 1.3;
    if (serve) { onSwing(dy < 0 && vertical ? Swing.TOSS : Swing.SERVE, power, Math.max(-1, Math.min(1, dx / d)), age); return; }
    // The ball follows the finger: sideways goes wide, a slant goes less wide. Left-handers mirror forehand and backhand.
    onSwing(vertical ? (dy < 0 ? Swing.LOB : Swing.SMASH) : (dx < 0) === (hand === 'right') ? Swing.FOREHAND : Swing.BACKHAND, power, vertical ? dx / d : Math.sign(dx) * (Math.abs(dx / d) - 0.6) * 1.1, age);
  };
  return <div className="swipe" aria-label={t('Swipe pad', 'Zona para deslizar')}
    onPointerDown={(e) => { if (at.current) return; e.currentTarget.setPointerCapture(e.pointerId); at.current = { id: e.pointerId, x: e.clientX, y: e.clientY, t: e.timeStamp, fired: false }; }}
    onPointerMove={move} onPointerUp={(e) => { if (at.current?.id === e.pointerId) at.current = null; }} onPointerCancel={() => { at.current = null; }}>
    <span>{hand === 'right' ? t('Swipe ← forehand, → backhand, ↑ lob, ↓ smash. The ball goes where you swipe.', 'Desliza ← derecha, → revés, ↑ globo, ↓ remate. La pelota va hacia donde deslizas.') : t('Swipe → forehand, ← backhand, ↑ lob, ↓ smash. The ball goes where you swipe.', 'Desliza → derecha, ← revés, ↑ globo, ↓ remate. La pelota va hacia donde deslizas.')}</span></div>;
}
void SWING_NAMES;
