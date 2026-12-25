import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, authHeaders, label } from '../lib/api';
import { useToast } from '../lib/context';
import { useExpert } from '../lib/view';
import { Action, ErrorBox, Page, Panel, VerdictTag } from '../components/ui';

type Issue = { level: 'error' | 'warning'; where: string; message: string };
type Result = {
  ok: boolean; dryRun: boolean; issues: Issue[];
  newParts: { key: string; partType: string; brand: string; model: string; modelCode: string | null }[];
  reusedParts: { key: string; id: string; label: string }[];
  bikes: { brand: string; model: string; yearFrom: number | null; category: string; verdict: string | null; requires: string[]; issues: Issue[];
    components: Record<string, { ref: string; label: string; existing: boolean }> }[];
  created: null | { bikes: { id: string; brand: string; model: string }[]; parts: number };
};
type Input = { json?: unknown; bikesCsv?: string; partsCsv?: string };
type Loaded = { name: string; kind: 'json' | 'bikes' | 'parts' }[];

const TEMPLATES = [
  ['bike-pack.json', 'JSON pack', 'Bikes and new parts in one file. Best when you are comfortable editing text.'],
  ['bikes.csv', 'Bikes sheet', 'One row per bike, one column per part slot. Open it in Excel, LibreOffice or Google Sheets.'],
  ['parts.csv', 'Parts sheet', 'Only for parts the catalog does not have yet. Leave it out when every part already exists.'],
] as const;

/** Downloads go through fetch so the API key is sent like every other call. */
const download = async (name: string) => {
  const res = await fetch(`/v1/bike-models/import/templates/${name}`, { headers: authHeaders() });
  if (!res.ok) throw new Error(`Could not download ${name}`);
  const url = URL.createObjectURL(await res.blob());
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};

const readFiles = async (files: File[]): Promise<{ input: Input; loaded: Loaded; problem?: string }> => {
  const input: Input = {};
  const loaded: Loaded = [];
  for (const f of files) {
    const text = await f.text();
    const n = f.name.toLowerCase();
    if (n.endsWith('.json')) {
      try { input.json = JSON.parse(text); } catch (e: any) { return { input, loaded, problem: `${f.name} is not valid JSON: ${e.message}` }; }
      loaded.push({ name: f.name, kind: 'json' });
    } else if (n.endsWith('parts.csv')) { input.partsCsv = text; loaded.push({ name: f.name, kind: 'parts' }); }
    else if (n.endsWith('.csv')) { input.bikesCsv = text; loaded.push({ name: f.name, kind: 'bikes' }); }
    else return { input, loaded, problem: `${f.name}: use a .json pack, or .csv sheets (a parts sheet's name ends in parts.csv)` };
  }
  if (input.json !== undefined && (input.bikesCsv || input.partsCsv)) return { input, loaded, problem: 'Add either a JSON pack or CSV sheets, not both' };
  if (input.partsCsv && !input.bikesCsv && input.json === undefined) return { input, loaded, problem: 'A parts sheet needs its bikes sheet: add both files together' };
  return { input, loaded };
};

/** Inside a bike's card its name is already the heading, so "Brand Model › slot" shows as "slot". */
const IssueList = ({ issues, within }: { issues: Issue[]; within?: string }) => issues.length ? (
  <ul className="import-issues">
    {issues.map((i, n) => (
      <li key={n} className={i.level === 'error' ? 'is-error' : 'is-warning'}>
        {(() => {
          const inBike = !!within && i.where.startsWith(within);
          const where = inBike ? i.where.slice(within!.length).replace(/^ › /, '') : i.where;
          return where ? <span className="import-where">{inBike ? label(where) : where}:</span> : null;
        })()} {i.message}
      </li>
    ))}
  </ul>
) : null;

export const ImportBikes = () => {
  const expert = useExpert();
  const toast = useToast();
  const [mode, setMode] = useState<'files' | 'paste'>('files');
  const [input, setInput] = useState<Input | null>(null);
  const [loaded, setLoaded] = useState<Loaded>([]);
  const [paste, setPaste] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [over, setOver] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const take = async (files: File[]) => {
    if (!files.length) return;
    const r = await readFiles(files);
    setLoaded(r.loaded);
    setProblem(r.problem ?? null);
    setInput(r.problem ? null : r.input);
  };

  useEffect(() => {
    if (mode !== 'paste') return;
    if (!paste.trim()) { setInput(null); setProblem(null); return; }
    const t = setTimeout(() => {
      try { setInput({ json: JSON.parse(paste) }); setProblem(null); }
      catch (e: any) { setInput(null); setProblem(`Not valid JSON yet: ${e.message}`); }
    }, 300);
    return () => clearTimeout(t);
  }, [paste, mode]);

  // Every change is checked right away; nothing is written until "Import".
  useEffect(() => {
    setResult(null);
    setError(null);
    if (!input) return;
    let live = true;
    api.post<Result>('/v1/bike-models/import', { ...input, dryRun: true })
      .then((r) => live && setResult(r))
      .catch((e) => live && setError(e));
    return () => { live = false; };
  }, [input]);

  const importNow = async () => {
    let r: Result;
    try { r = await api.post<Result>('/v1/bike-models/import', { ...input, dryRun: false }); } catch (e) { setError(e); return; }
    setResult(r);
    if (r.created) toast('ok', `Imported ${r.created.bikes.length} bike${r.created.bikes.length === 1 ? '' : 's'}`);
  };

  const errors = result ? [...result.issues, ...result.bikes.flatMap((b) => b.issues)].filter((i) => i.level === 'error').length : 0;
  const reset = () => { setInput(null); setLoaded([]); setPaste(''); setProblem(null); setResult(null); if (fileRef.current) fileRef.current.value = ''; };

  return (
    <Page
      title="Import bikes"
      sub="Add bikes from a spreadsheet or a JSON file. Each bike is checked part by part before anything is saved, and everything you import waits for review like any new data."
      actions={<Link className="btn btn-ghost" to="/bikes">Back to bike models</Link>}
    >
      <Panel title="1. Start from a template">
        <div className="import-templates">
          {TEMPLATES.map(([file, name, text]) => (
            <div key={file} className="import-template">
              <strong>{name}</strong>
              <p className="small muted">{text}</p>
              <Action onRun={() => download(file).catch((e) => setProblem((e as Error).message))}>Download {file}</Action>
            </div>
          ))}
        </div>
        <p className="small muted" style={{ marginTop: 10 }}>
          In each part column put a part number already in the catalog (<code>RD-M360-SGS</code>), its brand and model as shown in the catalog, or the key of a part you add in the parts sheet.
          Write every value you had to guess in <em>unverified</em>, and link the maker's spec sheet in <em>sources</em>; several entries are separated by <code>|</code>.
          Sheets saved with semicolons and decimal commas (Excel in much of Europe) work too. <a href="https://github.com/Burhanaddinzm/BIKE-0/blob/main/docs/ADDING_BIKES.md" target="_blank" rel="noreferrer">Full guide</a>
        </p>
      </Panel>

      <Panel
        title="2. Add your file"
        actions={expert ? (
          <div className="seg" role="group" aria-label="How to add the pack">
            <button aria-pressed={mode === 'files'} onClick={() => { reset(); setMode('files'); }}>Upload files</button>
            <button aria-pressed={mode === 'paste'} onClick={() => { reset(); setMode('paste'); }}>Paste JSON</button>
          </div>
        ) : undefined}
      >
        {mode === 'files' ? (
          <>
            <div
              className={`drop${over ? ' is-over' : ''}`}
              role="button" tabIndex={0}
              onClick={() => fileRef.current?.click()}
              onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), fileRef.current?.click())}
              onDragOver={(e) => { e.preventDefault(); setOver(true); }}
              onDragLeave={() => setOver(false)}
              onDrop={(e) => { e.preventDefault(); setOver(false); take([...e.dataTransfer.files]); }}
            >
              {loaded.length
                ? <>Added {loaded.map((l) => <strong key={l.name}>{l.name} </strong>)}(drop or click to replace)</>
                : <>Drop a <strong>.json</strong> pack, or a bikes <strong>.csv</strong> (plus its <strong>parts.csv</strong>) here, or click to choose</>}
            </div>
            <input ref={fileRef} type="file" accept=".json,.csv" multiple hidden onChange={(e) => take([...(e.target.files ?? [])])} />
          </>
        ) : (
          <textarea className="import-paste" rows={12} spellCheck={false} placeholder='{ "parts": [ … ], "bikes": [ … ] }' value={paste} onChange={(e) => setPaste(e.target.value)} />
        )}
        {problem && <p className="import-problem">{problem}</p>}
        <ErrorBox error={error} />
      </Panel>

      {result && (
        <Panel
          title={result.created ? '3. Imported' : '3. Check and import'}
          actions={!result.created && result.bikes.length > 0 ? (
            <Action kind="primary" disabled={!result.ok} title={result.ok ? undefined : 'Fix the problems listed below first'} onRun={importNow}>
              Import {result.bikes.length} bike{result.bikes.length === 1 ? '' : 's'}
            </Action>
          ) : undefined}
        >
          {result.created ? (
            <div className="import-done">
              <p>Added {result.created.bikes.length} bike{result.created.bikes.length === 1 ? '' : 's'} and {result.created.parts} new part{result.created.parts === 1 ? '' : 's'}. They are marked <em>needs review</em> until someone checks them against the spec sheet.</p>
              <ul>{result.created.bikes.map((b) => <li key={b.id}><Link to={`/bikes/${b.id}`}>{b.brand} {b.model}</Link></li>)}</ul>
              <button className="btn btn-secondary" onClick={reset}>Import more</button>
            </div>
          ) : (
            <>
              <p className={`import-summary ${result.ok ? 'is-ok' : 'is-bad'}`}>
                {result.bikes.length === 0 ? 'The file has no bikes in it.'
                  : result.ok ? `Everything checks out. ${result.bikes.length} bike${result.bikes.length === 1 ? '' : 's'} and ${result.newParts.length} new part${result.newParts.length === 1 ? '' : 's'} are ready to import.`
                  : `${errors} problem${errors === 1 ? '' : 's'} to fix before importing. Nothing has been saved.`}
              </p>
              <IssueList issues={result.issues} />
              {result.bikes.map((b, n) => {
                const comps = Object.entries(b.components);
                const fresh = comps.filter(([, c]) => !c.existing).length;
                return (
                  <div key={n} className="import-bike">
                    <div className="import-bike-head">
                      <strong>{b.brand} {b.model}</strong>
                      <span className="muted small">{[b.yearFrom, label(b.category)].filter(Boolean).join(', ')}</span>
                      {b.verdict && <VerdictTag v={b.verdict} small />}
                    </div>
                    {b.requires.length > 0 && <p className="small muted">The stock build needs: {b.requires.join(', ')}.</p>}
                    <IssueList issues={b.issues} within={`${b.brand} ${b.model}`} />
                    {comps.length > 0 && (
                      <details className="advanced" open={expert}>
                        <summary>{comps.length} parts ({comps.length - fresh} from the catalog, {fresh} new)</summary>
                        <table className="import-parts">
                          <thead><tr><th>Slot</th><th>Part</th>{expert && <th>Written as</th>}<th /></tr></thead>
                          <tbody>
                            {comps.map(([slot, c]) => (
                              <tr key={slot}><td>{label(slot)}</td><td>{c.label}</td>{expert && <td><code>{c.ref}</code></td>}<td className="small muted">{c.existing ? 'in catalog' : 'new'}</td></tr>
                            ))}
                          </tbody>
                        </table>
                      </details>
                    )}
                  </div>
                );
              })}
              {expert && result.newParts.length > 0 && (
                <p className="small muted">New parts: {result.newParts.map((p) => `${p.brand} ${p.modelCode ?? p.model}`).join(', ')}.</p>
              )}
            </>
          )}
        </Panel>
      )}
    </Page>
  );
};
