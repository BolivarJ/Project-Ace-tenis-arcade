import { session } from '../game/session.ts';
import { useApp, usePrefs, useTr } from '../game/store.ts';

export function Hud() {
  const t = useTr(), { hud, callouts, paused, countdown, go } = useApp(), split = usePrefs((s) => s.split);
  const two = session.config.mode === 'versus';
  const big = callouts.find((c) => c.player === undefined);
  const hint = (i: number) => {
    if (hud.serving !== i || session.config.sources[i] === 'cpu') return null;
    const phone = session.config.sources[i] === 'phone';
    return phone ? t('Raise your phone to toss, then swing down', 'Levanta el celular para lanzar y golpea hacia abajo')
      : i === 1 && session.config.sources[0] === 'keyboard' ? t('Enter to toss, Enter again to serve', 'Enter para lanzar, Enter otra vez para sacar') : t('Space to toss, Space again to serve', 'Espacio para lanzar, Espacio otra vez para sacar');
  };
  return (
    <div className={`hud${two ? ` split ${split}` : ''}`} data-screen>
      {two && <div className="divider" aria-hidden />}
      {hud.training ? (
        <dl className="board training"><div><dt>{t('Score', 'Puntos')}</dt><dd>{hud.training.points}</dd></div><div><dt>{t('Streak', 'Racha')}</dt><dd>{hud.training.streak}</dd></div><div><dt>{t('Best', 'Mejor')}</dt><dd>{hud.training.best}</dd></div><div><dt>{t('Perfect', 'Perfectos')}</dt><dd>{hud.training.perfect}/{hud.training.hits}</dd></div></dl>
      ) : (
        <div className="board" aria-label={t('Score', 'Marcador')}>
          <table><tbody>{([0, 1] as const).map((i) => (
            <tr key={i} className={`p${i}`}>
              <th scope="row">{hud.names[i]}</th>
              <td className="srv">{hud.server === i && <i aria-label={t('serving', 'al saque')} />}</td>
              {hud.history.map((h, k) => <td key={k} className={h[i] > h[1 - i]! ? 'won' : 'lost'}>{h[i]}</td>)}
              <td>{hud.games[i]}</td><td className="pts" key={hud.points[i]}>{hud.points[i]}</td>
            </tr>))}</tbody></table>
          {hud.note && <p className="board-note" key={hud.note}>{hud.note}</p>}
        </div>
      )}
      {([0, 1] as const).slice(0, two ? 2 : 1).map((i) => {
        const c = callouts.find((x) => x.player === i), h = hint(i);
        return (
          <div key={i} className={`view v${i}`}>
            {two && <span className={`tag p${i}`}>{hud.names[i]}</span>}
            {c && <p key={c.id} className="call"><b>{c.text}</b>{c.sub && <span>{c.sub}</span>}</p>}
            {h && !paused && !countdown && <p className="hint">{hud.secondServe && <b>{t('Second serve. ', 'Segundo saque. ')}</b>}{h}</p>}
          </div>
        );
      })}
      <div aria-live="polite">{big && !paused && <p key={big.id} className="shout"><b>{big.text}</b>{big.sub && <span>{big.sub}</span>}</p>}</div>
      {countdown > 0 && <p key={countdown} className="shout count"><b>{countdown}</b></p>}
      {!paused && <button className="pause-btn" onClick={() => session.pause('user')}>{t('Pause', 'Pausa')}</button>}
      {paused && (
        <div className="overlay" role="dialog" aria-modal="true" aria-label={t('Pause', 'Pausa')}>
          <div className="pause">
            <h1>{paused === 'phone' ? t('A phone lost connection', 'Un celular perdió la conexión') : t('Paused', 'En pausa')}</h1>
            {paused === 'phone' && <p>{t('The match continues by itself when it reconnects. Keep the phone unlocked with the controller page open.', 'El partido sigue solo cuando se reconecte. Mantén el celular desbloqueado con la página del control abierta.')}</p>}
            {paused === 'user' && <button className="btn" autoFocus onClick={() => session.resume()}>{t('Resume', 'Continuar')}</button>}
            <button className="btn ghost" onClick={() => session.restart()}>{t('Restart match', 'Reiniciar partido')}</button>
            <button className="btn ghost" data-sound="back" onClick={() => { session.exit(); go('menu'); }}>{t('Leave match', 'Salir del partido')}</button>
          </div>
        </div>
      )}
    </div>
  );
}
