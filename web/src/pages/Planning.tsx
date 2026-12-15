import { Fragment, useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ChevronLeft, ChevronRight, Copy, Sparkles } from 'lucide-react';
import { listCategories, fetchBudgetYear, setBudget, fillBudgetMonth, copyBudgetYear, budgetYears, type Category, type BudgetCell } from '../lib/data';
import { useCountUp } from '../lib/useCountUp';
import { money } from '../lib/format';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const GROUPS: Array<{ key: Category['type']; label: string; color: string }> = [
  { key: 'income', label: 'Income', color: 'var(--c-em)' },
  { key: 'expense', label: 'Expenses', color: 'var(--c-ro)' },
  { key: 'savings', label: 'Savings', color: 'var(--c-sav)' },
];

type CellMap = Record<string, number>; // category_id -> amount for one month

export default function PlanningPage() {
  const now = new Date().getFullYear();
  const [year, setYear] = useState(now);
  const [cats, setCats] = useState<Category[]>([]);
  const [cells, setCells] = useState<Record<number, CellMap>>({}); // month -> {catId: amount}
  const [future, setFuture] = useState<Array<{ year: number; total: number | null }>>([]);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [flash, setFlash] = useState<string | null>(null);
  const [planYears, setPlanYears] = useState<Array<{ year: number; cells: number; total: number }>>([]);
  const [showRest, setShowRest] = useState<Record<string, boolean>>({}); // group key → show un-planned categories

  useEffect(() => { budgetYears().then(setPlanYears).catch(() => {}); }, [year]); // refresh after loads/copies

  // ---- load categories + budgets for the planning year ---------------------
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const c = await listCategories();
        const rows = await fetchBudgetYear(year);
        if (!alive) return;
        setCats(c);
        const byMonth: Record<number, CellMap> = {};
        for (const r of rows) {
          (byMonth[r.month] ||= {})[r.category_id] = r.amount;
        }
        setCells(byMonth);
        setLoaded(true);
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
        setLoaded(true);
      }
    })();
    return () => { alive = false; };
  }, [year]);

  // ---- future year totals (next 5 years) ------------------------------------
  useEffect(() => {
    let alive = true;
    (async () => {
      const years = Array.from({ length: 5 }, (_, i) => year + 1 + i);
      const results = await Promise.all(
        years.map(async (y) => {
          try {
            const rows = await fetchBudgetYear(y);
            const total = rows.reduce((s, r) => s + r.amount, 0);
            return { year: y, total: rows.length ? total : null };
          } catch {
            return { year: y, total: null };
          }
        }),
      );
      if (alive) setFuture(results);
    })();
    return () => { alive = false; };
  }, [year]);

  // ---- derived: group + grand totals (parent rows include their subs) --------
  const catFullTotal = (c: Category) => {
    let s = 0;
    for (let m = 1; m <= 12; m++) s += cells[m]?.[c.id] || 0;
    for (const x of cats.filter((x) => x.parent_id === c.id)) { let t = 0; for (let m = 1; m <= 12; m++) t += cells[m]?.[x.id] || 0; s += t; }
    return s;
  };

  const grouped = useMemo(() => {
    const g: Record<string, Category[]> = {};
    for (const c of cats) (g[c.type] ||= []).push(c);
    for (const k of Object.keys(g)) {
      g[k].sort((a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name));
      g[k].forEach((main) => {
        (main as any).subs = g[k].filter((s) => s.parent_id === main.id); // attach for rendering
      });
    }
    return g;
  }, [cats]);

  const monthBalance = (m: number): number | null => {
    if (!cats.length) return null;
    let income = 0, out = 0;
    for (const c of cats) {
      const v = cells[m]?.[c.id] || 0;
      if (c.type === 'income') income += v; else out += v;
    }
    return income - out;
  };

  const annualBalance = useMemo(() => {
    let s = 0;
    for (let m = 1; m <= 12; m++) s += monthBalance(m) || 0;
    return s;
  }, [cells, cats]);

  // ---- commit a cell ----------------------------------------------------------
  const commit = async (catId: string, m: number, value: number) => {
    // optimistic
    setCells((cur) => {
      const next = { ...cur, [m]: { ...(cur[m] || {}) } };
      if (value <= 0) delete next[m][catId]; else next[m][catId] = value;
      return next;
    });
    try {
      await setBudget(catId, year, m, value);
      setFlash(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      // rollback-ish: reload
      fetchBudgetYear(year).then((rows) => {
        const byMonth: Record<number, CellMap> = {};
        for (const r of rows) (byMonth[r.month] ||= {})[r.category_id] = r.amount;
        setCells(byMonth);
      });
    }
  };

  const fillAllMonths = async (catId: string, value: number) => {
    try {
      await fillBudgetMonth(catId, year, value);
      setCells((cur) => {
        const next = { ...cur };
        for (let m = 1; m <= 12; m++) next[m] = { ...(next[m] || {}), [catId]: value };
        return next;
      });
      setFlash(`${money(value)} copied to all 12 months of ${year}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  if (!loaded) return <div className="mt-20 text-center text-sm text-mut">Loading your plan…</div>;

  return (
    <motion.section initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -10 }}
      transition={{ type: 'spring', stiffness: 220, damping: 26 }}>
      {/* Header */}
      <div className="mb-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-[15px] font-semibold">Budget Planning</h2>
          <p className="text-[12.5px] text-mut">Zero-based: click any cell to plan it. The goal is “To be allocated” reaching zero.</p>
        </div>
        <div className="flex items-center gap-3">
          <AllocatedPill value={annualBalance} />
          <div className="flex items-center gap-1 rounded-xl border border-line bg-surface p-1" style={{ boxShadow: 'var(--shadow-card)' }}>
            <button onClick={() => setYear((y) => y - 1)} aria-label="Previous year" className="grid h-8 w-8 place-items-center rounded-lg text-mut hover:bg-raise hover:text-ink"><ChevronLeft size={15} /></button>
            <motion.span key={year} initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} className="num w-12 text-center text-[14px] font-semibold">{year}</motion.span>
            <button onClick={() => setYear((y) => Math.min(y + 1, now + 100))} aria-label="Next year" className="grid h-8 w-8 place-items-center rounded-lg text-mut hover:bg-raise hover:text-ink"><ChevronRight size={15} /></button>
            <span className="mx-1 h-5 w-px bg-line" />
            <select
              aria-label="Copy plan from year"
              className="input !border-transparent !bg-transparent !py-1.5 text-[12px] font-medium text-mut hover:text-ink"
              value=""
              onChange={async (e) => {
                const src = Number(e.target.value);
                if (!src || src === year) return;
                try {
                  const { copied } = await copyBudgetYear(src, year);
                  setFlash(`Copied ${copied} planned amount(s) from ${src} to ${year} — including sub-categories`);
                  // reload this year's grid
                  const rows = await fetchBudgetYear(year);
                  const byMonth: Record<number, CellMap> = {};
                  for (const r of rows) (byMonth[r.month] ||= {})[r.category_id] = r.amount;
                  setCells(byMonth);
                } catch (err) {
                  setError(err instanceof Error ? err.message : String(err));
                }
              }}>
              <option value="">Copy plan from…</option>
              {planYears.filter((p) => p.year !== year).map((p) => (
                <option key={p.year} value={p.year}>{p.year} — {p.cells} cells · {money(p.total)}</option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {error && <div className="mb-4 flex items-center gap-2 rounded-xl border border-ro/40 bg-ro/10 px-4 py-3 text-[13px] text-ro">{error}</div>}
      <AnimatePresence>
        {flash && (
          <motion.div initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}
            className="mb-4 flex items-center gap-2 rounded-xl border border-em/30 bg-em/10 px-4 py-2.5 text-[12.5px] font-medium text-em">
            <Sparkles size={14} /> {flash}
            <button onClick={() => setFlash(null)} className="ml-auto text-mut hover:text-ink">✕</button>
          </motion.div>
        )}
      </AnimatePresence>

      {cats.length === 0 ? (
        <div className="card p-8 text-center">
          <p className="text-[14px] font-semibold">No categories yet</p>
          <p className="mt-1 text-[13px] text-mut">Add your income & expense categories in the Setup section first — then come back and plan.</p>
        </div>
      ) : (
        <>
          {/* Grid */}
          <div className="card overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[900px] border-collapse text-[13px]">
                <thead>
                  <tr className="border-b border-line">
                    <th className="sticky left-0 z-10 bg-surface px-4 py-3 text-left text-[11px] font-bold uppercase tracking-wider text-mut min-w-[170px]">Category</th>
                    {MONTHS.map((m, i) => {
                      const bal = monthBalance(i + 1);
                      return (
                        <th key={m} className="px-2 py-3 text-right">
                          <span className="inline-flex flex-col items-center gap-1">
                            <span className="text-[11px] font-bold uppercase tracking-wider text-mut">{m}</span>
                            {bal !== null && (
                              <span className={`h-1.5 w-1.5 rounded-full ${bal < 0 ? 'bg-ro' : bal === 0 ? 'bg-em' : 'bg-gold/70'}`}
                                title={bal < 0 ? `Over-allocated by ${money(Math.abs(bal))}` : `${money(bal)} to allocate`} />
                            )}
                          </span>
                        </th>
                      );
                    })}
                    <th className="px-4 py-3 text-right text-[11px] font-bold uppercase tracking-wider" style={{ color: 'var(--c-em)' }}>Total</th>
                  </tr>
                </thead>
                <tbody>
                  {GROUPS.map(({ key, label, color }) => {
                    const all = (grouped[key] || []).filter((c) => !c.parent_id);
                    // Hide categories that have NOTHING planned this year (e.g. paid-off
                    // debts from a previous year) — "debt2 stays in 2026, disappears in 2027".
                    const rk = `${year}:${key}`;
                    const rows = showRest[rk] ? all : all.filter((c) => catFullTotal(c) > 0);
                    const hiddenCount = all.length - rows.length;
                    const groupTotal = all.reduce((s, c) => s + catFullTotal(c), 0);
                    return (
                      <Fragment key={key}>
                        {rows.length === 0 && groupTotal === 0 ? null : (
                          <GroupRows label={label} color={color} cats={rows}
                            cells={cells} onCommit={commit} onFillAll={fillAllMonths} />
                        )}
                        {hiddenCount > 0 && (
                          <tr className="border-b border-line/40">
                            <td colSpan={14} className="px-4 py-1.5">
                              <button onClick={() => setShowRest((s) => ({ ...s, [rk]: true }))}
                                className="text-[12px] font-medium text-mut/70 underline-offset-2 hover:text-ink hover:underline">
                                + {hiddenCount} more {label.toLowerCase()} (no amount this year) — show
                              </button>
                            </td>
                          </tr>
                        )}
                        {groupTotal > 0 && (
                          <tr className="border-b border-line/60 bg-raise/30">
                            <td className="sticky left-0 z-10 bg-surface px-4 py-2 text-[11.5px] font-bold uppercase tracking-wider" style={{ color }}>
                              Total {label.toLowerCase()} — {year}
                            </td>
                            {MONTHS.map((_, i) => {
                              const v = rows.reduce((s, c) => s + (cells[i + 1]?.[c.id] || 0) + (cats.filter((x) => x.parent_id === c.id).reduce((ss, x) => ss + (cells[i + 1]?.[x.id] || 0), 0)), 0);
                              return <td key={i} className="num px-2 py-2 text-right text-[12px] font-semibold" style={{ color: v > 0 ? color : undefined }}>{v > 0 ? Math.round(v).toLocaleString() : '·'}</td>;
                            })}
                            <td className="num px-4 py-2 text-right text-[13px] font-bold" style={{ color }}>{groupTotal.toLocaleString()}</td>
                          </tr>
                        )}
                      </Fragment>
                    );
                  })}

                </tbody>
              </table>
            </div>
          </div>

          {/* Future years strip */}
          <div className="mt-4">
            <p className="mb-2 text-[11px] font-bold uppercase tracking-wider text-mut/70">Later years — plan ahead</p>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
              {future.map((f) => (
                <button key={f.year} onClick={() => setYear(f.year)}
                  className="card group p-4 text-left transition-all hover:-translate-y-0.5"
                  style={{ boxShadow: 'var(--shadow-card)' }}>
                  <div className="flex items-center justify-between">
                    <span className="text-[12px] font-semibold text-mut group-hover:text-ink">{f.year}</span>
                    <ChevronRight size={13} className="text-mut/40 transition-transform group-hover:translate-x-0.5" />
                  </div>
                  <p className="num mt-1.5 text-[16px] font-semibold">{f.total !== null ? money(f.total) : '—'}</p>
                  <p className="mt-0.5 text-[10.5px] text-mut/70">{f.total !== null ? 'planned · click to edit' : 'not planned yet'}</p>
                </button>
              ))}
            </div>
          </div>

          <p className="mt-4 text-[12px] text-mut/80">
            Tip: type a value in any month, then hover the row and press the <Copy size={11} className="inline" /> icon to copy it to all 12 months. Dot under a month:
            <span className="mx-1 inline-block h-1.5 w-1.5 rounded-full bg-em align-middle" /> balanced ·
            <span className="mx-1 inline-block h-1.5 w-1.5 rounded-full bg-gold/70 align-middle" /> still to allocate ·
            <span className="mx-1 inline-block h-1.5 w-1.5 rounded-full bg-ro align-middle" /> over-allocated
          </p>
        </>
      )}
    </motion.section>
  );
}

function AllocatedPill({ value }: { value: number }) {
  const v = useCountUp(Math.abs(value), 700);
  const over = value < 0;
  const zero = value === 0;
  return (
    <div className="flex items-center gap-3 rounded-xl border px-4 py-2"
      style={{ borderColor: over ? 'color-mix(in srgb, var(--c-ro) 45%, transparent)' : zero ? 'color-mix(in srgb, var(--c-em) 45%, transparent)' : 'var(--c-border)',
               background: over ? 'color-mix(in srgb, var(--c-ro) 8%, transparent)' : zero ? 'color-mix(in srgb, var(--c-em) 8%, transparent)' : 'var(--c-surface)',
               boxShadow: 'var(--shadow-card)' }}>
      <div className="text-right">
        <p className="text-[10px] font-bold uppercase tracking-wider text-mut">To be allocated</p>
        <p className="num text-[17px] font-semibold" style={{ color: over ? 'var(--c-ro)' : zero ? 'var(--c-em)' : 'var(--c-text)' }}>
          {money(v)}
        </p>
      </div>
      <span className={`text-[10.5px] font-medium ${over ? 'text-ro' : zero ? 'text-em' : 'text-mut'}`}>
        {over ? 'over-allocated' : zero ? 'fully planned 🎯' : 'left to plan'}
      </span>
    </div>
  );
}

function GroupRows({ label, color, cats, cells, onCommit, onFillAll }: any) {
  const rowTotal = (catId: string) => {
    let s = 0;
    for (let m = 1; m <= 12; m++) s += cells[m]?.[catId] || 0;
    return s;
  };

  return (
    <>
      <tr className="border-b border-line/60" style={{ background: `color-mix(in srgb, ${color} 6%, transparent)` }}>
        <td colSpan={14} className="px-4 py-2">
          <span className="text-[11.5px] font-bold uppercase tracking-wider" style={{ color }}>{label}</span>
        </td>
      </tr>
      {cats.map((c: Category) => {
        const subs: Category[] = (c as any).subs || [];
        // Parent row total includes its sub-categories (rent + utilities = housing cost)
        const displayTotal = rowTotal(c.id) + subs.reduce((s, x) => s + rowTotal(x.id), 0);
        return (
          <Fragment key={c.id}>
            <Row cat={c} accent={color} cells={cells} onCommit={onCommit} onFillAll={onFillAll} displayTotal={displayTotal} />
            {subs.map((s) => (
              <Row key={s.id} cat={s} isSub accent={color} cells={cells} onCommit={onCommit} onFillAll={onFillAll} displayTotal={rowTotal(s.id)} />
            ))}
          </Fragment>
        );
      })}
    </>
  );
}

function Row({ cat, cells, onCommit, onFillAll, displayTotal, isSub, accent = 'var(--c-em)' }: any) {
  const [fillValue, setFillValue] = useState<number | null>(null);
  const t = useCountUp(displayTotal || 0, 600);
  return (
    <>
      <tr className="group border-b border-line/40 transition-colors hover:bg-raise/50">
        <td className={`sticky left-0 z-10 bg-surface py-0 group-hover:bg-raise ${isSub ? 'pl-[46px]' : 'px-4'}`}>
          <div className="flex items-center gap-2 py-2.5">
            <span className={isSub ? 'h-2 w-2 shrink-0 rounded-full opacity-70' : 'h-2.5 w-2.5 shrink-0 rounded-full'} style={{ background: cat.color || 'var(--c-mut)' }} />
            <span className={`truncate ${isSub ? 'text-[12.5px] text-mut' : 'font-medium'}`}>{cat.name}</span>
          </div>
        </td>
        {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => (
          <td key={m} className="px-1 py-0">
            <EditCell accent={accent} value={cells[m]?.[cat.id] || 0} onCommit={(v) => { setFillValue(v); return onCommit(cat.id, m, v); }} />
          </td>
        ))}
        <td className="px-3 py-0 text-right">
          <span className={`num py-2.5 ${isSub ? 'text-[12.5px] font-medium' : 'font-semibold'}`} style={{ color: isSub ? 'var(--c-mut)' : accent }}>{(displayTotal || 0) > 0 ? money(t) : '—'}</span>
        </td>
      </tr>
      {fillValue !== null && fillValue > 0 && (
        <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
          className="flex items-center justify-end gap-2 border-b border-line/40 bg-em/[0.04] px-4 py-1.5">
          <span className="text-[11px] text-mut">{money(fillValue)} in this month?</span>
          <button onClick={() => { onFillAll(cat.id, fillValue); setFillValue(null); }}
            className="flex items-center gap-1 rounded-lg bg-em/15 px-2.5 py-1 text-[11px] font-semibold text-em transition-transform active:scale-95">
            <Copy size={11} /> Copy to all 12 months
          </button>
          <button onClick={() => setFillValue(null)} className="text-[11px] text-mut hover:text-ink">✕</button>
        </motion.div>
      )}
    </>
  );
}

function EditCell({ value, onCommit, accent = 'var(--c-em)' }: { value: number; onCommit: (v: number) => void; accent?: string }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');

  const begin = () => { setDraft(value ? String(value) : ''); setEditing(true); };
  const commit = () => {
    setEditing(false);
    const v = Math.max(0, Number(draft.replace(',', '.')) || 0);
    if (v !== value) onCommit(v);
  };

  if (editing) {
    return (
      <input
        autoFocus
        type="text"
        inputMode="decimal"
        className="num w-full rounded-lg border border-em/60 bg-raise px-2 py-1.5 text-right text-[12.5px] outline-none"
        style={{ boxShadow: '0 0 0 3px color-mix(in srgb, var(--c-em) 18%, transparent)' }}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') commit();
          if (e.key === 'Escape') { setEditing(false); }
        }}
      />
    );
  }
  return (
    <button
      onClick={begin}
      className={`num w-full rounded-lg px-2 py-1.5 text-right text-[12.5px] transition-colors ${value > 0 ? 'font-medium' : 'text-mut/40 hover:text-mut'}`}
      style={value > 0 ? { background: `color-mix(in srgb, ${accent} 7%, transparent)`, color: accent } : undefined}
    >
      {value > 0 ? Math.round(value).toLocaleString() : '·'}
    </button>
  );
}
