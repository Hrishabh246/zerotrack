import { useEffect, useMemo, useState, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Percent, Wallet, PiggyBank, NotebookPen, CalendarPlus, TrendingUp, TrendingDown, AlertTriangle, Trophy, Target, ArrowLeftRight, Landmark, Plus } from 'lucide-react';
import { KpiCard } from '../components/KpiCard';
import { EChart } from '../components/EChart';
import { money } from '../lib/format';
import { usePeriod, MONTHS_SHORT } from '../hooks/period';
import { useSettings } from '../hooks/useSettings';
import { listCategories, fetchBudgetYear, listTransactions, listGoals, listSummary, listAccounts, type Category, type Tx, type Goal, type Account } from '../lib/data';
import * as echarts from 'echarts';

const KINDS = [
  { key: 'income', label: 'Income', colorVar: '--c-em' },
  { key: 'expense', label: 'Expenses', colorVar: '--c-ro' },
  { key: 'savings', label: 'Savings', colorVar: '--c-sav' },
] as const;
type Kind = (typeof KINDS)[number]['key'];

const pad = (n: number) => String(n).padStart(2, '0');
const r2 = (v: number) => Math.round(v * 100) / 100;
/** ECharts draws on canvas — CSS variables don't resolve there, so read computed values. */
function cssColor(varName: string, fallback: string): string {
  const v = getComputedStyle(document.documentElement).getPropertyValue(varName).trim();
  return v || fallback;
}
const FALLBACKS: Record<string, string> = { '--c-em': '#34d399', '--c-ro': '#fb7185', '--c-sav': '#60a5fa', '--c-gold': '#fbbf24', '--c-mut': '#8b93a7' };

export default function Dashboard() {
  const p = usePeriod();
  const { settings } = useSettings();
  const themeKey = settings?.theme ?? 'dark';

  const [cats, setCats] = useState<Category[]>([]);
  const [budgets, setBudgets] = useState<Record<string, number>>({}); // "catId|y|m" -> amount
  const [txs, setTxs] = useState<Tx[]>([]);
  const [goals, setGoals] = useState<Goal[]>([]);
  const [pool, setPool] = useState<{ total_saved: number; spent_from_pools: number; savings_pool: number } | null>(null);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [focusMonth, setFocusMonth] = useState<number | null>(null);
  const [loaded, setLoaded] = useState(false);

  // reset month-focus when the period changes
  useEffect(() => { setFocusMonth(null); }, [p.year, p.month, p.mode]);

  // ---- load everything for the selected period ---------------------------------
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const c = await listCategories();
        const years = [...new Set(p.range.map((r) => r.y))];
        const bYears = await Promise.all(years.map((y) => fetchBudgetYear(y).catch(() => [])));
        // Load the WHOLE calendar year: KPI/donut/breakdown still filter by the
        // selected period via inRange — but the Month-by-Month chart needs every
        // month's data at once, else other months render as 0 (only 1 bar).
        const from = `${p.year}-01-01`;
        const to = `${p.year}-12-31`;
        const t = await listTransactions({ from, to });
        if (!alive) return;
        setCats(c); setTxs(t);
        const map: Record<string, number> = {};
        for (const rows of bYears) for (const r of rows) map[`${r.category_id}|${r.year}|${r.month}`] = r.amount;
        setBudgets(map);
      Promise.all([listGoals(), listSummary(), listAccounts().catch(() => [])]).then(([g, s, a]) => {
        if (!alive) return;
        setGoals(g.goals); setPool(s); setAccounts(a);
      }).catch(() => {});
      } catch { /* fall through to loaded */ }
      if (alive) setLoaded(true);
    })();
    return () => { alive = false; };
  }, [p.year, p.month, p.mode]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---- structure: main categories + their subs ----------------------------------
  const mains = useMemo(() => {
    const roots = cats.filter((c) => !c.parent_id).sort((a, b) => a.sort_order - b.sort_order);
    return {
      income: roots.filter((c) => c.type === 'income').map((cat) => ({ cat, subs: cats.filter((s) => s.parent_id === cat.id) })),
      expense: roots.filter((c) => c.type === 'expense').map((cat) => ({ cat, subs: cats.filter((s) => s.parent_id === cat.id) })),
      savings: roots.filter((c) => c.type === 'savings').map((cat) => ({ cat, subs: cats.filter((s) => s.parent_id === cat.id) })),
    };
  }, [cats]);

  const mainOf = useMemo(() => {
    const m: Record<string, string> = {};
    for (const c of cats) {
      let node: Category | undefined = c;
      while (node && node.parent_id) node = cats.find((x) => x.id === node!.parent_id);
      if (node) m[c.id] = node.id;
    }
    return m;
  }, [cats]);

  // ---- aggregate tracked (by EFFECTIVE month — shifted rows count where shifted) --
  const inRange = useMemo(() => new Set(p.range.map((r) => `${r.y}-${pad(r.m)}`)), [p]);
  const effKeyOf = (t: Tx) => { const d = t.effective_date || t.date; return `${Number(d.slice(0, 4))}-${pad(Number(d.slice(5, 7)))}`; };

  const trackedMain = useMemo(() => {
    const m: Record<string, Record<string, number>> = {};
    for (const t of txs) {
      if (!inRange.has(effKeyOf(t))) continue;
      const mainId: string | undefined = mainOf[t.category_id as string];
      if (!mainId) continue;
      m[mainId] = m[mainId] || {};
      m[mainId][t.kind] = (m[mainId][t.kind] || 0) + t.amount;
    }
    return m;
  }, [txs, inRange, mainOf]);

  const budgetedMain = useMemo(() => {
    const m: Record<string, Record<string, number>> = {};
    for (const c of cats) {
      const main = mainOf[c.id];
      if (!main) continue;
      for (const r of p.range) {
        const v = budgets[`${c.id}|${r.y}|${r.m}`] || 0;
        if (!v) continue;
        m[main] ||= {};
        m[main][c.type] = (m[main][c.type] || 0) + v;
      }
    }
    return m;
  }, [cats, budgets, p]);

  // ---- KPI numbers ---------------------------------------------------------------
  const sumKind = (kind: string) => Object.values(trackedMain).reduce((s, o) => s + (o[kind] || 0), 0);
  const tInc = r2(sumKind('income'));
  const tOut = r2(sumKind('expense') + sumKind('savings'));
  const tSav = r2(sumKind('savings'));
  const completion = tInc > 0 ? (tOut / tInc) * 100 : null;
  const balance = r2(tInc - tOut);
  // Savings NET of money spent out of goal pools (goal withdrawals still count as expenses)
  const savWithdrawals = r2(txs.filter((t) => t.kind === 'expense' && t.goal_id && inRange.has(effKeyOf(t))).reduce((s, t) => s + t.amount, 0));
  const netSav = Math.max(0, r2(tSav - savWithdrawals));
  const savingsRate = tInc > 0 ? (netSav / tInc) * 100 : null;
  const txCount = txs.filter((t) => inRange.has(effKeyOf(t))).length;

  if (!loaded) return <div className="mt-20 text-center text-sm text-mut">Crunching your numbers…</div>;
  if (cats.length === 0) return <WelcomeCard />;

  // ---- chart options (recomputed on data/theme change → morphs in place) ---------
  const em = cssColor('--c-em', FALLBACKS['--c-em']);
  const ro = cssColor('--c-ro', FALLBACKS['--c-ro']);
  const sav = cssColor('--c-sav', FALLBACKS['--c-sav']);
  const mut = cssColor('--c-mut', FALLBACKS['--c-mut']);
  const light = themeKey === 'light';

  const trackedMonth = (y: number, m: number) => {
    const key = new Set([`${y}-${pad(m)}`]);
    let inc = 0, exp = 0, savv = 0;
    for (const t of txs) if (key.has(effKeyOf(t))) {
      if (t.kind === 'income') inc += t.amount;
      else if (t.kind === 'expense') exp += t.amount;
      else savv += t.amount;
    }
    return { inc: r2(inc), exp: r2(exp), sav: r2(savv) };
  };

  // per-month category breakdown (for the bar tooltip's bifurcation)
  const monthCats = (m: number) => {
    const key = `${p.year}-${pad(m)}`;
    const acc: Record<string, number> = {};
    for (const t of txs) {
      if (!inRange.has(effKeyOf(t)) || effKeyOf(t) !== key) continue;
      const nm = cats.find((c) => c.id === t.category_id)?.name || '—';
      acc[nm] = (acc[nm] || 0) + t.amount;
    }
    return Object.entries(acc).sort((a, b) => b[1] - a[1]);
  };

  // Which month is "yours" for the dashboard period (or a manually pinned month).
  const highlight = focusMonth ?? (p.mode === 'month' ? p.month : null);

  // NOTE: plain function (NOT useMemo) — it sits after early returns below, and a hook there
  // would violate React's rules-of-hooks and crash the whole app (error #310).
  const barOption = (() => {
    const year = p.year;
    const months = Array.from({ length: 12 }, (_, i) => trackedMonth(year, i + 1));
    // ALL 12 months are always shown at full height (an empty month simply has a flat bar).
    // The selected month is marked with a soft band + bold axis label — never hidden.
    return {
      animationDurationUpdate: 700,
      tooltip: {
        trigger: 'axis', axisPointer: { type: 'shadow' },
        formatter: (items: any[]) => {
          const i = items[0].dataIndex;
          const m = months[i];
          const cats2 = monthCats(i + 1);
          const catLines = cats2.length ? '<br/>' + cats2.map(([n, v]) => `${n}: <b>${money(v)}</b>`).join(' · ') : '';
          return `${MONTHS_SHORT[i]} ${year}<br/>${money(m.inc)} income · ${money(m.exp)} expenses · ${money(m.sav)} saved${catLines}`;
        },
        backgroundColor: light ? '#ffffff' : '#171c29', borderColor: 'transparent',
        textStyle: { color: light ? '#1f2532' : '#eef1f8' },
      },
      legend: {
        data: ['Income', 'Expenses', 'Savings'], bottom: 0, icon: 'roundRect', itemWidth: 10, itemHeight: 10,
        textStyle: { color: mut, fontSize: 11 },
      } as any,
      grid: { left: 8, right: 26, top: 18, bottom: 34, containLabel: true },
      xAxis: { type: 'category', data: MONTHS_SHORT, axisLine: { show: false }, axisTick: { show: false }, axisLabel: { color: mut, fontSize: 10.5,
        // interval:0 forces ALL 12 labels — ECharts otherwise auto-hides every 3rd one (Feb/May/Aug/Nov)
        // on narrow phones, which made those months' highlight invisible.
        interval: 0,
        formatter: (value: string, index: number) => (highlight && index === highlight - 1 ? `{hl|${value}}` : value),
        rich: { hl: { color: em, fontWeight: 'bold', fontSize: 12 } } } },
      yAxis: { type: 'value', splitLine: { lineStyle: { color: light ? 'rgba(0,0,0,0.06)' : 'rgba(255,255,255,0.06)' } }, axisLabel: { color: mut, fontSize: 10 } },
      series: [
        { name: 'Income', type: 'bar', barWidth: '18%', itemStyle: { color: em, borderRadius: [4, 4, 0, 0] }, data: months.map((m) => m.inc),
          markArea: highlight ? { silent: true, itemStyle: { color: light ? 'rgba(52,211,153,0.09)' : 'rgba(52,211,153,0.08)' }, data: [[{ xAxis: MONTHS_SHORT[highlight - 1] }, { xAxis: MONTHS_SHORT[highlight - 1] }]] } : undefined },
        { name: 'Expenses', type: 'bar', barWidth: '18%', itemStyle: { color: ro, borderRadius: [4, 4, 0, 0] }, data: months.map((m) => m.exp) },
        { name: 'Savings', type: 'bar', barWidth: '18%', itemStyle: { color: sav, borderRadius: [4, 4, 0, 0] }, data: months.map((m) => m.sav) },
      ],
    } as object;
  })();

  const incTracked = r2(mains.income.reduce((s, x) => s + (trackedMain[x.cat.id]?.income || 0), 0));
  const incBudget = r2(mains.income.reduce((s, x) => s + (budgetedMain[x.cat.id]?.income || 0), 0));
  const expTracked = r2(mains.expense.reduce((s, x) => s + (trackedMain[x.cat.id]?.expense || 0), 0));
  const expBudget = r2(mains.expense.reduce((s, x) => s + (budgetedMain[x.cat.id]?.expense || 0), 0));
  const savTracked = r2(mains.savings.reduce((s, x) => s + (trackedMain[x.cat.id]?.savings || 0), 0));
  const savBudget = r2(mains.savings.reduce((s, x) => s + (budgetedMain[x.cat.id]?.savings || 0), 0));

  return (
    <motion.section initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -10 }}
      transition={{ type: 'spring', stiffness: 220, damping: 26 }}>
      <div className="mb-5 flex items-center justify-between">
        <div>
          <h2 className="text-[15px] font-semibold">Budget Dashboard</h2>
          <p className="text-[12.5px] text-mut">Live picture of your selected period — change it in the top-right and everything morphs.</p>
        </div>
      </div>

      {/* KPI ROW — over/under-plan indicators included */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 xl:grid-cols-5">
        <KpiCard label="Total Saved" value={pool?.savings_pool ?? 0} format={(v) => money(v)} accent="var(--c-sav)"
          icon={<PiggyBank size={16} />} delay={0.02}
          sub={pool ? `saved ${money(pool.total_saved)} · spent from pools ${money(pool.spent_from_pools)}` : '…'} />
        {(() => {
          const incDelta = r2(tInc - incBudget);
          return (
            <KpiCard label={incDelta > 0 ? 'Extra Earned' : incDelta < 0 ? 'Income vs Plan' : 'Income = Plan'}
              value={Math.abs(incDelta)} format={(v) => `${incDelta >= 0 ? '+' : '−'}${money(v)}`}
              accent={incDelta > 0 ? 'var(--c-gold)' : incDelta < 0 ? 'var(--c-ro)' : 'var(--c-em)'} icon={<TrendingUp size={16} />} delay={0.05}
              sub={incDelta !== 0
                ? `${money(Math.abs(incDelta))} ${incDelta > 0 ? 'more earned' : 'less earned'} than the ${money(incBudget)} plan`
                : `exactly on the ${money(incBudget)} plan`} />
          );
        })()}
        {(() => {
          const expDelta = r2(expTracked - expBudget);
          return (
            <KpiCard label={expDelta > 0 ? 'Spent Over Plan' : expDelta < 0 ? 'Expenses vs Plan' : 'Expenses = Plan'}
              value={Math.abs(expDelta)} format={(v) => `${expDelta >= 0 ? '+' : '−'}${money(v)}`}
              accent={expDelta > 0 ? 'var(--c-ro)' : expDelta < 0 ? 'var(--c-em)' : 'var(--c-em)'} icon={<TrendingDown size={16} />} delay={0.08}
              sub={expDelta !== 0
                ? `${money(Math.abs(expDelta))} ${expDelta > 0 ? 'over' : 'under'} the ${money(expBudget)} plan`
                : `exactly on the ${money(expBudget)} plan`} />
          );
        })()}
        <KpiCard label="Period Allocated" value={completion ?? 0} format={(v) => (completion === null ? '—' : `${Math.round(v)}%`)}
          accent={completion !== null && completion > 100 ? 'var(--c-ro)' : 'var(--c-em)'} icon={<Percent size={16} />} delay={0.11}
          sub={completion === null ? 'track some income first' : `${money(balance >= 0 ? balance : 0)} ${balance >= 0 ? 'left to allocate' : 'over-allocated'}`} />
        <KpiCard label="Records" value={txCount} format={(v) => String(Math.round(v))} accent="var(--c-gold)"
          sub="transactions in this period (shifts respected)" icon={<NotebookPen size={16} />} delay={0.14} />
      </div>

      {/* IN YOUR ACCOUNTS — where the money actually sits right now */}
      {accounts.length > 0 && (
        <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.16, type: 'spring', stiffness: 220, damping: 24 }}
          className="card mt-4 flex flex-wrap items-center gap-x-5 gap-y-3 px-5 py-4">
          <span className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-wider text-mut">
            <Landmark size={13} /> In your accounts
          </span>
          {accounts.map((a) => (
            <span key={a.id} className="flex items-baseline gap-2">
              <span className="text-[12.5px] font-medium text-mut">{a.name}</span>
              <b className="num text-[14.5px]" style={{ color: 'var(--c-em)' }}>{money(a.balance || 0)}</b>
            </span>
          ))}
          <a href="/accounts" title="Add another bank / cash / investment account"
            className="grid h-6 w-6 place-items-center rounded-lg border border-line text-mut transition-colors hover:bg-raise hover:text-ink">
            <Plus size={13} />
          </a>
          <span className="ml-auto flex items-baseline gap-2 border-l border-line pl-4">
            <span className="text-[10.5px] font-bold uppercase tracking-wider text-mut">Total</span>
            <b className="num text-[16px]" style={{ color: 'var(--c-em)' }}>{money(accounts.reduce((s, a) => s + (a.balance || 0), 0))}</b>
          </span>
        </motion.div>
      )}

      {/* DONUT ROW — hover a ring: the chart itself BIFURCATES into your categories,
          and the gold/red outline ring shows extra earned or overspent */}
      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        {([['Income', incTracked, incBudget, em], ['Expenses', expTracked, expBudget, ro], ['Savings', savTracked, savBudget, sav]] as Array<[string, number, number, string]>).map(([title, trk, bdt, col], i) => {
          const k = (title === 'Income' ? 'income' : title === 'Expenses' ? 'expense' : 'savings') as 'income' | 'expense' | 'savings';
          const perCat: Array<{ name: string; value: number }> = [];
          for (const { cat, subs } of mains[k]) {
            const v = r2(trackedMain[cat.id]?.[k] || 0);
            if (v > 0) perCat.push({ name: cat.name, value: v });
            for (const s of subs) {
              const sv = r2(txs.filter((t) => t.category_id === s.id && k === t.kind && inRange.has(effKeyOf(t))).reduce((sum, t) => sum + t.amount, 0));
              if (sv > 0) perCat.push({ name: `└ ${s.name}`, value: sv });
            }
          }
          const extra = title === 'Income' ? Math.max(0, r2(trk - bdt)) : 0;   // earned more than planned
          const over = title !== 'Income' ? Math.max(0, r2(trk - bdt)) : 0;  // spent more than planned
          return <DonutCard key={title} title={title} tracked={trk} budget={bdt} color={col} delay={0.2 + i * 0.06}
            light={light} perCategory={perCat} extra={extra} over={over} />;
        })}
      </div>

      {/* GOALS STRIP */}
      <GoalsStrip goals={goals} />

      {/* 12-MONTH BARS */}
      <div className="card mt-4 p-5">
        <div className="mb-2 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="grid h-7 w-7 place-items-center rounded-lg bg-em/12 text-em"><TrendingUp size={15} /></span>
            <h3 className="text-[14px] font-semibold">Month by Month — {p.year}</h3>
          </div>
          <span className="hidden text-[11.5px] text-mut sm:block">all 12 months · {highlight ? <b style={{color:'var(--c-em)'}}>{MONTHS_SHORT[highlight-1]} = your period</b> : 'no month pinned'}</span>
        </div>
        {txCount === 0 && (
          <div className="mb-2 flex items-center gap-2 rounded-xl border border-gold/30 bg-gold/10 px-4 py-2 text-[12px] font-medium" style={{ color: 'var(--c-gold)' }}>
            <AlertTriangle size={13} /> No transactions in {p.year} yet — record some in Budget Tracking and these bars come alive.
          </div>
        )}
        <EChart option={barOption} height={260}
          onEvents={{ click: (p: any) => { if (typeof p?.dataIndex === 'number') setFocusMonth(p.dataIndex + 1); } }} />
        {focusMonth && (
          <button onClick={() => setFocusMonth(null)}
            className="mt-2 inline-flex items-center gap-1.5 rounded-lg border border-line px-3 py-1.5 text-[12px] font-medium text-mut transition-colors hover:bg-raise hover:text-ink">
            <ArrowLeftRight size={12} /> {MONTHS_SHORT[focusMonth - 1]} pinned as focus — click to release
          </button>
        )}
      </div>

      {/* BREAKDOWN TABLE */}
      <BreakdownTable kindLists={{ income: mains.income, expense: mains.expense, savings: mains.savings }}
        trackedMain={trackedMain} budgetedMain={budgetedMain} />
    </motion.section>
  );
}

// ---- shared mobile-focus rule ----------------------------------------------------
// At most ONE donut card may be split-open at a time: the one whose center is closest
// to the middle of the screen, and only while it is inside the middle band (32%..68%).
let __ztFocusSeq = 0;
let __ztFocusedId: number | null = null;

// ---- DonutCard (restored original beauty + dual trigger) --------------------------
// The ORIGINAL feel: the ring keeps its size, sectors SWEEP OPEN gradually (~620ms),
// outside labels fade in, and the card gently SPRINGS up with a soft glow.
// PC     -> that same animation plays on HOVER (and reverses when you leave).
// Mobile -> the SAME animation plays automatically when the card scrolls into focus
//           (>=45% visible) and reverses when it scrolls away. No tapping to open.
// Center -> always shows total + "of X planned". Tapping/clicking a slice pins its
//           details in the center; click outside the chart to go back. NO floating
//           tooltips at all (that was the "-NaN%" bug).
function DonutCard({ title, tracked, budget, color, delay, light, perCategory, extra, over }: {
  title: string; tracked: number; budget: number; color: string; delay?: number; light: boolean;
  perCategory?: Array<{ name: string; value: number }>;
  extra: number; over: number;
}) {
  const cardRef = useRef<HTMLDivElement>(null);
  const idRef = useRef(0);
  if (idRef.current === 0) idRef.current = ++__ztFocusSeq; // stable unique id per mounted card
  const [inView, setInView] = useState(false);
  const [hovering, setHovering] = useState(false);
  const [selected, setSelected] = useState<number | null>(null);

  // coarse pointer = touch screen (phones/tablets) -> scroll-focus drives the split
  const isCoarse = useMemo(() => {
    try { return window.matchMedia('(pointer: coarse)').matches; } catch { return false; }
  }, []);

  useEffect(() => {
    if (!isCoarse) return;
    const el = cardRef.current;
    if (!el) return;
    const myId = idRef.current;
    (el as HTMLElement).dataset.ztDonutId = String(myId); // readable by the other cards' recompute()
    const scrollingRef = { current: false }; // (assigned below from the local `scrolling`)
    const vh = () => (typeof window !== 'undefined' ? window.innerHeight : 800);

    // GLOBAL RULE — single source of truth for ALL donut cards:
    // winner = the visible card whose center is closest to screen-center, and it must be
    // inside the middle band. Exact distance ties are broken by card id (deterministic),
    // so it is mathematically impossible for two rings to be open at once.
    const recompute = () => {
      if (scrollingRef.current) return; // never (re)open while the finger is still moving
      const me = el.getBoundingClientRect();
      if (me.bottom <= 0 || me.top >= vh()) {
        if (__ztFocusedId === myId) __ztFocusedId = null;
        setInView(false); setSelected(null);
        return;
      }
      const mid = me.top + me.height / 2;
      const myDist = Math.abs(mid - vh() / 2);
      let strictlyCloser = false;
      let minTieId = myId;
      for (const other of document.querySelectorAll('div.card')) {
        const o = other as HTMLElement;
        if (o === el || !o.querySelector('canvas')) continue;
        const r = o.getBoundingClientRect();
        if (r.bottom <= 0 || r.top >= vh()) continue;
        const d = Math.abs(r.top + r.height / 2 - vh() / 2);
        if (d < myDist - 1) strictlyCloser = true;
        else if (Math.abs(d - myDist) <= 1) {
          const oid = Number(o.dataset.ztDonutId || 0);
          if (oid > 0 && oid < minTieId) minTieId = oid;
        }
      }
      // in-band = card center inside the middle third of the screen.
      // (No height-ratio test — donut cards are ~24% of a phone screen tall and that check
      //  would keep them CLOSED on real devices, which is exactly the bug just fixed.)
      const inBand = mid > vh() * 0.35 && mid < vh() * 0.65;
      if (inBand && !strictlyCloser && minTieId === myId) { __ztFocusedId = myId; setInView(true); }
      else { if (__ztFocusedId === myId) __ztFocusedId = null; setInView(false); setSelected(null); }
    };

    // ---- SCROLL FEEL (the important part) -----------------------------------------
    // WHILE SCROLLING  -> every ring stays CLOSED instantly (no mid-scroll animation,
    //                     no flicker — that is what made it feel "broken").
    // WHEN YOU STOP    -> after a short settle pause, the ONE card in the middle of the
    //                     screen opens with the full sweep animation. Exactly one at a time.
    let scrolling = false;
    let settleTimer = 0;

    const closeSelf = () => {
      if (__ztFocusedId === myId) __ztFocusedId = null;
      setInView(false); setSelected(null);
    };

    const onScroll = () => {
      scrolling = true; scrollingRef.current = true;
      closeSelf(); // instant, zero-delay close the moment motion starts
      window.clearTimeout(settleTimer);
      settleTimer = window.setTimeout(() => { scrolling = false; scrollingRef.current = false; recompute(); }, 180); // stopped -> winner opens
    };

    const io = new IntersectionObserver(() => { if (!scrolling) recompute(); }, { threshold: [0, 0.15, 0.3, 0.45, 0.6, 0.75, 0.9] });
    io.observe(el);

    // find the REAL scroll ancestor (the one that actually overflows)
    const scroller = (() => {
      let n: HTMLElement | null = el.parentElement;
      while (n) {
        if (n.scrollHeight > n.clientHeight + 4 && /auto|scroll/.test(getComputedStyle(n).overflowY)) return n as HTMLElement;
        n = n.parentElement;
      }
      return null;
    })();
    scroller?.addEventListener('scroll', onScroll, { passive: true });
    (window as any).addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', onScroll);

    recompute(); // correct state on mount (page is not scrolling yet)
    return () => {
      io.disconnect();
      window.clearTimeout(settleTimer);
      scroller?.removeEventListener('scroll', onScroll);
      (window as any).removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', onScroll);
      if (__ztFocusedId === myId) __ztFocusedId = null;
    };
  }, [isCoarse]);

  const sorted = useMemo(() => [...(perCategory || [])].sort((a, b) => b.value - a.value), [perCategory]);
  // ring palette (varied hues so slices are distinguishable)
  const PALETTE = ['#60a5fa', '#38bdf8', '#818cf8', '#22d3ee', '#a78bfa', '#34d399', '#f472b6', '#facc15'];

  const delta = Math.max(extra, over);
  const slices = useMemo(() => {
    const list: Array<{ name: string; value: number; color: string }> = sorted.map((c, i) => ({
      name: c.name.replace(/^└ /, '\u00b7 '),
      value: r2(c.value),
      color: PALETTE[i % PALETTE.length],
    }));
    if (delta > 0) {
      const isSav = title === 'Savings';
      list.push({
        name: title === 'Income' ? 'Extra earned (over plan)' : isSav ? 'Extra saved (over plan)' : 'Over budget (extra spent)',
        value: r2(delta),
        color: title === 'Income' ? '#fbbf24' : isSav ? '#34d399' : '#fb7185',
      });
    }
    return list;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sorted, delta, title]);

  const totalVal = slices.reduce((sum, d) => sum + Number(d.value), 0) || 1;
  const focused = isCoarse ? inView : hovering;
  const splitMode = focused && slices.length > 1;
  const sel = selected !== null && selected < slices.length ? slices[selected] : null;

  // SAME chart geometry in both states (the original look) — only the DATA changes,
  // so ECharts does its graceful sector-sweep open/close animation.
  const option = useMemo<object>(() => ({
    animationDurationUpdate: 620,
    animationEasingUpdate: 'cubicOut',
    tooltip: { show: false }, // details live in the center overlay - no floating tooltips at all
    series: [{
      type: 'pie', radius: ['58%', '84%'], center: ['50%', '50%'],
      itemStyle: { borderColor: light ? '#ffffff' : '#12151f', borderWidth: 3 },
      label: {
        show: splitMode,
        position: 'outside',
        formatter: (pp: any) => { const n = String(pp.name); return n.length > 11 ? n.slice(0, 10) + '\u2026' : n; },
        fontSize: 10, color: light ? '#5b6478' : '#9aa3b8',
      },
      labelLine: { length: 8, length2: 8, lineStyle: { opacity: 0.5 } },
      labelLayout: { hideOverlap: true },
      data: splitMode
        ? slices.map((sl, i) => ({
            name: sl.name, value: sl.value,
            itemStyle: {
              color: sl.color,
              borderColor: i === selected ? (light ? '#1f2532' : '#fbbf24') : (light ? '#ffffff' : '#12151f'),
              borderWidth: 3,
              shadowBlur: i === selected ? 16 : 0,
              shadowColor: 'rgba(0,0,0,0.35)',
            },
          }))
        : [{ value: Math.max(tracked, 0.0001), name: 'Tracked', itemStyle: { color } }],
    }],
  }), [splitMode, selected, slices, tracked, color, light]);

  return (
    <motion.div
      ref={cardRef}
      initial={{ opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: 0, scale: focused ? 1.025 : 1 }}
      transition={{
        type: 'spring', stiffness: 230, damping: 26, delay,
        scale: { type: 'tween', duration: 0.5, ease: [0.22, 1, 0.36, 1] }, // gentle gradual grow, both in & out
      }}
      onMouseEnter={() => { if (!isCoarse) setHovering(true); }}
      onMouseLeave={() => { if (!isCoarse) { setHovering(false); setSelected(null); } }}
      className="card relative overflow-hidden p-5"
      style={{
        transition: 'box-shadow .45s cubic-bezier(.22,1,.36,1)',
        boxShadow: focused && delta > 0
          ? `0 0 0 1px ${extra > 0 ? '#fbbf24' : color}, 0 6px 44px -6px ${(extra > 0 ? '#fbbf24' : color)}80`
          : focused
            ? `0 0 0 1px color-mix(in srgb, ${color} 35%, transparent), var(--shadow-card)`
            : 'var(--shadow-card)',
      }}
    >
      <div className="pointer-events-none absolute -right-10 -top-12 h-32 w-32 rounded-full transition-opacity duration-300" style={{ background: color, opacity: focused ? 0.16 : 0.08 }} />
      <div className="mb-1 flex items-center justify-between">
        <h3 className="text-[13.5px] font-semibold">{title}</h3>
        <span
          className="rounded-full px-2.5 py-0.5 text-[10.5px] font-bold uppercase tracking-wider"
          style={delta > 0 && extra > 0
            ? { color: '#b45309', background: 'color-mix(in srgb, #fbbf24 16%, transparent)' }
            : delta > 0 && over > 0
              ? { color: 'var(--c-ro)', background: 'color-mix(in srgb, var(--c-ro) 13%, transparent)' }
              : { color, background: `color-mix(in srgb, ${color} 13%, transparent)` }}>
          {extra > 0 ? `+${money(extra)} extra` : over > 0 ? (title === 'Savings' ? `+${money(over)} extra saved` : `over by ${money(over)}`) : budget > 0 ? `${Math.round(Math.min(100, (tracked / budget) * 100))}% of budget` : tracked > 0 ? 'unplanned' : 'no data'}
        </span>
      </div>
      {/* clicking anywhere OUTSIDE the chart canvas clears a selected slice */}
      <div className="relative" onClick={(e) => { if ((e.target as HTMLElement).tagName !== 'CANVAS') setSelected(null); }}>
        <EChart option={option} height={168}
          onEvents={{ click: (p: any) => {
            // p.dataIndex is undefined when the click lands outside the ring (gap / centre).
            // Use ECharts' own pixel->data hit test so we always get the exact slice, on PC and mobile.
            if (!splitMode || !p) return;
            let idx: number | null = null;
            try {
              const canvas = (p.event && p.event.event && p.event.event.target) as HTMLCanvasElement | undefined;
              if (canvas) {
                const rect = canvas.getBoundingClientRect();
                const px = (p.event as any).offsetX ?? ((p.event as any).event?.clientX ? (p.event as any).event.clientX - rect.left : NaN);
                const py = (p.event as any).offsetY ?? ((p.event as any).event?.clientY ? (p.event as any).event.clientY - rect.top : NaN);
                if (!isNaN(px) && !isNaN(py)) {
                  const chart: any = (echarts as any).getInstanceByDom(canvas.parentElement);
                  const hit = chart && chart.containPixel('series', [px, py]);
                  if (hit) idx = typeof hit.dataIndex === 'number' ? hit.dataIndex : null;
                }
              }
            } catch { /* fall through */ }
            if (idx === null && typeof p.dataIndex === 'number') idx = p.dataIndex;
            if (typeof idx === 'number') setSelected((v) => (v === idx ? null : idx));
          } }} />
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-5 text-center">
          {sel && splitMode ? (
            <>
              <span className="max-w-[85%] break-words text-[10px] font-semibold uppercase tracking-wide text-mut">{sel.name}</span>
              <span className="num mt-0.5 text-[19px] font-bold" style={{ color }}>{money(sel.value)}</span>
              <span className="text-[10px] text-mut">{Math.max(0, Math.round((Number(sel.value) / totalVal) * 100))}% of {title.toLowerCase()}</span>
            </>
          ) : (
            <>
              <span className="num text-[20px] font-semibold" style={{ color }}>{money(tracked)}</span>
              <span className="text-[10.5px] text-mut">{budget > 0 ? `of ${money(budget)} planned` : 'no plan yet'}</span>
            </>
          )}
        </div>
      </div>
    </motion.div>
  );
}




// ---- GoalsStrip: active goals on the dashboard -----------------------------------
function GoalsStrip({ goals }: { goals: Goal[] }) {
  const active = goals.filter((g) => g.status === 'active');
  const achieved = goals.filter((g) => g.status === 'achieved');
  if (!active.length) return null;
  return (
    <motion.div initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.3 }}>
      <div className="card mt-4 p-5">
        <div className="mb-3 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="grid h-7 w-7 place-items-center rounded-lg" style={{ background: 'color-mix(in srgb, var(--c-sav) 14%, transparent)', color: 'var(--c-sav)' }}><Target size={15} /></span>
            <h3 className="text-[14px] font-semibold">Your goals</h3>
          </div>
          {achieved.length > 0 && (
            <span className="flex items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-medium text-mut">
              <Trophy size={12} style={{ color: 'var(--c-em)' }} /> {achieved.length} completed & closed
            </span>
          )}
        </div>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          <AnimatePresence initial={false} mode="popLayout">
            {active.map((g, i) => {
              const pct = g.target_amount > 0 ? Math.min(100, ((g.saved || 0) / g.target_amount) * 100) : 0;
              return (
                <motion.div key={g.id} layout initial={{ opacity: 0, scale: 0.96 }} animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.94 }} transition={{ type: 'spring', stiffness: 260, damping: 26, delay: i * 0.05 }}
                  className="rounded-xl border border-line bg-surface/60 p-3.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[12.5px] font-semibold">{g.name}</span>
                    <span className="num text-[11.5px] font-bold" style={{ color: 'var(--c-sav)' }}>{Math.round(pct)}%</span>
                  </div>
                  <div className="mt-2 h-1.5 overflow-hidden rounded-full" style={{ background: 'color-mix(in srgb, var(--c-sav) 13%, transparent)' }}>
                    <motion.div initial={{ width: 0 }} animate={{ width: `${pct}%` }} transition={{ duration: 0.8, ease: 'easeOut' }}
                      className="h-full rounded-full" style={{ background: 'linear-gradient(90deg, var(--c-sav), var(--c-em))' }} />
                  </div>
                  <div className="mt-1.5 text-[10.5px] text-mut">{money(g.saved || 0)} of {money(g.target_amount)}</div>
                </motion.div>
              );
            })}
          </AnimatePresence>
        </div>
        {achieved.length > 0 && (
          <p className="mt-3 text-[11.5px] text-mut">
            <Trophy size={11} className="inline" style={{ color: 'var(--c-em)' }} />{' '}
            {achieved.length} goal{achieved.length > 1 ? 's' : ''} completed & closed — see <b>Goals & Predictions</b> for the full log.
          </p>
        )}
      </div>
    </motion.div>
  );
}

// ---- BreakdownTable: planned vs actual per category (the template's star table) ----
function BreakdownTable({ kindLists, trackedMain, budgetedMain }: {
  kindLists: Record<Kind, Array<{ cat: any; subs: any[] }>>;
  trackedMain: Record<string, Record<string, number>>;
  budgetedMain: Record<string, Record<string, number>>;
}) {
  const KIND_META = [
    { key: 'income' as Kind, label: 'Income', colorVar: '--c-em' },
    { key: 'expense' as Kind, label: 'Expenses', colorVar: '--c-ro' },
    { key: 'savings' as Kind, label: 'Savings', colorVar: '--c-sav' },
  ];
  return (
    <motion.div initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.35 }} className="card mt-4 overflow-hidden">
      <div className="border-b border-line px-5 py-3.5">
        <h3 className="text-[14px] font-semibold">Budget Breakdown — planned vs actual</h3>
        <p className="text-[12px] text-mut">Sub-categories roll up into their parent. Over-spent cells glow red.</p>
      </div>
      {KIND_META.map(({ key, label, colorVar }) => {
        const rows = (kindLists[key] || []);
        if (!rows.length) return null;
        let totTracked = 0, totBudget = 0;
        for (const { cat } of rows) {
          totTracked += trackedMain[cat.id]?.[key] || 0;
          totBudget += budgetedMain[cat.id]?.[key] || 0;
        }
        return (
          <div key={key} className="border-b border-line/60 last:border-0">
            <div className="flex items-center gap-2 px-5 py-2.5" style={{ background: `color-mix(in srgb, ${cssColor(colorVar, FALLBACKS[colorVar])} 6%, transparent)` }}>
              <span className="h-2 w-2 rounded-full" style={{ background: cssColor(colorVar, FALLBACKS[colorVar]) }} />
              <span className="text-[11.5px] font-bold uppercase tracking-wider" style={{ color: cssColor(colorVar, FALLBACKS[colorVar]) }}>{label}</span>
            </div>
            <div className="overflow-x-auto">
            <table className="w-full min-w-[560px] text-[13px]">
              <thead>
                <tr className="border-b border-line/50 text-right text-[10.5px] font-bold uppercase tracking-wider text-mut">
                  <th className="whitespace-nowrap px-5 py-2 text-left">Category</th>
                  <th className="whitespace-nowrap px-3 py-2">Tracked</th><th className="whitespace-nowrap px-3 py-2">Budget</th>
                  <th className="whitespace-nowrap px-3 py-2">% complete</th><th className="whitespace-nowrap px-5 py-2">Remaining / over</th>
                </tr>
              </thead>
              <tbody>
                {rows.map(({ cat, subs }) => {
                  const tracked = r2(trackedMain[cat.id]?.[key] || 0);
                  const budget = r2(budgetedMain[cat.id]?.[key] || 0);
                  const pct = budget > 0 ? (tracked / budget) * 100 : null;
                  const diff = r2(budget - tracked); // >0 remaining, <0 over
                  return (
                    <tr key={cat.id} className="border-b border-line/30 last:border-0">
                      <td className="whitespace-nowrap px-5 py-2.5 font-medium">{cat.name}</td>
                      <td className="num px-3 py-2.5 text-right">{money(tracked)}</td>
                      <td className="num px-3 py-2.5 text-right text-mut">{money(budget)}</td>
                      <td className="px-3 py-2.5">
                        {pct === null ? <span className="text-[11px] text-mut/60">no budget</span> : (
                          <div className="flex items-center justify-end gap-2">
                            <div className="h-1.5 w-20 overflow-hidden rounded-full" style={{ background: 'color-mix(in srgb, currentColor 12%, transparent)' }}>
                              <motion.div initial={{ width: 0 }} animate={{ width: `${Math.min(100, pct)}%` }} transition={{ duration: 0.7, ease: 'easeOut' }}
                                className="h-full rounded-full" style={{ background: cssColor('--c-' + (key === 'income' ? 'em' : key === 'expense' ? 'ro' : 'sav'), FALLBACKS['--c-em']) }} />
                            </div>
                            <span className="num w-10 text-right text-[12px]">{Math.round(pct)}%</span>
                          </div>
                        )}
                      </td>
                      <td className="num px-5 py-2.5 text-right" style={diff < 0 ? (key === 'savings' ? { color: 'var(--c-em)', fontWeight: 600 } : { color: 'var(--c-ro)', fontWeight: 600 }) : undefined}>
                        {budget === 0 && tracked > 0 ? `+${money(tracked)}`
                          : diff >= 0 ? money(diff)
                          : key === 'savings' ? `+${money(Math.abs(diff))} extra saved`
                          : `over by ${money(Math.abs(diff))}`}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr className="bg-raise/40 whitespace-nowrap text-[13px] font-semibold">
                  <td className="px-5 py-2.5">Total {label.toLowerCase()}</td>
                  <td className="num px-3 py-2.5 text-right">{money(r2(totTracked))}</td>
                  <td className="num px-3 py-2.5 text-right text-mut">{money(r2(totBudget))}</td>
                  <td className="px-3 py-2.5" />
                  <td className={`num px-5 py-2.5 text-right ${r2(totBudget - totTracked) < 0 ? 'text-ro' : 'text-mut'}`}>
                    {(() => {
                      const d = r2(totBudget - totTracked);
                      if (d >= 0) return `${money(d)} left`;
                      return key === 'savings' ? `+${money(Math.abs(d))} extra saved` : `over by ${money(Math.abs(d))}`;
                    })()}
                  </td>
                </tr>
              </tfoot>
            </table>
            </div>
          </div>
        );
      })}
    </motion.div>
  );
}

// ---- Welcome state (no categories yet) -------------------------------------------
function WelcomeCard() {
  return (
    <motion.section initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }}>
      <div className="card relative mt-2 overflow-hidden p-8">
        <div className="pointer-events-none absolute inset-x-0 -top-24 h-48 opacity-[0.12]" style={{ background: 'radial-gradient(ellipse at center, var(--c-em), transparent 70%)' }} />
        <div className="flex items-center gap-4">
          <span className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-em/12 text-em"><CalendarPlus size={22} /></span>
          <div>
            <h3 className="text-[15px] font-semibold">Welcome to your new budget</h3>
            <p className="mt-0.5 max-w-lg text-[13px] leading-relaxed text-mut">No categories yet — the dashboard is ready and waiting. Create your income, expense & savings categories first and every card here comes alive.</p>
          </div>
        </div>
      </div>
    </motion.section>
  );
}

