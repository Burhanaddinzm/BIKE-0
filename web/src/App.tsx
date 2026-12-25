import { useEffect } from 'react';
import { NavLink, Route, Routes, useLocation } from 'react-router-dom';
import { CHANGED, useApi } from './lib/api';
import { Dashboard } from './pages/Dashboard';
import { CatalogList, CatalogDetail } from './pages/Catalog';
import { BikeList, BikeDetail } from './pages/Bikes';
import { DonorList, DonorDetail } from './pages/Intake';
import { InventoryList, ItemDetail } from './pages/Inventory';
import { ReviewQueue } from './pages/Review';
import { BuildList, BuildDetail } from './pages/Builds';
import { CategorizeTool } from './pages/Tools';
import { CompatTool } from './pages/Compat';
import { ImportBikes } from './pages/ImportBikes';
import { FitPage } from './pages/Fit';
import { GraphPage } from './pages/Graph';
import { SettingsPage } from './pages/Settings';
import { HelpPage } from './pages/Help';
import { useExpert, ViewSwitch } from './lib/view';

const Mark = () => (
  <svg className="brand-mark" viewBox="0 0 32 32" aria-hidden>
    <rect width="32" height="32" rx="7" fill="#1f6fd1" />
    <path d="M9 9v14h3M23 9v14h-3" stroke="#fff" strokeWidth="2.4" fill="none" strokeLinecap="round" />
    <ellipse cx="16" cy="16" rx="2.6" ry="4.2" fill="none" stroke="#fff" strokeWidth="2.2" />
  </svg>
);

/** [path, label, expert-only] */
const NAV: { title: string; links: [string, string, boolean?][] }[] = [
  { title: 'Shop floor', links: [['/', 'Overview'], ['/intake', 'Donor bikes'], ['/inventory', 'Inventory'], ['/review', 'AI review']] },
  { title: 'Compatibility', links: [['/builds', 'Builds'], ['/bikes', 'Bike models'], ['/catalog', 'Parts catalog'], ['/graph', 'Interfaces', true]] },
  { title: 'Tools', links: [['/tools/compat', 'Check two parts'], ['/tools/categorize', 'Identify a part'], ['/fit', 'Rider fit'], ['/help', 'Help and glossary'], ['/settings', 'Settings']] },
];

export const App = () => {
  const health = useApi<{ ok: boolean; rulesVersion: number }>('/health');
  const stats = useApi<{ pendingReview: number }>('/v1/stats');
  const expert = useExpert();
  const { pathname } = useLocation();
  // The review count follows what people do, here or in another tab.
  const { reload } = stats;
  useEffect(() => { void reload(); }, [pathname]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    let t: ReturnType<typeof setTimeout>;
    const soon = () => { clearTimeout(t); t = setTimeout(() => void reload(), 300); };
    window.addEventListener(CHANGED, soon);
    return () => { clearTimeout(t); window.removeEventListener(CHANGED, soon); };
  }, [reload]);
  useEffect(() => { window.scrollTo(0, 0); }, [pathname]);
  return (
    <div className="shell">
      <aside className="side">
        <div className="brand">
          <Mark />
          <div>
            <span className="brand-name">Bike<b>[0]</b></span>
            <span className="brand-sub">Workshop</span>
          </div>
        </div>
        {NAV.map((g) => (
          <nav key={g.title} className="nav nav-group" aria-label={g.title}>
            <span className="nav-title">{g.title}</span>
            {g.links.filter(([, , expertOnly]) => expert || !expertOnly).map(([to, text]) => (
              <NavLink key={to} to={to} end={to === '/'}>
                {text}
                {to === '/review' && (stats.data?.pendingReview ?? 0) > 0 && <span className="nav-count">{stats.data!.pendingReview}</span>}
              </NavLink>
            ))}
          </nav>
        ))}
        <div className="side-view">
          <span className="nav-title">Detail</span>
          <ViewSwitch dark />
          <span className="side-view-note">{expert ? 'Spec keys, codes and JSON shown.' : 'Plain words. Switch for spec keys and codes.'}</span>
        </div>
        <div className="side-foot">
          <span className={`dot ${health.data?.ok ? 'dot-ok' : health.error ? 'dot-bad' : ''}`} />
          {health.data?.ok ? `Connected, rules v${health.data.rulesVersion}` : health.error ? 'Server not reachable' : 'Connecting…'}
          <br />
          {expert && <a href="/docs" target="_blank" rel="noreferrer" style={{ color: '#8ea3b8' }}>API reference</a>}
        </div>
      </aside>
      <main>
        <Routes>
          <Route path="/" element={<Dashboard />} />
          <Route path="/catalog" element={<CatalogList />} />
          <Route path="/catalog/:id" element={<CatalogDetail />} />
          <Route path="/bikes" element={<BikeList />} />
          <Route path="/bikes/import" element={<ImportBikes />} />
          <Route path="/bikes/:id" element={<BikeDetail />} />
          <Route path="/intake" element={<DonorList />} />
          <Route path="/intake/:id" element={<DonorDetail />} />
          <Route path="/inventory" element={<InventoryList />} />
          <Route path="/inventory/:id" element={<ItemDetail />} />
          <Route path="/review" element={<ReviewQueue />} />
          <Route path="/builds" element={<BuildList />} />
          <Route path="/builds/:id" element={<BuildDetail />} />
          <Route path="/tools/compat" element={<CompatTool />} />
          <Route path="/tools/categorize" element={<CategorizeTool />} />
          <Route path="/fit" element={<FitPage />} />
          <Route path="/graph" element={<GraphPage />} />
          <Route path="/settings" element={<SettingsPage />} />
          <Route path="/help" element={<HelpPage />} />
          <Route path="*" element={<div className="page"><h1>Page not found</h1><p className="muted">Pick a section from the left.</p></div>} />
        </Routes>
      </main>
    </div>
  );
};
