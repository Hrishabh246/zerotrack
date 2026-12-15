import { motion } from 'framer-motion';
import { Moon, Sun } from 'lucide-react';
import { useLocation } from 'react-router-dom';
import { useSettings } from '../hooks/useSettings';
import { usePeriod, MONTHS, periodLabel } from '../hooks/period';

// Only the Dashboard uses the shared period — Planning & Transactions have their
// own month/year pickers, so we don't show a second (confusing) one there.
const PERIOD_ROUTES = new Set(['/', '/dashboard']);

export function Topbar() {
  const { settings, setTheme } = useSettings();
  const p = usePeriod();
  const { pathname } = useLocation();
  const dark = (settings?.theme ?? 'dark') === 'dark';
  const currentYear = new Date().getFullYear();
  const years = Array.from({ length: 101 }, (_, i) => currentYear + i);
  const showPeriod = PERIOD_ROUTES.has(pathname);

  return (
    <header className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-line px-3 py-2.5 sm:px-6 lg:h-[70px] lg:px-8">
      <div className="min-w-0">
        <h1 className="truncate text-[19px] font-semibold tracking-tight">{showPeriod ? periodLabel(p) : 'ZeroTrack'}</h1>
        <p className="text-[12px] text-mut">
          {showPeriod
            ? 'Your zero-based overview · everything below follows this period'
            : 'Setup · configure the building blocks of your budget'}
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-2 sm:gap-3">
        {showPeriod && (
          <motion.div
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            className="flex items-center gap-2 rounded-xl border border-line bg-surface p-1.5"
            style={{ boxShadow: 'var(--shadow-card)' }}
          >
            <select aria-label="Year" className="input !border-transparent !bg-transparent !py-1.5 font-semibold" value={p.year} onChange={(e) => p.setYear(Number(e.target.value))}>
              {years.map((y) => (
                <option key={y} value={y}>{y}</option>
              ))}
            </select>
            <span className="h-5 w-px bg-line" />
            <div className="flex items-center gap-1">
              <button onClick={() => p.setMode('month')}
                className={`rounded-lg px-3 py-1.5 text-[12.5px] font-medium transition-colors ${p.mode === 'month' ? 'bg-em/15 text-em' : 'text-mut hover:text-ink'}`}>
                Month
              </button>
              <button onClick={() => p.setMode('year')}
                className={`rounded-lg px-3 py-1.5 text-[12.5px] font-medium transition-colors ${p.mode === 'year' ? 'bg-em/15 text-em' : 'text-mut hover:text-ink'}`}>
                Total Year
              </button>
            </div>
            {p.mode === 'month' && (
              <select aria-label="Month" className="input !border-transparent !bg-transparent !py-1.5 font-semibold" value={p.month} onChange={(e) => p.setMonth(Number(e.target.value))}>
                {MONTHS.map((m, i) => (
                  <option key={m} value={i + 1}>{m}</option>
                ))}
              </select>
            )}
          </motion.div>
        )}

        <button
          onClick={() => setTheme(dark ? 'light' : 'dark')}
          aria-label="Toggle theme"
          className="grid h-10 w-10 place-items-center rounded-xl border border-line bg-surface text-mut transition-all hover:text-ink active:scale-95"
          style={{ boxShadow: 'var(--shadow-card)' }}
        >
          <motion.span key={dark ? 'moon' : 'sun'} initial={{ rotate: -60, opacity: 0 }} animate={{ rotate: 0, opacity: 1 }} transition={{ type: 'spring', stiffness: 250, damping: 20 }}>
            {dark ? <Moon size={17} /> : <Sun size={17} />}
          </motion.span>
        </button>
      </div>
    </header>
  );
}
