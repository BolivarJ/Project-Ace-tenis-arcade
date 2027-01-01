import QR from 'qrcode';
import { useEffect, useState } from 'react';
import type { RoomState } from '../../shared/room.ts';
import { sound } from '../audio/sound.ts';
import { session, type Source } from '../game/session.ts';
import { useApp, usePrefs, useTr } from '../game/store.ts';

/** Address a phone can open. On localhost the LAN address is substituted so the QR is usable in development. */
export function controllerUrl(code: string) {
  const configured = import.meta.env.VITE_PUBLIC_URL;
  const base = new URL(configured || '.', location.href);
  if (!configured && /^(localhost|127\.)/.test(base.hostname) && __LAN_IP__) base.hostname = __LAN_IP__;
  return new URL(`controller/?r=${code}&l=${usePrefs.getState().lang}`, base.href.endsWith('/') ? base : base.href + '/').href;
}

export function Lobby({ needed, onStart, onClosed }: { needed: 1 | 2; onStart: (s: Source[]) => void; onClosed?: () => void }) {
  const t = useTr(), screen = useApp((s) => s.screen);
  const [room, setRoom] = useState<RoomState | null>(session.room), [error, setError] = useState(''), [qr, setQr] = useState('');
  const [keys, setKeys] = useState([false, false]), [count, setCount] = useState<number | null>(null), [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let live = true;
    const on = (r: RoomState | null) => { setRoom(r); if (!r) onClosed?.(); };
    session.onRoom.add(on);
    session.openRoom().then((l) => live && (setRoom(session.room), setError(''), void QR.toString(controllerUrl(l.code), { type: 'svg', margin: 1, errorCorrectionLevel: 'M', color: { dark: '#14224a', light: '#ffffff' } }).then((s) => live && setQr(s))))
      .catch((e: Error) => live && setError(e.message === 'rate-limited' ? t('Too many rooms created from this connection. Wait a minute and try again.', 'Demasiadas salas desde esta conexión. Espera un minuto e inténtalo de nuevo.') : t('The room server did not answer. Check your connection and try again. You can still play with the keyboard.', 'El servidor de salas no respondió. Revisa tu conexión e inténtalo de nuevo. Mientras tanto puedes jugar con el teclado.')));
    return () => { live = false; session.onRoom.delete(on); };
  }, [attempt]);

  const seats = Array.from({ length: needed }, (_, i) => room?.players.find((p) => p.slot === i));
  const ok = seats.every((s, i) => keys[i] || (s?.connected && s.ready));
  useEffect(() => {
    if (!ok) { setCount(null); return; }
    let n = 3; setCount(n); sound.tick();
    const id = setInterval(() => {
      n--; if (n > 0) { setCount(n); sound.tick(); return; }
      clearInterval(id); sound.tick(true);
      onStart(seats.map((_, i) => (keys[i] ? 'keyboard' : 'phone')));
    }, 850);
    return () => clearInterval(id);
  }, [ok]);

  if (error) return <div className="notice" role="alert"><p>{error}</p><div className="row"><button className="btn" onClick={() => { setError(''); setAttempt(attempt + 1); }}>{t('Try again', 'Reintentar')}</button>{!keys.every(Boolean) && <button className="btn ghost" onClick={() => onStart(Array(needed).fill('keyboard'))}>{t('Play with keyboard', 'Jugar con teclado')}</button>}</div></div>;
  const code = session.link?.code ?? '';
  const url = code ? controllerUrl(code) : '';
  return (
    <div className="lobby">
      <div className="lobby-code">
        <div className="qr" role="img" aria-label={t('QR code to connect a phone', 'Código QR para conectar un celular')} dangerouslySetInnerHTML={{ __html: qr }} />
        <p className="code" aria-label={t('Room code', 'Código de sala')}>{code || '.....'}</p>
        <p className="url">{url.replace(/^https?:\/\//, '').replace(/\?.*/, '')}</p>
        {url.startsWith('http:') && <p className="warn">{t('This address is not secure (http), so phones will block motion sensors. Deploy the game to get an https address.', 'Esta dirección no es segura (http), así que los celulares bloquearán los sensores. Despliega el juego para tener una dirección https.')}</p>}
      </div>
      <div className="lobby-side">
        <ol className="steps"><li>{t('Scan the code with your phone camera', 'Escanea el código con la cámara del celular')}</li><li>{t('Allow motion and hold the phone still to calibrate', 'Permite el movimiento y mantén el celular quieto para calibrar')}</li><li>{t('Tap Ready', 'Toca Listo')}</li></ol>
        <ul className="seats">
          {seats.map((s, i) => (
            <li key={i} className={`seat p${i}${keys[i] || s?.ready ? ' ready' : ''}`}>
              <b>{s?.name || `${t('Player', 'Jugador')} ${i + 1}`}</b>
              <span>{keys[i] ? t('Keyboard', 'Teclado') : !s ? t('Waiting for a phone', 'Esperando un celular') : !s.connected ? t('Reconnecting', 'Reconectando') : s.ready ? t('Ready', 'Listo') : t('Getting ready', 'Preparándose')}</span>
              {s ? <button onClick={() => session.link?.kick(i)}>{t('Remove', 'Quitar')}</button>
                : <button onClick={() => setKeys(keys.map((k, j) => (j === i ? !k : k)))}>{keys[i] ? t('Use phone', 'Usar celular') : t('Use keyboard', 'Usar teclado')}</button>}
            </li>
          ))}
        </ul>
        {count !== null ? <p className="lobby-count" role="status">{t('Starting in', 'Empieza en')} {count}</p> : screen === 'multiplayer' && <button className="btn ghost" data-sound="back" onClick={() => { session.closeRoom(); onClosed?.(); }}>{t('Close room', 'Cerrar sala')}</button>}
      </div>
    </div>
  );
}
