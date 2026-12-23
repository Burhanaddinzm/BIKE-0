import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { label, money, qs, useApi } from '../lib/api';
import { BikeMap, slotVerdicts } from './BikeMap';
import { Checks, Empty, ErrorBox, Loading, Panel, VerdictTag, type Verdict } from './ui';
import { useExpert } from '../lib/view';
import { approx, EstPrice, ValuePanel, type BikeValue } from './price';

export type SlotDisplay = Record<string, { kind: 'catalog'; part: any } | { kind: 'inventory'; item: any }>;
export type BuildReport = {
  verdict: Verdict; guaranteedFit: boolean; complete: boolean; missingSlots: string[]; slotErrors: { slot: string; message: string }[];
  unverifiedParts: string[]; requires: string[]; connections: any[]; buildRules: any[];
};

export const partName = (d?: SlotDisplay[string]) => {
  if (!d) return null;
  if (d.kind === 'catalog') return `${d.part.brand} ${d.part.model}`;
  return `${d.item.catalogPart?.brand ?? ''} ${d.item.catalogPart?.model ?? d.item.sku}`.trim();
};

const SLOT_ORDER = [
  'frame', 'rear_shock', 'fork', 'headset', 'stem', 'handlebar', 'seatpost', 'saddle', 'dropper_remote',
  'wheel_front', 'tire_front', 'brake_front', 'rotor_front', 'brake_lever_front',
  'wheel_rear', 'tire_rear', 'brake_rear', 'rotor_rear', 'brake_lever_rear',
  'bottom_bracket', 'crankset', 'chain', 'cassette', 'rear_derailleur', 'front_derailleur', 'shifter_rear', 'shifter_front',
  'drive_unit', 'battery', 'ebike_display',
];

/** Verdict summary for a whole build. Simple view says what to do; Expert view lists every slot. */
export const ReportSummary = ({ r }: { r: BuildReport }) => {
  const expert = useExpert();
  const n = r.unverifiedParts.length;
  return (
    <div className="stack">
      <div className="row">
        <VerdictTag v={r.verdict} />
        {r.guaranteedFit ? <span className="ok-line">{expert ? 'Guaranteed fit: complete, no adapters, all data verified.' : 'Every part fits, nothing extra is needed, and a person has checked all the data.'}</span>
          : <span className="muted small">{expert ? 'Not a guaranteed fit yet.' : 'Not something we can promise a customer yet. Here’s why:'}</span>}
      </div>
      {r.missingSlots.length > 0 && <p className="small" style={{ margin: 0 }}><strong>{expert ? 'Missing:' : 'Parts still to add:'}</strong> {r.missingSlots.map(label).join(', ')}</p>}
      {n > 0 && (expert
        ? <p className="small" style={{ margin: 0 }}><strong>Unverified data:</strong> {r.unverifiedParts.map(label).join(', ')}</p>
        : <details className="small"><summary><strong>{n} part{n === 1 ? '' : 's'}</strong> still need a person to check {n === 1 ? 'its' : 'their'} specs</summary>{r.unverifiedParts.map(label).join(', ')}</details>)}
      {r.requires.length > 0 && <p className="small" style={{ margin: 0, color: 'var(--kit-ink)' }}><strong>{expert ? 'Kit needed:' : 'Extra parts needed:'}</strong> {r.requires.join('; ')}</p>}
      {r.slotErrors.map((e) => <p key={e.slot} className="small" style={{ margin: 0, color: 'var(--no)' }}>{e.message}</p>)}
    </div>
  );
};

type Props = {
  display: SlotDisplay;
  report: BuildReport;
  value?: BikeValue | null;
  what: 'build' | 'bike';
  /** Base URL for candidates, e.g. /v1/builds/:id/candidates or /v1/bike-models/:id/fits */
  candidatesUrl: string;
  onPick?: (slot: string, c: any) => Promise<void>;
  onClear?: (slot: string) => Promise<void>;
};

export const SlotBoard = ({ display, report, value, what, candidatesUrl, onPick, onClear }: Props) => {
  const filled = useMemo(() => new Set(Object.keys(display)), [display]);
  const required = useMemo(() => new Set([...report.missingSlots, ...Object.keys(display)]), [report, display]);
  const verdicts = useMemo(() => slotVerdicts([...report.connections, ...report.buildRules], filled), [report, filled]);
  const [selected, setSelected] = useState<string | null>(report.missingSlots[0] ?? null);
  const sig = Object.entries(display).map(([k, d]) => `${k}:${d.kind === 'inventory' ? d.item.id : d.part.id}`).join('|');
  const slotList = SLOT_ORDER.filter((s) => filled.has(s) || required.has(s));
  const optional = SLOT_ORDER.filter((s) => !filled.has(s) && !required.has(s));
  const slotChecks = selected ? [...report.connections, ...report.buildRules].filter((c) => c.slots.includes(selected) && (c.connection ? true : filled.has(selected))) : [];
  return (
    <div className="grid-main">
      <div>
        <Panel>
          <BikeMap filled={filled} required={required} verdicts={verdicts} selected={selected} onSelect={setSelected} />
        </Panel>
        {selected && (
          <Panel
            title={label(selected)}
            actions={<>
              {display[selected] && (display[selected]!.kind === 'inventory'
                ? <Link to={`/inventory/${(display[selected] as any).item.id}`} className="btn btn-ghost">Open item</Link>
                : <Link to={`/catalog/${(display[selected] as any).part.id}`} className="btn btn-ghost">Open part</Link>)}
              {display[selected] && onClear && <button className="btn btn-danger" onClick={() => onClear(selected)}>Remove from slot</button>}
            </>}
          >
            <p style={{ marginTop: 0 }}>{partName(display[selected]) ?? <span className="muted">Empty slot.</span>}</p>
            {display[selected] && <Checks checks={slotChecks} />}
            <Candidates key={`${selected}|${candidatesUrl}|${sig}`} url={candidatesUrl} slot={selected} onPick={onPick ? (c) => onPick(selected, c) : undefined} />
          </Panel>
        )}
      </div>
      <div>
        <Panel title="Verdict"><ReportSummary r={report} /></Panel>
        <ValuePanel v={value} what={what} />
        <Panel title="Slots">
          <ul className="slots">
            {slotList.map((s) => (
              <li key={s} className={`slot${selected === s ? ' is-selected' : ''}`} onClick={() => setSelected(s)} tabIndex={0} onKeyDown={(e) => e.key === 'Enter' && setSelected(s)}>
                <span className="slot-name">{label(s)}</span>
                <span className="slot-part">{partName(display[s]) ?? <span className={required.has(s) ? 'slot-req' : 'slot-empty'}>{required.has(s) ? 'Required' : 'Empty'}</span>}{value?.slots[s] != null && <span className="est slot-est" title="Estimate: average of online shops, new">≈ {approx(value.slots[s]!, value.currency)} est.</span>}</span>
                <span>{verdicts[s] && <VerdictTag v={verdicts[s]!} small />}</span>
              </li>
            ))}
          </ul>
          {optional.length > 0 && (
            <details style={{ marginTop: 10 }}>
              <summary className="small muted">Optional slots ({optional.length})</summary>
              <ul className="slots">{optional.map((s) => (
                <li key={s} className={`slot${selected === s ? ' is-selected' : ''}`} onClick={() => setSelected(s)}><span className="slot-name">{label(s)}</span><span className="slot-part slot-empty">Empty</span><span /></li>
              ))}</ul>
            </details>
          )}
        </Panel>
        <Panel title="Problems"><Checks checks={[...report.connections, ...report.buildRules]} onlyProblems /></Panel>
      </div>
    </div>
  );
};

/** "What fits in this slot", from stock or the whole catalog. */
const Candidates = ({ url, slot, onPick }: { url: string; slot: string; onPick?: (c: any) => Promise<void> }) => {
  const [scope, setScope] = useState<'inventory' | 'catalog'>('inventory');
  const [conditional, setConditional] = useState(true);
  const [unverified, setUnverified] = useState(false);
  const { data, error, loading } = useApi<any>(`${url}${qs({ slot, scope, includeConditional: conditional, includeUnverified: unverified, limit: 30 })}`);
  const [busy, setBusy] = useState<string | null>(null);
  return (
    <div style={{ marginTop: 14 }}>
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <h3>What fits here</h3>
        <div className="row">
          <div className="seg" role="group" aria-label="Search in">
            <button aria-pressed={scope === 'inventory'} onClick={() => setScope('inventory')}>In stock</button>
            <button aria-pressed={scope === 'catalog'} onClick={() => setScope('catalog')}>Whole catalog</button>
          </div>
          <label className="check-inline"><input type="checkbox" checked={conditional} onChange={(e) => setConditional(e.target.checked)} />With adapters</label>
          <label className="check-inline"><input type="checkbox" checked={unverified} onChange={(e) => setUnverified(e.target.checked)} />Unverified too</label>
        </div>
      </div>
      <ErrorBox error={error} />
      {loading && !data ? <Loading /> : data && (data.candidates.length === 0
        ? <Empty>
            {scope === 'inventory' ? 'Nothing verified in stock fits this slot.' : 'No verified catalog part fits with what is already in the build.'}
            {!unverified && <> <button className="btn btn-ghost" onClick={() => setUnverified(true)}>Include unverified</button></>}
            {scope === 'inventory' && <> <button className="btn btn-ghost" onClick={() => setScope('catalog')}>Search the whole catalog</button></>}
          </Empty>
        : (
          <div className="table-wrap" style={{ marginTop: 8 }}>
            <table>
              <thead><tr><th>Part</th><th>Verdict</th><th>Needs</th><th className="num">Est. new</th>{scope === 'inventory' && <th className="num">Your price</th>}{onPick && <th />}</tr></thead>
              <tbody>
                {data.candidates.map((c: any) => {
                  const id = c.item?.id ?? c.catalogPart?.id;
                  const name = c.item ? `${c.item.catalogPart?.brand} ${c.item.catalogPart?.model}` : `${c.catalogPart.brand} ${c.catalogPart.model}`;
                  return (
                    <tr key={id}>
                      <td>
                        <Link to={c.item ? `/inventory/${id}` : `/catalog/${id}`} className="cell-main">{name}</Link>
                        <div className="cell-sub">{c.item ? `${c.item.sku}, ${label(c.item.source)}, grade ${c.item.conditionGrade ?? '—'}` : label(c.catalogPart.specStatus)}</div>
                      </td>
                      <td>{c.guaranteedFit ? <span className="ok-line">Guaranteed</span> : <VerdictTag v={c.verdict} small />}</td>
                      <td className="small">{c.requires.join('; ')}</td>
                      <td className="num"><EstPrice e={c.estimate} /></td>
                      {scope === 'inventory' && <td className="num">{money(c.item?.price, c.item?.currency)}</td>}
                      {onPick && <td><button className="btn btn-secondary" disabled={busy === id} onClick={async () => { setBusy(id); try { await onPick(c); } finally { setBusy(null); } }}>Use</button></td>}
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <p className="muted small">Checked {data.scanned} candidates{data.truncated ? ' (stopped early — narrow the search)' : ''}.</p>
          </div>
        ))}
    </div>
  );
};
