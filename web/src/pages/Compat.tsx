import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api, label, lower, qs, useApi } from '../lib/api';
import { useRegistry, useToast } from '../lib/context';
import { useExpert } from '../lib/view';
import { Checks, Empty, ErrorBox, Field, JsonEditor, Page, Panel, SpecTable, StatusPill, VerdictTag } from '../components/ui';
import { PartTypeSelect } from './Catalog';

/**
 * Check two parts: pick (or describe) two parts and get the answer as soon as both are set.
 * - The slot pair to check is worked out from the registry's connections, so a rear wheel is checked
 *   as a rear wheel against a cassette, and two parts that never touch are told so without a call.
 * - Catalog parts keep their id: the page link is shareable, unchecked data is flagged, and the
 *   compatibility graph offers alternatives that fit the other part.
 */

type Side = {
  partType: string;
  specs: any;
  specText: string;
  name?: string;
  catalogId?: string;
  specStatus?: string;
  source: 'catalog' | 'described' | 'typed';
};
type Registry = NonNullable<ReturnType<typeof useRegistry>>;
type Pair = { a: string; b: string; label: string };

const fromCatalog = (p: any): Side => ({
  partType: p.partType, specs: p.specs, specText: JSON.stringify(p.specs, null, 2),
  name: `${p.brand} ${p.model}`, catalogId: p.id, specStatus: p.specStatus, source: 'catalog',
});

const slotsOf = (reg: Registry | null | undefined, type: string) => reg?.partTypes.find((t) => t.type === type)?.slots ?? [];

/** Every (slotA, slotB) the two part types can meet at, one entry per slot pair. */
const pairsFor = (reg: Registry | null | undefined, ta: string, tb: string): Pair[] => {
  const sa = slotsOf(reg, ta), sb = slotsOf(reg, tb);
  const out = new Map<string, Pair>();
  for (const c of reg?.connections ?? []) {
    if (sa.includes(c.a) && sb.includes(c.b)) out.set(`${c.a}|${c.b}`, { a: c.a, b: c.b, label: `${label(c.a)} ↔ ${label(c.b)}` });
    if (sa.includes(c.b) && sb.includes(c.a)) out.set(`${c.b}|${c.a}`, { a: c.b, b: c.a, label: `${label(c.b)} ↔ ${label(c.a)}` });
  }
  return [...out.values()];
};

/** Part types that connect to a given part type, for the picker's filter. */
const connectsTo = (reg: Registry | null | undefined, type: string) => {
  const mine = slotsOf(reg, type);
  const other = new Set<string>();
  for (const c of reg?.connections ?? []) {
    if (mine.includes(c.a)) other.add(c.b);
    if (mine.includes(c.b)) other.add(c.a);
  }
  return (reg?.partTypes ?? []).filter((t) => t.slots.some((s) => other.has(s))).map((t) => t.type);
};

// ── recent checks (per browser) ──
const RECENT = 'bike0.compat.recent';
type Recent = { a: string; b: string; an: string; bn: string };
const readRecent = (): Recent[] => { try { return JSON.parse(localStorage.getItem(RECENT) ?? '[]'); } catch { return []; } };
const pushRecent = (r: Recent) => {
  const next = [r, ...readRecent().filter((x) => !(x.a === r.a && x.b === r.b))].slice(0, 6);
  try { localStorage.setItem(RECENT, JSON.stringify(next)); } catch { /* storage unavailable */ }
  return next;
};

// ───────────────────────────── one side ─────────────────────────────

const Picker = ({ types, onPick, autoFocus }: { types: string[] | null; onPick: (p: any) => void; autoFocus?: boolean }) => {
  const reg = useRegistry();
  const choices = types ?? (reg?.partTypes ?? []).map((t) => t.type);
  const [q, setQ] = useState('');
  const [type, setType] = useState('');
  useEffect(() => { if (type && types && !types.includes(type)) setType(''); }, [types, type]);
  const box = useRef<HTMLInputElement>(null);
  useEffect(() => { if (autoFocus) box.current?.focus(); }, [autoFocus]);
  const { data, loading } = useApi<{ items: any[] }>(q.trim().length >= 2 || type ? `/v1/catalog-parts${qs({ search: q.trim() || undefined, partType: type || undefined, limit: 15 })}` : null);
  const items = (data?.items ?? []).filter((p) => !types || types.includes(p.partType));
  return (
    <div className="stack">
      <div className="picker-bar">
        <input ref={box} type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Brand, model or part number" aria-label="Search the catalog" />
        <select value={type} onChange={(e) => setType(e.target.value)} aria-label="Kind of part">
          <option value="">{types ? 'Any kind that connects' : 'Any kind of part'}</option>
          {choices.map((t) => <option key={t} value={t}>{label(t)}</option>)}
        </select>
      </div>
      {types && <p className="small muted" style={{ margin: 0 }}>Only parts that connect to the other part are listed.</p>}
      {loading && <p className="small muted" style={{ margin: 0 }}>Searching…</p>}
      {!loading && (q.trim().length >= 2 || type) && items.length === 0 && <Empty>No matching catalog part{types ? ' that connects to the other part' : ''}. Try fewer words, or describe it instead.</Empty>}
      {items.length > 0 && (
        <ul className="pick-list">
          {items.map((p) => (
            <li key={p.id}>
              <button className="pick" onClick={() => onPick(p)}>
                <span><span className="cell-main">{p.brand} {p.model}</span><span className="cell-sub">{label(p.partType)}{p.modelCode ? `, ${p.modelCode}` : ''}</span></span>
                <StatusPill s={p.specStatus} />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};

/**
 * "Not in the catalog?" Describe it in words; the part reader turns it into a part type and specs. When the words fit a
 * catalog part without naming it for certain ("27.2 seatpost": a dropper or not?), the person decides, not us.
 */
const Describe = ({ onRead }: { onRead: (s: Side, note: string) => void }) => {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<unknown>(null);
  const [read, setRead] = useState<{ typed: Side; matches: any[] } | null>(null);
  const useTyped = (s: Side) => onRead(s, 'Read from your description. Anything it didn’t say stays unknown.');
  const run = async () => {
    setBusy(true); setErr(null); setRead(null);
    try {
      const s = (await api.post('/v1/categorize', { text })).suggestion;
      const matches: any[] = s.catalogMatches ?? [];
      const pick = matches.find((m) => m.id === s.catalogPick?.id);
      if (pick) { onRead(fromCatalog(pick), `Matched to the catalog part ${pick.brand} ${pick.model}.`); return; }
      if (!s.partType) { setErr(new Error('Couldn’t tell what kind of part that is. Add the part type, e.g. “27.2 seatpost” or “BSA 68mm bottom bracket”.')); return; }
      const typed: Side = { partType: s.partType, specs: s.specs ?? {}, specText: JSON.stringify(s.specs ?? {}, null, 2), name: text.trim(), source: 'described' };
      if (matches.length) setRead({ typed, matches: matches.slice(0, 4) }); else useTyped(typed);
    } catch (e) { setErr(e); } finally { setBusy(false); }
  };
  const one = read?.matches.length === 1;
  return (
    <div className="stack">
      <div className="picker-bar">
        <input value={text} onChange={(e) => { setText(e.target.value); setRead(null); }} onKeyDown={(e) => { if (e.key === 'Enter' && text.trim().length >= 3) void run(); }} placeholder="e.g. 31.6 seatpost, or Shimano HG50 8 speed 11-32 cassette" aria-label="Describe the part" autoFocus />
        <button className="btn btn-secondary" disabled={busy || text.trim().length < 3} onClick={run}>{busy ? 'Reading…' : 'Read it'}</button>
      </div>
      <ErrorBox error={err} />
      {read && (
        <>
          <p className="small" style={{ margin: 0 }}><strong>Is it {one ? 'this one' : 'one of these'}?</strong> We know {one ? 'its' : 'their'} full specs, so the answer will be better.</p>
          <ul className="pick-list">
            {read.matches.map((p) => (
              <li key={p.id}>
                <button className="pick" onClick={() => onRead(fromCatalog(p), 'You picked this from what you described.')}>
                  <span><span className="cell-main">{p.brand} {p.model}</span><span className="cell-sub">{label(p.partType)}{p.modelCode ? `, ${p.modelCode}` : ''}</span></span>
                  <StatusPill s={p.specStatus} />
                </button>
              </li>
            ))}
          </ul>
          <button className="btn btn-ghost" style={{ alignSelf: 'flex-start' }} onClick={() => useTyped(read.typed)}>{one ? 'No' : 'None of these'}: use only what I typed</button>
        </>
      )}
    </div>
  );
};

const SideCard = ({ title, side, onChange, onClear, otherType, next }: {
  title: string; side: Side | null; onChange: (s: Side) => void; onClear: () => void; otherType?: string; next: boolean;
}) => {
  const reg = useRegistry();
  const expert = useExpert();
  const [mode, setMode] = useState<'pick' | 'describe' | 'type' | null>(side ? null : 'pick');
  const [opened, setOpened] = useState(false); // by a click, so the search box may take the cursor
  const open = (m: 'pick' | 'describe' | 'type') => { setOpened(true); setMode(m); };
  const [note, setNote] = useState('');
  // A side filled from outside (shared link, swap, "check this one") closes the picker; clearing opens it.
  useEffect(() => { setMode(side ? null : 'pick'); }, [side?.catalogId, side?.name, side?.partType]); // eslint-disable-line react-hooks/exhaustive-deps
  const types = useMemo(() => (otherType ? connectsTo(reg, otherType) : null), [reg, otherType]);
  const done = (s: Side, n = '') => { onChange(s); setNote(n); setMode(null); setOpened(false); };

  const tabs = (
    <div className="seg" role="group" aria-label="How to choose this part" style={{ alignSelf: 'flex-start' }}>
      <button aria-pressed={mode === 'pick'} onClick={() => open('pick')}>From catalog</button>
      <button aria-pressed={mode === 'describe'} onClick={() => open('describe')}>Describe it</button>
      {expert && <button aria-pressed={mode === 'type'} onClick={() => open('type')}>Type specs</button>}
    </div>
  );

  return (
    <Panel title={title} actions={side && !mode ? <div className="row"><button className="btn btn-ghost" onClick={() => open('pick')}>Change</button><button className="btn btn-ghost" onClick={onClear}>Clear</button></div> : undefined}>
      {mode ? (
        <div className="stack">
          {tabs}
          {mode === 'pick' && <Picker types={types} onPick={(p) => done(fromCatalog(p))} autoFocus={next || opened} />}
          {mode === 'describe' && <Describe onRead={done} />}
          {mode === 'type' && (
            <TypeSpecs initial={side} onDone={(s) => done(s)} />
          )}
          {side && <button className="btn btn-ghost" style={{ alignSelf: 'flex-start' }} onClick={() => setMode(null)}>Keep the current part</button>}
        </div>
      ) : side && (
        <div className="stack">
          <div>
            <div className="side-name">{side.catalogId ? <Link to={`/catalog/${side.catalogId}`}>{side.name}</Link> : (side.name ?? 'Typed specs')}</div>
            <div className="row small muted">
              <span>{label(side.partType)}</span>
              {side.specStatus && <StatusPill s={side.specStatus} />}
              {side.source === 'described' && <span className="pill">From your description</span>}
              {side.source === 'typed' && <span className="pill">Typed specs</span>}
            </div>
            {note && <p className="small muted" style={{ margin: '6px 0 0' }}>{note}</p>}
          </div>
          <details className="advanced" open={expert}>
            <summary>Specs ({Object.keys(side.specs ?? {}).length})</summary>
            <div className="advanced-body">
              <SpecTable specs={side.specs ?? {}} highlight={side.source === 'catalog' ? [] : reg?.partTypes.find((t) => t.type === side.partType)?.requiredFields ?? []} />
            </div>
          </details>
          {expert && (
            <details className="advanced">
              <summary>Try a what-if: edit these specs</summary>
              <div className="advanced-body">
                <JsonEditor value={side.specText} rows={10} onChange={(t, p) => { if (p !== undefined) onChange({ ...side, specText: t, specs: p, source: side.source === 'catalog' ? 'typed' : side.source, name: side.name ? `${side.name.replace(/ \(edited\)$/, '')} (edited)` : side.name, catalogId: undefined, specStatus: undefined }); }} />
              </div>
            </details>
          )}
        </div>
      )}
    </Panel>
  );
};

const TypeSpecs = ({ initial, onDone }: { initial: Side | null; onDone: (s: Side) => void }) => {
  const [type, setType] = useState(initial?.partType ?? 'frame');
  const [text, setText] = useState(initial?.specText ?? '{}');
  const [specs, setSpecs] = useState<any>(initial?.specs ?? {});
  return (
    <div className="stack">
      <Field label="Part type"><PartTypeSelect value={type} onChange={setType} /></Field>
      <Field label="Specs (JSON)"><JsonEditor value={text} rows={8} onChange={(t, p) => { setText(t); setSpecs(p); }} /></Field>
      <button className="btn btn-secondary" style={{ alignSelf: 'flex-start' }} disabled={specs === undefined} onClick={() => onDone({ partType: type, specs, specText: text, name: `Typed ${lower(type)}`, source: 'typed' })}>Use these specs</button>
    </div>
  );
};

// ───────────────────────────── alternatives ─────────────────────────────

/** Catalog parts that could take the other part's place next to `anchor`: they pass every check between these two slots. */
const Alternatives = ({ anchor, wantType, slots, current, onUse }: { anchor: Side; wantType: string; slots: { mine: string; theirs: string }; current?: string; onUse: (id: string) => void }) => {
  const [stockOnly, setStockOnly] = useState(false);
  const [fitsOnly, setFitsOnly] = useState(false);
  const { data, loading } = useApi<any[]>(anchor.catalogId ? `/v1/catalog-parts/${anchor.catalogId}/neighbours` : null);
  const uniq = (data ?? [])
    .filter((r) => r.slot === slots.mine && r.neighbour_slot === slots.theirs && r.part_type === wantType && r.id !== current)
    .filter((r) => !stockOnly || r.in_stock > 0)
    .filter((r) => !fitsOnly || r.verdict === 'compatible')
    .sort((x, y) => (y.in_stock > 0 ? 1 : 0) - (x.in_stock > 0 ? 1 : 0) || (x.verdict === 'compatible' ? 0 : 1) - (y.verdict === 'compatible' ? 0 : 1));
  if (!anchor.catalogId) return <p className="small muted">Pick {anchor.name ? 'that part' : 'a part'} from the catalog to see alternatives.</p>;
  return (
    <div className="stack">
      <div className="row small">
        <label className="row"><input type="checkbox" checked={stockOnly} onChange={(e) => setStockOnly(e.target.checked)} /> In stock only</label>
        <label className="row"><input type="checkbox" checked={fitsOnly} onChange={(e) => setFitsOnly(e.target.checked)} /> No extra parts needed</label>
      </div>
      {loading ? <p className="small muted">Looking…</p> : uniq.length === 0 ? (
        <Empty>No other {lower(wantType)} in the catalog is known to fit{stockOnly || fitsOnly ? ' with these filters' : ''}. Only parts with complete specs are compared.</Empty>
      ) : (
        <table>
          <tbody>
            {uniq.slice(0, 25).map((r) => (
              <tr key={r.id}>
                <td><span className="cell-main">{r.brand} {r.model}</span><div className="cell-sub">{r.model_code ?? ''}{r.requires?.length ? `${r.model_code ? ' · ' : ''}needs ${r.requires.join('; ')}` : ''}</div></td>
                <td><VerdictTag v={r.verdict} small /></td>
                <td className="small">{r.in_stock > 0 ? <strong>{r.in_stock} in stock</strong> : <span className="muted">none in stock</span>}</td>
                <td><StatusPill s={r.spec_status} /></td>
                <td><button className="btn btn-secondary" onClick={() => onUse(r.id)}>Check this one</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {uniq.length > 25 && <p className="small muted">Showing 25 of {uniq.length}. Use the filters to narrow it down.</p>}
    </div>
  );
};

// ───────────────────────────── page ─────────────────────────────

export const CompatTool = () => {
  const reg = useRegistry();
  const expert = useExpert();
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const [a, setA] = useState<Side | null>(null);
  const [b, setB] = useState<Side | null>(null);
  const [pairKey, setPairKey] = useState('');
  const [res, setRes] = useState<any>(null);
  const [err, setErr] = useState<unknown>(null);
  const [checking, setChecking] = useState(false);
  const [recent, setRecent] = useState<Recent[]>(readRecent);
  const [altFor, setAltFor] = useState<'b' | 'a'>('b');

  // Load catalog parts named in the link (?a=<id>&b=<id>) once.
  const loaded = useRef(false);
  useEffect(() => {
    if (loaded.current) return;
    loaded.current = true;
    const load = async (id: string | null, set: (s: Side) => void) => { if (id) { try { set(fromCatalog(await api.get(`/v1/catalog-parts/${id}`))); } catch { /* stale link: leave the side empty */ } } };
    void load(params.get('a'), setA);
    void load(params.get('b'), setB);
  }, [params]);

  // Keep the link in step with catalog picks so it can be shared or bookmarked.
  useEffect(() => {
    if (!loaded.current) return;
    const next = new URLSearchParams();
    if (a?.catalogId) next.set('a', a.catalogId);
    if (b?.catalogId) next.set('b', b.catalogId);
    if (next.toString() !== params.toString()) setParams(next, { replace: true });
  }, [a?.catalogId, b?.catalogId]); // eslint-disable-line react-hooks/exhaustive-deps

  const pairs = useMemo(() => (a && b ? pairsFor(reg, a.partType, b.partType) : []), [reg, a?.partType, b?.partType]); // eslint-disable-line react-hooks/exhaustive-deps
  const pair = pairs.find((p) => `${p.a}|${p.b}` === pairKey) ?? pairs[0];

  const run = useCallback(async () => {
    if (!a || !b || !pair || a.specs === undefined || b.specs === undefined) return;
    setChecking(true);
    try {
      setRes(await api.post('/v1/compat/check', { a: { slot: pair.a, partType: a.partType, specs: a.specs }, b: { slot: pair.b, partType: b.partType, specs: b.specs } }));
      setErr(null);
      if (a.catalogId && b.catalogId) setRecent(pushRecent({ a: a.catalogId, b: b.catalogId, an: a.name ?? '', bn: b.name ?? '' }));
    } catch (e) { setErr(e); setRes(null); } finally { setChecking(false); }
  }, [a, b, pair]);

  // Answer as soon as both sides are set, and again after any change (debounced for spec edits).
  useEffect(() => {
    setRes(null); setErr(null);
    if (!a || !b || !pair) return;
    const t = setTimeout(() => { void run(); }, 250);
    return () => clearTimeout(t);
  }, [run]); // eslint-disable-line react-hooks/exhaustive-deps

  const swap = () => { setA(b); setB(a); setPairKey(''); };
  const reset = () => { setA(null); setB(null); setPairKey(''); setRes(null); setErr(null); };
  const loadPart = async (which: 'a' | 'b', id: string) => {
    try { (which === 'a' ? setA : setB)(fromCatalog(await api.get(`/v1/catalog-parts/${id}`))); } catch (e) { setErr(e); }
  };
  const copyLink = async () => {
    try { await navigator.clipboard.writeText(window.location.href); toast('ok', 'Link copied'); } catch { toast('bad', 'Could not copy. Copy the address bar instead.'); }
  };

  const compared = !!res?.results?.some((r: any) => r.applies !== false);
  const unchecked = !compared ? [] : [a, b].filter((s): s is Side => !!s && (s.source !== 'catalog' || s.specStatus !== 'verified'));
  const bothSet = !!a && !!b;

  return (
    <Page
      title="Check two parts"
      sub={expert ? 'Ask the rule engine directly. Nothing is saved: pick catalog parts, describe one, or type specs for a what-if.' : 'Pick two parts and find out whether they fit together, and what extra part you’d need. Nothing is saved.'}
      actions={(a || b) && (
        <div className="row">
          <button className="btn btn-secondary" disabled={!a && !b} onClick={swap} title="Swap first and second part">⇄ Swap</button>
          {(a?.catalogId || b?.catalogId) && <button className="btn btn-secondary" onClick={copyLink}>Copy link</button>}
          <button className="btn btn-ghost" onClick={reset}>Start over</button>
        </div>
      )}
    >
      <div className="grid-2">
        <SideCard title="First part" side={a} onChange={(s) => { setA(s); setPairKey(''); }} onClear={() => setA(null)} otherType={b?.partType} next={!a} />
        <SideCard title="Second part" side={b} onChange={(s) => { setB(s); setPairKey(''); }} onClear={() => setB(null)} otherType={a?.partType} next={!!a && !b} />
      </div>

      {!a && !b && recent.length > 0 && (
        <Panel title="Recent checks">
          <ul className="recent">
            {recent.map((r) => (
              <li key={`${r.a}|${r.b}`}><button className="btn btn-ghost" onClick={() => { void loadPart('a', r.a); void loadPart('b', r.b); }}>{r.an} <span className="muted">+</span> {r.bn}</button></li>
            ))}
          </ul>
        </Panel>
      )}

      {bothSet && !pair && (
        <Panel title="Nothing to check">
          <p style={{ marginTop: 0 }}>
            A <strong>{lower(a.partType)}</strong> and a <strong>{lower(b.partType)}</strong> don’t touch each other on a bike, so there’s no fit to check.
          </p>
          <p className="small muted" style={{ marginBottom: 0 }}>
            A {lower(a.partType)} connects to: {connectsTo(reg, a.partType).map((t) => lower(t)).join(', ') || 'nothing'}.
          </p>
          <div className="row" style={{ marginTop: 12 }}>
            <button className="btn btn-secondary" onClick={() => setB(null)}>Pick a second part that connects</button>
            <button className="btn btn-ghost" onClick={() => setA(null)}>Pick a different first part</button>
          </div>
        </Panel>
      )}

      {bothSet && pair && (
        <Panel
          title={checking ? 'Checking…' : 'Result'}
          actions={pairs.length > 1 ? (
            <label className="row small">Checked as
              <select value={`${pair.a}|${pair.b}`} onChange={(e) => setPairKey(e.target.value)}>{pairs.map((p) => <option key={`${p.a}|${p.b}`} value={`${p.a}|${p.b}`}>{p.label}</option>)}</select>
            </label>
          ) : <span className="small muted">{pair.label}</span>}
        >
          <ErrorBox error={err} />
          {res && <Checks checks={res.results} />}
          {res && unchecked.length > 0 && (
            <p className="small trust-note">
              {unchecked.map((s, i) => (
                <span key={i}>{i > 0 && '; '}{s.catalogId ? <Link to={`/catalog/${s.catalogId}`}>{s.name}</Link> : <strong>{s.name ?? label(s.partType)}</strong>}{s.source === 'catalog' ? (s.specStatus === 'draft' ? ' has incomplete specs' : ' hasn’t been checked by a person yet') : s.source === 'described' ? ' was read from a description' : ' was typed by hand'}</span>
              ))}
              . This answer is only as good as that data: check it before promising the fit to a customer.
            </p>
          )}
          {res?.results?.some((r: any) => r.verdict === 'unknown') && (a.catalogId || b.catalogId) && (
            <p className="small muted" style={{ marginBottom: 0 }}>Missing a measurement? Open the part ({[a, b].filter((s) => s.catalogId).map((s, i) => <span key={s.catalogId}>{i > 0 && ', '}<Link to={`/catalog/${s.catalogId}`}>{s.name}</Link></span>)}) and fill it in; the answer updates for everyone.</p>
          )}
        </Panel>
      )}

      {bothSet && pair && (a.catalogId || b.catalogId) && (
        <Panel
          title="Other options"
          actions={a.catalogId && b.catalogId ? (
            <div className="seg" role="group" aria-label="Which part to replace">
              <button aria-pressed={altFor === 'b'} onClick={() => setAltFor('b')}>Other {lower(b.partType)}s</button>
              <button aria-pressed={altFor === 'a'} onClick={() => setAltFor('a')}>Other {lower(a.partType)}s</button>
            </div>
          ) : undefined}
        >
          {(() => {
            const replaceB = a.catalogId && (altFor === 'b' || !b.catalogId);
            const anchor = replaceB ? a : b;
            const want = replaceB ? b : a;
            return (
              <>
                <p className="small muted" style={{ marginTop: 0 }}>{label(want.partType)}s in the catalog that fit <strong>{anchor.name}</strong>. Only these two parts are compared, not the rest of the bike.</p>
                <Alternatives anchor={anchor} wantType={want.partType} slots={replaceB ? { mine: pair.a, theirs: pair.b } : { mine: pair.b, theirs: pair.a }} current={want.catalogId} onUse={(id) => void loadPart(replaceB ? 'b' : 'a', id)} />
              </>
            );
          })()}
        </Panel>
      )}
    </Page>
  );
};
