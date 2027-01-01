import { useEffect, useState } from 'react';
import { SWING_NAMES, type SwingType } from '../../shared/protocol.ts';
import { session } from '../game/session.ts';
import { tr } from '../game/store.ts';
import { perf } from '../game/perf.ts';

const f = (v: number | null | undefined, d = 1) => (v == null ? tr('not measured', 'sin medir') : v.toFixed(d));
/** F2 or ?debug. Shows measurements only; anything not yet measured says so. */
export function Diagnostics() {
  const [, tick] = useState(0);
  useEffect(() => { const i = setInterval(() => tick((n) => n + 1), 250); return () => clearInterval(i); }, []);
  const seats = [...(session.link?.seats ?? [])];
  return (
    <aside className="diag">
      <h2>{tr('Diagnostics', 'Diagnóstico')}</h2>
      <p>{f(perf.fps, 0)} fps, {f(perf.frameMs)} {tr('ms/frame', 'ms/cuadro')}, {f(perf.cpuMs)} {tr('ms CPU render', 'ms de CPU')}</p>
      <p>{perf.calls} {tr('draw calls', 'dibujos')}, {(perf.triangles / 1000).toFixed(0)}k {tr('triangles, quality', 'triángulos, calidad')} {perf.tier || '-'}</p>
      <p>{tr('Phase', 'Fase')} {session.match.phase}, {tr('ball spin', 'efecto')} {session.match.ball.spin.toFixed(2)}</p>
      {!seats.length && <p>{tr('No phones connected.', 'No hay celulares conectados.')}</p>}
      {seats.map(([slot, s]) => (
        <table key={slot}><caption>{tr('Player', 'Jugador')} {slot + 1}: {session.link!.transport(slot)}</caption><tbody>
          <tr><th>RTT</th><td>{f(s.stats.rtt)} ms</td><th>{tr('Jitter', 'Variación')}</th><td>{f(s.stats.rtt === null ? null : s.stats.jitter)} ms</td></tr>
          <tr><th>{tr('Received', 'Recibidos')}</th><td>{s.stats.received}</td><th>{tr('Rate', 'Frecuencia')}</th><td>{f(s.stats.rate, 0)}/s</td></tr>
          <tr><th>{tr('Sent', 'Enviados')}</th><td>{s.stats.sent}</td><th>{tr('Lost (pose)', 'Perdidos (pose)')}</th><td>{s.stats.lost}</td></tr>
        </tbody></table>
      ))}
      {session.traces.length > 0 && <table><caption>{tr('Last swings', 'Últimos golpes')}</caption><thead><tr><th>{tr('Player', 'Jugador')}</th><th>{tr('Type', 'Tipo')}</th><th>{tr('Detect ms', 'Detección ms')}</th><th>½RTT ms</th><th>{tr('To sim ms', 'A juego ms')}</th><th>{tr('To frame ms', 'A pantalla ms')}</th></tr></thead>
        <tbody>{session.traces.slice(-6).reverse().map((t, i) => <tr key={i}><td>{t.slot + 1}</td><td>{SWING_NAMES[t.type as SwingType]}</td><td>{f(t.ageMs)}</td><td>{f(t.rtt === null ? null : t.rtt / 2)}</td><td>{f(t.toSimMs, 2)}</td><td>{f(t.toFrameMs)}</td></tr>)}</tbody></table>}
    </aside>
  );
}
