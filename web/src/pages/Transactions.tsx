import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Plus, Pencil, Trash2, ArrowRightLeft, Download, Upload, Search, Inbox, CheckCircle2,
} from 'lucide-react';
import { Modal, Field, BtnPrimary, BtnGhost, EmptyState, DateInput } from '../components/ui';
import { money } from '../lib/format';
import { getCurrencySymbol } from '../lib/currency';
import { listTransactions, createTx, updateTx, deleteTx, shiftTx, moveMoney, listBuckets, listCategories, listGoals, type Tx, type Category, type Goal } from '../lib/data';

const MONTHS = ['January','February','March','April','May','June','July','August','September','October','November','December'];
const KIND_META: Record<string, { label: string; color: string }> = {
  income: { label: 'Income', color: 'var(--c-em)' },
  expense: { label: 'Expense', color: 'var(--c-ro)' },
  savings: { label: 'Savings', color: 'var(--c-sav)' },
};

const today = () => new Date().toISOString().slice(0, 10);
const ymOf = (d: string) => d.slice(0, 7); // YYYY-MM

export default function TransactionsPage() {
  const now = new Date();
  const [year, setYear] = useState(now.getFullYear());
  const [month, setMonth] = useState(now.getMonth() + 1);
  const [kindFilter, setKindFilter] = useState('all');
  const [catFilter, setCatFilter] = useState('all');
  const [search, setSearch] = useState('');

  const [txs, setTxs] = useState<Tx[]>([]);
  const [cats, setCats] = useState<Category[]>([]);
  const [goals, setGoals] = useState<Goal[]>([]);
  useEffect(() => { listGoals().then((g) => setGoals(g.goals)).catch(() => {}); }, []);
  const activeGoals = goals.filter((g) => g.status === 'active');
  // SHARED money buckets — the ONE number shown everywhere (Goals, Dashboard, here).
  const [l2d, setL2d] = useState(0);
  useEffect(() => { listBuckets().then((b) => setL2d(b.left_to_decide)).catch(() => {}); }, []);
  const refreshBuckets = () => listBuckets().then((b) => setL2d(b.left_to_decide)).catch(() => {});
  const [loaded, setLoaded] = useState(false);
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<Tx | null>(null);
  const [deleting, setDeleting] = useState<Tx | null>(null);
  const [shiftingId, setShiftingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  // ---- load -----------------------------------------------------------------
  const load = (y: number, m: number) => {
    const from = `${y}-${String(m).padStart(2, '0')}-01`;
    const to = `${new Date(y, m, 0).getDate() === 31 ? `${y}-${String(m).padStart(2, '0')}-31` : new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10)}`;
    return listTransactions({ from, to })
      .then((rows) => { setTxs(rows); setLoaded(true); })
      .catch((e) => { setError(e instanceof Error ? e.message : String(e)); setLoaded(true); });
  };

  useEffect(() => {
    load(year, month);
    listCategories().then(setCats).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [year, month]);

  const notify = (msg: string) => { setToast(msg); window.setTimeout(() => setToast(null), 2600); };

  // ---- filtered view ----------------------------------------------------------
  const mainCats = cats.filter((c) => !c.parent_id);
  const visible = useMemo(() => {
    const arr = txs.filter((t) => {
      if (kindFilter !== 'all' && t.kind !== kindFilter) return false;
      if (catFilter.startsWith('g_')) {
        // whole group = the main category itself + all its sub-categories
        const root = catFilter.slice(2);
        const c = cats.find((x) => x.id === t.category_id);
        if (!c) return false;
        return c.id === root || c.parent_id === root;
      }
      if (catFilter !== 'all' && t.category_id !== catFilter) return false;
      if (search) {
        const hay = `${t.note || ''} ${t.category_name || ''}`.toLowerCase();
        if (!hay.includes(search.toLowerCase())) return false;
      }
      return true;
    });
    // Sort by the EFFECTIVE date (where the row actually counts), newest first — so a shifted
    // income sits with the other December rows at the TOP, not below its original November date.
    const eff = (t: Tx) => t.effective_date || t.date;
    return [...arr].sort((a, b) => eff(b).localeCompare(eff(a)) || String(b.id).localeCompare(String(a.id)));
  }, [txs, kindFilter, catFilter, search, cats]);

  // ---- aggregates for the period ---------------------------------------------
  const agg = useMemo(() => {
    let inc = 0, exp = 0, sav = 0;
    for (const t of txs) {
      if (t.kind === 'income') inc += t.amount;
      else if (t.kind === 'expense') exp += t.amount;
      else sav += t.amount;
    }
    return { inc, exp, sav, count: txs.length };
  }, [txs]);

  // ---- actions ----------------------------------------------------------------
  const doShift = async (t: Tx) => {
    setShiftingId(t.id);
    try {
      await shiftTx(t.id, t.effective_date ? 0 : 1);
      await load(year, month);
      notify(t.effective_date ? 'Moved back to its original month' : 'Shifted to next month — it will count toward next month');
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setShiftingId(null);
    }
  };

  const exportCsv = () => { window.location.href = '/api/transactions.csv'; };

  const importCsv = async (file: File) => {
    const text = await file.text();
    try {
      const r = await fetch('/api/transactions/import', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ csv: text }),
      });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || 'Import failed');
      notify(`Imported ${j.imported} transaction(s)${j.skipped ? `, skipped ${j.skipped}` : ''}`);
      await load(year, month);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  if (!loaded) return <div className="mt-20 text-center text-sm text-mut">Loading transactions…</div>;

  return (
    <motion.section initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -10 }}
      transition={{ type: 'spring', stiffness: 220, damping: 26 }}>
      {/* Header */}
      <div className="mb-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-[15px] font-semibold">Budget Tracking</h2>
          <p className="text-[12.5px] text-mut">Record what actually moved — assign it to a category, watch the balance run.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input ref={fileRef} type="file" accept=".csv,text/csv" className="hidden"
            onChange={(e) => { const f = e.target.files?.[0]; if (f) importCsv(f); e.target.value = ''; }} />
          <BtnGhost onClick={exportCsv}><span className="inline-flex items-center gap-1.5"><Download size={13} /> Export CSV</span></BtnGhost>
          <BtnGhost onClick={() => fileRef.current?.click()}><span className="inline-flex items-center gap-1.5"><Upload size={13} /> Import CSV</span></BtnGhost>
          <BtnPrimary onClick={() => setAdding(true)}><span className="inline-flex items-center gap-1.5"><Plus size={14} /> Add transaction</span></BtnPrimary>
        </div>
      </div>

      {/* Period + KPI strip */}
      <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
        <FilterCard label="Month" className="col-span-2 sm:col-span-1">
          <div className="flex items-center gap-1.5">
            <select className="input min-w-0 flex-1 !py-1.5" value={month} onChange={(e) => setMonth(Number(e.target.value))}>
              {MONTHS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
            </select>
            <select className="input min-w-0 flex-1 !py-1.5" value={year} onChange={(e) => setYear(Number(e.target.value))}>
              {Array.from({ length: 111 }, (_, i) => now.getFullYear() - 10 + i).map((y) => <option key={y} value={y}>{y}</option>)}
            </select>
          </div>
        </FilterCard>
        <Kpi label="Records" value={String(agg.count)} sub={`${MONTHS[month - 1]} ${year}`} />
        <Kpi label="Income in" value={money(agg.inc)} color="var(--c-em)" />
        <Kpi label="Expenses out" value={money(agg.exp)} color="var(--c-ro)" />
        <Kpi label="Saved" value={money(agg.sav)} color="var(--c-sav)" />
        <Kpi label="Left to decide (all time)"
          value={money(l2d)}
          color={l2d >= 0 ? 'var(--c-gold)' : 'var(--c-ro)'}
          sub='shared number — same as Goals & Dashboard' />
      </div>

      {/* Filters */}
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div className="flex items-center gap-1 rounded-xl border border-line bg-surface p-1" style={{ boxShadow: 'var(--shadow-card)' }}>
          {['all', 'income', 'expense', 'savings'].map((k) => (
            <button key={k} onClick={() => setKindFilter(k)}
              className={`rounded-lg px-3 py-1.5 text-[12px] font-medium capitalize transition-colors ${kindFilter === k ? 'bg-em/15 text-em' : 'text-mut hover:text-ink'}`}>
              {k === 'all' ? 'All types' : k}
            </button>
          ))}
        </div>
        <select className="input !py-2" value={catFilter} onChange={(e) => setCatFilter(e.target.value)}>
          <option value="all">All categories</option>
          {mainCats.map((c) => (
            <optgroup key={c.id} label={`${c.name} (${KIND_META[c.type]?.label || c.type})`}>
              <option value={`g_${c.id}`}>{c.name} — whole group</option>
              {cats.filter((s) => s.parent_id === c.id).map((s) => (
                <option key={s.id} value={s.id}>└ {s.name}</option>
              ))}
            </optgroup>
          ))}
        </select>
        <div className="relative flex-1 min-w-[180px]">
          <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-mut" />
          <input className="input w-full !pl-9" placeholder="Search notes & categories…" value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
      </div>

      {/* Table */}
      <div className="card overflow-hidden">
        {visible.length === 0 ? (
          <EmptyState icon={<Inbox size={22} />} title="Nothing here yet"
            sub={`No transactions match for ${MONTHS[month - 1]} ${year}. Add one, or import your bank CSV.`}
            action={<BtnPrimary onClick={() => setAdding(true)}><span className="inline-flex items-center gap-1.5"><Plus size={14} /> Add first transaction</span></BtnPrimary>} />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] border-collapse text-[13px]">
              <thead>
                <tr className="border-b border-line text-left">
                  <Th>Date</Th><Th>Type</Th><Th>Category</Th><Th className="text-right">Amount</Th><Th className="text-right"><span title="Running Left-to-decide (cash you can still spend). Same money rules as the header & pools — spending from a goal does not cut it, saving from your cash does.">L2D Balance</span></Th><Th>Details</Th><Th className="w-[120px]"></Th>
                </tr>
              </thead>
              <tbody>
                <AnimatePresence initial={false}>
                  {visible.map((t) => (
                    <motion.tr key={t.id} layout initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, x: 20 }}
                      transition={{ type: 'spring', stiffness: 340, damping: 30 }}
                      className="group border-b border-line/40 last:border-0 hover:bg-raise/50">
                      <td className="px-4 py-3 whitespace-nowrap">
                        {/* Main date = the day you ACTUALLY got it (e.g. Nov 30 salary).
                            The badge shows which month it COUNTS for after a shift. */}
                        <div className="num font-medium">{fmtDate(t.date)}</div>
                        {t.effective_date && (
                          <div className="mt-0.5 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold"
                            style={{ background: 'color-mix(in srgb, var(--c-gold) 14%, transparent)', color: 'var(--c-gold)' }}>
                            <ArrowRightLeft size={9} /> counts for {fmtShort(t.effective_date)} · shifted
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-3">
                        <span className="rounded-full px-2.5 py-1 text-[10.5px] font-bold uppercase tracking-wider"
                          style={{ color: KIND_META[t.kind].color, background: `color-mix(in srgb, ${KIND_META[t.kind].color} 13%, transparent)` }}>
                          {KIND_META[t.kind].label}
                        </span>
                      </td>
                      <td className="px-3 py-3">
                        {/* bucket_label is the primary read — it works even when a row has
                            no category (goal saves, pool spends), so "(category deleted)" never appears */}
                        <div className="font-medium">{t.bucket_label || t.category_name || '—'}</div>
                        {t.parent_category_name && <div className="text-[10.5px] text-mut">in {t.parent_category_name}</div>}
                      </td>
                      <td className="num px-3 py-3 text-right font-semibold" style={{ color: t.kind === 'income' ? 'var(--c-em)' : t.kind === 'expense' ? 'var(--c-ro)' : 'var(--c-sav)' }}>
                        {t.kind === 'income' ? '+' : '−'}{money(t.amount)}
                      </td>
                      <td className="num px-3 py-3 text-right text-[12.5px] text-mut">{money(t.running_balance)}</td>
                      <td className="max-w-[220px] truncate px-3 py-3">
                        {t.goal_name && (
                          <span className="mb-1 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold"
                            style={t.kind === 'savings'
                              ? { background: 'color-mix(in srgb, var(--c-sav) 14%, transparent)', color: 'var(--c-sav)' }
                              : { background: 'color-mix(in srgb, var(--c-gold) 14%, transparent)', color: 'var(--c-gold)' }}>
                            ◉ {t.kind === 'savings' ? 'saved toward' : 'funded from'} {t.goal_name}
                          </span>
                        )}
                        <div className="truncate text-mut">{t.note || (t.goal_name ? '' : '—')}</div>
                      </td>
                      <td className="px-3 py-3">
                        <div className="flex items-center justify-end gap-1 opacity-0 transition-opacity group-hover:opacity-100">
                          {t.kind === 'income' && (
                            <button onClick={() => doShift(t)} disabled={shiftingId === t.id} title={t.effective_date ? 'Move back to this month' : 'Late income? Shift to next month'}
                              className="grid h-7 w-7 place-items-center rounded-lg text-gold hover:bg-gold/10">
                              <ArrowRightLeft size={13} />
                            </button>
                          )}
                          <button onClick={() => setEditing(t)} title="Edit" className="grid h-7 w-7 place-items-center rounded-lg text-mut hover:bg-raise hover:text-ink"><Pencil size={13} /></button>
                          <button onClick={() => setDeleting(t)} title="Delete" className="grid h-7 w-7 place-items-center rounded-lg text-mut hover:bg-ro/10 hover:text-ro"><Trash2 size={13} /></button>
                        </div>
                      </td>
                    </motion.tr>
                  ))}
                </AnimatePresence>
              </tbody>
            </table>
          </div>
        )}
      </div>

      <p className="mt-3 text-[12px] text-mut/80">
        <ArrowRightLeft size={11} className="inline" /> Late income? Hover the row → the gold shift button moves it to next month (it stops counting for this one). Press it again to move back.
      </p>

      {/* Add / Edit */}
      <TxModal key={editing?.id || 'new'} open={adding || !!editing} initial={editing ?? undefined} cats={cats} goals={activeGoals}
        onClose={() => { setAdding(false); setEditing(null); }}
        onSaved={async () => { await load(year, month); refreshBuckets(); notify('Transaction saved'); }} />

      {/* Delete confirm */}
      <Modal open={!!deleting} onClose={() => setDeleting(null)} title="Delete transaction?">
        <p className="text-[13px] leading-relaxed text-mut">
          {money(deleting?.amount || 0)} — {deleting?.bucket_label || deleting?.category_name || 'transaction'}, {fmtDate(deleting?.date || '')}. This cannot be undone.
        </p>
        <div className="mt-5 flex justify-end gap-2">
          <BtnGhost onClick={() => setDeleting(null)}>Cancel</BtnGhost>
          <button onClick={async () => { if (!deleting) return; const id = deleting.id; setDeleting(null); await deleteTx(id); await load(year, month); notify('Deleted'); }}
            className="rounded-xl bg-ro px-4 py-2.5 text-[13px] font-semibold text-white transition-all hover:brightness-110 active:scale-[0.97]">Delete</button>
        </div>
      </Modal>

      {/* Toast */}
      <AnimatePresence>
        {toast && (
          <motion.div initial={{ opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 12 }}
            className="fixed bottom-6 left-1/2 z-[60] flex -translate-x-1/2 items-center gap-2 rounded-xl border border-em/30 bg-surface px-4 py-3 text-[13px] font-medium"
            style={{ boxShadow: 'var(--shadow-card)' }}>
            <CheckCircle2 size={15} style={{ color: 'var(--c-em)' }} /> {toast}
          </motion.div>
        )}
      </AnimatePresence>
    </motion.section>
  );
}

// ---- small pieces ---------------------------------------------------------------
function Th({ children, className = '' }: { children?: React.ReactNode; className?: string }) {
  return <th className={`px-3 py-3 text-[10.5px] font-bold uppercase tracking-wider text-mut first:pl-4 ${className}`}>{children}</th>;
}

function FilterCard({ label, children, className = '' }: { label: string; children: React.ReactNode; className?: string }) {
  return (
    <div className={`card p-3 ${className}`}>
      <p className="text-[10px] font-bold uppercase tracking-wider text-mut">{label}</p>
      <div className="mt-1.5">{children}</div>
    </div>
  );
}

function Kpi({ label, value, sub, color }: { label: string; value: string; sub?: string; color?: string }) {
  return (
    <div className="card p-3">
      <p className="text-[10px] font-bold uppercase tracking-wider text-mut">{label}</p>
      <p className="num mt-1 text-[17px] font-semibold" style={color ? { color } : undefined}>{value}</p>
      {sub && <p className="mt-0.5 text-[10.5px] text-mut/80">{sub}</p>}
    </div>
  );
}

function fmtDate(d: string) {
  const [y, m, day] = d.split('-').map(Number);
  return new Date(y, (m || 1) - 1, day).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

function fmtShort(d: string) {
  const [y, m] = d.split('-').map(Number);
  return new Date(y, (m || 1) - 1, 1).toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
}

function TxModal({ open, onClose, onSaved, initial, cats, goals }: {
  open: boolean; onClose: () => void; onSaved: () => void;
  initial?: Tx; cats: Category[]; goals: Goal[];
}) {
  const [date, setDate] = useState('');
  const [kind, setKind] = useState<'income' | 'expense' | 'savings'>('expense');
  const [catId, setCatId] = useState('');
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [goalId, setGoalId] = useState('');
  const [takeFrom, setTakeFrom] = useState<'left' | string>('left'); // 'left' = normal income money, else a savings pool id
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setErr(null);
    if (initial) {
      setDate(initial.date); setKind(initial.kind); setCatId(initial.category_id || '');
      setAmount(String(initial.amount)); setNote(initial.note || ''); setGoalId(initial.goal_id || '');
    } else {
      // Default is ALWAYS today — the user can backdate manually when recording missed days.
      setDate(today());
      setKind('expense'); setCatId(''); setAmount(''); setNote(''); setGoalId('');
    }
    setTakeFrom('left');
  }, [open, initial]);

  const pools = useMemo(() => cats.filter((c) => c.type === 'savings' && !c.parent_id), [cats]);

  const submit = async () => {
    if (!date || !catId || !Number(amount)) { setErr('Date, category and amount are required.'); return; }
    setBusy(true); setErr(null);
    try {
      // Spending FROM a savings pool → clean "funded from pool" move (pool goes down, totals update).
      if (takeFrom !== 'left' && kind === 'expense') {
        await moveMoney({ amount: Number(amount), date, from: takeFrom, to: { type: 'spend', category_id: catId }, note: note.trim() || undefined });
        await onSaved();
        onClose();
        return;
      }
      const body = { date, kind, category_id: catId, amount: Number(amount), note: note.trim() || null, goal_id: goalId || null };
      if (initial) await updateTx(initial.id, body);
      else await createTx(body);
      await onSaved();
      onClose();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally { setBusy(false); }
  };

  const kindCats = cats.filter((c) => c.type === kind && !c.parent_id);
  return (
    <Modal open={open} onClose={onClose} title={initial ? 'Edit transaction' : 'New transaction'}>
      <div className="space-y-4">
        {err && <div className="rounded-xl border border-ro/40 bg-ro/10 px-3.5 py-2.5 text-[12.5px] text-ro">{err}</div>}
        <div className="grid grid-cols-2 gap-3">
          <Field label="Date"><DateInput className="input w-full" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
          <Field label="Type">
            {/* flex-col on phones (full-width rows → no clipping), side-by-side from sm up */}
            <div className="flex flex-col gap-1.5 sm:flex-row">
              {(['income', 'expense', 'savings'] as const).map((k) => (
                <button key={k} onClick={() => { setKind(k); setCatId(''); }}
                  className={`flex-1 rounded-lg border px-2 py-2 text-[11.5px] font-medium capitalize transition-all ${kind === k ? 'border-em/60 bg-em/10' : 'border-line text-mut hover:text-ink'}`}
                  style={kind === k ? { color: KIND_META[k].color } : undefined}>
                  {k}
                </button>
              ))}
            </div>
          </Field>
        </div>
        <Field label={`Category (${kind})`}>
          <select className="input w-full" value={catId} onChange={(e) => setCatId(e.target.value)}>
            <option value="">— choose —</option>
            {kindCats.map((c) => (
              <optgroup key={c.id} label={c.name}>
                <option value={c.id}>{c.name}</option>
                {cats.filter((s) => s.parent_id === c.id).map((s) => <option key={s.id} value={s.id}>└ {s.name}</option>)}
              </optgroup>
            ))}
          </select>
        </Field>
        {kind === 'expense' && pools.length > 0 && (
          <Field label="Take from (where does the money come from?)"
            hint="Pick a savings pool to spend it out of — that pool goes down and your total savings on the Dashboard drops by this amount.">
            <select className="input w-full" value={takeFrom} onChange={(e) => setTakeFrom(e.target.value)}>
              <option value="left">Left-to-decide money (normal income)</option>
              {pools.map((p) => <option key={p.id} value={p.id}>“{p.name}” savings pool</option>)}
            </select>
          </Field>
        )}
        <div className="grid grid-cols-2 gap-3">
          <Field label={`Amount (${getCurrencySymbol()})`}>
            <input type="number" min="0.01" step="any" autoFocus className="input w-full num" placeholder="49.99" value={amount} onChange={(e) => setAmount(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && submit()} />
          </Field>
          <Field label="Details (optional)">
            <input className="input w-full" placeholder="e.g. Supermarket run" value={note} onChange={(e) => setNote(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && submit()} />
          </Field>
        </div>
        {kind !== 'income' && goals.length > 0 && (
          <Field label={kind === 'savings' ? 'Saving toward goal (optional)' : 'Funded from goal (spends money out of that pool)'}
            hint={kind === 'savings'
              ? 'Raises this goal’s progress and your savings pool on the Dashboard.'
              : 'e.g. bought a GPU from the PC pool — reduces your savings pool (money left your bank), the goal’s progress stays.'}>
            <select className="input w-full" value={goalId} onChange={(e) => setGoalId(e.target.value)}>
              <option value="">— no goal (general {kind}) —</option>
              {goals.map((g) => (
                <option key={g.id} value={g.id}>{g.name} ({Math.round(((g.saved || 0) / g.target_amount) * 100)}%)</option>
              ))}
            </select>
          </Field>
        )}
        <div className="flex justify-end gap-2 pt-1">
          <BtnGhost onClick={onClose}>Cancel</BtnGhost>
          <BtnPrimary onClick={submit} disabled={busy}>{busy ? 'Saving…' : initial ? 'Save changes' : 'Add transaction'}</BtnPrimary>
        </div>
      </div>
    </Modal>
  );
}
