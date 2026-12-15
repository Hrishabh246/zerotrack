import { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Plus, Pencil, Trash2, TrendingUp, ArrowDownToLine, ArrowUpFromLine, AlertTriangle, CheckCircle2, History, PieChart as PieIcon, Archive, RotateCcw } from 'lucide-react';

import { Modal, Field, BtnPrimary, BtnGhost, EmptyState, DateInput } from '../components/ui';
import { EChart } from '../components/EChart';
import { listInvestments, createInvestment, updateInvestment, deleteInvestment, addInvestmentPayment, listInvestmentPayments, type Investment, type InvestmentPayment } from '../lib/data';
import { INV_TYPES, invType } from '../lib/investmentTypes';
import { money } from '../lib/format';

// A calm, distinguishable palette for the allocation donut (resolves CSS vars at render)
function cssColor(varName: string, fallback: string): string {
  const v = getComputedStyle(document.documentElement).getPropertyValue(varName).trim();
  return v || fallback;
}
const UNITS_LABEL: Record<string, string> = { etf: 'units', stock: 'shares', crypto: 'coins', gold: 'grams' };
const unitsLabel = (key?: string) => UNITS_LABEL[key || 'etf'] || 'units';
const unitsShort = (key?: string) => UNITS_LABEL[key || 'etf']?.replace(/s$/, '') || 'unit';

const PIE_COLORS = [
  cssColor('--c-em', '#34d399'),
  cssColor('--c-sav', '#60a5fa'),
  cssColor('--c-gold', '#fbbf24'),
  '#c084fc',
  '#2dd4bf',
  '#fb7185',
];

export default function InvestmentsPage() {
  const [items, setItems] = useState<Investment[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<Investment | null>(null);
  const [deleting, setDeleting] = useState<Investment | null>(null);
  const [buying, setBuying] = useState<Investment | null>(null);
  const [selling, setSelling] = useState<Investment | null>(null);
  const [payingOut, setPayingOut] = useState<Investment | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = () =>
    listInvestments().then((d) => { setItems(d); setLoaded(true); })
      .catch((e) => setError(e instanceof Error ? e.message : String(e)));
  useEffect(() => { load(); }, []);

  const refreshAfter = (fn: () => Promise<unknown>) =>
    fn().then(() => { setError(null); return load(); })
      .catch((e) => setError(e instanceof Error ? e.message : String(e)));

  // ---- split active vs retired --------------------------------------------------
  const active = useMemo(() => items.filter((i) => !i.archived_at), [items]);
  const retired = useMemo(
    () => items.filter((i) => i.archived_at).sort((a, b) => (b.archived_at || '').localeCompare(a.archived_at || '')),
    [items],
  );

  // ---- aggregate for the header + donut (retired excluded from "sits here") ---
  const stats = useMemo(() => {
    const valueIn = active.reduce((s, i) => s + (i.value_in || 0), 0);
    const stillInvested = active.reduce((s, i) => s + Math.max(0, (i.value_in || 0) - (i.value_out || 0)), 0);
    // Realized P&L = lifetime gains/losses from sells + interest/coupons (incl. retired ones)
    const realized = items.reduce((s, i) => s + (i.realized_pnl || 0), 0);
    return { valueIn, stillInvested, realized };
  }, [active, items]);

  const pieData = useMemo(
    () => active.filter((i) => i.value_in > 0).map((i, idx) => ({
      name: i.name,
      value: Math.round(i.value_in),
      itemStyle: { color: PIE_COLORS[idx % PIE_COLORS.length] },
    })),
    [items],
  );

  if (!loaded) return <div className="mt-20 text-center text-sm text-mut">Loading investments…</div>;

  return (
    <motion.section
      initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -10 }}
      transition={{ type: 'spring', stiffness: 220, damping: 26 }}
      className="mx-auto max-w-5xl"
    >
      <div className="mb-5 flex items-center justify-between gap-4">
        <div>
          <h2 className="text-[15px] font-semibold">Investments</h2>
          <p className="text-[12.5px] text-mut">Money you've put to work. Buying takes from Left-to-decide — selling comes back as income (with gain/loss noted).</p>
        </div>
        <BtnPrimary onClick={() => setCreating(true)}>
          <span className="inline-flex items-center gap-1.5"><Plus size={14} /> Add investment</span>
        </BtnPrimary>
      </div>

      {error && (
        <div className="mb-4 flex items-center gap-2 rounded-xl border border-ro/40 bg-ro/10 px-4 py-3 text-[13px] text-ro">
          <AlertTriangle size={15} /> {error}
        </div>
      )}

      {/* KPI strip */}
      <div className="mb-5 grid grid-cols-3 gap-3">
        <Kpi label="Invested (total in)" value={stats.valueIn} color="var(--c-sav)" />
        <Kpi label="Still invested" value={stats.stillInvested} color="var(--c-em)" sub="money still sitting in these investments" />
        <Kpi label="Realized P&L" value={Math.abs(stats.realized)} color={stats.realized >= 0 ? 'var(--c-em)' : 'var(--c-ro)'}
          sub={stats.realized > 0 ? 'gain from sells + interest' : stats.realized < 0 ? 'loss from sells' : 'no sells yet'} />
      </div>

      {active.length === 0 && retired.length === 0 ? (
        <div className="card">
          <EmptyState icon={<TrendingUp size={22} />} title="No investments yet"
            sub="Add an ETF, index fund, crypto or anything you buy & sell — track your money, gains and losses in one place."
            action={<BtnPrimary onClick={() => setCreating(true)}><span className="inline-flex items-center gap-1.5"><Plus size={14} /> Add investment</span></BtnPrimary>} />
        </div>
      ) : (
        <>
        <div className="grid gap-4 lg:grid-cols-[320px_1fr]">
          {/* Allocation donut — where your money sits */}
          <div className="card p-4">
            <div className="mb-1 flex items-center gap-2 text-[11px] font-bold uppercase tracking-wider text-mut">
              <PieIcon size={13} /> Where it sits (invested)
            </div>
            {pieData.length ? (
              <>
                <EChart height={210} option={{
                  color: pieData.map((d) => d.itemStyle.color),
                  tooltip: { trigger: 'item', formatter: '{b}: {c} ({d}%)' },
                  legend: { show: false },
                  series: [{
                    type: 'pie', radius: ['58%', '80%'], center: ['50%', '48%'],
                    avoidLabelOverlap: false, label: { show: false }, labelLine: { show: false },
                    itemStyle: { borderColor: 'var(--c-surface)', borderWidth: 3 },
                    data: pieData,
                  }],
                }} />
                <div className="mt-2 space-y-1">
                  {pieData.map((d) => (
                    <div key={d.name} className="flex items-center justify-between text-[12px]">
                      <span className="flex items-center gap-2 text-mut"><i className="h-2.5 w-2.5 rounded-full" style={{ background: d.itemStyle.color }} />{d.name}</span>
                      <span className="num font-medium">{Math.round((d.value / stats.valueIn) * 100)}%</span>
                    </div>
                  ))}
                </div>
              </>
            ) : (
              <p className="py-16 text-center text-[12.5px] text-mut">Make a first buy to see your allocation here.</p>
            )}
          </div>

          {/* Per-investment cards */}
          <div className="space-y-3">
            <AnimatePresence initial={false}>
              {active.map((inv) => (
                <InvCard key={inv.id} inv={inv}
                  onBuy={() => setBuying(inv)} onSell={() => setSelling(inv)}
                  onPayout={() => setPayingOut(inv)}
                  onEdit={() => setEditing(inv)} onDelete={() => setDeleting(inv)}
                  onRetire={() => refreshAfter(() => updateInvestment(inv.id, { archived_at: new Date().toISOString() }))}
                  onChanged={load} />
              ))}
            </AnimatePresence>
          </div>
        </div>
        {active.length === 0 && (
          <div className="card px-5 py-4 text-[13px] text-mut">All your investments are retired — unretire one from the section below, or add a new one.</div>
        )}
        </>
      )}

      {/* RETIRED — hidden by default, fully intact (Unretire brings it back) */}
      {retired.length > 0 && (
        <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="mt-5">
          <details className="card px-5 py-3.5">
            <summary className="cursor-pointer select-none text-[12.5px] font-semibold text-mut transition-colors hover:text-ink">
              {retired.length} retired investment{retired.length > 1 ? 's' : ''} — click to show
            </summary>
            <div className="mt-3 space-y-3">
              {retired.map((inv) => (
                <InvCard key={inv.id} inv={inv}
                  onBuy={() => {}} onSell={() => {}} onPayout={() => {}}
                  onEdit={() => setEditing(inv)} onDelete={() => setDeleting(inv)}
                  onUnretire={() => refreshAfter(() => updateInvestment(inv.id, { archived_at: null }))}
                  onChanged={load} />
              ))}
            </div>
          </details>
        </motion.div>
      )}

      {/* ---- modals ---- */}
      <InvModal open={creating} initial={undefined} onClose={() => setCreating(false)} onDone={() => setCreating(false)}
        onSave={(b) => refreshAfter(() => createInvestment(b))} />
      <InvModal open={!!editing} initial={editing ?? undefined} onClose={() => setEditing(null)} onDone={() => setEditing(null)}
        onSave={(b) => (editing ? refreshAfter(() => updateInvestment(editing.id, b)) : Promise.resolve())} />

      <PayModal inv={buying} dir="buy" onClose={() => setBuying(null)} onDone={() => { setBuying(null); load(); }} />
      <PayModal inv={selling} dir="sell" onClose={() => setSelling(null)} onDone={() => { setSelling(null); load(); }} />
      <PayoutModal inv={payingOut} onClose={() => setPayingOut(null)} onDone={() => { setPayingOut(null); load(); }} />

      <Modal open={!!deleting} onClose={() => setDeleting(null)} title="Delete investment?">
        <p className="text-[13px] leading-relaxed text-mut"><b className="text-ink">{deleting?.name}</b> and its buy/sell history will be permanently removed.</p>
        <div className="mt-5 flex justify-end gap-2">
          <BtnGhost onClick={() => setDeleting(null)}>Cancel</BtnGhost>
          <button onClick={() => { const id = deleting?.id; setDeleting(null); if (id) refreshAfter(() => deleteInvestment(id)); }}
            className="rounded-xl bg-ro px-4 py-2.5 text-[13px] font-semibold text-white transition-all hover:brightness-110 active:scale-[0.97]">Delete</button>
        </div>
      </Modal>
    </motion.section>
  );
}

function Kpi({ label, value, color, sub }: { label: string; value: number; color?: string; sub?: string }) {
  return (
    <div className="card p-4">
      <p className="text-[10.5px] font-semibold uppercase tracking-wider text-mut">{label}</p>
      <motion.p initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="num mt-1 text-[20px] font-semibold" style={{ color: color || 'var(--c-em)' }}>
        {money(value)}
      </motion.p>
      {sub && <p className="mt-0.5 text-[11px] font-medium text-mut/80">{sub}</p>}
    </div>
  );
}

function InvCard({ inv, onBuy, onSell, onPayout, onEdit, onDelete, onRetire, onUnretire, onChanged }: {
  inv: Investment; onBuy: () => void; onSell: () => void; onPayout: () => void; onEdit: () => void; onDelete: () => void;
  onRetire?: () => void; onUnretire?: () => void; onChanged: () => void;
}) {
  const def = invType(inv.inv_type);
  const cfg: Record<string, any> = inv.config || {};
  const stats = (() => { try { return def.compute(inv, cfg); } catch { return []; } })();
  const retired = !!inv.archived_at;
  const stillInvested = Math.max(0, (inv.value_in || 0) - (inv.value_out || 0));
  const realized = inv.realized_pnl || 0;

  async function runSipNow(id: string) {
    try { await fetch(`/api/investments/${id}/sip`, { method: 'POST' }); onChanged(); }
    catch (e: any) { alert(e?.message || 'Could not run SIP now'); }
  }
  // % sold back — scale by UNITS when units are tracked (25 of 50 sold = 50%, even if the
  // sale brought back more money than invested), else fall back to the money ratio.
  const hasUnits = (inv.units_total || 0) > 0;
  const soldPct = hasUnits
    ? Math.min(100, Math.max(0, Math.round(((inv.units_sold || 0) / inv.units_total) * 100)))
    : (inv.value_in > 0 ? Math.min(100, Math.round(((inv.value_out || 0) / inv.value_in) * 100)) : 0);
  const [showHistory, setShowHistory] = useState(false);
  const [hist, setHist] = useState<InvestmentPayment[] | null>(null);

  useEffect(() => { if (showHistory && !hist) listInvestmentPayments(inv.id).then(setHist).catch(() => setHist([])); }, [showHistory, hist]);

  return (
    <motion.div layout initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, scale: 0.98 }}
      transition={{ type: 'spring', stiffness: 260, damping: 26 }} className="card p-5">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2.5">
            <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg" style={{ background: 'color-mix(in srgb, var(--c-sav) 14%, transparent)', color: 'var(--c-sav)' }}>
              <def.icon size={15} />
            </span>
            <h3 className={`truncate text-[14px] font-semibold ${retired ? 'text-mut' : ''}`}>{inv.name}</h3>
            {retired && (
              <span className="rounded-md border border-line px-1.5 py-0.5 text-[9.5px] font-bold uppercase tracking-wider text-mut">Retired</span>
            )}
          </div>
          <p className="mt-1.5 text-[12px] text-mut">
            <span className="mr-1.5 rounded-md bg-raise px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-mut">{def.label}</span>
            In {money(inv.value_in || 0)} · Out {money(inv.value_out || 0)}{inv.units_total > 0 ? ` · ${inv.units_sold}/${inv.units_total} units` : ''}
          </p>
          {stats.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {stats.map((s) => (
                <span key={s.label} className="num rounded-lg border border-line bg-raise/50 px-2 py-1 text-[11px] font-medium">
                  <span className="mr-1 text-mut">{s.label}</span>
                  <b style={{ color: s.tone === 'em' ? 'var(--c-em)' : s.tone === 'ro' ? 'var(--c-ro)' : s.tone === 'gold' ? 'var(--c-gold)' : undefined }}>{s.value}</b>
                </span>
              ))}
            </div>
          )}
        </div>
        <div className="text-right">
          <p className="text-[10.5px] font-semibold uppercase tracking-wider text-mut">Still invested</p>
          <p className="num text-[19px] font-semibold" style={{ color: 'var(--c-em)' }}>{money(stillInvested)}</p>
          <p className="mt-1.5 text-[10.5px] font-semibold uppercase tracking-wider text-mut">Realized P&L</p>
          <p className="num text-[13px] font-semibold" style={{ color: realized >= 0 ? 'var(--c-em)' : 'var(--c-ro)' }}>
            {realized >= 0 ? '+' : '−'}{money(Math.abs(realized))}
          </p>
        </div>
      </div>

      {/* sold-back progress */}
      {inv.value_in > 0 && (
        <div className="mt-3.5">
          <div className="relative h-2 overflow-hidden rounded-full bg-raise">
            <motion.div className="absolute inset-y-0 left-0 rounded-full"
              style={{ background: 'linear-gradient(90deg, var(--c-gold), var(--c-em))' }}
              initial={false} animate={{ width: `${soldPct}%` }} transition={{ type: 'spring', stiffness: 90, damping: 20 }} />
          </div>
          <div className="mt-1 flex justify-between text-[11px] font-medium text-mut">
            <span>{soldPct}% sold back</span>
            <span className="num">{hasUnits ? `${inv.units_sold || 0} of ${inv.units_total} units` : `${money(inv.value_out || 0)} of ${money(inv.value_in || 0)}`}</span>
          </div>
        </div>
      )}

      {/* P&L note */}
      {inv.pnl_note && (
        <p className="mt-3 flex items-center gap-1.5 text-[12px] font-medium" style={{ color: /gain/.test(inv.pnl_note) ? 'var(--c-em)' : /loss/.test(inv.pnl_note) ? 'var(--c-ro)' : 'var(--c-mut)' }}>
          <CheckCircle2 size={13} /> {inv.pnl_note}
        </p>
      )}

      {(cfg.sip_enabled && (Number(cfg.sip_amount) || 0) > 0) && (
        <div className="mt-2 flex items-center gap-1.5 text-[12px] font-medium" style={{ color: 'var(--c-em)' }}>
          <CheckCircle2 size={13} /> Auto-invest {money(Number(cfg.sip_amount))} every month
          <button onClick={() => runSipNow(inv.id)} className="rounded-md border border-line px-2 py-0.5 text-[11px] font-medium text-mut transition-colors hover:bg-raise hover:text-ink" title="Record this month's SIP right now">Run now</button>
        </div>
      )}

      <div className="mt-4 flex items-center justify-between gap-3">
        <button onClick={() => setShowHistory((s) => !s)} className="flex items-center gap-1.5 text-[12px] font-medium text-mut transition-colors hover:text-ink">
          <History size={13} /> {showHistory ? 'Hide' : 'History'} ({inv.payment_count || 0})
        </button>
        <div className="flex flex-wrap gap-2">
          {retired ? (
            <>
              <BtnPrimary onClick={onUnretire}><span className="inline-flex items-center gap-1.5"><RotateCcw size={13} /> Unretire</span></BtnPrimary>
              <BtnGhost danger onClick={onDelete}><Trash2 size={13} /></BtnGhost>
            </>
          ) : (
            <>
              {def.payoutLabel && (
                <BtnGhost onClick={onPayout}><span className="inline-flex items-center gap-1.5"><CheckCircle2 size={13} /> {def.payoutLabel}</span></BtnGhost>
              )}
              <BtnPrimary onClick={onBuy}><span className="inline-flex items-center gap-1.5"><ArrowDownToLine size={13} /> {def.buyLabel}</span></BtnPrimary>
              <BtnGhost onClick={onSell}><span className="inline-flex items-center gap-1.5"><ArrowUpFromLine size={13} /> {def.sellLabel}</span></BtnGhost>
              <BtnGhost onClick={onRetire} title="Move to the Retired section — nothing is deleted, Unretire brings it back">
                <span className="inline-flex items-center gap-1.5"><Archive size={13} /> Retire</span>
              </BtnGhost>
              <BtnGhost onClick={onEdit}><Pencil size={13} /></BtnGhost>
              <BtnGhost danger onClick={onDelete}><Trash2 size={13} /></BtnGhost>
            </>
          )}
        </div>
      </div>

      {showHistory && (
        <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} className="mt-3 overflow-hidden">
          <ul className="divide-y divide-line/50 rounded-xl border border-line/60 bg-raise/40">
            {(hist || []).length === 0 && <li className="px-4 py-3 text-[12.5px] text-mut">No buys or sells yet.</li>}
            {(hist || []).map((h) => (
              <li key={h.id} className="flex items-center justify-between px-4 py-2.5 text-[12.5px]">
                <span className="flex items-center gap-2">
                  {h.dir === 'buy'
                    ? <span className="rounded-md bg-sav/15 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-sav">{def.buyLabel}</span>
                    : h.dir === 'payout'
                      ? <span className="rounded-md bg-em/15 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider" style={{ color: 'var(--c-em)' }}>Interest</span>
                      : <span className="rounded-md bg-gold/20 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider" style={{ color: 'var(--c-gold)' }}>{def.sellLabel}</span>}
                  <span>{h.date}</span>
                  {h.units > 0 && <span className="text-mut">· {h.units}u</span>}
                </span>
                <span className="num flex items-center gap-2 font-medium">
                  {h.dir === 'sell' && h.pnl != null && (
                    <b style={{ color: h.pnl >= 0 ? 'var(--c-em)' : 'var(--c-ro)' }}>{h.pnl >= 0 ? '+' : '−'}{money(Math.abs(h.pnl))}</b>
                  )}
                  {money(h.amount)}
                </span>
              </li>
            ))}
          </ul>
        </motion.div>
      )}
    </motion.div>
  );
}

function InvModal({ open, onClose, onSave, onDone, initial }: {
  open: boolean; onClose: () => void; onSave: (b: any) => Promise<void>; onDone: () => void; initial?: Investment;
}) {
  const [name, setName] = useState('');
  const [notes, setNotes] = useState('');
  const [typeKey, setTypeKey] = useState<string>('etf');
  const [cfg, setCfg] = useState<Record<string, any>>({});
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setName(initial?.name || '');
    setNotes(initial?.notes || '');
    setTypeKey(initial?.inv_type || 'etf');
    setCfg(initial?.config || {});
  }, [open, initial]);

  const def = invType(typeKey);

  const submit = async () => {
    if (!name.trim()) return;
    setBusy(true);
    try { await onSave({ name: name.trim(), notes, inv_type: typeKey, config: cfg }); onDone(); } finally { setBusy(false); }
  };

  return (
    <Modal open={open} onClose={onClose} title={initial ? 'Edit investment' : 'New investment'}>
      <div className="space-y-4">
        <Field label="Name"><input autoFocus className="input w-full" placeholder="e.g. N26 ETF" value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && submit()} /></Field>
        <div>
          <p className="mb-2 text-[11px] font-bold uppercase tracking-wider text-mut">Investment type — custom fields & math per type</p>
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
            {INV_TYPES.map((t) => (
              <button key={t.key} onClick={() => setTypeKey(t.key)} title={t.desc}
                className={`flex flex-col items-center gap-1.5 rounded-xl border px-2 py-3 text-[11.5px] font-medium transition-all ${typeKey === t.key ? 'border-em/60 bg-em/10 text-em' : 'border-line text-mut hover:text-ink'}`}>
                <t.icon size={16} /> {t.label}
              </button>
            ))}
          </div>
          <p className="mt-2 text-[12px] leading-relaxed text-mut">{def.desc}</p>
        </div>
        {/* SIP / auto-invest — monthly automatic top-up for any type */}
        <div className="rounded-xl border border-line bg-raise/40 p-3">
          <label className="flex cursor-pointer items-center gap-2.5">
            <input type="checkbox" checked={!!cfg.sip_enabled} onChange={(e) => setCfg((c) => ({ ...c, sip_enabled: e.target.checked }))}
              className="h-4 w-4 accent-[var(--c-em)]" />
            <span className="text-[13px] font-medium">Auto-invest every month (SIP)</span>
          </label>
          {cfg.sip_enabled && (
            <div className="mt-3">
              <Field label="Amount auto-invested each month" hint="recorded automatically on the 1st of each month — skipped if Left-to-decide is too low">
                <input type="number" min="0.01" step="any" className="input w-full num" placeholder="1000"
                  value={cfg.sip_amount ?? ''} onChange={(e) => setCfg((c) => ({ ...c, sip_amount: e.target.value === '' ? undefined : Number(e.target.value) }))} />
              </Field>
            </div>
          )}
        </div>

        {def.configFields.length > 0 && (
          <div className="grid grid-cols-2 gap-3 rounded-xl border border-line bg-raise/40 p-3">
            {def.configFields.map((f) => (
              <Field key={String(f.key)} label={f.label} hint={f.hint}>
                {f.type === 'select' ? (
                  <select className="input w-full" value={cfg[f.key] || (f.options?.[0]?.v || '')} onChange={(e) => setCfg((c) => ({ ...c, [f.key]: e.target.value }))}>
                    {f.options?.map((o) => <option key={o.v} value={o.v}>{o.l}</option>)}
                  </select>
                ) : f.type === 'date' ? (
                  // custom in-app calendar — the native <input type=date> never opened reliably on phones
                  <DateInput className="input w-full" value={(cfg[f.key] as string) ?? ''} onChange={(e) => {
                    const v = e.target.value;
                    setCfg((c) => { const n = { ...c }; if (v === '') delete n[f.key]; else n[f.key] = v; return n; });
                  }} />
                ) : (
                  <input type="number" step="any" min="0" className="input w-full num"
                    placeholder={f.placeholder || ''} value={cfg[f.key] ?? ''} onChange={(e) => {
                      const v = e.target.value;
                      setCfg((c) => { const n = { ...c }; if (v === '') delete n[f.key]; else n[f.key] = Number(v); return n; });
                    }} />
                )}
              </Field>
            ))}
          </div>
        )}
        <Field label="Notes (optional)"><input className="input w-full" placeholder="broker, strategy…" value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
        <p className="rounded-xl border border-line bg-raise/60 px-4 py-3 text-[12px] leading-relaxed text-mut">
          An <b className="text-ink">“Investment: {name.trim() || '…'}”</b> savings category is created automatically. Use <b className="text-ink">Buy</b>/<b className="text-ink">Sell</b> on the card to move money — buys leave Left-to-decide, sells return it as income.
        </p>
        <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
          <BtnGhost onClick={onClose}>Cancel</BtnGhost>
          <BtnPrimary onClick={submit} disabled={busy || !name.trim()}>{busy ? 'Saving…' : initial ? 'Save changes' : 'Add investment'}</BtnPrimary>
        </div>
      </div>
    </Modal>
  );
}

function PayModal({ inv, dir, onClose, onDone }: { inv: Investment | null; dir: 'buy' | 'sell'; onClose: () => void; onDone: () => void }) {
  const [amount, setAmount] = useState('');
  const [units, setUnits] = useState('');
  const [manualPnl, setManualPnl] = useState('');
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => { if (inv) { setAmount(''); setUnits(''); setManualPnl(''); setNote(''); setDate(new Date().toISOString().slice(0, 10)); } }, [inv]);
  if (!inv) return null;

  const def = invType(inv.inv_type);
  const cfg: Record<string, any> = inv.config || {};
  const isUnitBased = def.unitBased;

  // suggested units from the typical price set in the type settings (e.g. ETF)
  const suggestedUnits = dir === 'buy' && isUnitBased && Number(cfg.unit_price) > 0 && Number(amount) > 0
    ? Math.round((Number(amount) / Number(cfg.unit_price)) * 1000) / 1000 : null;

  const avgCost = inv.units_total > 0 ? (inv.value_in || 0) / inv.units_total : 0;
  const previewGain = dir === 'sell' && isUnitBased && Number(units) > 0 && avgCost > 0
    ? Number(amount) - avgCost * Math.min(Number(units), inv.units_total) : null;

  // money-based full redemption (FD/MF/REIT/other): auto gain = total received − total invested
  const remainingNow = dir === 'sell' && !isUnitBased && Number(inv.value_in) > 0
    ? (Number(inv.value_in) || 0) - (Number(inv.value_out) || 0) : 0;
  const previewFullRedeem = dir === 'sell' && !isUnitBased && Number(amount) >= remainingNow && remainingNow > 0
    ? Number(amount) + (Number(inv.value_out) || 0) - (Number(inv.value_in) || 0) : null;

  const submit = async () => {
    if (!Number(amount)) return;
    setBusy(true);
    try {
      await addInvestmentPayment(inv.id, {
        dir, amount: Number(amount),
        units: isUnitBased ? (Number(units) || 0) : 0,
        pnl: dir === 'sell' && def.manualPnl && manualPnl !== '' && Number.isFinite(Number(manualPnl)) ? Number(manualPnl) : undefined,
        date, note: note || undefined,
      });
      onDone();
    } finally { setBusy(false); }
  };

  const isBuy = dir === 'buy';
  return (
    <Modal open={!!inv} onClose={onClose} title={`${isBuy ? def.buyLabel : def.sellLabel} — ${inv.name}`}>
      <div className="space-y-4">
        <p className="rounded-xl border border-line bg-raise/60 px-4 py-3 text-[12.5px] leading-relaxed" style={{ color: isBuy ? 'var(--c-sav)' : 'var(--c-gold)' }}>
          {isBuy
            ? <>Money leaves <b>Left-to-decide</b> into <b>{inv.name}</b>. It's recorded as a saving in “Investment: {inv.name}”.</>
            : <>Proceeds return to <b>Left-to-decide as income</b> (your rule — includes any gain/interest).</>}
        </p>
        <div className="grid grid-cols-2 gap-3">
          <Field label={isBuy ? 'Amount invested' : 'Amount received'}><input autoFocus type="number" min="0.01" step="any" className="input w-full num" placeholder="500" value={amount} onChange={(e) => setAmount(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && submit()} /></Field>
          <Field label="Date"><DateInput className="input w-full" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
        </div>
        {isUnitBased ? (
          <div className="grid grid-cols-2 gap-3">
            <Field label={dir === 'buy' ? (unitsLabel(inv.inv_type) + ' (optional)') : (unitsLabel(inv.inv_type) + ' (for P&L)')} hint={isBuy ? 'leave blank if you only know the money' : undefined}>
              <div className="flex items-center gap-2">
                <input type="number" min="0" step="any" className="input w-full num" placeholder="10" value={units} onChange={(e) => setUnits(e.target.value)} />
                {suggestedUnits !== null && units === '' && (
                  <button type="button" onClick={() => setUnits(String(suggestedUnits))} className="shrink-0 rounded-lg border border-line px-2 py-1.5 text-[11px] font-medium text-mut transition-colors hover:text-ink">≈ {suggestedUnits}</button>
                )}
              </div>
            </Field>
            <Field label="Note (optional)"><input className="input w-full" placeholder="e.g. quarterly top-up" value={note} onChange={(e) => setNote(e.target.value)} /></Field>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-3">
            {dir === 'sell' && def.manualPnl ? (
              <Field label="Gain / loss (optional)" hint="positive = profit · negative = penalty/loss (e.g. FD early break)">
                <input type="number" step="any" className="input w-full num" placeholder="120" value={manualPnl} onChange={(e) => setManualPnl(e.target.value)} />
              </Field>
            ) : (
              <div />
            )}
            <Field label="Note (optional)"><input className="input w-full" placeholder={def.key === 'fd' && dir === 'buy' ? 'e.g. bank FD, 36 months' : 'e.g. quarterly top-up'} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
          </div>
        )}
        {previewGain !== null && (
          <p className="flex items-center gap-2 text-[12.5px] font-medium" style={{ color: previewGain >= 0 ? 'var(--c-em)' : 'var(--c-ro)' }}>
            <CheckCircle2 size={14} /> Estimated P&L on this sale: {previewGain >= 0 ? '+' : '−'}{money(Math.abs(previewGain))} (avg cost {money(avgCost)}/{unitsShort(inv.inv_type)})
          </p>
        )}
        {previewFullRedeem !== null && (
          <p className="flex items-center gap-2 text-[12.5px] font-medium" style={{ color: previewFullRedeem >= 0 ? 'var(--c-em)' : 'var(--c-ro)' }}>
            <CheckCircle2 size={14} /> Full redemption → this is counted as {previewFullRedeem >= 0 ? '+' : '−'}{money(Math.abs(previewFullRedeem))} realized P&L (total received − total invested)
          </p>
        )}
        {!isUnitBased && dir === 'sell' && previewFullRedeem === null && (
          <p className="text-[12px] text-mut">Partial take-out → set your share of the gain/loss in the box above; it counts toward Realized P&L.</p>
        )}
        <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
          <BtnGhost onClick={onClose}>Cancel</BtnGhost>
          <BtnPrimary onClick={submit} disabled={busy || !Number(amount)}>{busy ? 'Saving…' : isBuy ? `Record ${def.buyLabel}` : `Record ${def.sellLabel}`}</BtnPrimary>
        </div>
      </div>
    </Modal>
  );
}

function PayoutModal({ inv, onClose, onDone }: { inv: Investment | null; onClose: () => void; onDone: () => void }) {
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => { if (inv) { setAmount(''); setNote(''); setDate(new Date().toISOString().slice(0, 10)); } }, [inv]);
  if (!inv) return null;

  const def = invType(inv.inv_type);
  const cfg: Record<string, any> = inv.config || {};
  // suggested interest for the period (single FD or bond holdings)
  let suggestion: string | null = null;
  if ((def.key === 'fd' && (cfg.fd_mode || 'single') === 'single') && (cfg.rate_pct || 0) > 0) {
    const P = Number(inv.value_in) || 0;
    if (P > 0) suggestion = String(Math.round(P * (Number(cfg.rate_pct) / 100) * (3 / 12))); // ~1 quarter
  } else if (def.key === 'bond' && (cfg.face_value || 0) > 0 && (cfg.coupon_pct || 0) > 0) {
    const face = Number(cfg.face_value);
    suggestion = String(Math.round(((Number(inv.value_in) || 0) / face) * (face * Number(cfg.coupon_pct) / 100) * (6 / 12))); // ~half year
  }

  const submit = async () => {
    if (!Number(amount)) return;
    setBusy(true);
    try { await addInvestmentPayment(inv.id, { dir: 'payout', amount: Number(amount), date, note: note || undefined }); onDone(); }
    finally { setBusy(false); }
  };

  return (
    <Modal open={!!inv} onClose={onClose} title={`${def.payoutLabel} — ${inv.name}`}>
      <div className="space-y-4">
        <p className="rounded-xl border border-line bg-raise/60 px-4 py-3 text-[12.5px] leading-relaxed" style={{ color: 'var(--c-em)' }}>
          Interest / coupon money comes back to <b>Left-to-decide as income</b>. The principal stays invested — nothing else changes.
        </p>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Amount received">
            <div className="flex items-center gap-2">
              <input autoFocus type="number" min="0.01" step="any" className="input w-full num" placeholder={suggestion || '50'} value={amount} onChange={(e) => setAmount(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && submit()} />
              {suggestion && amount === '' && (
                <button type="button" onClick={() => setAmount(suggestion)} className="shrink-0 rounded-lg border border-line px-2 py-1.5 text-[11px] font-medium text-mut transition-colors hover:text-ink">≈ {money(Number(suggestion))}</button>
              )}
            </div>
          </Field>
          <Field label="Date"><DateInput className="input w-full" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
        </div>
        <Field label="Note (optional)"><input className="input w-full" placeholder="e.g. Q2 interest" value={note} onChange={(e) => setNote(e.target.value)} /></Field>
        <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
          <BtnGhost onClick={onClose}>Cancel</BtnGhost>
          <BtnPrimary onClick={submit} disabled={busy || !Number(amount)}>{busy ? 'Saving…' : 'Record income'}</BtnPrimary>
        </div>
      </div>
    </Modal>
  );
}
