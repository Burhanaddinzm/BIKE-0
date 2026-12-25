import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ApiError, label, specLabel } from '../lib/api';
import { useRegistry } from '../lib/context';
import { PART_WORD, SPEC_NAME, specHelp, STATUS_HELP, VALUE_TEXT, VERDICT_HELP } from '../lib/glossary';
import { useExpert } from '../lib/view';

export type Verdict = 'compatible' | 'conditional' | 'unknown' | 'incompatible';
const VERDICT_TEXT: Record<Verdict, string> = { compatible: 'Fits', conditional: 'Fits with kit', unknown: 'Data missing', incompatible: 'Does not fit' };

/** The punched hang-tag: the one shape every compatibility answer comes in. */
export const VerdictTag = ({ v, small }: { v: Verdict | string; small?: boolean }) => (
  <span className={`tag tag-${v}${small ? ' tag-sm' : ''}`} title={VERDICT_HELP[v] ?? v}>
    <span className="tag-hole" aria-hidden />
    {VERDICT_TEXT[v as Verdict] ?? v}
  </span>
);

/** For a check that had nothing to look at: these two parts don't touch. Not a verdict, and never green. */
export const NothingTag = ({ small }: { small?: boolean }) => (
  <span className={`tag tag-na${small ? ' tag-sm' : ''}`} title="These two parts don’t meet on this bike, so there was nothing to compare.">
    <span className="tag-hole" aria-hidden />
    Nothing to check
  </span>
);

export const StatusPill = ({ s }: { s: string }) => <span className={`pill pill-${s}`} title={STATUS_HELP[s]}>{label(s)}</span>;

/**
 * A word with an explanation that opens on hover or keyboard focus (and on tap, via focus).
 * Without children it renders a small "?" marker after the preceding text.
 */
export const Hint = ({ text, children }: { text?: string; children?: ReactNode }) => {
  const id = useId();
  if (!text) return <>{children}</>;
  return (
    <span className={children ? 'term' : 'hint'} tabIndex={0} aria-describedby={id}>
      {children ?? <span aria-hidden>?</span>}
      {!children && <span className="sr-only">What is this?</span>}
      <span role="tooltip" id={id} className="hint-pop">{text}</span>
    </span>
  );
};

/** Technical content: shown inline in Expert view, folded behind a summary line in Simple view. */
export const Advanced = ({ children, summary = 'Technical details' }: { children: ReactNode; summary?: string }) =>
  useExpert() ? <>{children}</> : <details className="advanced"><summary>{summary}</summary><div className="advanced-body">{children}</div></details>;

/** Content that only makes sense to someone reading raw specs. */
export const ExpertOnly = ({ children }: { children: ReactNode }) => (useExpert() ? <>{children}</> : null);

/**
 * Standard codes ("ZS44", "SQUARE_TAPER_JIS", 622) → the registry's human label, where one exists.
 * Only code-like values (with capitals) are looked up across all tables: plain words such as "none"
 * or "open" mean different things under different keys, so those use VALUE_TEXT by key.
 */
const KEY_TABLE: Record<string, string> = {
  rearDerailleurMount: 'RD_MOUNT_FRAME', 'frontDerailleurMount.type': 'FD_MOUNT', rearDropout: 'REAR_DROPOUT',
  hubGearing: 'HUB_GEARING', freehub: 'FREEHUB', discMount: 'ROTOR_MOUNT', brakeType: 'BRAKE_TYPE',
  'rearBrakeMounts.type': 'FRAME_BRAKE_MOUNT', 'brakeMounts.type': 'FRAME_BRAKE_MOUNT',
};

export const useStandardLabel = () => {
  const reg = useRegistry();
  return useMemo(() => {
    const byValue = new Map<string, string>();
    const bsd = reg?.standards?.WHEEL_BSD ?? {};
    Object.entries(reg?.standards ?? {}).forEach(([name, table]) => {
      if (name === 'WHEEL_BSD') return; // numbers only mean a wheel size under a bsd key
      Object.entries(table).forEach(([code, text]) => { if (/[A-Z]/.test(code) && !byValue.has(code)) byValue.set(code, text); });
    });
    const tables = reg?.standards ?? {};
    const one = (path: string, v: string) => {
      const clean = path.replace(/\[\d+\]/g, '');
      const key = clean.split('.').pop()!;
      const table = KEY_TABLE[clean] ?? KEY_TABLE[key];
      return VALUE_TEXT[`${key}:${v}`] ?? (table ? tables[table]?.[v] : undefined) ?? (/[A-Z]/.test(v) ? byValue.get(v) : VALUE_TEXT[v]);
    };
    return (path: string, value: unknown): string | undefined => {
      if (/bsd/i.test(path)) return String(value).split(', ').map((v) => bsd[v] ? `${bsd[v]} (${v})` : v).join(', ');
      if (typeof value === 'boolean') return value ? 'Yes' : 'No';
      const parts = String(value).split(', ');
      const out = parts.map((v) => one(path, v));
      return out.some(Boolean) ? out.map((o, i) => o ?? parts[i]).join(', ') : undefined;
    };
  }, [reg]);
};

/** Spec path → label: plain name in Simple view where one exists, the generated label otherwise. */
export const useSpecName = () => {
  const expert = useExpert();
  return (path: string) => (!expert && SPEC_NAME[path.replace(/\[\d+\]/g, '')]) || specLabel(path);
};

/**
 * The rules write for mechanics: spec paths ("Missing data: seatpost.dropper") and standard codes ("HOLLOWTECH_II",
 * "BSD 622"). Simple view says "Not known yet: dropper post or not (seatpost)", "Shimano Hollowtech II (24mm)" and
 * '700c / 29" (622)'. Expert view gets the message as it is.
 */
export const usePlainMessage = () => {
  const reg = useRegistry();
  const expert = useExpert();
  return useMemo(() => {
    if (expert) return (m: string) => m;
    const names = new Map<string, string>();
    Object.values(reg?.standards ?? {}).forEach((table) => Object.entries(table).forEach(([code, text]) => { if (/[A-Z]{2}|_/.test(code) && !names.has(code)) names.set(code, text); }));
    const size = (n: string) => { const s = reg?.standards?.WHEEL_BSD?.[n]; return s ? `${s} (${n})` : `BSD ${n}`; };
    return (m: string) => m
      .replace(/\b([a-z_]+)\.([a-z][A-Za-z0-9]*(?:\.[A-Za-z0-9]+)*)/g, (_, who: string, path: string) => {
        const name = SPEC_NAME[path] ?? specLabel(path);
        return `${name.replace(/^[A-Z](?=[a-z])/, (c) => c.toLowerCase())} (${PART_WORD[who] ?? who.replace(/_/g, ' ')})`;
      })
      .replace(/^Missing data:/, 'Not known yet:')
      .replace(/\bBSD (\d{3}(?:\/\d{3})*)/g, (_, list: string) => list.split('/').map(size).join(' or '))
      .replace(/\b[A-Za-z0-9]+(?:_[A-Za-z0-9]+)+\b|\b[A-Z]{2}[A-Z0-9]*\b/g, (code) => names.get(code) ?? code)
      .replace(/^[a-z]/, (c) => c.toUpperCase());
  }, [reg, expert]);
};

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
      {conn && <p>Check that the server is running (<code>docker compose ps</code>, or <code>npm run dev</code> if you started it by hand), then reload this page.</p>}
      {e instanceof ApiError && e.status === 401 && <p>Add your API key in <Link to="/settings">Settings</Link>.</p>}
      {lines.length > 0 && <ul>{lines.map((l, i) => <li key={i}>{l}</li>)}</ul>}
    </div>
  );
};

export const Loading = () => <div className="loading" aria-busy>Loading…</div>;
export const Empty = ({ children }: { children: ReactNode }) => <div className="empty">{children}</div>;

/**
 * Render nested spec objects as a readable definition list.
 * Simple view: plain labels with explanations, standard codes translated. Expert view adds the raw
 * spec path and shows the raw code (its meaning on hover).
 */
export const SpecTable = ({ specs, highlight = [] }: { specs: Record<string, any>; highlight?: string[] }) => {
  const expert = useExpert();
  const std = useStandardLabel();
  const nameOf = useSpecName();
  const rows: [string, string, unknown][] = [];
  const walk = (o: any, prefix: string) => {
    Object.entries(o ?? {}).forEach(([k, v]) => {
      const p = prefix ? `${prefix}.${k}` : k;
      if (v && typeof v === 'object' && !Array.isArray(v)) walk(v, p);
      else if (Array.isArray(v) && v.some((x) => x && typeof x === 'object')) v.forEach((x, i) => (typeof x === 'object' ? walk(x, `${p}[${i}]`) : rows.push([`${p}[${i}]`, String(x), x])));
      else rows.push([p, Array.isArray(v) ? v.join(', ') : String(v), v]);
    });
  };
  walk(specs, '');
  const missing = highlight.filter((h) => !rows.some(([k]) => k === h));
  if (!rows.length && !missing.length) return <Empty>No specifications recorded.</Empty>;
  const name = (k: string) => (
    <dt>
      <Hint text={specHelp(k)}>{nameOf(k)}</Hint>
      {expert && <code className="spec-key">{k}</code>}
    </dt>
  );
  return (
    <dl className="specs">
      {rows.map(([k, v, raw]) => {
        const nice = std(k, Array.isArray(raw) ? raw.join(', ') : raw);
        return (
          <div key={k} className="spec-row">
            {name(k)}
            <dd title={expert ? nice : v}>{expert ? v : nice ?? (/^[a-z][a-z0-9_]*$/.test(v) ? label(v) : v)}</dd>
          </div>
        );
      })}
      {missing.map((k) => (
        <div key={k} className="spec-row spec-missing">{name(k)}<dd>{expert ? 'missing' : 'not known yet'}</dd></div>
      ))}
    </dl>
  );
};

type Finding = { verdict: Verdict; code: string; message: string; requires?: string[] };
type Check = { connection?: string; rule?: string; label?: string; slots: string[]; verdict: Verdict; findings: Finding[]; applies?: boolean };
/** False only for connections that say so: whole-bike rules that don't apply are not in the report at all. */
const applies = (c: Check) => c.applies !== false;

const ORDER = ['incompatible', 'unknown', 'conditional', 'compatible'];
const worst = (checks: Check[]): Verdict => (ORDER.find((v) => checks.some((c) => c.verdict === v)) ?? 'compatible') as Verdict;
const uniq = (xs: string[]) => [...new Set(xs)];

/** One sentence that answers "does it fit, and what do I need?" before any detail. */
export const CheckSummary = ({ checks: all }: { checks: Check[] }) => {
  const plain = usePlainMessage();
  const checks = all.filter(applies);
  if (!all.length) return null;
  if (!checks.length) {
    return (
      <div className="summary summary-na" role="status">
        <NothingTag />
        <p>These two don’t touch each other on the bike, so there is nothing to compare. That is not a “fits”: check each of them against the part between them.</p>
      </div>
    );
  }
  const w = worst(checks);
  const findings = checks.flatMap((c) => c.findings);
  const of = (v: Verdict) => uniq(findings.filter((f) => f.verdict === v).map((f) => f.message));
  const needs = uniq(findings.flatMap((f) => (f.verdict === 'conditional' ? f.requires ?? [] : [])));
  const text: Record<Verdict, ReactNode> = {
    compatible: 'Everything that was checked fits. Nothing extra needed.',
    conditional: <>It fits, with {needs.length ? <>these extras: <strong>{needs.join('; ')}</strong></> : 'a small extra part or job (see below)'}.</>,
    unknown: <>We can’t confirm a fit yet, because something isn’t known. {of('unknown').length > 0 && <span className="muted">{of('unknown').slice(0, 3).map(plain).join('; ')}.</span>}</>,
    incompatible: <>It does not fit: <strong>{of('incompatible').slice(0, 2).map(plain).join('; ')}</strong>{of('incompatible').length > 2 ? ` (and ${of('incompatible').length - 2} more)` : ''}.</>,
  };
  return (
    <div className={`summary summary-${w}`} role="status">
      <VerdictTag v={w} />
      <p>{text[w]}</p>
    </div>
  );
};

const CheckItem = ({ c, expert }: { c: Check; expert: boolean }) => {
  const plain = usePlainMessage();
  return (
    <li className={`check check-${applies(c) ? c.verdict : 'na'}`}>
      <div className="check-head">
        {applies(c) ? <VerdictTag v={c.verdict} small /> : <NothingTag small />}
        <span className="check-name">{c.label ?? label(c.rule ?? c.connection)}</span>
        <span className="check-slots">{c.slots.map(label).join(' ↔ ')}</span>
      </div>
      <ul className="findings">
        {c.findings.filter((f) => expert || c.verdict === 'compatible' || f.verdict !== 'compatible').map((f, j) => (
          <li key={j} className={`finding finding-${f.verdict}`}>
            {expert && <code className="finding-code" title={f.verdict}>{f.code}</code>}
            {plain(f.message)}
            {f.requires?.length ? <span className="requires">Needs: {f.requires.join('; ')}</span> : null}
          </li>
        ))}
      </ul>
    </li>
  );
};

/**
 * Connection + build-rule results, worst first, with adapters called out.
 * Simple view leads with a one-line answer and folds the connections that fit; Expert view lists
 * every check with its rule code.
 */
export const Checks = ({ checks, onlyProblems }: { checks: Check[]; onlyProblems?: boolean }) => {
  const expert = useExpert();
  const list = [...checks].filter((c) => !onlyProblems || c.verdict !== 'compatible')
    .sort((a, b) => Number(applies(b)) - Number(applies(a)) || ORDER.indexOf(a.verdict) - ORDER.indexOf(b.verdict));
  if (!list.length) return <Empty>{onlyProblems ? 'No problems found.' : 'No connections to check yet.'}</Empty>;
  if (expert) return <ul className="checks">{list.map((c, i) => <CheckItem key={i} c={c} expert />)}</ul>;
  const problems = list.filter((c) => c.verdict !== 'compatible');
  const fine = list.filter((c) => c.verdict === 'compatible' && applies(c));
  return (
    <div className="stack">
      {!onlyProblems && <CheckSummary checks={list} />}
      {problems.length > 0 && <ul className="checks">{problems.map((c, i) => <CheckItem key={i} c={c} expert={false} />)}</ul>}
      {fine.length > 0 && (
        <details className="advanced">
          <summary>{fine.length} connection{fine.length === 1 ? '' : 's'} that fit{fine.length === 1 ? 's' : ''}</summary>
          <ul className="checks advanced-body">{fine.map((c, i) => <CheckItem key={i} c={c} expert={false} />)}</ul>
        </details>
      )}
    </div>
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
