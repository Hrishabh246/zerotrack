import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Plus, Trash2, Pencil, BadgeDollarSign, HandCoins, AlertTriangle, CheckCircle2, CalendarClock } from 'lucide-react';

import { Modal, Field, BtnPrimary, BtnGhost, EmptyState, DateInput } from '../components/ui';
import { listDebts, createDebt, updateDebt, deleteDebt, addPayment, type Debt } from '../lib/data';
import { money } from '../lib/format';
import { projectDebt } from '../lib/project';

const STATUS: Record<Debt['status'], { label: string; color: string }> = {
  active: { label: 'Active', color: 'var(--c-em)' },
  paused: { label: 'Paused', color: 'var(--c-gold)' },
  paid_off: { label: 'Paid off', color: 'var(--c-mut)' },
};

export default function DebtsPage() {
  const [debts, setDebts] = useState<Debt[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<Debt | null>(null);
  const [paying, setPaying] = useState<Debt | null>(null);
  const [deleting, setDeleting] = useState<Debt | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = () =>
    listDebts().then((d) => { setDebts(d); setLoaded(true); })
      .catch((e) => setError(e instanceof Error ? e.message : String(e)));

  useEffect(() => { load(); }, []);

  const refreshAfter = (fn: () => Promise<unknown>) =>
    fn().then(() => { setError(null); return load(); })
      .catch((e) => setError(e instanceof Error ? e.message : String(e)));

  if (!loaded) return <div className="mt-20 text-center text-sm text-mut">Loading debts…</div>;

  const totalOwed = debts.reduce((s, d) => s + (d.status === 'paid_off' ? 0 : d.balance), 0);
  const totalMonthly = debts.reduce((s, d) => s + (d.status === 'active' ? d.monthly_payment : 0), 0);

  return (
    <motion.section
      initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -10 }}
      transition={{ type: 'spring', stiffness: 220, damping: 26 }}
      className="mx-auto max-w-3xl"
    >
      <div className="mb-5 flex items-center justify-between">
        <div>
          <h2 className="text-[15px] font-semibold">Debt Manager</h2>
          <p className="text-[12.5px] text-mut">Debts are an allocation type — every payment you record brings the balance down.</p>
        </div>
        <div className="flex items-center gap-4">
          {debts.length > 0 && (
            <>
              <div className="text-right">
                <p className="text-[10.5px] font-semibold uppercase tracking-wider text-mut">Total owed</p>
                <p className="num text-[16px] font-semibold" style={{ color: 'var(--c-ro)' }}>{money(totalOwed)}</p>
              </div>
              <div className="text-right">
                <p className="text-[10.5px] font-semibold uppercase tracking-wider text-mut">Monthly paydown</p>
                <p className="num text-[16px] font-semibold" style={{ color: 'var(--c-sav)' }}>{money(totalMonthly)}</p>
              </div>
            </>
          )}
          {/* ALWAYS available — even when debts already exist (this was the "can't add a 2nd debt" bug) */}
          <BtnPrimary onClick={() => setCreating(true)}>
            <span className="inline-flex items-center gap-1.5"><Plus size={14} /> Add debt</span>
          </BtnPrimary>
        </div>
      </div>

      {error && (
        <div className="mb-4 flex items-center gap-2 rounded-xl border border-ro/40 bg-ro/10 px-4 py-3 text-[13px] text-ro">
          <AlertTriangle size={15} /> {error}
        </div>
      )}

      {debts.length === 0 ? (
        <div className="card">
          <EmptyState icon={<BadgeDollarSign size={22} />} title="No debts yet"
            sub="Add a credit card, auto loan or any debt you're paying down — then track progress visually."
            action={<BtnPrimary onClick={() => setCreating(true)}><span className="inline-flex items-center gap-1.5"><Plus size={14} /> Add debt</span></BtnPrimary>} />
        </div>
      ) : (
        <>
          {/* CURRENT debts only — paid-off ones collapse below */}
          <div className="space-y-3">
            {debts.filter((d) => d.status !== 'paid_off').map((d) => (
              <DebtCard key={d.id} debt={d} onPay={() => setPaying(d)} onEdit={() => setEditing(d)} onDelete={() => setDeleting(d)} onChanged={() => load()} />
            ))}
          </div>

          {debts.some((d) => d.status === 'paid_off') && (
            <details className="mt-4 rounded-xl border border-line/70 bg-surface/60">
              <summary className="cursor-pointer select-none px-4 py-3 text-[12.5px] font-semibold text-mut hover:text-ink">
                {debts.filter((d) => d.status === 'paid_off').length} paid off — show
              </summary>
              <div className="space-y-2 border-t border-line/70 p-3">
                {debts.filter((d) => d.status === 'paid_off').map((d) => (
                  <div key={d.id} className="flex items-center justify-between rounded-lg bg-raise/50 px-3 py-2">
                    <span className="text-[13px] font-medium">{d.name}
                      {d.paid_off_at && <span className="ml-2 text-[11px] text-mut/70">paid off {d.paid_off_at}</span>}
                    </span>
                    <span className="flex items-center gap-1">
                      <span className="num text-[13px] font-semibold" style={{ color: 'var(--c-em)' }}>{money(d.total_initial)}</span>
                      <button onClick={() => setEditing(d)} aria-label={`Edit ${d.name}`} className="grid h-7 w-7 place-items-center rounded-md text-mut/60 hover:bg-raise hover:text-ink"><Pencil size={12} /></button>
                      <button onClick={() => setDeleting(d)} aria-label={`Delete ${d.name}`} className="grid h-7 w-7 place-items-center rounded-md text-mut/60 hover:bg-ro/10 hover:text-ro"><Trash2 size={12} /></button>
                    </span>
                  </div>
                ))}
              </div>
            </details>
          )}
        </>
      )}

      <DebtModal key="create" open={creating} onClose={() => setCreating(false)}
        onSave={(b) => refreshAfter(() => createDebt(b))} onDone={() => setCreating(false)} />

      <DebtModal key="edit" open={!!editing} initial={editing ?? undefined}
        onClose={() => setEditing(null)}
        onSave={(b) => (editing ? refreshAfter(() => updateDebt(editing.id, b)) : Promise.resolve())}
        onDone={() => setEditing(null)} />

      <PayModal debt={paying} onClose={() => setPaying(null)} onPaid={(debt) => { setPaying(null); setDebts((cur) => cur.map((x) => x.id === debt.id ? debt : x)); }} />

      <Modal open={!!deleting} onClose={() => setDeleting(null)} title="Delete debt?">
        <p className="text-[13px] leading-relaxed text-mut"><b className="text-ink">{deleting?.name}</b> and its payment history will be permanently removed.</p>
        <div className="mt-5 flex justify-end gap-2">
          <BtnGhost onClick={() => setDeleting(null)}>Cancel</BtnGhost>
          <button onClick={() => { const id = deleting?.id; setDeleting(null); if (id) refreshAfter(() => deleteDebt(id)); }}
            className="rounded-xl bg-ro px-4 py-2.5 text-[13px] font-semibold text-white transition-all hover:brightness-110 active:scale-[0.97]">Delete</button>
        </div>
      </Modal>
    </motion.section>
  );
}

function DebtCard({ debt, onPay, onEdit, onDelete, onChanged }: { debt: Debt; onPay: () => void; onEdit: () => void; onDelete: () => void; onChanged: () => void }) {
  const paidPct = debt.total_initial > 0 ? Math.min(100, Math.round(((debt.total_initial - debt.balance) / debt.total_initial) * 100)) : 0;
  const [justPaid, setJustPaid] = useState(false);

  useEffect(() => {
    if (paidPct === 100 && debt.status !== 'paid_off') {
      updateDebt(debt.id, { status: 'paid_off' }).then(() => { setJustPaid(true); onChanged(); });
    }
  }, [paidPct]);

  return (
    <motion.div layout initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, scale: 0.97 }}
      transition={{ type: 'spring', stiffness: 260, damping: 26 }} className="card p-5">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2.5">
            <h3 className="truncate text-[14px] font-semibold">{debt.name}</h3>
            <span className="rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider"
              style={{ color: STATUS[debt.status].color, background: `color-mix(in srgb, ${STATUS[debt.status].color} 13%, transparent)` }}>
              {justPaid && <CheckCircle2 size={10} className="mr-0.5 inline" />}{STATUS[debt.status].label}
            </span>
          </div>
          <p className="mt-1 text-[12px] text-mut">
            {money(debt.monthly_payment)}/month · due on day {debt.due_day || '—'} · started at {money(debt.total_initial)}
          </p>
        </div>
        <div className="text-right">
          <p className="text-[10.5px] font-semibold uppercase tracking-wider text-mut">Remaining</p>
          <p className="num text-[19px] font-semibold" style={{ color: debt.status === 'paid_off' ? 'var(--c-mut)' : 'var(--c-ro)' }}>{money(debt.balance)}</p>
        </div>
      </div>

      {/* Progress */}
      <div className="mt-4">
        <div className="relative h-2.5 overflow-hidden rounded-full bg-raise">
          <motion.div
            className="absolute inset-y-0 left-0 rounded-full"
            style={{ background: 'linear-gradient(90deg, var(--c-em), #a3e635)' }}
            initial={false}
            animate={{ width: `${paidPct}%` }}
            transition={{ type: 'spring', stiffness: 90, damping: 20 }}
          />
        </div>
        <div className="mt-1.5 flex justify-between text-[11px] font-medium text-mut">
          <span>{paidPct}% paid off</span>
          <span className="num">{money(debt.total_initial - debt.balance)} of {money(debt.total_initial)}</span>
        </div>
      </div>

      <div className="mt-4 flex items-center justify-between gap-3">
        {debt.status !== 'paid_off' && debt.balance > 0 ? (() => {
          const pr = projectDebt(debt.balance, debt.monthly_payment, debt.interest_rate || 0);
          if (!pr.ok) return <span className="text-[12px] text-mut">Set a monthly payment to see the payoff date.</span>;
          if (pr.never) return <span className="text-[12px] font-medium" style={{ color: 'var(--c-ro)' }}>Payment too small — even after interest the balance never falls. Increase it.</span>;
          const [y, mo] = (pr.payoff_date || '').split('-').map(Number);
          const whenStr = new Date(y, (mo || 1) - 1, 1).toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
          return (
            <span className="flex items-center gap-2 text-[12px] font-medium" style={{ color: 'var(--c-em)' }}>
              <CalendarClock size={14} />
              Paid off by {whenStr} · ~{pr.months} payments · interest {money(pr.total_interest)}
            </span>
          );
        })() : (
          <span className="flex items-center gap-2 text-[12px] font-medium" style={{ color: 'var(--c-em)' }}>
            <CheckCircle2 size={14} /> Fully paid off — nothing left
          </span>
        )}
        <div className="flex gap-2">
          {debt.status !== 'paid_off' && (
            <BtnPrimary onClick={onPay}><span className="inline-flex items-center gap-1.5"><HandCoins size={14} /> Record payment</span></BtnPrimary>
          )}
          <BtnGhost onClick={() => onEdit()}><Pencil size={13} /></BtnGhost>
          <BtnGhost danger onClick={onDelete}><Trash2 size={13} /></BtnGhost>
        </div>
      </div>
    </motion.div>
  );
}

function DebtModal({ open, onClose, onSave, onDone, initial }: { open: boolean; onClose: () => void; onSave: (b: any) => Promise<void>; onDone: () => void; initial?: Debt }) {
  const [name, setName] = useState('');
  const [total, setTotal] = useState('');
  const [balance, setBalance] = useState('');
  const [monthly, setMonthly] = useState('');
  const [rate, setRate] = useState('');
  const [dueDay, setDueDay] = useState('');
  const [planStart, setPlanStart] = useState(() => new Date().toISOString().slice(0, 7)); // default: this month
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    if (initial) {
      setName(initial.name);
      setTotal(String(initial.total_initial));
      setBalance(String(initial.balance));
      setMonthly(String(initial.monthly_payment || ''));
      setRate(String(initial.interest_rate || ''));
      setDueDay(initial.due_day ? String(initial.due_day) : '');
      setPlanStart(initial.start_month || new Date().toISOString().slice(0, 7));
    } else {
      setName(''); setTotal(''); setBalance(''); setMonthly(''); setRate(''); setDueDay('');
      setPlanStart(new Date().toISOString().slice(0, 7));
    }
  }, [open, initial]);

  const submit = async () => {
    if (!name.trim() || !Number(total)) return;
    setBusy(true);
    try {
      await onSave({
        name: name.trim(),
        total_initial: Number(total),
        balance: balance !== '' ? Number(balance) : Number(total),
        monthly_payment: Number(monthly) || 0,
        interest_rate: Number(rate) || 0,
        due_day: dueDay ? Number(dueDay) : null,
        plan_start: planStart || undefined,
      });
      onDone();
    } finally { setBusy(false); }
  };

  return (
    <Modal open={open} onClose={onClose} title={initial ? 'Edit debt' : 'New debt'}>
      <div className="space-y-4">
        <Field label="Name"><input autoFocus className="input w-full" placeholder="e.g. Credit Card" value={name} onChange={(e) => setName(e.target.value)} /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Total debt (at start)"><input type="number" min="0" step="any" className="input w-full num" placeholder="5000" value={total} onChange={(e) => setTotal(e.target.value)} /></Field>
          <Field label="Current balance" hint={initial ? undefined : 'Leave blank if unchanged'}><input type="number" min="0" step="any" className="input w-full num" placeholder="3200" value={balance} onChange={(e) => setBalance(e.target.value)} /></Field>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Planned monthly payment"><input type="number" min="0" step="any" className="input w-full num" placeholder="250" value={monthly} onChange={(e) => setMonthly(e.target.value)} /></Field>
          <Field label="Interest rate % / year (optional)" hint="Used to project when the debt is paid off"><input type="number" min="0" step="any" className="input w-full num" placeholder="12.5" value={rate} onChange={(e) => setRate(e.target.value)} /></Field>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Due day of month (optional)"><input type="number" min="1" max="31" className="input w-full num" placeholder="15" value={dueDay} onChange={(e) => setDueDay(e.target.value)} /></Field>
          <Field label="Payments start (month)" hint="Plan fills from this month — only as many months as payments remain, even into next years">
            <input type="month" className="input w-full" value={planStart} onChange={(e) => setPlanStart(e.target.value)} />
          </Field>
        </div>
        <div className="flex justify-end gap-2 pt-1">
          <BtnGhost onClick={onClose}>Cancel</BtnGhost>
          <BtnPrimary onClick={submit} disabled={busy || !name.trim() || !Number(total)}>{busy ? 'Saving…' : initial ? 'Save changes' : 'Add debt'}</BtnPrimary>
        </div>
      </div>
    </Modal>
  );
}

function PayModal({ debt, onClose, onPaid }: { debt: Debt | null; onClose: () => void; onPaid: (d: Debt) => void }) {
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [busy, setBusy] = useState(false);

  useEffect(() => { if (debt) setAmount(debt.monthly_payment ? String(debt.monthly_payment) : ''); }, [debt]);

  if (!debt) return null;
  const after = Math.max(0, debt.balance - (Number(amount) || 0));

  const submit = async () => {
    if (!Number(amount)) return;
    setBusy(true);
    try {
      const { debt: updated } = await addPayment(debt.id, { amount: Number(amount), date });
      onPaid(updated);
    } finally { setBusy(false); }
  };

  return (
    <Modal open={!!debt} onClose={onClose} title={`Record payment — ${debt.name}`}>
      <div className="space-y-4">
        <div className="rounded-xl border border-line bg-raise/60 px-4 py-3 text-[12.5px]">
          Current balance: <b className="num">{money(debt.balance)}</b> → after this payment: <b className="num" style={{ color: 'var(--c-em)' }}>{money(after)}</b>
        </div>
        <p className="text-[12px] text-mut">
          Paid from <b className="text-ink">Left-to-decide</b> — it will be recorded as an expense in “Debt: {debt.name}” and shown in Budget Tracking.
        </p>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Amount paid"><input autoFocus type="number" min="0.01" step="any" className="input w-full num" value={amount} onChange={(e) => setAmount(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && submit()} /></Field>
          <Field label="Date"><DateInput className="input w-full" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
        </div>
        {Number(amount) >= debt.balance && (
          <motion.p initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="flex items-center gap-2 text-[12.5px] font-medium" style={{ color: 'var(--c-em)' }}>
            <CheckCircle2 size={14} /> This pays the debt off completely 🎉
          </motion.p>
        )}
        <div className="flex justify-end gap-2 pt-1">
          <BtnGhost onClick={onClose}>Cancel</BtnGhost>
          <BtnPrimary onClick={submit} disabled={busy || !Number(amount)}>{busy ? 'Recording…' : 'Save payment'}</BtnPrimary>
        </div>
      </div>
    </Modal>
  );
}
