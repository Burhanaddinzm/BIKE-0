import { useCallback, useEffect, useRef, useState } from 'react';

/** Connection settings live in localStorage so a tester can point the UI at any API with any key. */
const KEY = 'bike0.settings';
export type Settings = { apiKey: string; actor: string };
export const getSettings = (): Settings => {
  try {
    return { apiKey: '', actor: 'workshop', ...JSON.parse(localStorage.getItem(KEY) ?? '{}') };
  } catch {
    return { apiKey: '', actor: 'workshop' };
  }
};
export const saveSettings = (s: Settings) => {
  try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* storage unavailable: settings last for this tab only */ }
};

export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string, public details?: any) {
    super(message);
  }
  /** Zero-fault gate blockers, validation issues, or nothing. */
  get lines(): string[] {
    if (Array.isArray(this.details?.blockers)) return this.details.blockers;
    if (Array.isArray(this.details)) return this.details.map((d: any) => (d.path ? `${d.path}: ${d.message}` : d.message ?? JSON.stringify(d)));
    return [];
  }
}

/** Header values may only hold Latin-1, and a name like "Əli" or "Łukasz" would make every request fail: send it encoded. */
export const authHeaders = (): Record<string, string> => {
  const s = getSettings();
  const key = s.apiKey.trim();
  return { ...(key ? { 'x-api-key': encodeURI(key) } : {}), 'x-actor': encodeURIComponent(s.actor.trim() || 'workshop') };
};
const headers = (json: boolean): HeadersInit => ({ ...(json ? { 'content-type': 'application/json' } : {}), ...authHeaders() });

/** Fired after every successful change, so counts elsewhere on the page (the sidebar) can refresh. */
export const CHANGED = 'bike0:changed';
const changed = <T,>(r: T): T => { window.dispatchEvent(new Event(CHANGED)); return r; };

const handle = async (res: Response) => {
  if (res.status === 204) return null;
  const text = await res.text();
  let body: any = null;
  try { body = text ? JSON.parse(text) : null; } catch { /* a proxy's HTML error page: the status says enough */ }
  if (!res.ok) throw new ApiError(res.status, body?.error ?? 'ERROR', body?.message ?? res.statusText, body?.details);
  return body;
};

export const api = {
  get: <T = any>(path: string): Promise<T> => fetch(path, { headers: headers(false) }).then(handle),
  post: <T = any>(path: string, body?: unknown): Promise<T> => fetch(path, { method: 'POST', headers: headers(true), body: JSON.stringify(body ?? {}) }).then(handle).then(changed),
  put: <T = any>(path: string, body?: unknown): Promise<T> => fetch(path, { method: 'PUT', headers: headers(true), body: JSON.stringify(body ?? {}) }).then(handle).then(changed),
  patch: <T = any>(path: string, body?: unknown): Promise<T> => fetch(path, { method: 'PATCH', headers: headers(true), body: JSON.stringify(body ?? {}) }).then(handle).then(changed),
  del: (path: string) => fetch(path, { method: 'DELETE', headers: headers(false) }).then(handle).then(changed),
  upload: <T = any>(path: string, file: File): Promise<T> => {
    const fd = new FormData();
    fd.append('file', file);
    return fetch(path, { method: 'POST', headers: headers(false), body: fd }).then(handle);
  },
};

export const qs = (o: Record<string, unknown>) => {
  const p = new URLSearchParams();
  Object.entries(o).forEach(([k, v]) => v !== undefined && v !== null && v !== '' && p.set(k, String(v)));
  const s = p.toString();
  return s ? `?${s}` : '';
};

/** Fetch on mount / when the path changes; `reload` re-fetches. A null path skips fetching. */
export const useApi = <T = any>(path: string | null) => {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<ApiError | Error | null>(null);
  const [loading, setLoading] = useState(!!path);
  const seq = useRef(0);
  const load = useCallback(async () => {
    if (!path) return;
    const n = ++seq.current;
    setLoading(true);
    try {
      const d = await api.get<T>(path);
      if (n === seq.current) { setData(d); setError(null); }
    } catch (e) {
      if (n === seq.current) setError(e as Error);
    } finally {
      if (n === seq.current) setLoading(false);
    }
  }, [path]);
  useEffect(() => { load(); }, [load]);
  return { data, error, loading, reload: load, setData };
};

/** Default currency for display and inputs; replaced by the server's DEFAULT_CURRENCY once /v1/registry loads. */
let defaultCurrency = 'USD';
export const setDefaultCurrency = (c?: string) => { if (c) defaultCurrency = c; };
export const currencyCode = () => defaultCurrency;

export const money = (minor?: number | null, currency?: string | null) => {
  if (minor == null) return '—';
  try {
    return new Intl.NumberFormat(undefined, { style: 'currency', currency: currency || defaultCurrency }).format(minor / 100);
  } catch {
    return `${(minor / 100).toFixed(2)} ${currency || defaultCurrency}`;
  }
};

const ACRONYMS: Record<string, string> = { bsd: 'BSD', oln: 'OLN', bb: 'BB', fd: 'FD', rd: 'RD', igh: 'IGH', udh: 'UDH', mtb: 'MTB', oem: 'OEM', ai: 'AI' };
const WORDS: Record<string, string> = { tire: 'tyre', ebike: 'e-bike' };

/** "2021", "2021–2022", "2024 on", or nothing. */
export const years = (from?: number | null, to?: number | null) => (!from ? '' : to === from ? String(from) : to ? `${from}–${to}` : `${from} on`);

/** Codes the way a mechanic says them: wheel_front → "Front wheel", tire → "Tyre", mtb → "MTB". */
export const label = (s?: string | null) => {
  if (!s) return '—';
  const side = s.match(/^(.+)_(front|rear)$/);
  const text = (side ? `${side[2]}_${side[1]}` : s).split(/[_ ]/).map((w) => ACRONYMS[w] ?? WORDS[w] ?? w).join(' ');
  return text.charAt(0).toUpperCase() + text.slice(1);
};
/** The same inside a sentence: "front wheel", but still "BB shell". */
export const lower = (s?: string | null) => label(s).replace(/^[A-Z](?=[a-z-])/, (c) => c.toLowerCase());
/** "spindleLengthMm" → "Spindle length (mm)", "rotorThicknessMm.min" → "Rotor thickness (mm), min". */
export const specLabel = (path: string) =>
  path.split('.').map((seg, i) => {
    const idx = seg.match(/\[(\d+)\]$/);
    const base = seg.replace(/\[\d+\]$/, '');
    let unit = '';
    let core = base;
    for (const [suffix, u] of [['Mm', 'mm'], ['Deg', '°'], ['Wh', 'Wh'], ['Percent', '%'], ['Cm', 'cm'], ['W', 'W'], ['A', 'A']] as const) {
      if (core.endsWith(suffix) && core.length > suffix.length) { core = core.slice(0, -suffix.length); unit = ` (${u})`; break; }
    }
    const words = core.replace(/([a-z0-9])([A-Z])/g, '$1 $2').split(' ').map((w, j) => {
      const low = w.toLowerCase();
      if (ACRONYMS[low]) return ACRONYMS[low];
      if (/^[A-Z0-9]{2,}$/.test(w)) return w;
      return j === 0 && i === 0 ? low.charAt(0).toUpperCase() + low.slice(1) : low;
    });
    return `${words.join(' ').replace(/\bA2 c\b/i, 'A2C')}${unit}${idx ? ` ${Number(idx[1]) + 1}` : ''}`;
  }).join(', ');
