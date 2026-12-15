import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Plus, Pencil, Trash2, FolderTree, Coins, PiggyBank, AlertTriangle, Download, Upload } from 'lucide-react';
import { Modal, Field, BtnPrimary, BtnGhost, EmptyState } from '../components/ui';
import {
  listCategories, createCategory, updateCategory, deleteCategory, type Category,
} from '../lib/data';

/** DELETE a category; if the server says it has related data, surface the counts for the keep/delete choice. */
async function tryDelete(id: string): Promise<{ ok: true } | { needChoice: number } | { budgetsOnly: number }> {
  try {
    await deleteCategory(id);
    return { ok: true };
  } catch (e: any) {
    const txN = Number(e?.body?.transactions ?? 0);
    if (txN > 0) return { needChoice: txN };
    return { budgetsOnly: Number(e?.body?.budgets ?? 1) };
  }
}

const PALETTE = ['#34d399', '#2dd4bf', '#a3e635', '#facc15', '#fb923c', '#fb7185', '#f472b6', '#c084fc', '#818cf8', '#60a5fa', '#38bdf8', '#94a3b8'];

const GROUPS: Array<{ key: Category['type']; label: string; icon: typeof Coins }> = [
  { key: 'income', label: 'Income', icon: Coins },
  { key: 'expense', label: 'Expenses', icon: FolderTree },
  { key: 'savings', label: 'Savings', icon: PiggyBank },
];

export default function CategoriesPage() {
  const [cats, setCats] = useState<Category[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [editing, setEditing] = useState<Category | null>(null);
  const [creating, setCreating] = useState<false | 'income' | 'expense' | 'savings' | { type: Category['type']; parent: string }>(false);
  const [deleting, setDeleting] = useState<Category | null>(null);
  const [delChoice, setDelChoice] = useState<number | null>(null); // number of related transactions needing a keep/delete choice
  const [busyDel, setBusyDel] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const notify = (m: string) => { setToast(m); window.setTimeout(() => setToast(null), 4000); };

  const load = () =>
    listCategories()
      .then((c) => {
        setCats(c);
        setLoaded(true);
      })
      .catch((e) => setError(e instanceof Error ? e.message : String(e)));

  useEffect(() => { load(); }, []);

  const byGroup = useMemo(() => {
    const g: Record<string, Category[]> = { income: [], expense: [], savings: [] };
    for (const c of cats) (g[c.type] ||= []).push(c);
    for (const k of Object.keys(g)) g[k].sort((a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name));
    return g;
  }, [cats]);

  const parentsOf = (type: Category['type']) => byGroup[type].filter((c) => !c.parent_id);

  const refreshAfter = (fn: () => Promise<unknown>) =>
    fn().then(() => {
      setError(null);
      return load();
    }).catch((e) => {
      setError(e instanceof Error ? e.message : String(e));
    });

  if (!loaded) return <div className="mt-20 text-center text-sm text-mut">Loading categories…</div>;

  return (
    <motion.section
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -10 }}
      transition={{ type: 'spring', stiffness: 220, damping: 26 }}
      className="mx-auto max-w-4xl"
    >
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-[15px] font-semibold">Categories</h2>
          <p className="text-[12.5px] text-mut">Define the income, expense & savings categories that match your life. To split one into detail (e.g. rent → water, electricity), press the <b className="text-ink">＋</b> next to it, or use “Sub-category of” when adding a new one.</p>
        </div>
        {/* Export / Import — FULL data backup (every table) */}
        <div className="flex items-center gap-2">
          <input ref={fileRef} type="file" accept=".json,application/json" className="hidden"
            onChange={async (e) => {
              const f = e.target.files?.[0];
              if (!f) return;
              try {
                setError(null);
                const text = await f.text();
                const r = await fetch('/api/import', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: text });
                const j = await r.json();
                if (!r.ok) throw new Error(j.error || 'Import failed');
                await load();
                notify(`Imported: ${j.categories_created} new + ${j.budgets_restored} plan cells + ${j.debts_restored} debts + ${j.goals_restored} goals + ${j.investments_restored} investments + ${j.transactions_restored} transactions`);
              } catch (err) { setError((err as Error).message); }
              e.target.value = '';
            }} />
          <BtnGhost onClick={() => window.location.href = '/api/export'}>
            <span className="inline-flex items-center gap-1.5"><Download size={13} /> Export all</span>
          </BtnGhost>
          <BtnGhost onClick={() => fileRef.current?.click()}>
            <span className="inline-flex items-center gap-1.5"><Upload size={13} /> Import file</span>
          </BtnGhost>
        </div>
      </div>

      {toast && (
        <div className="mb-4 rounded-xl border border-em/40 bg-em/10 px-4 py-3 text-[12.5px] font-medium" style={{ color: 'var(--c-em)' }}>{toast}</div>
      )}

      <p className="mb-4 -mt-1 text-[11.5px] text-mut/80">
        <b className="text-mut">Export all</b> = one JSON file with EVERYTHING (categories, budget plan, all transactions, goals, accounts, investments, debts) — save it before wiping, then <b className="text-mut">Import file</b> to get every bit back.
      </p>

      {error && (
        <div className="mb-4 flex items-center gap-2 rounded-xl border border-ro/40 bg-ro/10 px-4 py-3 text-[13px] text-ro">
          <AlertTriangle size={15} /> {error}
        </div>
      )}

      {cats.length === 0 && (
        <div className="card">
          <EmptyState
            icon={<FolderTree size={22} />}
            title="No categories yet"
            sub="Start with your income sources — everything else hangs off them."
            action={
              <BtnPrimary onClick={() => setCreating('income')}>
                <span className="inline-flex items-center gap-1.5"><Plus size={14} /> Add first income category</span>
              </BtnPrimary>
            }
          />
        </div>
      )}

      {GROUPS.map(({ key, label, icon: Icon }) => (
        <div key={key} className="card mb-4 overflow-hidden">
          <div className="flex items-center justify-between border-b border-line px-5 py-3.5">
            <div className="flex items-center gap-2.5">
              <span className="grid h-7 w-7 place-items-center rounded-lg" style={{ background: 'color-mix(in srgb, var(--c-em) 12%, transparent)', color: 'var(--c-em)' }}>
                <Icon size={14} />
              </span>
              <h3 className="text-[13.5px] font-semibold">{label}</h3>
              <span className="rounded-full bg-raise px-2 py-0.5 text-[10.5px] font-semibold text-mut">
                {byGroup[key].filter((c) => !c.parent_id).length} main · {byGroup[key].filter((c) => c.parent_id).length} sub
              </span>
            </div>
            <BtnGhost onClick={() => setCreating(key)}>
              <span className="inline-flex items-center gap-1.5"><Plus size={13} /> Add</span>
            </BtnGhost>
          </div>

          <ul>
            <AnimatePresence initial={false}>
              {byGroup[key].filter((c) => !c.parent_id).map((c) => (
                <motion.li
                  key={c.id}
                  layout
                  initial={{ opacity: 0, y: -6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, x: 24 }}
                  transition={{ type: 'spring', stiffness: 320, damping: 30 }}
                  className="border-b border-line/50 last:border-0"
                >
                  <div className="group flex items-center gap-3 px-5 py-3">
                    <span className="h-3 w-3 shrink-0 rounded-full ring-2 ring-black/10" style={{ background: c.color || 'var(--c-mut)' }} />
                    <span className="flex-1 truncate text-[13.5px] font-medium">{c.name}</span>
                    {byGroup[key].some((s) => s.parent_id === c.id) && (
                      <span className="text-[10.5px] font-medium uppercase tracking-wider text-mut/70">has sub-categories</span>
                    )}
                    <div className="flex gap-1">
                      <button onClick={() => setCreating({ type: key, parent: c.id })} title="Add sub-category under this"
                        className="flex h-7 items-center gap-1 rounded-lg border border-line px-2 text-[11px] font-medium text-mut transition-colors hover:border-em/50 hover:text-em">
                        <Plus size={12} /> sub
                      </button>
                      <button onClick={() => setEditing(c)} title="Edit" className="grid h-7 w-7 place-items-center rounded-lg text-mut hover:bg-raise hover:text-ink">
                        <Pencil size={13} />
                      </button>
                      <button onClick={() => setDeleting(c)} title="Delete" className="grid h-7 w-7 place-items-center rounded-lg text-mut hover:bg-ro/10 hover:text-ro">
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </div>
                  {/* Sub-categories */}
                  {byGroup[key].filter((s) => s.parent_id === c.id).map((s) => (
                    <div key={s.id} className="flex items-center gap-3 border-t border-line/40 py-2.5 pl-[52px] pr-5">
                      <span className="h-2 w-2 rounded-full" style={{ background: s.color || 'var(--c-mut)', opacity: 0.7 }} />
                      <span className="flex-1 truncate text-[12.5px] text-mut">{s.name}</span>
                      <div className="flex gap-1">
                        <button onClick={() => setEditing(s)} className="grid h-6 w-6 place-items-center rounded-md text-mut hover:bg-raise hover:text-ink"><Pencil size={12} /></button>
                        <button onClick={() => setDeleting(s)} className="grid h-6 w-6 place-items-center rounded-md text-mut hover:bg-ro/10 hover:text-ro"><Trash2 size={12} /></button>
                      </div>
                    </div>
                  ))}
                </motion.li>
              ))}
            </AnimatePresence>
          </ul>
        </div>
      ))}

      {/* Create / Edit modal */}
      <CategoryModal
        key={editing?.id || (typeof creating === 'object' ? `sub-${creating.parent}` : String(creating)) || 'none'}
        open={!!editing || !!creating}
        initial={editing ?? undefined}
        defaults={
          typeof creating === 'string' ? { type: creating } :
          typeof creating === 'object' ? { type: creating.type, parent_id: creating.parent } :
          undefined
        }
        parents={parentsOf(editing?.type || (typeof creating === 'string' ? creating : creating !== false && creating?.type) || 'income')}
        onClose={() => { setEditing(null); setCreating(false); }}
        onSave={(b) =>
          editing
            ? refreshAfter(() => updateCategory(editing.id, b))
            : refreshAfter(() => createCategory(b as Parameters<typeof createCategory>[0]))
        }
        onDone={() => { setEditing(null); setCreating(false); }}
      />

      {/* Step 1 — are you sure? */}
      <Modal open={!!deleting && delChoice === null} onClose={() => { setDeleting(null); setDelChoice(null); }} title="Delete category?">
        <p className="text-[13px] leading-relaxed text-mut">
          <b className="text-ink">{deleting?.name}</b> will be removed from Categories, Budget Planning and all dashboards
          {cats.some((c) => c.parent_id === deleting?.id) && ' along with its sub-categories'}. This cannot be undone.
        </p>
        <div className="mt-5 flex justify-end gap-2">
          <BtnGhost onClick={() => { setDeleting(null); setDelChoice(null); }}>Cancel</BtnGhost>
          <button
            onClick={async () => {
              if (!deleting) return;
              const id = deleting.id;
              setBusyDel(true);
              const r = await tryDelete(id);
              setBusyDel(false);
              if ('ok' in r) { setDeleting(null); setDelChoice(null); load(); }
              else if ('needChoice' in r) { setDelChoice(r.needChoice); }
              else {
                // only budget cells — no transactions, safe to force through
                const n = r.budgetsOnly ?? 0;
                const name = deleting.name;
                try { await deleteCategory(id, { force: true }); }
                catch (e) { setError(e instanceof Error ? e.message : String(e)); setBusyDel(false); return; }
                setDeleting(null); setDelChoice(null);
                setError(`Removed “${name}” and ${n} planned budget cell(s) with it.`);
                load();
              }
            }}
            className="rounded-xl bg-ro px-4 py-2.5 text-[13px] font-semibold text-white transition-all hover:brightness-110 active:scale-[0.97] disabled:opacity-50"
            disabled={busyDel}
          >
            {busyDel ? 'Checking…' : 'Delete'}
          </button>
        </div>
      </Modal>

      {/* Step 2 — related transactions found: keep or delete them? */}
      <Modal open={delChoice !== null} onClose={() => setDelChoice(null)} title={`“${deleting?.name ?? ''}” has ${delChoice} transaction(s)`}>
        <p className="text-[13px] leading-relaxed text-mut">
          {delChoice} recorded transaction(s) use this category. What should happen to them?
        </p>
        <div className="mt-4 grid gap-2.5">
          <button
            onClick={async () => {
              if (!deleting) return;
              const id = deleting.id; setBusyDel(true);
              try { await deleteCategory(id, { force: true, deleteTx: false }); }
              catch (e) { setError(e instanceof Error ? e.message : String(e)); setBusyDel(false); return; }
              setBusyDel(false); setDeleting(null); setDelChoice(null);
              setError(`“${deleting.name}” deleted — its ${delChoice} transaction(s) are kept and now show as “(category deleted)” in Budget Tracking.`);
              load();
            }}
            className="rounded-xl border border-em/40 bg-em/[0.07] px-4 py-3 text-left transition-all hover:bg-em/[0.12] disabled:opacity-50"
          >
            <p className="text-[13px] font-semibold" style={{ color: 'var(--c-em)' }}>Keep the transactions</p>
            <p className="mt-0.5 text-[12px] text-mut">They stay in Budget Tracking, marked “(category deleted)” — your money history is safe.</p>
          </button>
          <button
            onClick={async () => {
              if (!deleting) return;
              const id = deleting.id; setBusyDel(true);
              try { await deleteCategory(id, { force: true, deleteTx: true }); }
              catch (e) { setError(e instanceof Error ? e.message : String(e)); setBusyDel(false); return; }
              setBusyDel(false); setDeleting(null); setDelChoice(null);
              setError(`“${deleting.name}” deleted — including its ${delChoice} transaction(s). This cannot be undone.`);
              load();
            }}
            className="rounded-xl border border-ro/40 bg-ro/[0.06] px-4 py-3 text-left transition-all hover:bg-ro/[0.12] disabled:opacity-50"
          >
            <p className="text-[13px] font-semibold" style={{ color: 'var(--c-ro)' }}>Delete the transactions too</p>
            <p className="mt-0.5 text-[12px] text-mut">Removes the category AND its {delChoice} transaction(s) from history. Permanent.</p>
          </button>
        </div>
        <div className="mt-4 flex justify-end">
          <BtnGhost onClick={() => setDelChoice(null)}>Cancel</BtnGhost>
        </div>
      </Modal>
    </motion.section>
  );
}

function CategoryModal({ open, onClose, onSave, onDone, initial, defaults, parents }: {
  open: boolean;
  onClose: () => void;
  onSave: (b: any) => Promise<void>;
  onDone: () => void;
  initial?: Category;
  defaults?: { type?: Category['type']; parent_id?: string };
  parents: Category[];
}) {
  const [name, setName] = useState(initial?.name || '');
  const [type, setType] = useState<Category['type']>(initial?.type || defaults?.type || 'income');
  const [parent_id, setParentId] = useState<string | ''>(initial?.parent_id || defaults?.parent_id || '');
  const [color, setColor] = useState(initial?.color || PALETTE[Math.floor(Math.random() * PALETTE.length)]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (open) {
      setName(initial?.name || '');
      setType(initial?.type || defaults?.type || 'income');
      setParentId(initial?.parent_id || defaults?.parent_id || '');
      setColor(initial?.color || PALETTE[Math.floor(Math.random() * PALETTE.length)]);
    }
  }, [open, initial, defaults]);

  const submit = async () => {
    if (!name.trim()) return;
    setBusy(true);
    try {
      await onSave({
        name: name.trim(),
        type,
        parent_id: parent_id || null,
        color,
      });
      onDone();
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open={open} onClose={onClose} title={initial ? 'Edit category' : `New ${type} category`}>
      <div className="space-y-4">
        <Field label="Name">
          <input autoFocus className="input w-full" placeholder="e.g. Salary (Net)" value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && submit()} />
        </Field>
        {!initial && (
          <Field label="Type">
            <div className="flex gap-2">
              {(['income', 'expense', 'savings'] as const).map((t) => (
                <button key={t} onClick={() => { setType(t); setParentId(''); }}
                  className={`flex-1 rounded-xl border px-3 py-2 text-[12.5px] font-medium capitalize transition-all ${type === t ? 'border-em/60 bg-em/10 text-em' : 'border-line text-mut hover:text-ink'}`}>
                  {t}
                </button>
              ))}
            </div>
          </Field>
        )}
        <Field label="Sub-category of (optional)" hint={parents.length === 0 ? 'No parent categories exist yet — add one first, or leave blank.' : undefined}>
          <select className="input w-full" value={parent_id} onChange={(e) => setParentId(e.target.value)}>
            <option value="">— None (main category) —</option>
            {parents.filter((p) => p.id !== initial?.id).map((p) => (
              <option key={p.id} value={p.id}>{p.name}</option>
            ))}
          </select>
        </Field>
        <Field label="Color">
          <div className="flex flex-wrap gap-2">
            {PALETTE.map((c) => (
              <button key={c} onClick={() => setColor(c)} aria-label={c}
                className={`h-7 w-7 rounded-full transition-transform ${color === c ? 'scale-110 ring-2 ring-white/70 ring-offset-2 ring-offset-surface' : 'hover:scale-105'}`}
                style={{ background: c }} />
            ))}
          </div>
        </Field>
        <div className="flex justify-end gap-2 pt-1">
          <BtnGhost onClick={onClose}>Cancel</BtnGhost>
          <BtnPrimary onClick={submit} disabled={busy || !name.trim()}>
            {busy ? 'Saving…' : initial ? 'Save changes' : 'Add category'}
          </BtnPrimary>
        </div>
      </div>
    </Modal>
  );
}
