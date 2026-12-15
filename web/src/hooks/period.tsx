import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';

export const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];
export const MONTHS_SHORT = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];

export type PeriodMode = 'month' | 'year';
export type PeriodState = { year: number; month: number; mode: PeriodMode };
type PeriodApi = PeriodState & {
  setMonth: (m: number) => void;
  setYear: (y: number) => void;
  setMode: (mode: PeriodMode) => void;
  /** Inclusive list of (year, month) pairs covered by the selection. */
  range: Array<{ y: number; m: number }>;
};

const Ctx = createContext<PeriodApi | null>(null);

export function PeriodProvider({ children }: { children: ReactNode }) {
  const now = new Date();
  const [state, setState] = useState<PeriodState>({
    year: now.getFullYear(),
    month: now.getMonth() + 1,
    mode: 'month',
  });

  const setMonth = useCallback((m: number) => setState((s) => ({ ...s, month: m, mode: 'month' })), []);
  const setYear = useCallback((y: number) => setState((s) => ({ ...s, year: y })), []);
  const setMode = useCallback((mode: PeriodMode) => setState((s) => ({ ...s, mode })), []);

  const range = useMemo(() => {
    if (state.mode === 'year') return Array.from({ length: 12 }, (_, i) => ({ y: state.year, m: i + 1 }));
    return [{ y: state.year, m: state.month }];
  }, [state]);

  const value = useMemo(() => ({ ...state, setMonth, setYear, setMode, range }),
    [state, setMonth, setYear, setMode, range]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

/** Shared period state — one source of truth for topbar selector AND every page. */
export function usePeriod(): PeriodApi {
  const v = useContext(Ctx);
  if (!v) throw new Error('usePeriod must be used inside <PeriodProvider>');
  return v;
}

export function periodLabel(p: PeriodState) {
  if (p.mode === 'year') return `Total Year ${p.year}`;
  return `${MONTHS[p.month - 1]} ${p.year}`;
}
