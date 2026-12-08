import { useExpert } from '../lib/view';

/**
 * Bike model notes carry three things: a summary, the sources the data came from, and the values
 * that were assumed rather than read from a spec sheet. Stored as plain text (see bikeNotes in the
 * seed); older rows put each block on one line, newer rows use "- " lines.
 */
export type ParsedNotes = { summary: string; sources: string[]; assumed: string[] };

const SOURCES = 'Sources:';
const ASSUMED = 'Not on the spec sheet (verify first):';

export const parseBikeNotes = (text?: string | null): ParsedNotes => {
  const out: ParsedNotes = { summary: '', sources: [], assumed: [] };
  if (!text) return out;
  let block: 'summary' | 'sources' | 'assumed' = 'summary';
  const summary: string[] = [];
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (line.startsWith(SOURCES)) {
      block = 'sources';
      const rest = line.slice(SOURCES.length).trim();
      if (rest) out.sources.push(...rest.split(' ; ').map((x) => x.trim()).filter(Boolean));
    } else if (line.startsWith(ASSUMED)) {
      block = 'assumed';
      const rest = line.slice(ASSUMED.length).trim();
      if (rest) out.assumed.push(...rest.split('; ').map((x) => x.trim()).filter(Boolean));
    } else if (block === 'summary') summary.push(line);
    else if (line.startsWith('- ')) (block === 'sources' ? out.sources : out.assumed).push(line.slice(2));
  }
  out.summary = summary.filter(Boolean).join(' ');
  return out;
};

const host = (u: string) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return u; } };

export const BikeNotes = ({ notes }: { notes: ParsedNotes }) => {
  const expert = useExpert();
  if (!notes.sources.length && !notes.assumed.length) return null;
  const sources = (
    <ul className="small source-list">
      {notes.sources.map((u) => <li key={u}>{/^https?:\/\//.test(u) ? <a href={u} target="_blank" rel="noreferrer">{expert ? u : host(u)}</a> : u}</li>)}
    </ul>
  );
  const assumed = <ul className="small">{notes.assumed.map((a, i) => <li key={i}>{a}</li>)}</ul>;
  if (expert) {
    return (
      <div className="grid-2 notes-blocks">
        {notes.assumed.length > 0 && <div><h3>Not on the spec sheet ({notes.assumed.length})</h3>{assumed}</div>}
        {notes.sources.length > 0 && <div><h3>Sources ({notes.sources.length})</h3>{sources}</div>}
      </div>
    );
  }
  return (
    <div className="notes-simple">
      {notes.assumed.length > 0 && (
        <p className="small" style={{ margin: 0 }}>
          <strong>{notes.assumed.length} value{notes.assumed.length === 1 ? ' was' : 's were'} assumed</strong>, not taken from the maker’s spec sheet. Check them on the real bike before promising a fit.
        </p>
      )}
      <div className="row small">
        {notes.assumed.length > 0 && <details><summary>What was assumed</summary>{assumed}</details>}
        {notes.sources.length > 0 && <details><summary>Where the data comes from ({notes.sources.length})</summary>{sources}</details>}
      </div>
    </div>
  );
};
