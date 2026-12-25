import { Link } from 'react-router-dom';
import { useExpert } from '../lib/view';
import { SpecTable, StatusPill, useSpecName } from './ui';

/**
 * Shared pieces of a categorisation suggestion, used by "Identify a part" and the AI review queue.
 * A suggestion either links to an existing catalog part (then that record's specs apply) or carries
 * what was read from the listing (then missing fields are what a reviewer must add).
 */

const flat = (o: any, p = ''): Record<string, string> =>
  Object.entries(o ?? {}).reduce<Record<string, string>>((a, [k, v]) => (v && typeof v === 'object' && !Array.isArray(v) ? { ...a, ...flat(v, `${p}${k}.`) } : { ...a, [`${p}${k}`]: JSON.stringify(v) }), {});

/** A catalog variant agrees with the extraction when every extracted value is present and equal. */
const agrees = (extracted: any, catalog: any) => {
  const e = flat(extracted), c = flat(catalog);
  const keys = Object.keys(e);
  return keys.length > 0 && keys.every((k) => c[k] === e[k]);
};

/** The catalog part this suggestion points at: exact part number, else the pick, else one agreeing with the extracted specs. */
export const likelyMatch = (s: any) =>
  (s.catalogMatches ?? []).find((m: any) => m.exactCodeMatch)
  ?? (s.catalogPick && (s.catalogMatches ?? []).find((m: any) => m.id === s.catalogPick.id))
  ?? (s.catalogMatches ?? []).find((m: any) => agrees(s.specs, m.specs));

export const pickedBy = (s: any): string | null => {
  if (!s.catalogPick) return null;
  return ({ part_number: 'exact part number', retrieval: 'catalog match, no AI needed', model: `AI pick (${s.llm?.model ?? 'model'})` } as Record<string, string>)[s.catalogPick.by] ?? s.catalogPick.by;
};

export const readBy = (s: any) => (s.llm?.used ? `${s.llm.provider} ${s.llm.model}${s.llm.images ? ` with ${s.llm.images} photo${s.llm.images === 1 ? '' : 's'}` : ''}` : 'Offline parser only');

/** "Likely part" line for a <dl className="kv">. */
export const LikelyPart = ({ s }: { s: any }) => {
  const m = likelyMatch(s);
  if (!s.catalogPick) return null;
  return <><dt>Likely part</dt><dd>{m ? `${m.brand} ${m.model}` : s.catalogPick.id}, {pickedBy(s)}, {Math.round(s.catalogPick.confidence * 100)}%</dd></>;
};

/** One line per catalog candidate: what kind of match it is, why it was offered, what the listing leaves open. */
export const MatchNote = ({ s, m }: { s: any; m: any }) => {
  const expert = useExpert();
  const nameOf = useSpecName();
  // "specs agree: brakeType, caliperMount" → the names the rest of Simple view uses
  const reason = (r: string) => (expert ? r : r.replace(/^specs agree: (.*)$/, (_, list: string) => `same ${list.split(', ').map((k) => nameOf(k).toLowerCase()).join(', ')}`).replace(/^words? (.*)$/, 'same words: $1'));
  const picked = s.catalogPick?.id === m.id && !m.exactCodeMatch;
  return (
    <>
      {m.modelCode}{m.modelCode ? ', ' : ''}{m.exactCodeMatch ? <span className="match-note">exact part number</span> : picked ? <span className="match-note">{pickedBy(s)}</span> : m.strong ? 'strong match' : 'possible match'}
      {!m.exactCodeMatch && m.reasons?.length > 0 && <div>Why: {m.reasons.map(reason).join('; ')}</div>}
      {!m.exactCodeMatch && m.identified === false && m.missing?.length > 0 && <div>The listing does not say: {m.missing.join(', ')}</div>}
    </>
  );
};

export const MatchList = ({ s }: { s: any }) => (s.catalogMatches?.length > 0 ? (
  <>
    <h3 style={{ marginTop: 14 }}>Catalog matches</h3>
    <ul className="small">
      {s.catalogMatches.map((m: any) => (
        <li key={m.id} style={{ marginBottom: 6 }}>
          <Link to={`/catalog/${m.id}`}>{m.brand} {m.model}</Link> <StatusPill s={m.specStatus} />
          <div className="muted"><MatchNote s={s} m={m} /></div>
        </li>
      ))}
    </ul>
  </>
) : null);

/**
 * Right-hand column. With a pick, the specs that apply are the catalog record's, not the listing's:
 * "missing" there would be wrong, so they are shown as the linked part's specs.
 */
export const SpecsColumn = ({ s }: { s: any }) => {
  const m = s.catalogPick ? likelyMatch(s) : null;
  const listed = s.specs ?? {};
  if (m) {
    return (
      <div>
        <h3 style={{ marginBottom: 6 }}>Specs of the linked part</h3>
        <p className="small muted" style={{ marginTop: 0 }}>
          From the catalog record <Link to={`/catalog/${m.id}`}>{m.brand} {m.model}</Link> <StatusPill s={m.specStatus} />, not from the listing.
          {m.specStatus !== 'verified' && ' That record still needs review before it can back a sale.'}
        </p>
        <SpecTable specs={m.specs ?? {}} highlight={[]} />
        {Object.keys(listed).length > 0 && (
          <details style={{ marginTop: 8 }}>
            <summary className="small muted">Also read from the listing</summary>
            <SpecTable specs={listed} highlight={[]} />
          </details>
        )}
      </div>
    );
  }
  return (
    <div>
      <h3 style={{ marginBottom: 6 }}>Read from the listing</h3>
      {s.missingFields?.length > 0 && <p className="small muted" style={{ marginTop: 0 }}>Highlighted fields are missing: link a catalog part, or add them before the part can be verified.</p>}
      <SpecTable specs={listed} highlight={s.missingFields ?? []} />
    </div>
  );
};
