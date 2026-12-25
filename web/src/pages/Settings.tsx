import { useEffect, useState } from 'react';
import { api, getSettings, saveSettings, useApi } from '../lib/api';
import { useRegistry, useToast } from '../lib/context';
import { Action, Advanced, ErrorBox, Field, Page, Panel } from '../components/ui';
import { ViewSwitch } from '../lib/view';
import { PriceStatus } from '../components/price';

type Row = [number, number, number];

export const SettingsPage = () => {
  const toast = useToast();
  const reg = useRegistry();
  const [s, setS] = useState(getSettings());
  const table = useApi<{ rows: Row[]; default: Row[] }>('/v1/settings/tire-rim-table');
  const [rows, setRows] = useState<Row[]>([]);
  const [err, setErr] = useState<unknown>(null);
  useEffect(() => { if (table.data) setRows(table.data.rows); }, [table.data]);
  const cell = (i: number, j: number, v: string) => setRows(rows.map((r, k) => (k === i ? (r.map((x, m) => (m === j ? Number(v) : x)) as Row) : r)));
  return (
    <Page title="Settings">
      <Panel title="Connection">
        <div className="form-grid">
          <Field label="API key" hint="Only needed when the server sets API_KEYS."><input type="password" value={s.apiKey} onChange={(e) => setS({ ...s, apiKey: e.target.value })} autoComplete="off" /></Field>
          <Field label="Your name" hint="Recorded in the audit log for every change you make."><input value={s.actor} onChange={(e) => setS({ ...s, actor: e.target.value })} /></Field>
        </div>
        <div className="row" style={{ marginTop: 12 }}><button className="btn btn-primary" onClick={() => {
          const before = getSettings();
          saveSettings({ apiKey: s.apiKey.trim(), actor: s.actor.trim() });
          // A new key opens (or closes) everything this page loaded at the start, so load it again.
          if (before.apiKey !== s.apiKey.trim()) window.location.reload(); else toast('ok', 'Settings saved');
        }}>Save settings</button></div>
      </Panel>

      <Panel title="How much detail to show">
        <div className="row"><ViewSwitch /></div>
        <p className="small muted" style={{ marginBottom: 0 }}>Simple: plain words and answers first, with technical details folded away. Expert: raw spec keys, standard codes, rule codes and JSON editors. The choice is remembered in this browser.</p>
      </Panel>

      <PriceStatus />

      <Advanced summary="Advanced: tyre/rim table and compatibility graph">
      <Panel title="Tyre / rim width table" actions={<span className="muted small">Rules version {reg?.rulesVersion ?? '?'}</span>}>
        <p className="small muted" style={{ marginTop: 0 }}>Which tyre widths each inner rim width may carry, in mm. Values between rows are worked out from their neighbours. The default follows the ISO points we could confirm; replace it with your verified ETRTO chart. Saving rebuilds the compatibility graph.</p>
        <ErrorBox error={err ?? table.error} />
        <table style={{ maxWidth: 480 }}>
          <thead><tr><th>Inner rim</th><th>Min tyre</th><th>Max tyre</th><th /></tr></thead>
          <tbody>{rows.map((r, i) => (
            <tr key={i}>
              {r.map((v, j) => <td key={j}><input type="number" value={v} onChange={(e) => cell(i, j, e.target.value)} style={{ width: 80 }} aria-label={['Inner rim', 'Min tyre', 'Max tyre'][j]} /></td>)}
              <td><button className="btn btn-ghost" onClick={() => setRows(rows.filter((_, k) => k !== i))}>Remove</button></td>
            </tr>
          ))}</tbody>
        </table>
        <div className="row" style={{ marginTop: 10 }}>
          <button className="btn btn-secondary" onClick={() => setRows([...rows, [rows.at(-1)?.[0] ?? 20, 30, 60]])}>Add row</button>
          <Action kind="primary" onRun={async () => { try { const r = await api.put('/v1/settings/tire-rim-table', { rows }); toast('ok', `Table saved, ${r.graph.edges} links rebuilt`); setErr(null); } catch (e) { setErr(e); } }}>Save table</Action>
          <button className="btn btn-ghost" onClick={() => table.data && setRows(table.data.default)}>Load default</button>
        </div>
      </Panel>

      <Panel title="Compatibility graph">
        <p className="small muted" style={{ marginTop: 0 }}>Rebuilds happen automatically when rules change. Run one manually after bulk database edits.</p>
        <Action onRun={async () => { try { const r = await api.post('/v1/graph/rebuild'); toast('ok', `${r.edges} links across ${r.parts} parts`); } catch (e) { toast('bad', (e as Error).message); } }}>Rebuild graph</Action>
      </Panel>
      </Advanced>
    </Page>
  );
};
