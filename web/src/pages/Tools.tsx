import { Fragment, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, label } from '../lib/api';
import { Action, Advanced, ErrorBox, Field, Page, Panel } from '../components/ui';
import { likelyMatch, LikelyPart, MatchList, readBy, SpecsColumn } from '../components/suggestion';
import { useExpert } from '../lib/view';

const sureness = (c: number) => (c >= 0.85 ? 'We’re confident.' : c >= 0.6 ? 'Fairly sure: give it a quick check.' : 'Not sure: a person should check this.');
const NEXT: Record<string, string> = {
  link_existing: 'It matches a part we already have in the catalog.',
  choose_variant: 'It could be one of several catalog parts. Pick the right one when you add it.',
  create_new: 'We don’t have this part in the catalog yet. It can be added as a new one.',
  manual: 'Not enough to go on. Add details (part number, size) or identify it by hand.',
};

/** Simple view: one plain answer, then the specs that apply. */
const SuggestionSimple = ({ s, confidence }: { s: any; confidence: number }) => {
  const m = s.catalogPick ? likelyMatch(s) : null;
  const what = m ? `${m.brand} ${m.model}` : [s.brand, s.model].filter(Boolean).join(' ');
  return (
    <div className="stack">
      <div className="summary summary-plain">
        <p>
          {s.partType ? <>Looks like a <strong>{label(s.partType).toLowerCase()}</strong>{what ? <>: <strong>{what}</strong></> : ''}.</> : 'We couldn’t tell what kind of part this is.'}{' '}
          {sureness(confidence)}
        </p>
        <p className="muted small" style={{ margin: 0 }}>{NEXT[s.recommendation] ?? ''}</p>
      </div>
      <SpecsColumn s={s} />
      <Advanced>
        <SuggestionView s={s} confidence={confidence} />
      </Advanced>
    </div>
  );
};

export const SuggestionView = ({ s, confidence }: { s: any; confidence: number }) => (
  <div className="grid-2">
    <div>
      <dl className="kv">
        <dt>Part type</dt><dd>{label(s.partType)}</dd>
        <dt>Brand</dt><dd>{s.brand ?? '—'}</dd>
        <dt>Model</dt><dd>{s.model ?? '—'}</dd>
        <dt>Part number</dt><dd>{s.modelCode ?? '—'}</dd>
        <dt>Confidence</dt><dd>{Math.round(confidence * 100)}%</dd>
        <dt>Recommendation</dt><dd>{label(s.recommendation)}</dd>
        <dt>Read by</dt><dd>{readBy(s)}</dd>
        <LikelyPart s={s} />
      </dl>
      <MatchList s={s} />
      {s.conflicts?.length > 0 && <p className="small" style={{ color: 'var(--kit-ink)' }}><strong>Parser and AI disagree:</strong> {s.conflicts.map((c: any) => `${c.path} (${JSON.stringify(c.parser)} vs ${JSON.stringify(c.llm)})`).join('; ')}</p>}
      {s.llm?.error && <p className="small" style={{ color: 'var(--no)' }}>AI call failed: {s.llm.error}</p>}
    </div>
    <div>
      <SpecsColumn s={s} />
      {Object.keys(s.evidence ?? {}).length > 0 && (
        <details style={{ marginTop: 8 }}>
          <summary className="small muted">Where each value came from</summary>
          <dl className="kv small">{Object.entries(s.evidence).map(([k, v]) => <Fragment key={k}><dt>{k}</dt><dd style={{ fontWeight: 400 }}>{String(v)}</dd></Fragment>)}</dl>
        </details>
      )}
    </div>
  </div>
);

const EXAMPLES = ['Shimano Deore RD-M591 9 speed rear derailleur', 'Schwalbe Marathon 37-622 tyre', 'Shimano BB-UN300 68mm 122.5mm square taper bottom bracket BSA', 'SRAM GX Eagle rear derailleur', 'Shimano Nexus 3 coaster brake hub wheel 28', 'Bafang BBS02 36V 500W mid drive', '30.9 dropper post 125mm travel internal cable'];

export const CategorizeTool = () => {
  const [text, setText] = useState(EXAMPLES[0]!);
  const [res, setRes] = useState<any>(null);
  const [err, setErr] = useState<unknown>(null);
  const expert = useExpert();
  return (
    <Page title="Identify a part" sub={expert ? 'Preview what the parser (and AI model, if configured) reads from a description. Nothing is saved.' : 'Type what’s printed on the part, or how a seller described it. We’ll say what it is and what we still don’t know. Nothing is saved.'}>
      <Panel>
        <div className="stack">
          <Field label="What's written on the part"><input value={text} onChange={(e) => setText(e.target.value)} /></Field>
          <div className="row small">
            <span className="muted">Try:</span>
            {EXAMPLES.map((e) => <button key={e} className="btn btn-ghost" onClick={() => setText(e)}>{e.split(' ').slice(0, 3).join(' ')}</button>)}
          </div>
          <div><Action kind="primary" disabled={text.trim().length < 3} onRun={async () => { try { setRes(await api.post('/v1/categorize', { text })); setErr(null); } catch (e) { setErr(e); } }}>Identify</Action></div>
        </div>
      </Panel>
      <ErrorBox error={err} />
      {res && <Panel title={expert ? 'Suggestion' : 'What we found'}>{expert ? <SuggestionView s={res.suggestion} confidence={res.confidence} /> : <SuggestionSimple s={res.suggestion} confidence={res.confidence} />}</Panel>}
    </Page>
  );
};
