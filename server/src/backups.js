// ---------------------------------------------------------------------------
// Automatic local backups — one folder inside the app, zero config, no internet.
//   • every 6 hours (and at startup if none is fresh) → full data snapshot
//   • before risky actions (import / wipe) → a safety copy is always kept
//   • keeps the newest 30, deletes older ones automatically
// Files land in <project>/backups/  →  download them from Settings, then drag
// into MEGA (or anywhere else) — no terminal, no CLI, nothing installed.
// ---------------------------------------------------------------------------
import path from 'node:path';
import fs from 'node:fs';
import AdmZip from 'adm-zip';
import { db, DATA_DIR } from './db.js';

export const BACKUP_DIR = process.env.ZEROTRACK_BACKUPS || path.resolve(DATA_DIR, '..', 'backups');
const KEEP = 30;                       // automatic backups to keep
const AUTO_INTERVAL_MS = 6 * 60 * 60 * 1000;   // every 6 hours

fs.mkdirSync(BACKUP_DIR, { recursive: true });

// ---- the full-state JSON (same shape as /api/export) ------------------------
export function buildExportJson() {
  const categories = db.prepare('SELECT id, name, type, parent_id, color, icon, notes, sort_order FROM categories ORDER BY type, sort_order, name').all();
  const budgets = db.prepare('SELECT category_id, year, month, amount FROM budgets ORDER BY year, month').all();
  const debts = db.prepare(`SELECT d.id, d.name, d.total_initial, d.balance, d.monthly_payment, d.interest_rate, d.due_day, d.status, d.notes,
                     d.paid_off_at, d.start_month,
                     (SELECT c.name FROM categories c WHERE c.id = d.category_id) AS category_name
     FROM debts d ORDER BY d.name`).all().map((d) => ({
    ...d,
    payments: db.prepare('SELECT date, amount, note FROM debt_payments WHERE debt_id=? ORDER BY date').all(d.id),
  }));
  const goals = db.prepare('SELECT id, name, target_amount, status, deadline, notes, achieved_at FROM goals ORDER BY created_at').all();
  const accounts = db.prepare('SELECT id, name, kind, color, balance FROM accounts ORDER BY name').all();
  const investments = db.prepare(`SELECT id, name, category_id, value_in, value_out, units_total, units_sold, inv_type, config, notes, pnl_note, archived_at
     FROM investments ORDER BY created_at`).all().map((i) => ({
    ...i,
    payments: db.prepare('SELECT id, dir, amount, units, pnl, date, note FROM investment_payments WHERE investment_id=? ORDER BY date, created_at').all(i.id),
  }));
  const transactions = db.prepare('SELECT id, date, effective_date, category_id, account_id, amount, kind, note, goal_id, funded_from, dest_id, is_transfer FROM transactions ORDER BY date, id').all();
  const settings = Object.fromEntries(db.prepare('SELECT key, value FROM settings').all().map((r) => [r.key, r.value]));
  return { app: 'zerotrack', version: 2, exported_at: new Date().toISOString(), settings, categories, budgets, debts, goals, accounts, investments, transactions };
}

// ---- create one backup FILE (a single ZIP = data.json + raw database) --------
const stamp = () => new Date().toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15); // 20261202-105930
export function makeBackup(label = 'auto') {
  const file = `zerotrack-backup-${String(label).replace(/[^a-z0-9]/gi, '')}-${stamp()}.zip`;
  const zip = new AdmZip();
  // 1) MASTER copy: full verified JSON snapshot — Settings → Import restores from this
  zip.addFile('data.json', Buffer.from(JSON.stringify(buildExportJson())));
  // 2) RAW double-safety: exact database file (WAL checkpointed first so it's complete on its own)
  try { db.pragma('wal_checkpoint(TRUNCATE)'); } catch { /* best effort */ }
  const dbPath = path.join(DATA_DIR, 'zerotrack.db');
  if (fs.existsSync(dbPath)) zip.addFile('zerotrack.db', fs.readFileSync(dbPath));
  zip.writeZip(path.join(BACKUP_DIR, file));
  prune(label);
  return file;
}

// ---- keep the newest KEEP per label -----------------------------------------
function prune(label) {
  const mine = fs.readdirSync(BACKUP_DIR).filter((f) => f.includes(`backup-${label}-`)).sort();
  for (const old of mine.slice(0, -KEEP)) { try { fs.unlinkSync(path.join(BACKUP_DIR, old)); } catch {} }
}

// ---- list (newest first), sizes + "age" -------------------------------------
export function listBackups() {
  let names = [];
  try { names = fs.readdirSync(BACKUP_DIR).filter((f) => f.startsWith('zerotrack-backup-') && (f.endsWith('.zip') || f.endsWith('.json'))); } catch {}
  const now = Date.now();
  const items = names.map((file) => {
    let size = 0, mtime = 0;
    try { const st = fs.statSync(path.join(BACKUP_DIR, file)); size = st.size; mtime = st.mtimeMs; } catch {}
    const ageMs = now - mtime;
    const mins = Math.floor(ageMs / 60000);
    return {
      file, size,
      updated_at: new Date(mtime).toISOString(),
      age: mins < 1 ? 'just now' : mins < 60 ? `${mins}m ago` : mins < 60 * 24 ? `${Math.floor(mins / 60)}h ago` : `${Math.floor(mins / 1440)}d ago`,
      kind: file.includes('-safety-') ? 'safety' : file.includes('-manual-') ? 'manual' : 'auto',
    };
  });
  items.sort((a, b) => new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime()); // newest first
  return items;
}

export function backupPath(file) {
  // prevent path traversal — only plain filenames from our own dir are allowed
  const safe = String(file || '').replace(/[^a-zA-Z0-9._-]/g, '');
  return path.join(BACKUP_DIR, safe);
}

// ---- the scheduler ----------------------------------------------------------
let timer = null;
export function startAutoBackups() {
  // catch up: if nothing fresh (< 2h), take one now (also covers "server just restarted")
  try {
    const fresh = listBackups().find((b) => Date.now() - new Date(b.updated_at).getTime() < 2 * 3600 * 1000);
    if (!fresh) makeBackup('auto');
  } catch (e) { console.error('startup backup failed:', e.message); }
  timer = setInterval(() => { try { makeBackup('auto'); } catch (e) { console.error('auto backup failed:', e.message); } }, AUTO_INTERVAL_MS);
  if (timer.unref) timer.unref(); // never hold the process open just for this
}

export function stopAutoBackups() { if (timer) { clearInterval(timer); timer = null; } }
