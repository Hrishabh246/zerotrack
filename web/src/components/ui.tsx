import { AnimatePresence, motion } from 'framer-motion';
import { useEffect, useRef, useState } from 'react';
import type { ChangeEvent, ReactNode } from 'react';

export function Modal({ open, onClose, title, children, wide }: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  wide?: boolean;
}) {
  return (
    <AnimatePresence>
      {open && (
        <motion.div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
        >
          <motion.div
            className="absolute inset-0 bg-black/60 backdrop-blur-[2px]"
            onClick={onClose}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
          />
          <motion.div
            // max-height + internal scroll: tall forms (e.g. Fixed Deposit with 8 fields) must never
            // overflow the screen on phones OR short desktop windows — you can scroll to every field.
            className={`card relative w-full ${wide ? 'max-w-2xl' : 'max-w-md'} max-h-[calc(100dvh-2rem)] overflow-y-auto overscroll-contain p-5 sm:p-6`}
            initial={{ opacity: 0, y: 24, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 16, scale: 0.98 }}
            transition={{ type: 'spring', stiffness: 300, damping: 28 }}
          >
            <div className="mb-4 flex items-center justify-between">
              <h3 className="text-[15px] font-semibold">{title}</h3>
              <button
                onClick={onClose}
                aria-label="Close"
                className="grid h-8 w-8 place-items-center rounded-lg text-mut transition-colors hover:bg-raise hover:text-ink"
              >
                ✕
              </button>
            </div>
            {children}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-[12px] font-medium text-mut">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-[11px] text-mut/70">{hint}</span>}
    </label>
  );
}

export function BtnPrimary({ children, onClick, disabled, type = 'button' }: {
  children: ReactNode; onClick?: () => void; disabled?: boolean; type?: 'button' | 'submit';
}) {
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled}
      className="rounded-xl bg-em px-4 py-2.5 text-[13px] font-semibold text-[#05261a] transition-all hover:brightness-110 active:scale-[0.97] disabled:opacity-50"
    >
      {children}
    </button>
  );
}

export function BtnGhost({ children, onClick, danger, title }: { children: ReactNode; onClick?: () => void; danger?: boolean; title?: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={title}
      className={`rounded-xl border px-3.5 py-2 text-[12.5px] font-medium transition-all active:scale-[0.97] ${
        danger ? 'border-ro/40 text-ro hover:bg-ro/10' : 'border-line text-mut hover:text-ink'
      }`}
    >
      {children}
    </button>
  );
}

export function EmptyState({ icon, title, sub, action }: { icon: ReactNode; title: string; sub: string; action?: ReactNode }) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      className="flex flex-col items-center justify-center gap-3 px-6 py-12 text-center"
    >
      <span className="grid h-12 w-12 place-items-center rounded-2xl bg-em/10 text-em">{icon}</span>
      <div>
        <p className="text-[14px] font-semibold">{title}</p>
        <p className="mt-1 max-w-sm text-[12.5px] text-mut">{sub}</p>
      </div>
      {action}
    </motion.div>
  );
}

export async function apiError(e: unknown): Promise<string> {
  if (e instanceof Response) {
    try {
      const j = await e.json();
      return j.error || `HTTP ${e.status}`;
    } catch {
      return `HTTP ${e.status}`;
    }
  }
  return e instanceof Error ? e.message : String(e);
}


// iOS/Safari opens a <input type="date"> only after TWO taps. This gives it ONE-tap:
// call from an onClick on any date input; on Safari it invokes the native picker directly.
export function requestDatePicker(input: HTMLInputElement | null | undefined) {
  try {
    const el = input as any;
    if (el && typeof el.webkitRequestPicker === 'function') el.webkitRequestPicker({});
  } catch { /* not supported - falls back to normal two-tap behaviour */ }
}

export function DateInput({ className, value, onChange }: {
  className?: string;
  value: string; // 'YYYY-MM-DD'
  onChange: (e: ChangeEvent<HTMLInputElement>) => void;
}) {
  // Custom in-app calendar. The native <input type="date"> is unreliable on phones
  // (iOS Safari needs two taps, some webviews don't open at all). This one opens the
  // moment you tap it, on EVERY device — no zooming, no double-tap, nothing to break.
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);

  const today = new Date();
  const parts = /^\d{4}-\d{2}-\d{2}/.test(value) ? (value || '').split('-') : [];
  // month shown in the picker (defaults to the field's value, else today)
  const [view, setView] = useState<{ y: number; m: number }>(() => {
    const d = parts.length === 3 ? new Date(Number(parts[0]), Number(parts[1]) - 1, 1) : today;
    return { y: d.getFullYear(), m: d.getMonth() };
  });

  // close when tapping outside the whole widget
  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent | TouchEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', onDoc);
    document.addEventListener('touchstart', onDoc, { passive: true });
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDoc);
      document.removeEventListener('touchstart', onDoc);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const pad = (n: number) => String(n).padStart(2, '0');
  const first = new Date(view.y, view.m, 1);
  const startDow = (first.getDay() + 6) % 7; // Monday-first grid
  const daysInMonth = new Date(view.y, view.m + 1, 0).getDate();
  const cells: Array<number | null> = [
    ...Array.from({ length: startDow }, () => null),
    ...Array.from({ length: daysInMonth }, (_, i) => i + 1),
  ];

  const pick = (day: number) => {
    onChange({ target: { value: `${view.y}-${pad(view.m + 1)}-${pad(day)}` } } as unknown as ChangeEvent<HTMLInputElement>);
    setOpen(false);
  };
  const shift = (deltaMonths: number) => setView((v) => {
    const d = new Date(v.y, v.m + deltaMonths, 1);
    return { y: d.getFullYear(), m: d.getMonth() };
  });
  const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const isToday = (day: number) => view.y === today.getFullYear() && view.m === today.getMonth() && day === today.getDate();
  const isSelected = (day: number) => parts.length === 3 && Number(parts[0]) === view.y && Number(parts[1]) - 1 === view.m && Number(parts[2]) === day;
  // display in a friendly dd/mm/yyyy (storage stays ISO YYYY-MM-DD for the server)
  const pretty = () => {
    if (parts.length !== 3) return '';
    return `${pad(Number(parts[2]))}/${pad(Number(parts[1]))}/${parts[0]}`;
  };

  return (
    <div ref={wrapRef} className="relative">
      <button
        type="button"
        className={(className || 'input') + ' flex w-full items-center justify-between gap-2 text-left'}
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="dialog"
      >
        <span className={'num ' + (value ? '' : 'text-mut')}>{pretty() || 'dd / mm / yyyy'}</span>
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" className="shrink-0 opacity-70">
          <rect x="3" y="4" width="18" height="17" rx="3" /><path d="M8 2v4M16 2v4M3 9h18" />
        </svg>
      </button>

      {open && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-black/65 backdrop-blur-[2px]" onClick={() => setOpen(false)} />
          <div className="card relative z-10 w-full max-w-xs p-4" onClick={(e) => e.stopPropagation()}>
            <div className="mb-3 flex items-center justify-between">
              <button type="button" className="rounded-lg px-2.5 py-1.5 text-[15px] hover:bg-white/5" onClick={() => shift(-1)} aria-label="Previous month">‹</button>
              <div className="text-center">
                <div className="text-[13.5px] font-semibold">{MONTHS[view.m]} {view.y}</div>
                <div className="text-[10px] text-mut">pick a date</div>
              </div>
              <button type="button" className="rounded-lg px-2.5 py-1.5 text-[15px] hover:bg-white/5" onClick={() => shift(1)} aria-label="Next month">›</button>
            </div>

            <div className="mb-1 grid grid-cols-7 gap-1">
              {['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'].map((d) => (
                <div key={d} className="text-center text-[9.5px] font-semibold uppercase tracking-wide text-mut">{d}</div>
              ))}
            </div>
            <div className="grid grid-cols-7 gap-1">
              {cells.map((day, i) => day === null ? (
                <div key={'e' + i} />
              ) : (
                <button
                  key={day}
                  type="button"
                  onClick={() => pick(day)}
                  className="num rounded-lg py-1.5 text-[12px] font-medium transition-colors"
                  style={isSelected(day)
                    ? { background: 'var(--c-em)', color: '#04150f', fontWeight: 700 }
                    : isToday(day)
                      ? { border: '1px solid var(--c-em)' }
                      : { color: 'var(--c-text)' }}
                >
                  {day}
                </button>
              ))}
            </div>

            <div className="mt-3 flex items-center justify-between">
              <button type="button" className="rounded-lg px-3 py-1.5 text-[11.5px] font-semibold text-mut hover:bg-white/5" onClick={() => { const t = new Date(); setView({ y: t.getFullYear(), m: t.getMonth() }); }}>Today</button>
              <button type="button" className="rounded-lg px-3 py-1.5 text-[11.5px] font-semibold hover:bg-white/5" onClick={() => setOpen(false)}>Close</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
