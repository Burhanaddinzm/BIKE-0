import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { label, useApi } from '../lib/api';
import { Empty, ErrorBox, Loading, Page, Panel, StatusPill } from '../components/ui';

export const GraphPage = () => {
  const { data, error, loading } = useApi<{ port: string; value: string; label: string; part_count: number }[]>('/v1/graph/interfaces');
  const [port, setPort] = useState('');
  const [node, setNode] = useState<{ port: string; value: string; label: string } | null>(null);
  const parts = useApi<any[]>(node ? `/v1/graph/interfaces/${node.port}/${encodeURIComponent(node.value)}` : null);
  const ports = useMemo(() => [...new Set((data ?? []).map((d) => d.port))].sort(), [data]);
  const shown = (data ?? []).filter((d) => !port || d.port === port);
  return (
    <Page title="Interfaces" sub="The physical standards parts attach to. Parts that share an interface node are candidates to fit each other; the rule engine has the final word."
      actions={<a className="btn btn-secondary" href="/v1/graph/export?compat=true" target="_blank" rel="noreferrer">Export graph JSON</a>}>
      <ErrorBox error={error} />
      {loading && !data ? <Loading /> : (
        <div className="grid-main">
          <Panel title="Interface nodes" actions={
            <select value={port} onChange={(e) => setPort(e.target.value)} aria-label="Interface kind">
              <option value="">All kinds ({data?.length})</option>
              {ports.map((p) => <option key={p} value={p}>{label(p)}</option>)}
            </select>
          }>
            <div className="table-wrap" style={{ maxHeight: 640, overflowY: 'auto' }}>
              <table>
                <thead><tr><th>Kind</th><th>Standard</th><th className="num">Parts</th></tr></thead>
                <tbody>{shown.map((d) => (
                  <tr key={d.port + d.value} className="clickable" onClick={() => setNode(d)} style={node?.port === d.port && node?.value === d.value ? { background: 'var(--signal-wash)' } : undefined}>
                    <td>{label(d.port)}</td><td className="cell-main">{d.label}</td><td className="num">{d.part_count}</td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
          </Panel>
          <Panel title={node ? `${label(node.port)}: ${node.label}` : 'Parts on a node'}>
            {!node ? <Empty>Pick an interface to see every part attached to it.</Empty> : parts.loading ? <Loading /> : (
              <table><tbody>{parts.data?.map((p) => (
                <tr key={p.id}>
                  <td><Link to={`/catalog/${p.id}`} className="cell-main">{p.brand} {p.model}</Link><div className="cell-sub">{label(p.part_type)}</div></td>
                  <td><StatusPill s={p.spec_status} /></td>
                  <td className="num small">{p.in_stock ? `${p.in_stock} in stock` : ''}</td>
                </tr>
              ))}</tbody></table>
            )}
          </Panel>
        </div>
      )}
    </Page>
  );
};
