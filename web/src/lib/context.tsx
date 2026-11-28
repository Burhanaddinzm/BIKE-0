import { createContext, useCallback, useContext, useState, type ReactNode } from 'react';
import { setDefaultCurrency, useApi } from './api';

export type Registry = {
  rulesVersion: number;
  currency: string;
  partTypes: { type: string; slots: string[]; requiredFields: string[]; measurements: { key: string; label: string; kind: string }[] }[];
  slots: string[];
  connections: { id: string; a: string; b: string; label: string }[];
  standards: Record<string, Record<string, string>>;
};

const RegistryCtx = createContext<Registry | null>(null);
export const useRegistry = () => useContext(RegistryCtx);

export const RegistryProvider = ({ children }: { children: ReactNode }) => {
  const { data } = useApi<Registry>('/v1/registry');
  if (data) setDefaultCurrency(data.currency);
  return <RegistryCtx.Provider value={data}>{children}</RegistryCtx.Provider>;
};

type Toast = { id: number; tone: 'ok' | 'bad'; text: string };
const ToastCtx = createContext<(tone: Toast['tone'], text: string) => void>(() => {});
export const useToast = () => useContext(ToastCtx);

export const ToastProvider = ({ children }: { children: ReactNode }) => {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const push = useCallback((tone: Toast['tone'], text: string) => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t, { id, tone, text }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 4200);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="toasts" role="status" aria-live="polite">
        {toasts.map((t) => <div key={t.id} className={`toast toast-${t.tone}`}>{t.text}</div>)}
      </div>
    </ToastCtx.Provider>
  );
};
