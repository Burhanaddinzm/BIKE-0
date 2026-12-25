import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { label, specLabel } from '../lib/api';
import { useRegistry } from '../lib/context';
import { SPEC_HELP, SPEC_NAME, STATUS_HELP, TERMS, VERDICT_HELP } from '../lib/glossary';
import { useExpert, ViewSwitch } from '../lib/view';
import { NothingTag, Page, Panel, StatusPill, VerdictTag } from '../components/ui';

export const TASKS: { to: string; title: string; text: string }[] = [
  { to: '/tools/compat', title: 'Will this part fit?', text: 'Pick two parts from the catalog and get a yes, a no, or the extra part you need.' },
  { to: '/bikes', title: 'What fits a customer’s bike?', text: 'Find their bike model, click a part on it, and see what we have in stock that fits.' },
  { to: '/tools/categorize', title: 'What is this part?', text: 'Type what’s printed on it. We match it to the catalog and say what is still unknown.' },
  { to: '/intake', title: 'Take apart a used bike', text: 'Register a donor bike, list what comes off it, and each part joins the inventory.' },
  { to: '/inventory', title: 'Sell a part', text: 'Measure and check a part, then list it. A part can’t be listed until its specs are checked.' },
  { to: '/builds', title: 'Build a bike from parts', text: 'Pick a frame and add parts one by one. Every connection is checked as you go.' },
  { to: '/bikes/import', title: 'Add bikes from a spreadsheet', text: 'Fill in a template with each bike’s parts. Every bike is checked before it is saved.' },
  { to: '/fit', title: 'Find a frame for a rider', text: 'Enter the rider’s inseam to see which frames they can stand over and set the saddle right on.' },
];

const PIPELINE = ['intake', 'categorized', 'measured', 'verified', 'listed', 'reserved', 'sold'];

export const HelpPage = () => {
  const expert = useExpert();
  const reg = useRegistry();
  const [q, setQ] = useState('');
  const words = useMemo(() => {
    const all: [string, string, string?][] = [
      ...TERMS.map(([t, d]) => [t, d] as [string, string]),
      ...Object.entries(SPEC_HELP).map(([k, d]) => [SPEC_NAME[k] ?? specLabel(k), d, k] as [string, string, string]),
    ];
    const n = q.trim().toLowerCase();
    return n ? all.filter(([t, d, k]) => `${t} ${d} ${k ?? ''}`.toLowerCase().includes(n)) : all;
  }, [q]);
  const codes = useMemo(() => {
    const n = q.trim().toLowerCase();
    return Object.entries(reg?.standards ?? {}).flatMap(([table, entries]) =>
      Object.entries(entries).map(([code, text]) => [table, code, text] as const)).filter(([t, c, x]) => !n || `${t} ${c} ${x}`.toLowerCase().includes(n));
  }, [reg, q]);

  return (
    <Page title="Help and glossary" sub="How to read the answers, what to do first, and what the bike words mean." actions={<ViewSwitch />}>
      <Panel title="What do you want to do?">
        <div className="tasks">
          {TASKS.map((t) => (
            <Link key={t.to} to={t.to} className="task"><strong>{t.title}</strong><span>{t.text}</span></Link>
          ))}
        </div>
      </Panel>

      <div className="grid-2">
        <Panel title="How to read an answer">
          <p className="small muted" style={{ marginTop: 0 }}>Every fit question gets one of four answers. Missing data is never counted as a fit.</p>
          <dl className="legend">
            {(['compatible', 'conditional', 'unknown', 'incompatible'] as const).map((v) => (
              <div key={v}><dt><VerdictTag v={v} /></dt><dd>{VERDICT_HELP[v]}</dd></div>
            ))}
            <div><dt><NothingTag /></dt><dd>The two parts don’t touch each other, so there is no answer to give.</dd></div>
            <div><dt><span className="ok-line">Guaranteed</span></dt><dd>Fits with nothing extra, and a person has checked the data on both sides. This is the only answer to promise a customer.</dd></div>
          </dl>
        </Panel>
        <Panel title="Where a part is in the shop">
          <p className="small muted" style={{ marginTop: 0 }}>Parts move left to right. “Verified” is the gate: nothing is sold before a person checks it.</p>
          <dl className="legend">
            {PIPELINE.map((s) => <div key={s}><dt><StatusPill s={s} /></dt><dd>{STATUS_HELP[s]}</dd></div>)}
          </dl>
          <h3 style={{ margin: '12px 0 6px' }}>Catalog records</h3>
          <dl className="legend">
            {['verified', 'needs_review', 'draft'].map((s) => <div key={s}><dt><StatusPill s={s} /></dt><dd>{STATUS_HELP[s]}</dd></div>)}
          </dl>
        </Panel>
      </div>

      <Panel title="Simple and Expert views">
        <p style={{ marginTop: 0 }}>
          <strong>Simple</strong> shows plain words and the answer first. Spec names have explanations (hover or tab to the dotted ones),
          standard codes are translated, and connections that fit are folded away. <strong>Expert</strong> shows the same data with raw
          spec keys, standard codes, rule codes on every finding, JSON editors and the interface graph. Switch any time: nothing is lost.
        </p>
      </Panel>

      <Panel title="Words you’ll see" actions={<input type="search" placeholder="Search, e.g. freehub" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search the glossary" />}>
        {words.length === 0 ? <p className="muted">No word matches “{q}”.</p> : (
          <dl className="glossary">
            {words.map(([t, d, k]) => (
              <div key={`${t}${k ?? ''}`}><dt>{t}{expert && k && <code className="spec-key">{k}</code>}</dt><dd>{d}</dd></div>
            ))}
          </dl>
        )}
      </Panel>

      {expert && (
        <Panel title="Standard codes" actions={<span className="muted small">{codes.length} codes</span>}>
          <table>
            <thead><tr><th>Table</th><th>Code</th><th>Meaning</th></tr></thead>
            <tbody>{codes.slice(0, 400).map(([t, c, x]) => <tr key={`${t}.${c}`}><td className="small muted">{label(t.toLowerCase())}</td><td><code>{c}</code></td><td>{x}</td></tr>)}</tbody>
          </table>
        </Panel>
      )}
    </Page>
  );
};
