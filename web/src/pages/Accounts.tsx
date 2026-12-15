import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Plus, Pencil, Trash2, Landmark, Wallet, TrendingUp, CircleDashed, AlertTriangle } from 'lucide-react';
import { Modal, Field, BtnPrimary, BtnGhost, EmptyState } from '../components/ui';
import { listAccounts, createAccount, updateAccount, deleteAccount, setAccountBalance, type Account } from '../lib/data';
import { money } from '../lib/format';

const KINDS = [
  { key: 'bank', label: 'Bank', icon: Landmark },
  { key: 'cash', label: 'Cash', icon: Wallet },
  { key: 'investment', label: 'Investment', icon: TrendingUp },
  { key: 'other', label: 'Other', icon: CircleDashed },
];


export default function AccountsPage() {
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [editing, setEditing] = useState<Account | null>(null);
  const [creating, setCreating] = useState(false);
  const [deleting, setDeleting] = useState<Account | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = () =>
    listAccounts().then((a) => { setAccounts(a); setLoaded(true); })
      .catch((e) => setError(e instanceof Error ? e.message : String(e)));

  useEffect(() => { load(); }, []);

  const refreshAfter = (fn: () => Promise<unknown>) =>
    fn().then(() => { setError(null); return load(); })
      .catch((e) => setError(e instanceof Error ? e.message : String(e)));

  if (!loaded) return <div className="mt-20 text-center text-sm text-mut">Loading accounts…</div>;

  return (
    <motion.section
      initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -10 }}
      transition={{ type: 'spring', stiffness: 220, damping: 26 }}
      className="mx-auto max-w-3xl"
    >
      <div className="mb-5 flex items-center justify-between gap-4">
        <div>
          <h2 className="text-[15px] font-semibold">Accounts</h2>
          <p className="text-[12.5px] text-mut">Where the money actually sits — add as many bank / cash / investment accounts as you have.</p>
        </div>
        <BtnPrimary onClick={() => setCreating(true)}><span className="inline-flex items-center gap-1.5"><Plus size={14} /> Add account</span></BtnPrimary>
      </div>

      {error && (
        <div className="mb-4 flex items-center gap-2 rounded-xl border border-ro/40 bg-ro/10 px-4 py-3 text-[13px] text-ro">
          <AlertTriangle size={15} /> {error}
        </div>
      )}

      <div className="card overflow-hidden">
        {accounts.length === 0 ? (
          <EmptyState
            icon={<Landmark size={22} />}
            title="No accounts yet"
            sub="Add your main bank account first — categories can then be linked to it."
            action={<BtnPrimary onClick={() => setCreating(true)}><span className="inline-flex items-center gap-1.5"><Plus size={14} /> Add account</span></BtnPrimary>}
          />
        ) : (
          <ul>
            <AnimatePresence initial={false}>
              {accounts.map((a) => {
                const Icon = (KINDS.find((k) => k.key === a.kind) || KINDS[3]).icon;
                return (
                  <motion.li key={a.id} layout initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, x: 24 }}
                    transition={{ type: 'spring', stiffness: 320, damping: 30 }}
                    className="group flex items-center gap-3 border-b border-line/50 px-5 py-4 last:border-0">
                    <span className="grid h-9 w-9 place-items-center rounded-xl" style={{ background: 'color-mix(in srgb, var(--c-sav) 13%, transparent)', color: 'var(--c-sav)' }}>
                      <Icon size={16} />
                    </span>
                    <div className="flex-1">
                      <p className="text-[13.5px] font-medium">{a.name}</p>
                      <p className="text-[11.5px] capitalize text-mut">{a.kind}</p>
                    </div>
                    {a.color && <span className="h-3 w-3 rounded-full" style={{ background: a.color }} />}
                    <BalanceEditor key={a.id} account={a} onSaved={() => load()} />
                    <div className="flex gap-1 opacity-0 transition-opacity group-hover:opacity-100">
                      <button onClick={() => setEditing(a)} title="Edit" className="grid h-7 w-7 place-items-center rounded-lg text-mut hover:bg-raise hover:text-ink"><Pencil size={13} /></button>
                      <button onClick={() => setDeleting(a)} title="Delete" className="grid h-7 w-7 place-items-center rounded-lg text-mut hover:bg-ro/10 hover:text-ro"><Trash2 size={13} /></button>
                    </div>
                  </motion.li>
                );
              })}
            </AnimatePresence>
          </ul>
        )}
      </div>

      <AccountModal open={creating || !!editing} initial={editing ?? undefined} onClose={() => { setCreating(false); setEditing(null); }}
        onSave={(b) => (editing ? refreshAfter(() => updateAccount(editing.id, b)) : refreshAfter(() => createAccount(b)))}
        onDone={() => { setCreating(false); setEditing(null); }} />

      <Modal open={!!deleting} onClose={() => setDeleting(null)} title="Delete account?">
        <p className="text-[13px] leading-relaxed text-mut"><b className="text-ink">{deleting?.name}</b> will be removed. Categories linked to it simply become unlinked — no transactions are affected.</p>
        <div className="mt-5 flex justify-end gap-2">
          <BtnGhost onClick={() => setDeleting(null)}>Cancel</BtnGhost>
          <button onClick={() => { const id = deleting?.id; setDeleting(null); if (id) refreshAfter(() => deleteAccount(id)); }}
            className="rounded-xl bg-ro px-4 py-2.5 text-[13px] font-semibold text-white transition-all hover:brightness-110 active:scale-[0.97]">Delete</button>
        </div>
      </Modal>
    </motion.section>
  );
}

function BalanceEditor({ account, onSaved }: { account: Account; onSaved: () => void }) {
  const [editing, setEditing] = useState(false);
  const [val, setVal] = useState('');
  const [busy, setBusy] = useState(false);

  const save = async () => {
    const n = Number(val);
    if (!Number.isFinite(n) || n < 0) return;
    setBusy(true);
    try { await setAccountBalance(account.id, n); setEditing(false); onSaved(); } finally { setBusy(false); }
  };

  if (editing)
    return (
      <span className="flex items-center gap-1.5">
        <input autoFocus type="number" min="0" step="any" value={val} onChange={(e) => setVal(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') save(); if (e.key === 'Escape') setEditing(false); }}
          className="input w-28 num px-2.5 py-1.5 text-right text-[13px]" />
        <button onClick={save} disabled={busy} className="grid h-7 w-7 place-items-center rounded-lg bg-em/15 text-em transition-all hover:bg-em/25">✓</button>
      </span>
    );

  return (
    <button onClick={() => { setVal(String(account.balance || 0)); setEditing(true); }} title="Click to update balance"
      className="num group/bal rounded-lg px-2.5 py-1.5 text-right text-[13.5px] font-semibold transition-colors hover:bg-raise" style={{ color: 'var(--c-em)' }}>
      {money(account.balance || 0)}
      <span className="ml-1 hidden text-[10px] font-medium text-mut group-hover/bal:inline">edit</span>
    </button>
  );
}

function AccountModal({ open, onClose, onSave, onDone, initial }: {
  open: boolean; onClose: () => void; onSave: (b: any) => Promise<void>; onDone: () => void; initial?: Account;
}) {
  const [name, setName] = useState('');
  const [kind, setKind] = useState('bank');
  const [busy, setBusy] = useState(false);

  useEffect(() => { if (open) { setName(initial?.name || ''); setKind(initial?.kind || 'bank'); } }, [open, initial]);

  const submit = async () => {
    if (!name.trim()) return;
    setBusy(true);
    try { await onSave({ name: name.trim(), kind }); onDone(); } finally { setBusy(false); }
  };

  return (
    <Modal open={open} onClose={onClose} title={initial ? 'Edit account' : 'New account'}>
      <div className="space-y-4">
        <Field label="Name">
          <input autoFocus className="input w-full" placeholder="e.g. Main Bank" value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && submit()} />
        </Field>
        <Field label="Kind">
          <div className="grid grid-cols-4 gap-2">
            {KINDS.map(({ key, label, icon: Icon }) => (
              <button key={key} onClick={() => setKind(key)}
                className={`flex flex-col items-center gap-1.5 rounded-xl border px-2 py-3 text-[11.5px] font-medium transition-all ${kind === key ? 'border-em/60 bg-em/10 text-em' : 'border-line text-mut hover:text-ink'}`}>
                <Icon size={16} /> {label}
              </button>
            ))}
          </div>
        </Field>
        <div className="flex justify-end gap-2 pt-1">
          <BtnGhost onClick={onClose}>Cancel</BtnGhost>
          <BtnPrimary onClick={submit} disabled={busy || !name.trim()}>{busy ? 'Saving…' : initial ? 'Save changes' : 'Add account'}</BtnPrimary>
        </div>
      </div>
    </Modal>
  );
}
