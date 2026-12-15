import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Palette, CloudUpload, DatabaseZap, Info, Save, Check, Trash2, Download, Upload, ShieldCheck,
} from 'lucide-react';
import { Modal, BtnGhost } from '../components/ui';
import { wipeAll, listBackups, makeBackupNow, backupDownloadUrl, type BackupItem } from '../lib/data';
import { useSettings } from '../hooks/useSettings';
import type { Settings } from '../lib/api';

const CURRENCIES: Array<[code: string, symbol: string, label: string]> = [
  ['USD', '$', 'US Dollar'],
  ['EUR', '€', 'Euro'],
  ['GBP', '£', 'British Pound'],
  ['INR', '₹', 'Indian Rupee'],
  ['AED', 'د.إ', 'UAE Dirham'],
  ['SAR', 'ر.س', 'Saudi Riyal'],
  ['CAD', 'C$', 'Canadian Dollar'],
  ['AUD', 'A$', 'Australian Dollar'],
];

const item = {
  hidden: { opacity: 0, y: 12 },
  show: (i: number) => ({
    opacity: 1,
    y: 0,
    transition: { type: 'spring' as const, stiffness: 240, damping: 26, delay: i * 0.05 },
  }),
};

type HealthCounts = { accounts: number; categories: number; budgets: number; transactions: number; debts: number; goals?: number };

export default function SettingsPage() {
  const { settings, setTheme, reload } = useSettings();
  const [counts, setCounts] = useState<HealthCounts | null>(null);

  useEffect(() => {
    fetch('/api/health')
      .then((r) => r.json())
      .then((h) => setCounts({ ...h.counts }))
      .catch(() => {});
  }, []);
  const [form, setForm] = useState<Partial<Settings> | null>(null);
  const [saved, setSaved] = useState(false);
  const [saving, setSaving] = useState(false);
  // Automatic backups — live list + "backup now"
  const [backups, setBackups] = useState<BackupItem[] | null>(null);
  const [backupBusy, setBackupBusy] = useState(false);
  const [showAllBackups, setShowAllBackups] = useState(false);
  const [pw, setPw] = useState({ cur: '', next: '' });
  const [pwBusy, setPwBusy] = useState(false);
  const [pwMsg, setPwMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const changePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (pw.next.length < 8) return setPwMsg({ kind: 'err', text: 'New password must be at least 8 characters' });
    setPwBusy(true); setPwMsg(null);
    try {
      const r = await fetch('/api/auth/password', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ current: pw.cur, next: pw.next }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || 'Failed');
      setPwMsg({ kind: 'ok', text: 'Password changed. Use it the next time you sign in.' });
      setPw({ cur: '', next: '' });
    } catch (err) { setPwMsg({ kind: 'err', text: (err as Error).message }); }
    setPwBusy(false);
  };
  const loadBackups = () => listBackups().then(setBackups).catch(() => setBackups([]));
  useEffect(() => { loadBackups(); }, []);
  const doBackupNow = async () => {
    setBackupBusy(true);
    try { await makeBackupNow(); await loadBackups(); }
    catch (e) { alert((e as Error).message); } finally { setBackupBusy(false); }
  };

  // Data & Storage — export / import feedback
  const [ioMsg, setIoMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const onImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    try {
      // our ZIP backups → send as base64, server unpacks data.json itself
      let body: string;
      if (f.name.toLowerCase().endsWith('.zip')) {
        const buf = await f.arrayBuffer();
        let bin = '';
        const bytes = new Uint8Array(buf);
        for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
        body = JSON.stringify({ zip_base64: btoa(bin) });
      } else {
        body = await f.text();
      }
      const r = await fetch('/api/import', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || 'Import failed');
      setIoMsg({ kind: 'ok', text: `Restored: ${j.categories_restored} categories · ${j.budgets_restored} plan cells · ${j.debts_restored} debts · ${j.goals_restored ?? 0} goals · ${j.accounts_restored ?? 0} accounts · ${j.investments_restored ?? 0} investments · ${j.transactions_restored ?? 0} transactions` });
      window.location.reload(); // reflect the restored data everywhere
    } catch (err) {
      setIoMsg({ kind: 'err', text: (err as Error).message });
    }
  };

  // Danger zone
  const [wipeOpen, setWipeOpen] = useState(false);
  const [wipeBusy, setWipeBusy] = useState(false);
  const doWipe = async () => {
    setWipeBusy(true);
    try { await wipeAll(); setWipeOpen(false); window.location.reload(); }
    catch (e) { alert((e as Error).message); } finally { setWipeBusy(false); }
  };

  if (!settings) {
    return (
      <div className="mt-16 flex justify-center text-sm text-mut">
        <span className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-em border-t-transparent" />
        <span className="ml-3">Loading settings…</span>
      </div>
    );
  }

  const f: Partial<Settings> = { ...settings, ...form };
  const set = (k: keyof Settings) => (v: string) => {
    setForm((cur) => ({ ...(cur ?? {}), [k]: v }));
    setSaved(false);
  };

  const save = async () => {
    setSaving(true);
    try {
      const r = await fetch('/api/settings', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(form ?? {}),
      });
      if (!r.ok) throw new Error('save failed');
      setForm(null);
      setSaved(true);
      reload(); // refresh context from the API so other screens see the saved value immediately
    } finally {
      setSaving(false);
    }
  };

  const dirty = Object.keys(form ?? {}).length > 0;

  return (
    <motion.section
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -10 }}
      transition={{ type: 'spring', stiffness: 220, damping: 26 }}
      className="mx-auto max-w-3xl"
    >
      <div className="mb-6 flex items-end justify-between">
        <div>
          <h2 className="text-[15px] font-semibold">Settings</h2>
          <p className="text-[12.5px] text-mut">Preferences are stored locally in this app's data folder.</p>
        </div>
        <AnimatePresence>
          {dirty && (
            <motion.button
              initial={{ opacity: 0, scale: 0.9 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.9 }}
              onClick={save}
              disabled={saving}
              className="flex items-center gap-2 rounded-xl bg-em px-4 py-2 text-[13px] font-semibold text-[#05261a] transition-transform active:scale-95"
            >
              {saving ? <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-[#05261a]/40 border-t-transparent" /> : <Save size={15} />}
              Save changes
            </motion.button>
          )}
        </AnimatePresence>
      </div>

      {/* General */}
      <motion.div variants={item} initial="hidden" animate="show" custom={0} className="card p-6">
        <SectionTitle icon={<Palette size={16} />} title="General" sub="App identity & appearance" />
        <div className="mt-5 grid gap-4 sm:grid-cols-2">
          <Field label="App name">
            <input className="input w-full" value={f.app_name} onChange={(e) => set('app_name')(e.target.value)} />
          </Field>
          <Field label="Currency">
            <div className="flex gap-2">
              <select
                className="input flex-1"
                value={f.currency_code}
                onChange={(e) => {
                  const c = CURRENCIES.find(([code]) => code === e.target.value);
                  if (c) setForm((cur) => ({ ...(cur ?? {}), currency_code: c[0], currency_symbol: c[1] }));
                  else set('currency_code')(e.target.value);
                }}
              >
                {CURRENCIES.map(([code, , label]) => (
                  <option key={code} value={code}>
                    {label} ({code})
                  </option>
                ))}
              </select>
            </div>
          </Field>
        </div>
        <div className="mt-4">
          <Field label="Theme">
            <div className="flex items-center gap-3">
              {(['dark', 'light'] as const).map((t) => (
                <button
                  key={t}
                  onClick={() => {
                    setTheme(t);
                    setForm((cur) => ({ ...(cur ?? {}), theme: t }));
                  }}
                  className={`relative h-10 flex-1 overflow-hidden rounded-xl border text-[13px] font-medium transition-all ${f.theme === t ? 'border-em/60' : 'border-line hover:border-mut/40'}`}
                >
                  <span
                    className="absolute inset-x-0 top-0 h-full"
                    style={
                      t === 'dark'
                        ? { background: 'linear-gradient(135deg,#0a0d13 60%,#1c2436)' }
                        : { background: 'linear-gradient(135deg,#f4f6fb 60%,#dde4f0)' }
                    }
                  />
                  <span className="relative z-10 flex items-center justify-center gap-2 font-semibold" style={{ color: t === 'dark' ? '#9aa5bd' : '#3c4759' }}>
                    {f.theme === t && (
                      <span style={{ color: t === 'dark' ? '#34d399' : '#059669' }}><Check size={14} /></span>
                    )}
                    {t === 'dark' ? 'Dark' : 'Light'}
                  </span>
                </button>
              ))}
            </div>
          </Field>
        </div>
      </motion.div>

      {/* Security */}
      <motion.div variants={item} initial="hidden" animate="show" custom={1} className="card mt-4 p-6">
        <SectionTitle icon={<ShieldCheck size={16} />} title="Security" sub="Sign-in protects this app on your network" />
        <form onSubmit={changePassword} className="mt-5 grid max-w-[560px] gap-3 sm:grid-cols-2">
          <Field label="Current password">
            <input type="password" className="input w-full" value={pw.cur} onChange={(e) => setPw((p) => ({ ...p, cur: e.target.value }))} required />
          </Field>
          <Field label="New password (min 8)">
            <input type="password" className="input w-full" value={pw.next} onChange={(e) => setPw((p) => ({ ...p, next: e.target.value }))} required minLength={8} />
          </Field>
          <div className="sm:col-span-2 flex items-center gap-3">
            <button type="submit" disabled={pwBusy}
              className="rounded-xl bg-em px-4 py-2 text-[13px] font-bold text-[#04281c] transition-all hover:brightness-110 active:scale-[0.97] disabled:opacity-60">
              {pwBusy ? 'Saving…' : 'Change password'}
            </button>
            {pwMsg && <span className={`text-[12.5px] font-medium ${pwMsg.kind === 'ok' ? 'text-em' : 'text-ro'}`}>{pwMsg.text}</span>}
          </div>
        </form>
      </motion.div>

            {/* Backups — automatic local snapshots, download → drag into MEGA */}
      <motion.div variants={item} initial="hidden" animate="show" custom={1} className="card mt-4 p-6">
        <SectionTitle
          icon={<CloudUpload size={16} />}
          title="Backups"
          sub="Automatic — every 6 hours, always before import & wipe"
        />
        <div className="mt-5 flex flex-wrap items-center gap-2">
          <button onClick={doBackupNow} disabled={backupBusy}
            className="flex items-center gap-1.5 rounded-xl border border-em/50 px-4 py-2 text-[13px] font-semibold transition-all hover:bg-em/10 active:scale-[0.97]"
            style={{ color: 'var(--c-em)' }}>
            <CloudUpload size={14} /> {backupBusy ? 'Making backup…' : 'Backup now'}
          </button>
          <p className="text-[12px] text-mut">Last: {backups && backups[0] ? `${backups[0].file.replace(/^zerotrack-backup-|\.(json|zip)$/g, '')} · ${backups[0].age}` : '—'}</p>
        </div>
        <p className="mt-3 text-[12px] leading-relaxed text-mut">
          Download the newest one and drag it into your MEGA (or any cloud) — that's a complete off-device copy.
          Every backup contains everything: categories, budget plan, all transactions, goals, accounts, investments + history, debts.
        </p>
        {backups && backups.length > 0 ? (
          <div className="mt-4 space-y-1.5">
            {(showAllBackups ? backups : backups.slice(0, 3)).map((b) => (
              <a key={b.file} href={backupDownloadUrl(b.file)} download
                className="group flex items-center justify-between gap-3 rounded-xl border border-line/70 bg-raise/40 px-3.5 py-2 transition-colors hover:bg-raise">
                <span className="min-w-0">
                  <span className="block truncate text-[12.5px] font-medium">{b.file.replace(/^zerotrack-backup-|\.(json|zip)$/g, '')}</span>
                  <span className="text-[11px] text-mut">{new Date(b.updated_at).toLocaleString()} · {(b.size / 1024).toFixed(0)} KB
                    {b.kind === 'safety' && <span className="ml-1.5 rounded bg-gold/15 px-1 py-0.5 text-[9.5px] font-bold uppercase" style={{ color: 'var(--c-gold)' }}>safety copy</span>}
                    {b.kind === 'manual' && <span className="ml-1.5 rounded bg-em/15 px-1 py-0.5 text-[9.5px] font-bold uppercase" style={{ color: 'var(--c-em)' }}>manual</span>}
                  </span>
                </span>
                <Download size={14} className="shrink-0 text-mut transition-transform group-hover:translate-y-0.5 group-hover:text-ink" />
              </a>
            ))}
            {backups.length > 3 && (
              <button onClick={() => setShowAllBackups((v) => !v)}
                className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-dashed border-line px-3 py-1.5 text-[11.5px] font-medium text-mut transition-colors hover:bg-raise/60 hover:text-ink">
                {showAllBackups ? 'Show fewer' : `Show all ${backups.length} backups`}
                <span className={`inline-block transition-transform ${showAllBackups ? 'rotate-180' : ''}`}>▾</span>
              </button>
            )}
          </div>
        ) : (
          <p className="mt-4 rounded-xl border border-dashed border-line px-4 py-3 text-[12px] text-mut">No backups yet — the first one is made automatically at startup, or click "Backup now".</p>
        )}
      </motion.div>

{/* Data */}
      <motion.div variants={item} initial="hidden" animate="show" custom={2} className="card mt-4 p-6">
        <SectionTitle icon={<DatabaseZap size={16} />} title="Data & Storage" sub="Everything lives in one folder, one file" />
        <div className="mt-5 space-y-3 text-[13.5px]">
          <Row k="Data location" v="/home/user/financeapp/data (single SQLite file)" mono />
          <Row
            k="Current contents"
            v={
              counts
                ? `${counts.accounts} accounts · ${counts.categories} categories · ${counts.budgets} budget cells · ${counts.transactions} transactions · ${counts.debts} debts`
                : '—'
            }
          />
          <Row k="Format" v="SQLite — portable: copy that one folder to move everything" mono />
        </div>

        {/* Export / Import — FULL backup file (everything, incl. investments) */}
        <div className="mt-5 flex flex-wrap items-center gap-2 border-t border-line/60 pt-4">
          <input ref={fileRef} type="file" accept=".json,.zip,application/json,application/zip" className="hidden" onChange={onImportFile} />
          <BtnGhost onClick={() => { setIoMsg(null); window.location.href = '/api/export'; }}>
            <span className="inline-flex items-center gap-1.5"><Download size={13} /> Export all</span>
          </BtnGhost>
          <BtnGhost onClick={() => { setIoMsg(null); fileRef.current?.click(); }}>
            <span className="inline-flex items-center gap-1.5"><Upload size={13} /> Import file</span>
          </BtnGhost>
          <p className="w-full text-[11.5px] leading-relaxed text-mut/80">
            <b className="text-mut">Export all</b> = one JSON file with EVERYTHING — categories, budget plan, all transactions, goals, accounts, investments (with buy/sell history) and debts.
            Save it before deleting anything, then <b className="text-mut">Import file</b> (JSON or our ZIP backup) to bring it all back exactly as it was.
          </p>
        </div>

        {ioMsg && (
          <div className={`mt-3 flex items-center gap-2 rounded-xl border px-4 py-2.5 text-[12.5px] font-medium ${
            ioMsg.kind === 'ok' ? 'border-em/40 bg-em/10' : 'border-ro/40 bg-ro/10'}`} style={{ color: ioMsg.kind === 'ok' ? 'var(--c-em)' : 'var(--c-ro)' }}>
            {ioMsg.text}
          </div>
        )}
      </motion.div>

      {/* Danger zone */}
      <motion.div variants={item} initial="hidden" animate="show" custom={3} className="card mt-4 p-6 border-ro/30"
        style={{ borderColor: 'color-mix(in srgb, var(--c-ro) 35%, transparent)' }}>
        <SectionTitle icon={<Trash2 size={16} />} title="Danger zone" sub="Delete everything and start fresh" badge="destructive" />
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
          <p className="max-w-xl text-[12.5px] leading-relaxed text-mut">
            Removes <b className="text-ink">all</b> transactions, budgets, categories, goals, debts and accounts.
            Your settings (currency, theme…) stay. This cannot be undone — the old data is kept in a backup folder on disk first.
          </p>
          <button onClick={() => setWipeOpen(true)}
            className="flex items-center gap-1.5 rounded-xl border border-ro/50 px-4 py-2 text-[13px] font-semibold text-ro transition-all hover:bg-ro/10 active:scale-[0.97]">
            <Trash2 size={14} /> Delete all data…
          </button>
        </div>
      </motion.div>

      {/* Wipe confirm modal */}
      <Modal open={wipeOpen} onClose={() => setWipeOpen(false)} title="Delete ALL ZeroTrack data?">
        <p className="mb-4 text-[13px] leading-relaxed text-mut">
          This wipes <b className="text-ro">{counts ? `${counts.transactions} transactions, ${counts.categories} categories, ${counts.goals ?? ''}`.replace(', ', ' · ') : 'everything'}</b> — your whole budget history.
          Settings stay. A backup of the current folder is kept in <span className="num text-[12px]">/home/user/financeapp/</span> before wiping.
        </p>
        <div className="mt-5 flex justify-end gap-2">
          <BtnGhost onClick={() => setWipeOpen(false)}>Keep my data</BtnGhost>
          <button onClick={doWipe} disabled={wipeBusy}
            className="flex items-center gap-1.5 rounded-xl px-4 py-2 text-[13px] font-bold text-white transition-all hover:brightness-110 active:scale-[0.97] disabled:opacity-60"
            style={{ background: 'var(--c-ro)' }}>
            <Trash2 size={14} /> {wipeBusy ? 'Wiping…' : 'Yes, delete everything'}
          </button>
        </div>
      </Modal>

      {/* About */}
      <motion.div variants={item} initial="hidden" animate="show" custom={3} className="card mt-4 p-6">
        <SectionTitle icon={<Info size={16} />} title="About ZeroTrack" sub="" />
        <div className="mt-5 space-y-3 text-[13.5px]">
          <Row k="Version" v="0.1.0 (foundation build)" />
          <Row k="Created by" v="Hrishabh Divya Jha" />
          <Row k="Stack" v="React · TypeScript · Tailwind · ECharts · Framer Motion · Node.js + SQLite" />
          <Row k="Runs on" v="Your machine — offline, no API keys, no cloud required to use" />
        </div>
      </motion.div>

      <AnimatePresence>
        {saved && (
          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            className="mt-5 flex items-center gap-2 rounded-xl border border-em/30 bg-em/10 px-4 py-3 text-[13px] font-medium text-em"
          >
            <Check size={15} /> Saved. Settings are stored locally and persist across restarts.
          </motion.div>
        )}
      </AnimatePresence>
    </motion.section>
  );
}

function SectionTitle({ icon, title, sub, badge }: { icon: React.ReactNode; title: string; sub?: string; badge?: string }) {
  return (
    <div className="flex items-center justify-between">
      <div className="flex items-center gap-3">
        <span className="grid h-9 w-9 place-items-center rounded-xl bg-em/12 text-em">{icon}</span>
        <div>
          <h3 className="text-[14px] font-semibold">{title}</h3>
          {sub && <p className="text-[12px] text-mut">{sub}</p>}
        </div>
      </div>
      {badge && (
        <span className="rounded-full border border-line bg-raise px-2.5 py-1 text-[10.5px] font-semibold uppercase tracking-wider text-mut">
          {badge}
        </span>
      )}
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-[12px] font-medium text-mut">{label}</span>
      {children}
    </label>
  );
}

function Row({ k, v, mono }: { k: string; v: string; mono?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-4 border-b border-line/60 pb-2.5 last:border-0 last:pb-0">
      <span className="text-mut">{k}</span>
      <span className={`text-right font-medium ${mono ? 'num text-[12.5px]' : ''}`}>{v}</span>
    </div>
  );
}
