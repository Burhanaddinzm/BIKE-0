import { createContext, useCallback, useContext, useState, type ReactNode } from 'react';

/**
 * Two ways to read the same workshop:
 * - simple: plain words, the answer first, raw specs and rule codes tucked behind "technical details".
 * - expert: everything on screen — spec keys, standard codes, rule codes, JSON editors.
 * The data and the verdicts are identical in both; only the presentation changes.
 */
export type ViewMode = 'simple' | 'expert';
const KEY = 'bike0.view';

const read = (): ViewMode => {
  try { return localStorage.getItem(KEY) === 'expert' ? 'expert' : 'simple'; } catch { return 'simple'; }
};

const ViewCtx = createContext<{ mode: ViewMode; setMode: (m: ViewMode) => void }>({ mode: 'simple', setMode: () => {} });

export const ViewModeProvider = ({ children }: { children: ReactNode }) => {
  const [mode, set] = useState<ViewMode>(read);
  const setMode = useCallback((m: ViewMode) => {
    set(m);
    try { localStorage.setItem(KEY, m); } catch { /* storage unavailable: the choice lasts for this tab */ }
  }, []);
  return <ViewCtx.Provider value={{ mode, setMode }}>{children}</ViewCtx.Provider>;
};

export const useViewMode = () => useContext(ViewCtx);
export const useExpert = () => useContext(ViewCtx).mode === 'expert';

/** Simple/Expert switch. */
export const ViewSwitch = ({ dark }: { dark?: boolean }) => {
  const { mode, setMode } = useViewMode();
  return (
    <div className={`seg${dark ? ' seg-dark' : ''}`} role="group" aria-label="How much detail to show">
      <button aria-pressed={mode === 'simple'} onClick={() => setMode('simple')} title="Plain words, answers first">Simple</button>
      <button aria-pressed={mode === 'expert'} onClick={() => setMode('expert')} title="Spec keys, standard codes, rule codes and JSON">Expert</button>
    </div>
  );
};
