import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ApiError, label, specLabel } from '../lib/api';

export type Verdict = 'compatible' | 'conditional' | 'unknown' | 'incompatible';
const VERDICT_TEXT: Record<Verdict, string> = { compatible: 'Fits', conditional: 'Fits with kit', unknown: 'Data missing', incompatible: 'Does not fit' };

/** The punched hang-tag: the one shape every compatibility answer comes in. */
export const VerdictTag = ({ v, small }: { v: Verdict | string; small?: boolean }) => (
  <span className={`tag tag-${v}${small ? ' tag-sm' : ''}`} title={v}>
    <span className="tag-hole" aria-hidden />
    {VERDICT_TEXT[v as Verdict] ?? v}
  </span>
);

export const StatusPill = ({ s }: { s: string }) => <span className={`pill pill-${s}`}>{label(s)}</span>;

export const Page = ({ title, sub, actions, children }: { title: ReactNode; sub?: ReactNode; actions?: ReactNode; children: ReactNode }) => (
  <div className="page">
    <header className="page-head">
      <div>
        <h1>{title}</h1>
        {sub && <p className="page-sub">{sub}</p>}
      </div>
      {actions && <div className="page-actions">{actions}</div>}
    </header>
    {children}
  </div>
);

export const Panel = ({ title, actions, children, tone }: { title?: ReactNode; actions?: ReactNode; children: ReactNode; tone?: 'plain' | 'quiet' }) => (
  <section className={`panel${tone === 'quiet' ? ' panel-quiet' : ''}`}>
    {(title || actions) && (
      <div className="panel-head">
        {title && <h2>{title}</h2>}
        {actions && <div className="panel-actions">{actions}</div>}
      </div>
    )}
    {children}
  </section>
);

export const ErrorBox = ({ error }: { error: unknown }) => {
  if (!error) return null;
  const e = error as any;
  const lines = e instanceof ApiError ? e.lines : [];
  const conn = !(e instanceof ApiError) && /fetch|network/i.test(String(e?.message));
  return (
    <div className="error" role="alert">
      <strong>{conn ? 'Cannot reach the API.' : e.message}</strong>
      {conn && <p>Start it with <code>npm run dev</code> in the repo root (port 3000), then reload.</p>}
      {e instanceof ApiError && e.status === 401 && <p>Add your API key in <Link to="/settings">Settings</Link>.</p>}
      {lines.length > 0 && <ul>{lines.map((l, i) => <li key={i}>{l}</li>)}</ul>}
    </div>
  );
};

export const Loading = () => <div className="loading" aria-busy>Loading…</div>;
export const Empty = ({ children }: { children: ReactNode }) => <div className="empty">{children}</div>;

/** Render nested spec objects as a readable definition list. */
export const SpecTable = ({ specs, highlight = [] }: { specs: Record<string, any>; highlight?: string[] }) => {
  const rows: [string, string][] = [];
  const walk = (o: any, prefix: string) => {
    Object.entries(o ?? {}).forEach(([k, v]) => {
      const p = prefix ? `${prefix}.${k}` : k;
      if (v && typeof v === 'object' && !Array.isArray(v)) walk(v, p);
      else if (Array.isArray(v) && v.some((x) => x && typeof x === 'object')) v.forEach((x, i) => (typeof x === 'object' ? walk(x, `${p}[${i}]`) : rows.push([`${p}[${i}]`, String(x)])));
      else rows.push([p, Array.isArray(v) ? v.join(', ') : String(v)]);
    });
  };
  walk(specs, '');
  const missing = highlight.filter((h) => !rows.some(([k]) => k === h));
  if (!rows.length && !missing.length) return <Empty>No specifications recorded.</Empty>;
  return (
    <dl className="specs">
      {rows.map(([k, v]) => (
        <div key={k} className="spec-row"><dt title={k}>{specLabel(k)}</dt><dd>{v}</dd></div>
      ))}
      {missing.map((k) => (
        <div key={k} className="spec-row spec-missing"><dt title={k}>{specLabel(k)}</dt><dd>missing</dd></div>
      ))}
    </dl>
  );
};

type Finding = { verdict: Verdict; code: string; message: string; requires?: string[] };
type Check = { connection?: string; rule?: string; label?: string; slots: string[]; verdict: Verdict; findings: Finding[] };

/** Connection + build-rule results, worst first, with adapters called out. */
export const Checks = ({ checks, onlyProblems }: { checks: Check[]; onlyProblems?: boolean }) => {
  const order = ['incompatible', 'unknown', 'conditional', 'compatible'];
  const list = [...checks].filter((c) => !onlyProblems || c.verdict !== 'compatible').sort((a, b) => order.indexOf(a.verdict) - order.indexOf(b.verdict));
  if (!list.length) return <Empty>{onlyProblems ? 'No problems found.' : 'No connections to check yet.'}</Empty>;
  return (
    <ul className="checks">
      {list.map((c, i) => (
        <li key={i} className={`check check-${c.verdict}`}>
          <div className="check-head">
            <VerdictTag v={c.verdict} small />
            <span className="check-name">{c.label ?? label(c.rule ?? c.connection)}</span>
            <span className="check-slots">{c.slots.map(label).join(' ↔ ')}</span>
          </div>
          <ul className="findings">
            {c.findings.map((f, j) => (
              <li key={j} className={`finding finding-${f.verdict}`}>
                {f.message}
                {f.requires?.length ? <span className="requires">Needs: {f.requires.join('; ')}</span> : null}
              </li>
            ))}
          </ul>
        </li>
      ))}
    </ul>
  );
};

/** JSON editor that validates as you type and hands back parsed values. */
export const JsonEditor = ({ value, onChange, rows = 12, id }: { value: string; onChange: (text: string, parsed: any | undefined) => void; rows?: number; id?: string }) => {
  const [err, setErr] = useState<string | null>(null);
  return (
    <div className="json">
      <textarea
        id={id}
        spellCheck={false}
        rows={rows}
        value={value}
        onChange={(e) => {
          const t = e.target.value;
          try { const p = t.trim() ? JSON.parse(t) : {}; setErr(null); onChange(t, p); } catch (x) { setErr((x as Error).message); onChange(t, undefined); }
        }}
      />
      {err && <div className="json-err">{err}</div>}
    </div>
  );
};

export const Modal = ({ open, onClose, title, children, wide }: { open: boolean; onClose: () => void; title: string; children: ReactNode; wide?: boolean }) => {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog ref={ref} className={`modal${wide ? ' modal-wide' : ''}`} onClose={onClose} onCancel={onClose}>
      <div className="modal-head">
        <h2>{title}</h2>
        <button className="btn-icon" onClick={onClose} aria-label="Close">×</button>
      </div>
      <div className="modal-body">{open && children}</div>
    </dialog>
  );
};

export const Field = ({ label: l, children, hint }: { label: string; children: ReactNode; hint?: ReactNode }) => (
  <label className="field">
    <span className="field-label">{l}</span>
    {children}
    {hint && <span className="field-hint">{hint}</span>}
  </label>
);

/** Button that runs an async action, shows busy state and reports errors upward. */
export const Action = ({ onRun, children, kind = 'secondary', disabled, title }: { onRun: () => Promise<unknown>; children: ReactNode; kind?: 'primary' | 'secondary' | 'danger' | 'ghost'; disabled?: boolean; title?: string }) => {
  const [busy, setBusy] = useState(false);
  return (
    <button className={`btn btn-${kind}`} disabled={disabled || busy} title={title} onClick={async () => { setBusy(true); try { await onRun(); } finally { setBusy(false); } }}>
      {busy ? 'Working…' : children}
    </button>
  );
};
