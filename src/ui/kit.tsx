import { useEffect, useRef, type ReactNode } from 'react';
import { useApp, useTr } from '../game/store.ts';

export function Panel({ title, children, wide, back, foot }: { title: string; children: ReactNode; wide?: boolean; back?: () => void; foot?: ReactNode }) {
  const t = useTr(), go = useApp((s) => s.go), ref = useRef<HTMLHeadingElement>(null);
  useEffect(() => ref.current?.focus({ preventScroll: true }), []);
  return (
    <main className={`panel${wide ? ' panel-wide' : ''}`} data-screen>
      <header className="panel-head">
        <button className="btn-back" data-back data-sound="back" onClick={back ?? (() => go('menu'))}>{t('Back', 'Volver')}</button>
        <h1 tabIndex={-1} ref={ref}>{title}</h1>
      </header>
      <div className="panel-body">{children}</div>
      {foot && <footer className="panel-foot">{foot}</footer>}
    </main>
  );
}
export function Choice<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: { id: T; label: string; note?: string }[]; onChange: (v: T) => void }) {
  return (
    <fieldset className="choice">
      <legend>{label}</legend>
      <div className="choice-row">
        {options.map((o) => (
          <label key={o.id} className={o.id === value ? 'on' : ''}>
            <input type="radio" name={label} checked={o.id === value} onChange={() => onChange(o.id)} />
            <b>{o.label}</b>{o.note && <small>{o.note}</small>}
          </label>
        ))}
      </div>
    </fieldset>
  );
}
export function Toggle({ label, note, value, onChange }: { label: string; note?: string; value: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="toggle">
      <span><b>{label}</b>{note && <small>{note}</small>}</span>
      <input type="checkbox" role="switch" checked={value} onChange={(e) => onChange(e.target.checked)} />
    </label>
  );
}
