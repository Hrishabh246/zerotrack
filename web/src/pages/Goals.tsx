import { useCallback, useEffect, useMemo, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Target, TrendingUp, CalendarClock, Trophy, CheckCircle2, Plus, Trash2, Hourglass, Wallet, PiggyBank, RotateCcw, ArrowDownToLine } from 'lucide-react';
import { money } from '../lib/format';
import { useSettings } from '../hooks/useSettings';
import { listGoals, createGoal, closeGoal, deleteGoal, listBuckets, moveMoney, createTx, listCategories,
         type Goal, type BucketGoal, type Buckets, type Tx } from '../lib/data';
import { Modal, BtnPrimary, BtnGhost, DateInput } from '../components/ui';
import { EChart } from '../components/EChart';
import { useCountUp } from '../lib/useCountUp';

const MONTHS = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
const r2 = (v: number) => Math.round(v * 100) / 100;
const monthsUntil = (deadline: string) => {
  const d = new Date(`${deadline}T00:00:00`);
  const n = new Date();
  return Math.max(1, (d.getFullYear() - n.getFullYear()) * 12 + (d.getMonth() - n.getMonth()));
};
const addMonths = (n: number) => {
  const d = new Date();
  d.setMonth(d.getMonth() + n);
  return `${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
};

// ---------- Bi-directional calculation engine (pure) ---------------------------
function projectA(target: number, monthly: number) {
  if (monthly <= 0 || target <= 0) return null;
  const months = Math.ceil(target / monthly);
  const series: number[] = [];
  for (let m = 1; m <= Math.min(months, 60); m++) series.push(r2(Math.min(target, monthly * m)));
  return { months, doneAt: addMonths(months), series };
}
function projectB(target: number, deadline: string) {
  const dm = monthsUntil(deadline);
  if (target <= 0 || !deadline) return null;
  const required = r2(target / dm);
  const series: number[] = [];
  for (let m = 1; m <= dm; m++) series.push(r2(Math.min(target, required * m)));
  return { months: dm, required, doneAt: addMonths(dm), series };
}

// ---------- Prediction chart ----------------------------------------------------
function PredictionChart({ target, monthly, mode, deadline, light }: {
  target: number; monthly: number; mode: 'A' | 'B'; deadline: string; light: boolean;
}) {
  const proj = useMemo(() => (mode === 'A' ? projectA(target, monthly) : projectB(target, deadline)), [target, monthly, mode, deadline]);
  if (!proj || !proj.series.length) {
    return <div className="grid h-[240px] place-items-center text-center">
      <p className="max-w-xs text-[13px] leading-relaxed text-mut">Set a <b className="text-ink">target amount</b> and {mode === 'A' ? 'a monthly saving amount' : 'a deadline'} below — the trajectory appears here.</p>
    </div>;
  }
  const labels = proj.series.map((_, i) => `${i + 1}`);
  const option: object = {
    animationDurationUpdate: 700,
    tooltip: {
      trigger: 'axis',
      formatter: (items: any[]) => {
        const m = items[0].dataIndex + 1;
        return `Month ${m}<br/>${money(Number(items[0].value))} saved`;
      },
      backgroundColor: light ? '#ffffff' : '#171c29', borderColor: 'transparent',
      textStyle: { color: light ? '#1f2532' : '#eef1f8' },
    },
    grid: { left: 10, right: 16, top: 24, bottom: 26, containLabel: true },
    xAxis: { type: 'category', boundaryGap: false, data: labels, axisLine: { show: false }, axisTick: { show: false }, axisLabel: { color: 'var(--c-mut)' as any, fontSize: 10 } },
    yAxis: { type: 'value', max: Math.ceil(target * 1.08), splitLine: { lineStyle: { color: light ? 'rgba(0,0,0,0.06)' : 'rgba(255,255,255,0.06)' } }, axisLabel: { color: light ? '#8b93a7' : '#8b93a7', fontSize: 10 } },
    series: [{
      type: 'line', smooth: 0.35, symbol: 'none',
      data: proj.series,
      lineStyle: { width: 3, color: '#34d399', shadowColor: 'rgba(52,211,153,0.55)', shadowBlur: 14 },
      areaStyle: { color: { type: 'linear', x: 0, y: 0, x2: 0, y2: 1, colorStops: [ { offset: 0, color: 'rgba(52,211,153,0.28)' }, { offset: 1, color: 'rgba(52,211,153,0)' } ] } as any },
      markLine: {
        symbol: 'none', silent: true,
        lineStyle: { color: '#fbbf24', type: 'dashed', width: 1.5, shadowColor: 'rgba(251,191,36,0.7)', shadowBlur: 8 },
        label: { formatter: `Goal ${money(target)}`, color: '#fbbf24', fontSize: 11, fontWeight: 700 },
        data: [{ yAxis: target }],
      },
    }],
  };
  return <EChart option={option} height={240} />;
}

// ---------- Goal card -----------------------------------------------------------
function GoalCard({ goal, delay, onContribute, onClose, onDelete, onSpendAll, onReturn }: {
  goal: Goal; delay?: number;
  onContribute: (g: Goal) => void;
  onClose: (g: Goal) => void;
  onDelete: (g: Goal) => void;
  onSpendAll: (g: Goal) => void;
  onReturn: (g: Goal) => void;
}) {
  // THE GOAL'S CURRENT CONTENTS (what the user sees and moves in/out of).
  // After a Return or Spend-all this drops to 0 — so the bar, % and "saved of X"
  // all empty visually, exactly like the money actually left.
  const inGoal = Math.max(0, r2(goal.spendable || 0));
  const pct = goal.target_amount > 0 ? Math.min(100, (inGoal / goal.target_amount) * 100) : 0;
  const remaining = Math.max(0, r2(goal.target_amount - inGoal));
  const balance = inGoal;
  const fullyFunded = (goal.saved || 0) >= (goal.target_amount - 0.005);
  const monthsLeft = goal.pace != null && goal.pace > 0 && remaining > 0 ? Math.ceil(remaining / goal.pace) : null;
  return (
    <motion.div layout initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, scale: 0.96 }}
      transition={{ type: 'spring', stiffness: 230, damping: 26, delay }}>
      <div className="card group relative overflow-hidden p-5 transition-shadow duration-300"
        style={{ boxShadow: 'var(--shadow-card)' }} onMouseEnter={(e) => { (e.currentTarget as HTMLDivElement).style.boxShadow = '0 0 0 1px rgba(96,165,250,0.35), 0 8px 40px -8px rgba(96,165,250,0.35)'; }}
        onMouseLeave={(e) => { (e.currentTarget as HTMLDivElement).style.boxShadow = 'var(--shadow-card)'; }}>
        <div className="pointer-events-none absolute -right-10 -top-12 h-32 w-32 rounded-full opacity-[0.07]" style={{ background: 'var(--c-sav)' }} />
        <div className="flex items-start justify-between">
          <div>
            <h3 className="text-[14.5px] font-semibold">{goal.name}</h3>
            <p className="mt-0.5 text-[12px] text-mut">
              <b style={{ color: 'var(--c-sav)' }}>{money(inGoal)}</b> saved of {money(goal.target_amount)}
              {(goal.saved || 0) > (inGoal + 0.005) && (
                <span className="ml-1 text-mut/70">· {money(r2(goal.saved - inGoal))} returned/spent so far</span>
              )}
            </p>
          </div>
          <span className="num rounded-full px-2.5 py-1 text-[12px] font-bold" style={{ color: 'var(--c-sav)', background: 'color-mix(in srgb, var(--c-sav) 13%, transparent)' }}>
            {Math.round(pct)}%
          </span>
        </div>
        {/* progress bar */}
        <div className="mt-4 h-2.5 overflow-hidden rounded-full" style={{ background: 'color-mix(in srgb, var(--c-sav) 14%, transparent)' }}>
          <motion.div initial={{ width: 0 }} animate={{ width: `${pct}%` }} transition={{ duration: 0.9, ease: 'easeOut' }}
            className="h-full rounded-full" style={{ background: 'linear-gradient(90deg, var(--c-sav), var(--c-em))', boxShadow: '0 0 12px rgba(52,211,153,0.6)' }} />
        </div>
        {/* countdown + deadline */}
        <div className="mt-3 flex flex-wrap items-center gap-2 text-[11.5px]">
          {monthsLeft !== null ? (
            <span className="flex items-center gap-1 rounded-full bg-raise px-2.5 py-1 font-medium text-mut"><Hourglass size={11} /> ~{monthsLeft} month{monthsLeft > 1 ? 's' : ''} at your pace</span>
          ) : (
            <span className="rounded-full bg-raise px-2.5 py-1 font-medium text-mut/80">no pace yet — add a contribution</span>
          )}
          {goal.deadline && <span className="flex items-center gap-1 rounded-full bg-gold/12 px-2.5 py-1 font-medium" style={{ color: 'var(--c-gold)' }}><CalendarClock size={11} /> by {goal.deadline}</span>}
        </div>
        <div className="mt-4 flex flex-col gap-2">
          <div className="flex items-center gap-2">
            <button onClick={() => onContribute(goal)}
              className="flex items-center gap-1.5 rounded-xl bg-em px-3 py-1.5 text-[12px] font-semibold text-[#05261a] transition-all hover:brightness-110 active:scale-[0.97]">
              <Plus size={13} /> Contribute
            </button>
            <button onClick={() => onClose(goal)}
              className="flex items-center gap-1.5 rounded-xl border border-line px-3 py-1.5 text-[12px] font-medium transition-all active:scale-[0.97]"
              style={{ color: 'var(--c-em)' }}>
              <CheckCircle2 size={13} /> Close as achieved
            </button>
            <button onClick={() => onDelete(goal)} aria-label={`Delete ${goal.name}`} className="ml-auto grid h-8 w-8 place-items-center rounded-lg text-mut/60 transition-colors hover:bg-ro/10 hover:text-ro"><Trash2 size={14} /></button>
          </div>
          {/* BOTH buttons show ONLY while money is in the bucket (balance > 0).
              After Return or Spend-all → balance is 0 → both disappear, bar is empty. */}
          {balance > 0 && (
            <div className="grid grid-cols-2 gap-2">
              <button onClick={() => onReturn(goal)} title="Move the saved money back to Left-to-decide (undo a mistake or redirect it)"
                className="flex items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-[12px] font-medium transition-all hover:bg-raise active:scale-[0.98]"
                style={{ color: 'var(--c-gold)' }}>
                <RotateCcw size={13} /> Return {money(balance)}
              </button>
              <button onClick={() => onSpendAll(goal)} title="Spend this money (it leaves savings, shows as an expense)"
                className="flex items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-[12px] font-bold transition-all hover:brightness-110 active:scale-[0.98]"
                style={{ color: 'var(--c-gold)', borderColor: 'color-mix(in srgb, var(--c-gold) 45%, transparent)', background: 'color-mix(in srgb, var(--c-gold) 8%, transparent)' }}>
                <Wallet size={13} /> Spend {money(balance)}
              </button>
            </div>
          )}
          {/* fully used-up bucket: clear state instead of stale buttons */}
          {(goal.withdrawn || 0) > 0 && balance === 0 && (
            <p className="flex items-center justify-center gap-1.5 text-[11.5px] font-medium" style={{ color: 'var(--c-mut)' }}>
              <CheckCircle2 size={13} /> Fully spent — {money(goal.withdrawn)} used from this bucket
            </p>
          )}
        </div>
      </div>
    </motion.div>
  );
}

// ---------- Main page -----------------------------------------------------------
export default function GoalsPage() {
  const { settings } = useSettings();
  const light = (settings?.theme ?? 'dark') === 'light';

  const [goals, setGoals] = useState<Goal[]>([]);
  const [lifetime, setLifetime] = useState(0);
  const [loaded, setLoaded] = useState(false);
  const [savingsCats, setSavingsCats] = useState<Array<{ id: string; name: string }>>([]);
  const [leftToDecide, setLeftToDecide] = useState(0); // from /api/buckets — the "money I can still allocate"
  const [pools, setPools] = useState<Array<{ id: string; name: string; contributed: number; spent: number; net: number }>>([]); // per savings-category pools
  const [achievedFor, setAchievedFor] = useState<Goal | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  // calculator state
  const [mode, setMode] = useState<'A' | 'B'>('A');
  const [target, setTarget] = useState(10000);
  const [monthly, setMonthly] = useState(500);
  const [deadline, setDeadline] = useState(() => {
    const d = new Date(); d.setFullYear(d.getFullYear() + 1);
    return d.toISOString().slice(0, 10);
  });
  const [goalName, setGoalName] = useState('');

  // buckets (single source of truth): L2D + pools + goals
  const [buckets, setBuckets] = useState<Buckets | null>(null);
  const loadBuckets = useCallback(() => listBuckets().then(setBuckets).catch(() => {}), []);

  // modals
  const [contributeFor, setContributeFor] = useState<Goal | null>(null);
  const [contribAmount, setContribAmount] = useState('');
  const [fundSource, setFundSource] = useState<'left' | string>('left'); // 'left' = Left to decide money, else pool id
  const [closeFor, setCloseFor] = useState<Goal | null>(null);
  const [deleteFor, setDeleteFor] = useState<Goal | null>(null);
  const [spendAllFor, setSpendAllFor] = useState<Goal | null>(null);
  // pool → destination (L2D / goal / other pool / expense)
  const [spendPoolFor, setSpendPoolFor] = useState<{ id: string; name: string; net: number } | null>(null);
  const [spendPoolDest, setSpendPoolDest] = useState<'left' | 'goal' | 'pool' | 'expense'>('left');
  const [spendPoolAmount, setSpendPoolAmount] = useState('');
  const [spendPoolTarget, setSpendPoolTarget] = useState<string>('');   // goal id / pool id / expense cat id
  const [expenseCats, setExpenseCats] = useState<Array<{ id: string; name: string }>>([]);
  const [busy, setBusy] = useState(false);

  const notify = (msg: string) => { setToast(msg); window.setTimeout(() => setToast(null), 2600); };

  const load = useCallback(async () => {
    try {
      const [g, cats] = await Promise.all([
        listGoals(),
        fetch('/api/categories').then((r) => r.json()),
      ]);
      setGoals(g.goals);
      setLifetime(g.total_saved_lifetime);
      type CRef = { id: string; name: string; type: string };
      const mains = (type: string): CRef[] => cats.filter((c: any) => c.type === type && !c.parent_id).map((c: any): CRef => ({ id: c.id, name: c.name, type }));
      setSavingsCats(mains('savings'));
      setExpenseCats(cats.filter((c: any) => c.type === 'expense' && !c.parent_id).map((c: any) => ({ id: c.id, name: c.name })));
    } catch { /* surface via empty state */ }
    // buckets (L2D + pools + goals) — single source of truth, no category hacks
    try {
      const b = await listBuckets();
      setLeftToDecide(b.left_to_decide);
      setPools(b.pools.filter((p) => p.balance > 0).map((p) => ({ id: p.id, name: p.name, contributed: p.balance, spent: 0, net: p.balance })));
    } catch { /* non-fatal */ }
    setLoaded(true);
  }, []);

  useEffect(() => { load(); }, [load]);

  const active = useMemo(() => goals.filter((g) => g.status === 'active'), [goals]);
  const achieved = useMemo(() => goals.filter((g) => g.status === 'achieved'), [goals]);

  const projPreview = mode === 'A' ? projectA(target, monthly) : projectB(target, deadline);
  const publishResult = projPreview
    ? (mode === 'A' ? `done in ~${projPreview.months} months (${projPreview.doneAt})` : `${money((projPreview as any).required || 0)}/month for ${projPreview.months} months`)
    : null;

  // ---- actions ----
  const publishGoal = async () => {
    if (!goalName.trim() || !(target > 0)) { notify('Add a goal name and target first'); return; }
    setBusy(true);
    try {
      await createGoal({
        name: goalName.trim(),
        target_amount: target,
        deadline: mode === 'B' ? deadline : null,
      });
      setGoalName('');
      await load();
      notify(`Goal “${goalName.trim()}” published to your dashboard`);
    } catch (e) { notify((e as Error).message); }
    setBusy(false);
  };

  const contribute = async () => {
    if (!contributeFor) return;
    // fresh goal state (in case saved/target changed) + how much more it can take.
    // `room` comes from the server and already accounts for returned/spent-out money.
    const goalNow = goals.find((x) => x.id === contributeFor.id) || contributeFor;
    const maxAdd = Math.max(0, r2(typeof goalNow.room === 'number' ? goalNow.room : (goalNow.target_amount || 0) - (goalNow.saved || 0)));
    let amt = Number(String(contribAmount).replace(/[^\d.]/g, ''));
    if (!(amt > 0)) { notify('Enter an amount to save'); return; }
    // A goal can never be funded past its target → cap the field to exactly what's left.
    if (maxAdd <= 0) { notify(`“${goalNow.name}” is already fully funded at ${money(goalNow.target_amount)} — nothing more to add`); setContribAmount(''); return; }
    if (amt > maxAdd + 0.005) {
      amt = r2(maxAdd);
      setContribAmount(String(amt)); // auto-correct the field to the exact amount still needed
      notify(`“${goalNow.name}” only needs ${money(maxAdd)} more — I capped it for you, press Save again`);
      return;
    }
    if (fundSource !== 'left') {
      const pool = pools.find((p) => p.id === fundSource);
      if (!pool) { notify('Pick a funding source first'); return; }
      if (amt > pool.net + 0.005) { notify(`That's more than the “${pool.name}” pool holds (${money(pool.net)})`); return; }
    }
    setBusy(true);
    try {
      // One clean move via the buckets API — NO category attached, so it never
      // lands under "Salary". From L2D or from a pool, it shows as “Saved toward <goal>”.
      await moveMoney({
        amount: r2(amt),
        from: fundSource === 'left' ? 'left' : fundSource,
        to: { type: 'goal', id: contributeFor.id },
      });
      await load();
      notify(`${money(amt)} saved toward “${contributeFor.name}”`);
      setContributeFor(null); setContribAmount(''); setFundSource('left');
    } catch (e: any) {
      notify(e?.message || String(e));
      // server told us the exact max allowed → auto-fill it so one more click saves
      if (typeof e?.body?.max_allowed === 'number') setContribAmount(String(e.body.max_allowed));
    }
    setBusy(false);
  };

  const doClose = async () => {
    if (!closeFor) return;
    setBusy(true);
    try { await closeGoal(closeFor.id); await load(); notify(`“${closeFor.name}” moved to Goal Completed & Closed`); }
    catch (e) { notify((e as Error).message); }
    setCloseFor(null); setBusy(false);
  };

  const doDelete = async () => {
    if (!deleteFor) return;
    setBusy(true);
    try { await deleteGoal(deleteFor.id); await load(); notify(`“${deleteFor.name}” deleted`); }
    catch (e) { notify((e as Error).message); }
    setDeleteFor(null); setBusy(false);
  };

  // Spend money OUT of a goal — only when fully funded (spendable = target).
  // Money leaves the system → total savings goes down. Shows as “Spent on <goal>”.
  const doSpendAll = async () => {
    if (!spendAllFor) return;
    const amt = r2(spendAllFor.spendable || 0);
    if (!(amt > 0)) { notify('Nothing to spend yet'); return; }
    setBusy(true);
    try {
      await moveMoney({ amount: amt, from: spendAllFor.id, to: { type: 'spend' } });
      await load();
      notify(`${money(amt)} spent from “${spendAllFor.name}” — total savings went down`);
      setSpendAllFor(null);
    } catch (e) { notify((e as Error).message); }
    setBusy(false);
  };

  // Spend money OUT of a POOL — destination is a free choice:
  //   back to Left-to-decide / into a goal / into another pool / as an expense.
  const doSpendPool = async () => {
    if (!spendPoolFor) return;
    const amt = Number(String(spendPoolAmount).replace(/[^\d.]/g, ''));
    if (!(amt > 0)) { notify('Enter an amount'); return; }
    if (amt > spendPoolFor.net + 0.005) { notify(`That's more than the “${spendPoolFor.name}” pool holds (${money(spendPoolFor.net)})`); return; }
    setBusy(true);
    try {
      let dest: { type: 'pool' | 'goal' | 'spend'; id?: string; category_id?: string } | 'left';
      if (spendPoolDest === 'left') dest = 'left';
      else if (spendPoolDest === 'goal') {
        if (!spendPoolTarget) { setBusy(false); notify('Pick a goal first'); return; }
        dest = { type: 'goal', id: spendPoolTarget };
      } else if (spendPoolDest === 'pool') {
        if (!spendPoolTarget) { setBusy(false); notify('Pick a destination pool first'); return; }
        dest = { type: 'pool', id: spendPoolTarget };
      } else {
        if (!spendPoolTarget) { setBusy(false); notify('Pick an expense category first'); return; }
        dest = { type: 'spend', category_id: spendPoolTarget };
      }
      await moveMoney({ amount: r2(amt), from: spendPoolFor.id, to: dest });
      await load();
      notify(`${money(amt)} moved out of “${spendPoolFor.name}” pool`);
      setSpendPoolFor(null); setSpendPoolAmount(''); setSpendPoolDest('left'); setSpendPoolTarget('');
    } catch (e) { notify((e as Error).message); }
    setBusy(false);
  };

  if (!loaded) return <div className="mt-20 text-center text-sm text-mut">Loading goals…</div>;

  return (
    <motion.section initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -10 }}
      transition={{ type: 'spring', stiffness: 220, damping: 26 }}>
      <div className="mb-5 flex items-center justify-between">
        <div>
          <h2 className="text-[15px] font-semibold">Goals & Predictions</h2>
          <p className="text-[12.5px] text-mut">Save toward big things — your live savings pool is on the <b>Dashboard</b>.</p>
        </div>
      </div>

      {/* Active goals */}
      {active.length > 0 ? (
        <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          <AnimatePresence mode="popLayout">
            {active.map((g, i) => (
              <GoalCard key={g.id} goal={g} delay={i * 0.05}
                onContribute={(gg) => { setContributeFor(gg); setContribAmount(''); setFundSource('left'); }}
                onClose={(gg) => setCloseFor(gg)}
                onDelete={(gg) => setDeleteFor(gg)}
                onSpendAll={(gg) => setSpendAllFor(gg)}
                onReturn={(gg) => { const amt = r2(gg.spendable || 0); if (!(amt > 0)) return; setBusy(true); moveMoney({ amount: amt, from: gg.id, to: 'left' }).then(() => load().then(() => notify(`${money(amt)} returned to Left-to-decide from “${gg.name}”`))).catch((e) => notify(e.message)).finally(() => setBusy(false)); }} />
            ))}
          </AnimatePresence>
        </div>
      ) : (
        <div className="card mb-6 p-6 text-center">
          <p className="text-[13.5px] font-medium">No active goals yet</p>
          <p className="mt-1 text-[12.5px] text-mut">Use the calculator below to plan a target, then publish it as a goal.</p>
        </div>
      )}

      {/* Savings pools — per category money in − money out (NOT goals) */}
      {pools.length > 0 && (
        <div className="mb-6">
          <h3 className="mb-3 flex items-center gap-2 text-[13.5px] font-semibold"><PiggyBank size={15} style={{ color: 'var(--c-sav)' }} /> Savings pools — money set aside per category</h3>
          <p className="mb-3 text-[12px] text-mut">Every contribution to a savings category accumulates here (€100 one month, €200 another, …). Withdrawing from a pool subtracts from it. Different from goals.</p>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {pools.map((p, i) => (
              <motion.div key={p.id} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.05 }}
                className="card p-4">
                <div className="flex items-center justify-between">
                  <span className="text-[13px] font-semibold">{p.name}</span>
                  <span className="num text-[16px] font-bold" style={{ color: 'var(--c-sav)' }}>{money(p.net)}</span>
                </div>
                <div className="mt-2 flex items-center gap-3 text-[11px] text-mut">
                  <span><b style={{ color: 'var(--c-em)' }}>in {money(p.contributed)}</b></span>
                  {p.spent > 0 && <span><b style={{ color: 'var(--c-ro)' }}>out {money(p.spent)}</b></span>}
                </div>
                <button onClick={() => { setSpendPoolFor({ id: p.id, name: p.name, net: p.net }); setSpendPoolDest('left'); setSpendPoolAmount(''); setSpendPoolTarget(''); }}
                  disabled={p.net <= 0}
                  className="mt-3 flex w-full items-center justify-center gap-1.5 rounded-xl border px-3 py-1.5 text-[12px] font-semibold transition-all active:scale-[0.98] disabled:opacity-40"
                  style={{ color: 'var(--c-ro)', borderColor: 'color-mix(in srgb, var(--c-ro) 35%, transparent)', background: 'color-mix(in srgb, var(--c-ro) 6%, transparent)' }}>
                  <Wallet size={13} /> Spend from this pool — choose where it goes
                </button>
              </motion.div>
            ))}
          </div>
        </div>
      )}

      {/* Calculator workspace */}
      <div className="card p-6">
        <div className="mb-4 flex items-center gap-2">
          <span className="grid h-8 w-8 place-items-center rounded-lg bg-sav/12" style={{ color: 'var(--c-sav)' }}><TrendingUp size={16} /></span>
          <h3 className="text-[14px] font-semibold">Prediction calculator</h3>
        </div>

        {/* mode toggle */}
        <div className="mb-4 inline-flex rounded-xl border border-line bg-surface p-1">
          {([['A', 'I save X / month → when done?'], ['B', 'Done by a date → how much/month?']] as const).map(([m, label]) => (
            <button key={m} onClick={() => setMode(m)}
              className={`rounded-lg px-3.5 py-1.5 text-[12.5px] font-medium transition-colors ${mode === m ? 'bg-sav/15' : 'text-mut hover:text-ink'}`}
              style={mode === m ? { color: 'var(--c-sav)' } : undefined}>
              {label}
            </button>
          ))}
        </div>

        <div className="grid gap-6 lg:grid-cols-[320px_1fr]">
          {/* inputs */}
          <div className="flex flex-col gap-4">
            <label className="block">
              <span className="mb-1.5 block text-[12px] font-medium text-mut">Goal name</span>
              <input className="input" placeholder="e.g. PC Budget" value={goalName} onChange={(e) => setGoalName(e.target.value)} />
            </label>
            <label className="block">
              <span className="mb-1.5 block text-[12px] font-medium text-mut">Target amount</span>
              <div className="relative">
                <input type="number" min={0} step={100} className="input pr-10" value={target || ''} onChange={(e) => setTarget(Number(e.target.value))} />
                <span className="absolute right-3 top-1/2 -translate-y-1/2 text-[13px] font-medium text-mut">{settings?.currency_symbol ?? '€'}</span>
              </div>
            </label>
            {mode === 'A' ? (
              <label className="block">
                <span className="mb-1.5 block text-[12px] font-medium text-mut">Save each month</span>
                <div className="relative">
                  <input type="number" min={0} step={50} className="input pr-10" value={monthly || ''} onChange={(e) => setMonthly(Number(e.target.value))} />
                  <span className="absolute right-3 top-1/2 -translate-y-1/2 text-[12px] font-medium text-mut">/mo</span>
                </div>
              </label>
            ) : (
              <label className="block">
                <span className="mb-1.5 block text-[12px] font-medium text-mut">Target deadline</span>
                <DateInput className="input" value={deadline} onChange={(e) => setDeadline(e.target.value)} />
              </label>
            )}

            {publishResult && (
              <div className="rounded-xl border border-em/30 bg-em/10 px-4 py-3">
                <p className="text-[12.5px] font-semibold" style={{ color: 'var(--c-em)' }}>{mode === 'A' ? `You'll be done in ~${projPreview!.months} months` : `Save ${(projPreview as any).required ? money((projPreview as any).required) + ' / month' : ''}`}</p>
                <p className="mt-0.5 text-[12px] text-mut">{projPreview!.doneAt}</p>
              </div>
            )}

            <BtnPrimary onClick={publishGoal} disabled={busy}>
              <span className="inline-flex items-center gap-2"><Target size={15} /> Publish as a goal</span>
            </BtnPrimary>
          </div>

          {/* chart */}
          <div>
            <PredictionChart target={target} monthly={monthly} mode={mode} deadline={deadline} light={light} />
          </div>
        </div>
      </div>

      {/* Achieved / closed log */}
      {achieved.length > 0 && (
        <div className="mt-6">
          <h3 className="mb-3 flex items-center gap-2 text-[13.5px] font-semibold"><CheckCircle2 size={15} style={{ color: 'var(--c-em)' }} /> Goal Completed & Closed</h3>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {achieved.map((g) => (
              <div key={g.id} className="card flex items-center justify-between p-4 opacity-90">
                <div className="flex items-center gap-3">
                  <span className="grid h-9 w-9 place-items-center rounded-xl" style={{ background: 'color-mix(in srgb, var(--c-em) 15%, transparent)', color: 'var(--c-em)' }}><Trophy size={16} /></span>
                  <div>
                    <p className="text-[13px] font-semibold">{g.name}</p>
                    <p className="text-[11.5px] text-mut">{money(g.target_amount)} · {g.achieved_at ? new Date(g.achieved_at + 'Z').toLocaleDateString() : ''}</p>
                  </div>
                </div>
                <span className="flex items-center gap-2">
                  <span className="num text-[12.5px] font-bold" style={{ color: 'var(--c-em)' }}>{Math.round((g.saved / g.target_amount) * 100)}%</span>
                  <button onClick={() => setAchievedFor(g)} title="Remove from this log" aria-label={`Remove ${g.name} from completed log`}
                    className="grid h-7 w-7 place-items-center rounded-lg text-mut/60 transition-colors hover:bg-ro/10 hover:text-ro"><Trash2 size={13} /></button>
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Remove-from-log modal */}
      <Modal open={!!achievedFor} onClose={() => setAchievedFor(null)} title="Remove from completed log?">
        {achievedFor && (
          <p className="text-[13px] leading-relaxed text-mut">
            “{achievedFor.name}” will be deleted (goal, its progress and its link in transactions). Transactions themselves are never touched. This cannot be undone.
          </p>
        )}
        <div className="mt-5 flex justify-end gap-2">
          <BtnGhost onClick={() => setAchievedFor(null)}>Cancel</BtnGhost>
          <button onClick={async () => {
            if (!achievedFor) return;
            const name = achievedFor.name;
            try { await deleteGoal(achievedFor.id); await load(); notify(`“${name}” removed from the completed log`); }
            catch (e) { notify((e as Error).message); }
            setAchievedFor(null);
          }} disabled={busy}
            className="flex items-center gap-1.5 rounded-xl border border-ro/40 px-3.5 py-2 text-[12.5px] font-medium text-ro transition-all hover:bg-ro/10 active:scale-[0.97]">
            <Trash2 size={14} /> Remove
          </button>
        </div>
      </Modal>

      {/* Spend-from-pool modal — full freedom: pick where the money goes */}
      <Modal open={!!spendPoolFor} onClose={() => setSpendPoolFor(null)} title={`Spend from “${spendPoolFor?.name ?? ''}” — where does it go?`}>
        {spendPoolFor && (
          <div className="space-y-3">
            <p className="text-[13px] leading-relaxed text-mut">
              Pool holds <b className="text-ink">{money(spendPoolFor.net)}</b>. Pick a destination — the pool goes down by the amount you move.
            </p>
            <div className="grid grid-cols-2 gap-2">
              {([
                ['left', 'Back to Left-to-decide', 'undo / redirect it later'],
                ['goal', 'Into a goal', 'e.g. fund “New Phone”'],
                ['pool', 'Into another pool', 'move between pools'],
                ['expense', 'As an expense', 'spend it (leaves savings)'],
              ] as const).map(([k, label, sub]) => (
                <button key={k} onClick={() => { setSpendPoolDest(k); setSpendPoolTarget(''); }}
                  className={`rounded-xl border px-3 py-2.5 text-left transition-all ${spendPoolDest === k ? 'border-gold/60 bg-gold/[0.08]' : 'border-line bg-surface hover:border-gold/40'}`}>
                  <span className="block text-[12.5px] font-semibold">{label}</span>
                  <span className="block text-[10.5px] text-mut">{sub}</span>
                </button>
              ))}
            </div>
            {(spendPoolDest === 'goal' || spendPoolDest === 'pool' || spendPoolDest === 'expense') && (
              <select className="input" value={spendPoolTarget} onChange={(e) => setSpendPoolTarget(e.target.value)}>
                <option value="">Select…</option>
                {spendPoolDest === 'goal' && goals.filter((g) => g.status === 'active').map((g) => (
                  <option key={g.id} value={g.id}>{g.name} ({money(g.saved)} saved of {money(g.target_amount)})</option>
                ))}
                {spendPoolDest === 'pool' && pools.filter((p) => p.id !== spendPoolFor?.id).map((p) => (
                  <option key={p.id} value={p.id}>{p.name} pool ({money(p.net)})</option>
                ))}
                {spendPoolDest === 'expense' && expenseCats.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
            )}
            <label className="block">
              <span className="mb-1.5 block text-[12px] font-medium text-mut">Amount (max {money(spendPoolFor.net)})</span>
              <div className="relative">
                <input autoFocus type="number" min={0} step={50} max={spendPoolFor.net} className="input pr-10" placeholder={String(Math.round(spendPoolFor.net))}
                  value={spendPoolAmount} onChange={(e) => setSpendPoolAmount(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && doSpendPool()} />
                <span className="absolute right-3 top-1/2 -translate-y-1/2 text-[13px] font-medium text-mut">{settings?.currency_symbol ?? '€'}</span>
              </div>
            </label>
          </div>
        )}
        <div className="mt-5 flex justify-end gap-2">
          <BtnGhost onClick={() => setSpendPoolFor(null)}>Cancel</BtnGhost>
          <button onClick={doSpendPool} disabled={busy}
            className="flex items-center gap-1.5 rounded-xl px-4 py-2 text-[13px] font-semibold text-white transition-all hover:brightness-110 active:scale-[0.97] disabled:opacity-50" style={{ background: 'var(--c-ro)' }}>
            <ArrowDownToLine size={14} /> Move the money
          </button>
        </div>
      </Modal>

      {/* Contribute modal */}
      <Modal open={!!contributeFor} onClose={() => setContributeFor(null)} title={`Save toward “${contributeFor?.name ?? ''}”`}>
        <p className="mb-3 text-[12.5px] leading-relaxed text-mut">This records a contribution toward the goal. Pick where the money comes from:</p>
        <div className="mb-4 grid gap-2">
          <button onClick={() => setFundSource('left')}
            className={`flex items-center justify-between rounded-xl border px-3.5 py-2.5 text-left transition-all ${fundSource === 'left' ? 'border-gold/60 bg-gold/[0.08]' : 'border-line bg-surface hover:border-gold/40'}`}>
            <span>
              <span className="block text-[13px] font-semibold">Left to decide</span>
              <span className="block text-[11px] text-mut">income not yet saved or spent — yours to allocate</span>
            </span>
            <b className="num text-[15px]" style={{ color: 'var(--c-gold)' }}>{money(leftToDecide)}</b>
          </button>
          {pools.filter((p) => p.net > 0).map((p) => (
            <button key={p.id} onClick={() => setFundSource(p.id)}
              className={`flex items-center justify-between rounded-xl border px-3.5 py-2.5 text-left transition-all ${fundSource === p.id ? 'border-sav/60 bg-sav/[0.08]' : 'border-line bg-surface hover:border-sav/40'}`}>
              <span>
                <span className="block text-[13px] font-semibold">“{p.name}” pool</span>
                <span className="block text-[11px] text-mut">moves money out of the pool into this goal</span>
              </span>
              <b className="num text-[15px]" style={{ color: 'var(--c-sav)' }}>{money(p.net)}</b>
            </button>
          ))}
        </div>
        {(() => {
          const gNow = contributeFor ? (goals.find((x) => x.id === contributeFor.id) || contributeFor) : null;
          const maxAdd = gNow ? Math.max(0, r2(typeof gNow.room === 'number' ? gNow.room : (gNow.target_amount || 0) - (gNow.saved || 0))) : Infinity;
          return (
            <label className="block">
              <span className="mb-1.5 flex items-center justify-between">
                <span className="block text-[12px] font-medium text-mut">Amount</span>
                {gNow && maxAdd < Infinity && (
                  <span className="text-[11px] font-medium" style={{ color: 'var(--c-gold)' }}>
                    max you can add: {money(maxAdd)}
                  </span>
                )}
              </span>
              <div className="relative">
                <input autoFocus type="number" min={0} step={50} max={maxAdd === Infinity ? undefined : maxAdd} className="input pr-10"
                  placeholder={String(Math.round(maxAdd) || 200)} value={contribAmount}
                  onChange={(e) => setContribAmount(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && contribute()} />
                <span className="absolute right-3 top-1/2 -translate-y-1/2 text-[13px] font-medium text-mut">{settings?.currency_symbol ?? '€'}</span>
              </div>
            </label>
          );
        })()}

        <div className="mt-5 flex justify-end gap-2">
          <BtnGhost onClick={() => setContributeFor(null)}>Cancel</BtnGhost>
          <BtnPrimary onClick={contribute} disabled={busy}>Save it</BtnPrimary>
        </div>
      </Modal>

      {/* Close modal */}
      <Modal open={!!closeFor} onClose={() => setCloseFor(null)} title="Close goal as achieved?">
        {closeFor && (
          <p className="mb-4 text-[13px] leading-relaxed text-mut">
            “{closeFor.name}” ({money(closeFor.saved || 0)} saved of {money(closeFor.target_amount)}) will move to <b className="text-ink">Goal Completed & Closed</b>. Your savings pool and this goal's progress stay exactly as they are. This can't be undone from here.
          </p>
        )}
        <div className="flex justify-end gap-2">
          <BtnGhost onClick={() => setCloseFor(null)}>Cancel</BtnGhost>
          <BtnPrimary onClick={doClose} disabled={busy}><CheckCircle2 size={15} /> Close it</BtnPrimary>
        </div>
      </Modal>

      {/* Spend-all modal */}
      <Modal open={!!spendAllFor} onClose={() => setSpendAllFor(null)} title={`Spend all money from “${spendAllFor?.name ?? ''}”?`}>
        {spendAllFor && (
          <p className="text-[13px] leading-relaxed text-mut">
            This records <b className="text-ink">{money(spendAllFor.saved || 0)}</b> as a spend in Budget Tracking
            (your savings pool goes down by that amount, the goal's progress stays).
            After this, press <b className="text-ink">Close as achieved</b> or <b className="text-ink">Delete</b> to retire the goal.
          </p>
        )}
        <div className="mt-5 flex justify-end gap-2">
          <BtnGhost onClick={() => setSpendAllFor(null)}>Cancel</BtnGhost>
          <button onClick={doSpendAll} disabled={busy}
            className="flex items-center gap-1.5 rounded-xl px-4 py-2 text-[13px] font-bold text-[#3b2503] transition-all hover:brightness-110 active:scale-[0.97] disabled:opacity-50"
            style={{ background: 'var(--c-gold)' }}>
            <Wallet size={14} /> Record the spend
          </button>
        </div>
      </Modal>

      {/* Delete modal */}
      <Modal open={!!deleteFor} onClose={() => setDeleteFor(null)} title="Delete this goal?">
        {deleteFor && (
          <p className="mb-4 text-[13px] leading-relaxed text-mut">“{deleteFor.name}” and its progress will be removed. Transactions that referenced it stay in your history. This can't be undone.</p>
        )}
        <div className="flex justify-end gap-2">
          <BtnGhost onClick={() => setDeleteFor(null)}>Cancel</BtnGhost>
          <button onClick={doDelete} disabled={busy}
            className="flex items-center gap-1.5 rounded-xl border border-ro/40 px-3.5 py-2 text-[12.5px] font-medium text-ro transition-all hover:bg-ro/10 active:scale-[0.97] disabled:opacity-50">
            <Trash2 size={14} /> Delete
          </button>
        </div>
      </Modal>

      {/* Toast */}
      {toast && (
        <div className="fixed bottom-6 left-1/2 z-[60] -translate-x-1/2">
          <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }}
            className="card flex items-center gap-2 px-4 py-2.5 text-[13px] font-medium" style={{ boxShadow: 'var(--shadow-card)' }}>
            <CheckCircle2 size={15} style={{ color: 'var(--c-em)' }} /> {toast}
          </motion.div>
        </div>
      )}

    </motion.section>
  );
}
