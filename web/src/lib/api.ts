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

const headers = (json: boolean): HeadersInit => {
  const s = getSettings();
  return { ...(json ? { 'content-type': 'application/json' } : {}), ...(s.apiKey ? { 'x-api-key': s.apiKey } : {}), 'x-actor': s.actor || 'workshop' };
};

const handle = async (res: Response) => {
  if (res.status === 204) return null;
  const text = await res.text();
  const body = text ? JSON.parse(text) : null;
  if (!res.ok) throw new ApiError(res.status, body?.error ?? 'ERROR', body?.message ?? res.statusText, body?.details);
  return body;
};

export const api = {
  get: <T = any>(path: string): Promise<T> => fetch(path, { headers: headers(false) }).then(handle),
  post: <T = any>(path: string, body?: unknown): Promise<T> => fetch(path, { method: 'POST', headers: headers(true), body: JSON.stringify(body ?? {}) }).then(handle),
  put: <T = any>(path: string, body?: unknown): Promise<T> => fetch(path, { method: 'PUT', headers: headers(true), body: JSON.stringify(body ?? {}) }).then(handle),
  patch: <T = any>(path: string, body?: unknown): Promise<T> => fetch(path, { method: 'PATCH', headers: headers(true), body: JSON.stringify(body ?? {}) }).then(handle),
  del: (path: string) => fetch(path, { method: 'DELETE', headers: headers(false) }).then(handle),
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

export const label = (s?: string | null) => (s ? s.replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase()) : '—');

const ACRONYMS: Record<string, string> = { bsd: 'BSD', oln: 'OLN', bb: 'BB', fd: 'FD', rd: 'RD', igh: 'IGH', udh: 'UDH' };
/** "spindleLengthMm" → "Spindle length (mm)", "rotorThicknessMm.min" → "Rotor thickness (mm), min". */
export const specLabel = (path: string) =>
  path.split('.').map((seg, i) => {
    const idx = seg.match(/\[(\d+)\]$/);
    const base = seg.replace(/\[\d+\]$/, '');
    let unit = '';
    let core = base;
    for (const [suffix, u] of [['Mm', 'mm'], ['Deg', '°'], ['Wh', 'Wh'], ['Percent', '%'], ['Cm', 'cm']] as const) {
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
