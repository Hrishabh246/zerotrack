import express from 'express';
import cors from 'cors';
import crypto from 'node:crypto';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { db, initSchema, DATA_DIR } from './db.js';
import { buildExportJson, makeBackup, listBackups, backupPath, startAutoBackups } from './backups.js';
import * as auth from './auth.js';
import { stopAutoBackups } from './backups.js';

initSchema();
startAutoBackups(); // automatic backups: every 6 h + at startup (if none fresh)

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
app.use(cors());
app.use(express.json({ limit: '50mb' }));  // full-data import can be large

// ---- Authentication (protects every data route + the app itself) -----------
const clientIp = (req) => (req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.ip || 'local';
// spec-correct Set-Cookie value (bare HttpOnly flag, SameSite=Lax with '=')
const cookieValue = (nameVal) => `${nameVal}; Max-Age=2592000; Path=/; SameSite=Lax; HttpOnly`;
const clearCookie = () => `zt_session=deleted; Max-Age=0; Path=/; SameSite=Lax; HttpOnly`;

app.get('/api/auth/status', (_req, res) => res.json(auth.authStatus()));

app.post('/api/auth/setup', (req, res) => {
  if (auth.locked(clientIp(req))) return res.status(429).json({ error: 'Too many attempts — try again in a few minutes' });
  try {
    auth.setupAccount(req.body || {});
    const user = auth.authStatus().username;
    const token = auth.makeSession(user);
    auth.clearFails(clientIp(req));
    res.setHeader('Set-Cookie', cookieValue(`zt_session=${token}`));
    res.json({ ok: true, username: user });
  } catch (e) {
    if (String(e.message).startsWith('An account already exists')) auth.registerFail(clientIp(req));
    res.status(e.status || 400).json({ error: e.message });
  }
});

app.post('/api/auth/login', (req, res) => {
  const ip = clientIp(req);
  if (auth.locked(ip)) return res.status(429).json({ error: 'Too many failed attempts — try again in a few minutes' });
  if (auth.verifyLogin((req.body || {}).username, (req.body || {}).password)) {
    const user = String((req.body || {}).username).trim();
    const token = auth.makeSession(user);
    auth.clearFails(ip);
    res.setHeader('Set-Cookie', cookieValue(`zt_session=${token}`));
    return res.json({ ok: true, username: user });
  }
  auth.registerFail(ip);
  res.status(401).json({ error: 'Wrong username or password' });
});

app.get('/api/auth/me', (req, res) => {
  const u = auth.sessionUser(req.headers.cookie);
  if (!u) return res.status(401).json({ error: 'Not signed in' });
  res.json({ username: u });
});

app.post('/api/auth/logout', (req, res) => {
  auth.destroySession(req.headers.cookie);
  res.setHeader('Set-Cookie', clearCookie());
  res.json({ ok: true });
});

app.post('/api/auth/password', (req, res) => {
  const u = auth.sessionUser(req.headers.cookie);
  if (!u) return res.status(401).json({ error: 'Not signed in' });
  try {
    auth.changePassword(u, (req.body || {}).current, (req.body || {}).next);
    res.json({ ok: true });
  } catch (e) { res.status(e.status || 400).json({ error: e.message }); }
});

const PUBLIC = new Set(['/api/health', '/api/auth/status', '/api/auth/setup', '/api/auth/login', '/api/auth/me']);
const requireAuth = (req, res, next) => {
  const p = req.path;
  if (p === '/' || !p.startsWith('/api')) return next(); // handled with a friendly redirect below
  if (!p.startsWith('/api/') || PUBLIC.has(p)) return next();
  if (auth.sessionUser(req.headers.cookie)) return next();
  res.status(401).json({ error: 'Not signed in' });
};
app.use(requireAuth);


// ---- API (grows step by step) ---------------------------------------------
app.get('/api/health', (_req, res) => {
  const c = (t) => db.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get().n;
  res.json({
    ok: true,
    service: 'zerotrack',
    data_dir: DATA_DIR,
    counts: {
      accounts: c('accounts'),
      categories: c('categories'),
      budgets: c('budgets'),
      transactions: c('transactions'),
      debts: c('debts'),
      goals: c('goals'),
      investments: c('investments'),
    },
  });
});

app.get('/api/settings', (_req, res) => {
  const rows = db.prepare('SELECT key, value FROM settings').all();
  const obj = {};
  for (const r of rows) obj[r.key] = r.value;
  res.json(obj);
});

app.patch('/api/settings', (req, res) => {
  const patch = req.body || {};
  const upsert = db.prepare(
    `INSERT INTO settings(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
  );
  for (const [k, v] of Object.entries(patch)) {
    if (typeof k !== 'string') continue;
    upsert.run(k, typeof v === 'string' ? v : JSON.stringify(v));
  }
  const rows = db.prepare('SELECT key, value FROM settings').all();
  const obj = {};
  for (const r of rows) obj[r.key] = r.value;
  res.json(obj);
});

// ---- Categories (with sub-categories via parent_id) ------------------------
const rid = () => crypto.randomUUID();
const TYPES = ['income', 'expense', 'savings'];

function categorySubtree(id) {
  const out = [id];
  let frontier = [id];
  while (frontier.length) {
    const next = [];
    for (const fid of frontier) {
      for (const r of db.prepare('SELECT id FROM categories WHERE parent_id=?').all(fid)) {
        out.push(r.id);
        next.push(r.id);
      }
    }
    frontier = next;
  }
  return out;
}

app.get('/api/categories', (_req, res) => {
  const rows = db.prepare('SELECT * FROM categories ORDER BY type, sort_order, name').all();
  res.json(rows);
});

app.post('/api/categories', (req, res) => {
  const { name, type, parent_id = null, color = null, account_id = null } = req.body || {};
  if (!name || !String(name).trim()) return res.status(400).json({ error: 'Name is required' });
  if (!TYPES.includes(type)) return res.status(400).json({ error: `Type must be one of ${TYPES.join(', ')}` });
  if (parent_id && !db.prepare('SELECT id FROM categories WHERE id=?').get(parent_id)) {
    return res.status(400).json({ error: 'Parent category not found' });
  }
  const sort = db.prepare('SELECT COALESCE(MAX(sort_order), 0) + 1 AS s FROM categories WHERE type=?').get(type).s;
  const id = rid();
  db.prepare('INSERT INTO categories(id, name, type, parent_id, account_id, color, sort_order) VALUES(?,?,?,?,?,?,?)')
    .run(id, String(name).trim(), type, parent_id, account_id, color, sort);
  res.status(201).json(db.prepare('SELECT * FROM categories WHERE id=?').get(id));
});

app.patch('/api/categories/:id', (req, res) => {
  const cat = db.prepare('SELECT * FROM categories WHERE id=?').get(req.params.id);
  if (!cat) return res.status(404).json({ error: 'Category not found' });
  const b = req.body || {};
  if (b.name !== undefined && !String(b.name).trim()) return res.status(400).json({ error: 'Name cannot be empty' });
  if (b.parent_id === cat.id) return res.status(400).json({ error: 'A category cannot be its own parent' });
  db.prepare(
    `UPDATE categories SET name=?, color=?, account_id=?, notes=?, updated_at=datetime('now') WHERE id=?`,
  ).run(
    b.name !== undefined ? String(b.name).trim() : cat.name,
    b.color !== undefined ? b.color : cat.color,
    'account_id' in b ? b.account_id : cat.account_id,
    b.notes !== undefined ? b.notes : cat.notes,
    cat.id,
  );
  res.json(db.prepare('SELECT * FROM categories WHERE id=?').get(cat.id));
});

app.delete('/api/categories/:id', (req, res) => {
  const subtree = categorySubtree(req.params.id);
  const ph = subtree.map(() => '?').join(',');
  const txN = db.prepare(`SELECT COUNT(*) n FROM transactions WHERE category_id IN (${ph})`).get(...subtree).n;
  const bgN = db.prepare(`SELECT COUNT(*) n FROM budgets WHERE category_id IN (${ph})`).get(...subtree).n;

  // Default: protect the data (client asks the user first).
  if ((txN > 0 || bgN > 0) && !req.query.force) {
    return res.status(409).json({
      error: 'Category has related data. Ask the user how to handle it, then retry with ?force=true.',
      transactions: txN,
      budgets: bgN,
    });
  }

  // force=true → proceed:
  //   delete_tx=true  → remove its transactions too
  //   delete_tx=false → keep them; their category_id becomes NULL and they show
  //                     as "(category deleted)" (FK is now ON DELETE SET NULL).
  // Budget cells always cascade away (they are plan numbers, not money history).
  if (req.query.delete_tx === 'true' && txN > 0) {
    db.prepare(`DELETE FROM transactions WHERE category_id IN (${ph})`).run(...subtree);
  }
  db.prepare('DELETE FROM categories WHERE id=?').run(req.params.id);
  res.json({ ok: true, deleted_subtree: subtree.length - 1, kept_transactions: !req.query.delete_tx ? txN : 0 });
});

// ---- Accounts ---------------------------------------------------------------
const ACCOUNT_KINDS = ['bank', 'cash', 'investment', 'other'];

app.get('/api/accounts', (_req, res) => {
  res.json(db.prepare('SELECT * FROM accounts ORDER BY sort_order, name').all());
});

app.post('/api/accounts', (req, res) => {
  const { name, kind = 'bank', color = null } = req.body || {};
  if (!name || !String(name).trim()) return res.status(400).json({ error: 'Name is required' });
  if (!ACCOUNT_KINDS.includes(kind)) return res.status(400).json({ error: `Kind must be one of ${ACCOUNT_KINDS.join(', ')}` });
  const sort = db.prepare('SELECT COALESCE(MAX(sort_order), 0) + 1 AS s FROM accounts').get().s;
  const id = rid();
  db.prepare('INSERT INTO accounts(id, name, kind, color, sort_order) VALUES(?,?,?,?,?)').run(id, String(name).trim(), kind, color, sort);
  res.status(201).json(db.prepare('SELECT * FROM accounts WHERE id=?').get(id));
});

app.patch('/api/accounts/:id', (req, res) => {
  const acc = db.prepare('SELECT * FROM accounts WHERE id=?').get(req.params.id);
  if (!acc) return res.status(404).json({ error: 'Account not found' });
  const b = req.body || {};
  if (b.name !== undefined && !String(b.name).trim()) return res.status(400).json({ error: 'Name cannot be empty' });
  db.prepare(`UPDATE accounts SET name=?, kind=?, color=?, updated_at=datetime('now') WHERE id=?`).run(
    b.name !== undefined ? String(b.name).trim() : acc.name,
    ACCOUNT_KINDS.includes(b.kind) ? b.kind : acc.kind,
    b.color !== undefined ? b.color : acc.color,
    acc.id,
  );
  res.json(db.prepare('SELECT * FROM accounts WHERE id=?').get(acc.id));
});

app.delete('/api/accounts/:id', (req, res) => {
  db.prepare('DELETE FROM accounts WHERE id=?').run(req.params.id);
  res.json({ ok: true });
});

// ---- Debts (+ paydown payments) --------------------------------------------
app.get('/api/debts', (_req, res) => {
  const rows = db.prepare(
    `SELECT d.*, (SELECT COUNT(*) FROM debt_payments p WHERE p.debt_id = d.id) AS payment_count
     FROM debts d ORDER BY d.status != 'paid_off' DESC, d.name`,
  ).all();
  res.json(rows);
});

app.post('/api/debts', (req, res) => {
  const b = req.body || {};
  if (!b.name || !String(b.name).trim()) return res.status(400).json({ error: 'Name is required' });
  const total = Number(b.total_initial);
  const balance = Number(b.balance);
  if (!Number.isFinite(total) || total <= 0) return res.status(400).json({ error: 'Total debt must be > 0' });
  if (!Number.isFinite(balance) || balance < 0) return res.status(400).json({ error: 'Balance must be >= 0' });
  const name = String(b.name).trim();
  const monthly = Number(b.monthly_payment) || 0;

  // 1) auto-create the matching EXPENSE category "Debt: <name>" (idempotent)
  let cat = db.prepare(`SELECT id FROM categories WHERE name=? AND type='expense'`).get(`Debt: ${name}`);
  if (!cat) {
    const cid = rid();
    db.prepare(`INSERT INTO categories(id, name, type, notes) VALUES(?,?,?,?)`)
      .run(cid, `Debt: ${name}`, 'expense', `Auto-created with the “${name}” debt — monthly payments record here.`);
    cat = { id: cid };
  }

  const id = rid();
  db.prepare(
    `INSERT INTO debts(id, name, total_initial, balance, monthly_payment, interest_rate, due_day, status, notes, category_id)
     VALUES(?,?,?,?,?,?,?,?,?,?)`,
  ).run(
    id, name, total, Math.min(balance, total),
    monthly,
    Number(b.interest_rate) || 0,
    b.due_day || null, 'active', b.notes || null, cat.id,
  );

  // 2) auto-plan the monthly payment: one cell per remaining payment, starting at
  //    b.plan_start ("YYYY-MM", defaults to this month) — crosses into next years if needed.
  let planned = 0;
  if (monthly > 0 && b.plan !== false) {
    const startMonth = /^\d{4}-\d{2}$/.test(b.plan_start || '') ? b.plan_start : (() => { const n = new Date(); return `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, '0')}`; })();
    const count = Math.max(1, Math.ceil(Math.min(balance, total) / monthly)); // # of payments left
    planned = planDebtMonths(cat.id, monthly, startMonth, count);
    db.prepare('UPDATE debts SET start_month=? WHERE id=?').run(startMonth, id);
  }

  res.status(201).json({ debt: db.prepare('SELECT * FROM debts WHERE id=?').get(id), category_id: cat.id, planned_months: planned });
});

// Fill the debt's plan: `count` months of `monthly` starting at startMonth ("YYYY-MM").
// Crosses into the next years automatically — stops exactly at the last payment.
function planDebtMonths(catId, monthly, startMonth, count) {
  if (!(monthly > 0)) return 0;
  const [sy, sm] = String(startMonth).split('-').map(Number);
  if (!Number.isFinite(sy) || !(sm >= 1 && sm <= 12)) return 0;
  const upsert = db.prepare(
    `INSERT INTO budgets(category_id, year, month, amount) VALUES(?,?,?,?)
     ON CONFLICT(category_id, year, month) DO UPDATE SET amount=excluded.amount, updated_at=datetime('now')`,
  );
  let y = sy, m = sm, n = 0;
  const total = Math.min(120, Math.max(1, Math.round(count))); // safety cap: 10 years
  while (n < total) {
    upsert.run(catId, y, m, monthly);
    n++;
    if (++m > 12) { m = 1; y++; }
  }
  return n;
}

// (Re)sync a debt's plan: the app OWNS this plan, so it clears all old cells first,
// then fills exactly `remaining payments` months from start_month (across years).
function syncDebtPlan(debt) {
  if (!(debt.category_id)) return 0;
  db.prepare('DELETE FROM budgets WHERE category_id=?').run(debt.category_id);
  const monthly = Number(debt.monthly_payment) || 0;
  if (!(monthly > 0)) return 0; // no monthly amount → plan is empty
  const sm = debt.start_month || (() => { const n = new Date(); return `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, '0')}`; })();
  const count = Math.max(1, Math.ceil((Number(debt.balance) || monthly) / monthly));
  return planDebtMonths(debt.category_id, monthly, sm, count);
}

// One-time backfill: debts created BEFORE the start-month feature have no start_month.
// Re-plan them from the current month using their balance/monthly (fixes the
// "paid in November but 250 still showing in December" leftovers).
function backfillLegacyDebtPlans() {
  const rows = db.prepare(`SELECT * FROM debts WHERE category_id IS NOT NULL AND monthly_payment > 0 AND start_month IS NULL AND status IN ('active','paused')`).all();
  for (const d of rows) {
    syncDebtPlan(d);
    db.prepare('UPDATE debts SET start_month=? WHERE id=?').run(new Date().toISOString().slice(0, 7), d.id);
  }
}
backfillLegacyDebtPlans();

app.patch('/api/debts/:id', (req, res) => {
  const d = db.prepare('SELECT * FROM debts WHERE id=?').get(req.params.id);
  if (!d) return res.status(404).json({ error: 'Debt not found' });
  const b = req.body || {};
  const newName = b.name !== undefined ? String(b.name).trim() : d.name;
  db.prepare(
    `UPDATE debts SET name=?, balance=?, monthly_payment=?, interest_rate=?, due_day=?, status=?, notes=?, updated_at=datetime('now') WHERE id=?`,
  ).run(
    newName,
    b.balance !== undefined && Number.isFinite(Number(b.balance)) ? Math.max(0, Number(b.balance)) : d.balance,
    b.monthly_payment !== undefined ? Number(b.monthly_payment) || 0 : d.monthly_payment,
    b.interest_rate !== undefined ? Number(b.interest_rate) || 0 : (d.interest_rate || 0),
    'due_day' in b ? (b.due_day || null) : d.due_day,
    ['active', 'paused', 'paid_off'].includes(b.status) ? b.status : d.status,
    b.notes !== undefined ? b.notes : d.notes,
    d.id,
  );
  const updated = db.prepare('SELECT * FROM debts WHERE id=?').get(d.id);

  // keep the auto-created "Debt: X" category + this year's plan in sync
  if (d.category_id) {
    const cat = db.prepare('SELECT * FROM categories WHERE id=?').get(d.category_id);
    if (cat && /^Debt:/.test(cat.name)) {
      if (newName !== d.name) {
        db.prepare(`UPDATE categories SET name=?, updated_at=datetime('now') WHERE id=?`).run(`Debt: ${newName}`, d.category_id);
      }
      // editing the monthly amount or balance → re-plan until the last payment
      if (b.monthly_payment !== undefined || b.balance !== undefined) syncDebtPlan(updated);
    }
  } else if (updated.monthly_payment > 0) {
    // legacy debt without a category — create + link + plan it now
    const catId = ensureDebtCategory(updated);
    db.prepare('UPDATE debts SET category_id=? WHERE id=?').run(catId, d.id);
    syncDebtPlan({ ...updated, category_id: catId });
  }
  res.json(db.prepare('SELECT * FROM debts WHERE id=?').get(d.id));
});

app.delete('/api/debts/:id', (req, res) => {
  const d = db.prepare('SELECT * FROM debts WHERE id=?').get(req.params.id);
  if (!d) return res.status(404).json({ error: 'Debt not found' });
  // deleting a debt also removes its auto-created category + this year's plan cells
  // + the app-generated "Debt payment —" transactions (manual entries are kept).
  const result = { ok: true, category_deleted: false, plan_cells_removed: 0, payment_rows_removed: 0 };
  const runAll = db.transaction(() => {
    if (d.category_id) {
      const c = db.prepare('SELECT * FROM categories WHERE id=?').get(d.category_id);
      if (c && /^Debt:/.test(c.name)) {
        result.payment_rows_removed = db.prepare(`DELETE FROM transactions WHERE category_id=? AND note LIKE 'Debt payment —%'`).run(c.id).changes;
        result.plan_cells_removed = db.prepare('DELETE FROM budgets WHERE category_id=?').run(c.id).changes;
        db.prepare('DELETE FROM categories WHERE id=?').run(c.id); // sub-categories cascade
        result.category_deleted = true;
      }
    }
    db.prepare('DELETE FROM debts WHERE id=?').run(d.id); // payment history cascades
  });
  runAll();
  res.json(result);
});

app.get('/api/debts/:id/payments', (req, res) => {
  if (!db.prepare('SELECT id FROM debts WHERE id=?').get(req.params.id)) return res.status(404).json({ error: 'Debt not found' });
  res.json(db.prepare('SELECT * FROM debt_payments WHERE debt_id=? ORDER BY date DESC, created_at DESC').all(req.params.id));
});

// ---- Investments (Option B) -----------------------------------------------------
// BUY  → savings transaction into the auto category (cuts Left-to-decide)
// SELL → INCOME transaction from that category (back to L2D — the user's rule),
//        P&L computed from average cost basis when units are tracked.
function ensureInvestmentCategory(inv) {
  const cat = db.prepare(`SELECT id FROM categories WHERE name=? AND type='savings'`).get(`Investment: ${inv.name}`);
  if (cat) return cat.id;
  const cid = rid();
  db.prepare(`INSERT INTO categories(id, name, type, notes) VALUES(?,?,?,?)`)
    .run(cid, `Investment: ${inv.name}`, 'savings', `Auto-created with the “${inv.name}” investment — buys & sells record here.`);
  return cid;
}
const money0 = (v) => Math.round(v).toLocaleString();
// type-aware verb for the sell side of the card / transaction notes
const SELL_VERB = { fd: 'redeemed', mutual_fund: 'redeemed', reit: 'redeemed', bond: 'sold', other: 'taken out' };
const sellVerb = (invTypeKey) => SELL_VERB[invTypeKey] || 'sold';

// ---- SIP / auto-invest --------------------------------------------------------
// Once per month (and once on first boot), investments with sip_enabled get an
// automatic buy from Left-to-decide. Skipped gracefully when L2D is too low.
const thisMonthKey = () => new Date().toISOString().slice(0, 7); // YYYY-MM
function sipBuy(inv, amt, label) {
  const catId = inv.category_id || ensureInvestmentCategory(inv);
  if (!inv.category_id) db.prepare('UPDATE investments SET category_id=? WHERE id=?').run(catId, inv.id);
  const date = new Date().toISOString().slice(0, 10);
  db.prepare(`INSERT INTO transactions(id, date, category_id, amount, kind, note, funded_from, dest_id) VALUES(?,?,?,?,?,?,?,?)`)
    .run(rid(), date, catId, amt, 'savings', `Auto SIP — ${inv.name} (${label})`, 'left', '');
  db.prepare(`INSERT INTO investment_payments(id, investment_id, dir, amount, units, pnl, date, note) VALUES(?,?,?,?,?,?,?,?)`)
    .run(rid(), inv.id, 'buy', amt, 0, null, date, `Auto SIP (${label})`);
  db.prepare(`UPDATE investments SET value_in = value_in + ?, updated_at=datetime('now') WHERE id=?`).run(amt, inv.id);
}
// first SIP fires immediately when the feature is turned on (create/edit), then monthly at boot
function sipStartIfNew(invId, cfgObj) {
  if (!cfgObj?.sip_enabled || !(Number(cfgObj.sip_amount) > 0)) return;
  const mk = thisMonthKey();
  if (cfgObj._sipLast === mk) return; // already fired this month
  const inv = db.prepare('SELECT * FROM investments WHERE id=?').get(invId);
  if (!inv) return;
  const l2d = computeBuckets()?.left_to_decide ?? 0;
  if (l2d >= Number(cfgObj.sip_amount)) sipBuy(inv, Number(cfgObj.sip_amount), 'monthly · first');
  cfgObj._sipLast = mk; // mark either way — boot won't double-fire
  db.prepare(`UPDATE investments SET config=?, updated_at=datetime('now') WHERE id=?`).run(JSON.stringify(cfgObj), invId);
}
function runSip() {
  const mk = thisMonthKey();
  try {
    const rows = db.prepare(`SELECT * FROM investments WHERE config IS NOT NULL`).all();
    for (const inv of rows) {
      let cfg = {};
      try { cfg = JSON.parse(inv.config || '{}'); } catch { continue; }
      if (inv.archived_at) continue; // retired
      if (!cfg.sip_enabled || !(Number(cfg.sip_amount) > 0)) continue;
      if (cfg._sipLast === mk) continue; // already run this month
      const l2d = computeBuckets()?.left_to_decide ?? 0;
      if (l2d < Number(cfg.sip_amount)) { cfg._sipLast = mk; } // skip but mark (don't retry every boot)
      else {
        sipBuy(inv, Number(cfg.sip_amount), 'monthly');
        cfg._sipLast = mk;
      }
      db.prepare(`UPDATE investments SET config=?, updated_at=datetime('now') WHERE id=?`).run(JSON.stringify(cfg), inv.id);
    }
  } catch (e) { console.error('SIP run failed:', e); }
}

// manual trigger: user clicks “Run SIP now” on a card (forces this month, ignores the once-per-month flag)
app.post('/api/investments/:id/sip', (req, res) => {
  const inv = db.prepare('SELECT * FROM investments WHERE id=?').get(req.params.id);
  if (!inv) return res.status(404).json({ error: 'Investment not found' });
  let cfg = {};
  try { cfg = JSON.parse(inv.config || '{}'); } catch { /* empty */ }
  if (!cfg.sip_enabled || !(Number(cfg.sip_amount) > 0)) return res.status(400).json({ error: 'SIP is not set for this investment' });
  const l2d = computeBuckets().left_to_decide;
  const amt = Number(cfg.sip_amount);
  if (l2d < amt) return res.status(409).json({ error: `Not enough Left-to-decide (${money0(Math.max(0, l2d))} available, ${money0(amt)} needed)` });
  const catId = inv.category_id || ensureInvestmentCategory(inv);
  if (!inv.category_id) db.prepare('UPDATE investments SET category_id=? WHERE id=?').run(catId, inv.id);
  db.prepare(`INSERT INTO transactions(id, date, category_id, amount, kind, note, funded_from, dest_id) VALUES(?,?,?,?,?,?,?,?)`)
    .run(rid(), new Date().toISOString().slice(0, 10), catId, amt, 'savings', `SIP — ${inv.name} (manual)`, 'left', '');
  db.prepare(`INSERT INTO investment_payments(id, investment_id, dir, amount, units, pnl, date, note) VALUES(?,?,?,?,?,?,?,?)`)
    .run(rid(), inv.id, 'buy', amt, 0, null, new Date().toISOString().slice(0, 10), 'SIP (manual)');
  db.prepare(`UPDATE investments SET value_in = value_in + ?, updated_at=datetime('now') WHERE id=?`).run(amt, inv.id);
  cfg._sipLast = thisMonthKey();
  db.prepare(`UPDATE investments SET config=?, updated_at=datetime('now') WHERE id=?`).run(JSON.stringify(cfg), inv.id);
  res.json({ ok: true, invested: amt, investment: hydrateInv(db.prepare('SELECT * FROM investments WHERE id=?').get(inv.id)) });
});

// runs after schema init (see bottom of file)
let _sipDone = false;
function sipOnce() {
  if (_sipDone) return; _sipDone = true;
  setImmediate(runSip);
}

// config is stored as a JSON string; hydrate to an object for the client.
function hydrateInv(row) {
  if (!row) return row;
  let cfg = row.config;
  if (typeof cfg === 'string' && cfg.trim()) { try { cfg = JSON.parse(cfg); } catch { cfg = null; } }
  return { ...row, config: cfg || null };
}

app.get('/api/investments', (_req, res) => {
  const rows = db.prepare(`
    SELECT i.*,
      (SELECT COUNT(*) FROM investment_payments p WHERE p.investment_id=i.id) AS payment_count,
      (SELECT COALESCE(SUM(p.pnl),0) FROM investment_payments p
         WHERE p.investment_id=i.id AND p.dir IN ('sell','payout')) AS realized_pnl
    FROM investments i ORDER BY i.name`).all();
  res.json(rows.map(hydrateInv));
});

app.post('/api/investments', (req, res) => {
  const b = req.body || {};
  if (!b.name || !String(b.name).trim()) return res.status(400).json({ error: 'Name is required' });
  const name = String(b.name).trim();
  const catId = ensureInvestmentCategory({ name });
  const id = rid();
  const invType = b.inv_type || 'other';
  const config = b.config && typeof b.config === 'object' ? JSON.stringify(b.config) : null;
  db.prepare(`INSERT INTO investments(id, name, category_id, notes, inv_type, config) VALUES(?,?,?,?,?,?)`)
    .run(id, name, catId, b.notes || null, invType, config);
  try { sipStartIfNew(id, b.config); } catch (e) { console.error('sipStart failed:', e); }
  res.status(201).json({ investment: hydrateInv(db.prepare('SELECT * FROM investments WHERE id=?').get(id)), category_id: catId });
});

app.patch('/api/investments/:id', (req, res) => {
  const d = db.prepare('SELECT * FROM investments WHERE id=?').get(req.params.id);
  if (!d) return res.status(404).json({ error: 'Investment not found' });
  const b = req.body || {};
  const newName = b.name !== undefined ? String(b.name).trim() : d.name;
  const invType = b.inv_type !== undefined ? String(b.inv_type) : (d.inv_type || 'other');
  const config = b.config !== undefined ? (b.config && typeof b.config === 'object' ? JSON.stringify(b.config) : null) : d.config;
  db.prepare(`UPDATE investments SET name=?, notes=?, inv_type=?, config=?, updated_at=datetime('now') WHERE id=?`)
    .run(newName, b.notes !== undefined ? b.notes : d.notes, invType, config, d.id);
  if (b.archived_at !== undefined) {
    db.prepare(`UPDATE investments SET archived_at=?, updated_at=datetime('now') WHERE id=?`)
      .run(b.archived_at || null, d.id);
  }
  if (b.config !== undefined) { try { sipStartIfNew(d.id, b.config); } catch (e) { console.error('sipStart failed:', e); } }
  if (d.category_id) {
    const cat = db.prepare('SELECT * FROM categories WHERE id=?').get(d.category_id);
    if (cat && /^Investment:/.test(cat.name) && newName !== d.name) {
      db.prepare(`UPDATE categories SET name=?, updated_at=datetime('now') WHERE id=?`).run(`Investment: ${newName}`, d.category_id);
    }
  }
  res.json(hydrateInv(db.prepare('SELECT * FROM investments WHERE id=?').get(d.id)));
});

app.delete('/api/investments/:id', (req, res) => {
  const d = db.prepare('SELECT * FROM investments WHERE id=?').get(req.params.id);
  if (!d) return res.status(404).json({ error: 'Investment not found' });
  const result = { ok: true, category_deleted: false, tx_removed: 0 };
  const runAll = db.transaction(() => {
    if (d.category_id) {
      const c = db.prepare('SELECT * FROM categories WHERE id=?').get(d.category_id);
      if (c && /^Investment:/.test(c.name)) {
        result.tx_removed = db.prepare(`DELETE FROM transactions WHERE category_id=? AND (note LIKE 'Investment buy —%' OR note LIKE 'Investment sold —%')`).run(c.id).changes;
        db.prepare('DELETE FROM budgets WHERE category_id=?').run(c.id);
        db.prepare('DELETE FROM categories WHERE id=?').run(c.id); // sub-cats cascade
        result.category_deleted = true;
      }
    }
    db.prepare('DELETE FROM investments WHERE id=?').run(d.id); // payment history cascades
  });
  runAll();
  res.json(result);
});

app.get('/api/investments/:id/payments', (req, res) => {
  if (!db.prepare('SELECT id FROM investments WHERE id=?').get(req.params.id)) return res.status(404).json({ error: 'Investment not found' });
  res.json(db.prepare('SELECT * FROM investment_payments WHERE investment_id=? ORDER BY date DESC, created_at DESC').all(req.params.id));
});

app.post('/api/investments/:id/payments', (req, res) => {
  const inv = db.prepare('SELECT * FROM investments WHERE id=?').get(req.params.id);
  if (!inv) return res.status(404).json({ error: 'Investment not found' });
  const dir = req.body?.dir === 'sell' ? 'sell' : req.body?.dir === 'payout' ? 'payout' : 'buy';
  const amount = Number(req.body?.amount);
  if (!Number.isFinite(amount) || amount <= 0) return res.status(400).json({ error: 'Amount must be > 0' });
  const date = req.body?.date || new Date().toISOString().slice(0, 10);
  const units = Number(req.body?.units) || 0;
  const note = req.body?.note || null;

  const catId = inv.category_id || ensureInvestmentCategory(inv);
  if (!inv.category_id) db.prepare('UPDATE investments SET category_id=? WHERE id=?').run(catId, inv.id);

  // ---- PAYOUT: interest / coupon received — money IN as income, principal UNTOUCHED ----
  if (dir === 'payout') {
    const txId = rid();
    db.prepare(`INSERT INTO transactions(id, date, category_id, amount, kind, note, funded_from, dest_id) VALUES(?,?,?,?,?,?,?,?)`)
      .run(txId, date, catId, amount, 'income', `Interest/coupon received — ${inv.name}`, catId, '');
    const pid = rid();
    db.prepare(`INSERT INTO investment_payments(id, investment_id, dir, amount, units, pnl, date, note) VALUES(?,?,?,?,?,?,?,?)`)
      .run(pid, inv.id, 'payout', amount, 0, amount, date, note);
    return res.status(201).json({
      payment: db.prepare('SELECT * FROM investment_payments WHERE id=?').get(pid),
      investment: hydrateInv(db.prepare('SELECT * FROM investments WHERE id=?').get(inv.id)),
      tx_id: txId,
      pnl: amount, // the payout itself is pure gain
    });
  }

  // ---- P&L for a sell ---------------------------------------------------------
  const invTypeKey = inv.inv_type || 'other';
  const verb = sellVerb(invTypeKey);          // 'sold' | 'redeemed' | 'taken out'
  let pnl = null;
  if (dir === 'sell') {
    if (units > 0) {
      // unit-based (ETF/stock/crypto/gold…): automatic from average cost basis
      const bought = Number(inv.value_in) || 0;
      const unitsTotal = Number(inv.units_total) || 0;
      if (bought > 0 && unitsTotal > 0) {
        const avgCost = bought / unitsTotal;
        pnl = Math.round((amount - avgCost * Math.min(units, unitsTotal)) * 100) / 100;
      }
    } else {
      // money-based without units (FD break/redeem, MF, REIT, bond, other):
      //   • an EXPLICIT gain/loss entry always wins (your call)
      //   • otherwise FULL redemption → auto: total received − total invested
      //     e.g. FD in €500, redeemed for €600  → +€100 gain  ✅
      //   • PARTIAL take-out → no auto guess; set it yourself (or leave blank)
      const manual = req.body?.pnl !== undefined && req.body?.pnl !== null && req.body?.pnl !== '' && Number.isFinite(Number(req.body.pnl));
      if (manual) {
        pnl = Math.round(Number(req.body.pnl) * 100) / 100;
      } else {
        const remainingBefore = (Number(inv.value_in) || 0) - (Number(inv.value_out) || 0);
        if (amount >= remainingBefore && remainingBefore > 0) {
          pnl = Math.round(((Number(inv.value_out) || 0) + amount - (Number(inv.value_in) || 0)) * 100) / 100;
        }
      }
    }
  }

  // ---- money flow ------------------------------------------------------------
  let fundedFrom;
  const kind = dir === 'buy' ? 'savings' : 'income';
  fundedFrom = dir === 'buy' ? 'left' : catId;
  const txNote = dir === 'buy'
    ? `Investment buy — ${inv.name}${units ? ` (${units} units)` : ''}`
    : `Investment ${verb} — ${inv.name}${pnl !== null ? (pnl >= 0 ? ` (+${money0(pnl)} gain)` : ` (−${money0(Math.abs(pnl))} loss)`) : ''}${units ? ` (${units} units)` : ''}`;
  const txId = rid();
  db.prepare(`INSERT INTO transactions(id, date, category_id, amount, kind, note, funded_from, dest_id) VALUES(?,?,?,?,?,?,?,?)`)
    .run(txId, date, catId, amount, kind, txNote, fundedFrom, '');

  const pid = rid();
  db.prepare(`INSERT INTO investment_payments(id, investment_id, dir, amount, units, pnl, date, note) VALUES(?,?,?,?,?,?,?,?)`)
    .run(pid, inv.id, dir, amount, units, pnl, date, note);

  // update the running totals + P&L note
  const vIn = (Number(inv.value_in) || 0) + (dir === 'buy' ? amount : 0);
  const vOut = (Number(inv.value_out) || 0) + (dir === 'sell' ? amount : 0);
  const uTot = (Number(inv.units_total) || 0) + (dir === 'buy' ? units : 0);
  const uSold = (Number(inv.units_sold) || 0) + (dir === 'sell' ? units : 0);
  const pnlNote = dir === 'sell'
    ? (pnl !== null
      ? (pnl >= 0 ? `+${money0(pnl)} gain` : `−${money0(Math.abs(pnl))} loss`) + ` · last ${verb} ${date}`
      : `${verb} ${money0(amount)} on ${date} (partial — set the gain/loss yourself when you redeem)`) 
    : (inv.pnl_note || null);
  db.prepare(`UPDATE investments SET value_in=?, value_out=?, units_total=?, units_sold=?, pnl_note=?, updated_at=datetime('now') WHERE id=?`)
    .run(vIn, vOut, uTot, uSold, pnlNote, inv.id);

  res.status(201).json({
    payment: db.prepare('SELECT * FROM investment_payments WHERE id=?').get(pid),
    investment: hydrateInv(db.prepare('SELECT * FROM investments WHERE id=?').get(inv.id)),
    tx_id: txId,
    pnl,
  });
});

// accounts: dashboard strip — current balance per account (editable in Accounts)
app.post('/api/accounts/:id/balance', (req, res) => {
  const a = db.prepare('SELECT * FROM accounts WHERE id=?').get(req.params.id);
  if (!a) return res.status(404).json({ error: 'Account not found' });
  const v = Number(req.body?.balance);
  if (!Number.isFinite(v) || v < 0) return res.status(400).json({ error: 'Balance must be a number >= 0' });
  db.prepare(`UPDATE accounts SET balance=?, updated_at=datetime('now') WHERE id=?`).run(v, a.id);
  res.json(db.prepare('SELECT * FROM accounts WHERE id=?').get(a.id));
});

// ensure the "Debt: <name>" expense category exists (legacy debts created before
// auto-categories had no link) — returns the category id.
function ensureDebtCategory(debt) {
  if (debt.category_id && db.prepare('SELECT id FROM categories WHERE id=?').get(debt.category_id)) return debt.category_id;
  const name = `Debt: ${debt.name}`;
  let cat = db.prepare(`SELECT id FROM categories WHERE name=? AND type='expense'`).get(name);
  if (!cat) {
    const cid = rid();
    db.prepare(`INSERT INTO categories(id, name, type, notes) VALUES(?,?,?,?)`)
      .run(cid, name, 'expense', `Debt category for “${debt.name}”.`);
    cat = { id: cid };
  }
  db.prepare(`UPDATE debts SET category_id=? WHERE id=?`).run(cat.id, debt.id);
  return cat.id;
}

app.post('/api/debts/:id/payments', (req, res) => {
  const debt = db.prepare('SELECT * FROM debts WHERE id=?').get(req.params.id);
  if (!debt) return res.status(404).json({ error: 'Debt not found' });
  const amount = Number(req.body?.amount);
  if (!Number.isFinite(amount) || amount <= 0) return res.status(400).json({ error: 'Amount must be > 0' });
  const date = req.body?.date || new Date().toISOString().slice(0, 10);

  // a payment is REAL money going out → record it as an expense transaction
  // funded from Left-to-decide (cuts L2D + shows in Budget Tracking)
  const catId = ensureDebtCategory(debt);
  const txId = rid();
  const noteTxt = 'Debt payment — ' + debt.name + (req.body && req.body.note ? ' (' + req.body.note + ')' : '');
  db.prepare(`INSERT INTO transactions(id, date, category_id, amount, kind, note, funded_from) VALUES(?,?,?,?,?,?,?)`)
    .run(txId, date, catId, amount, 'expense', noteTxt, 'left');

  const id = rid();
  db.prepare('INSERT INTO debt_payments(id, debt_id, date, amount, note) VALUES(?,?,?,?,?)').run(id, debt.id, date, amount, req.body?.note || null);
  const newBalance = Math.max(0, debt.balance - amount);
  const status = newBalance === 0 ? 'paid_off' : debt.status;
  db.prepare(`UPDATE debts SET balance=?, status=?, updated_at=datetime('now') WHERE id=?`).run(newBalance, status, debt.id);

  if (debt.category_id) {
    if (status === 'paid_off') {
      // FULLY PAID → plan stops right after this month:
      //   "paid off in November → December shows nothing, next year nothing"
      db.prepare(`UPDATE debts SET paid_off_at=? WHERE id=?`).run(date, debt.id);
      const [yy, mm] = String(date).slice(0, 7).split('-').map(Number);
      if (Number.isFinite(yy)) {
        // keep the month it was paid in (that payment is real), clear everything after
        db.prepare('DELETE FROM budgets WHERE category_id=? AND year=? AND month>?')
          .run(debt.category_id, yy, mm || 12);
        // all later years: clear entirely
        db.prepare('DELETE FROM budgets WHERE category_id=? AND year> ?').run(debt.category_id, yy);
      }
    } else {
      // PARTIAL payment → keep planned cells up to this month (that payment is real),
      // clear everything after, then fill the REMAINING payments starting next month.
      const [py, pm] = String(date).slice(0, 7).split('-').map(Number);
      db.prepare('DELETE FROM budgets WHERE category_id=? AND year*12+month > ?')
        .run(debt.category_id, py * 12 + (pm || 1));
      const fresh = db.prepare('SELECT * FROM debts WHERE id=?').get(debt.id);
      const monthly = Number(fresh.monthly_payment) || 0;
      if (monthly > 0) {
        const count = Math.max(1, Math.ceil((Number(fresh.balance) || monthly) / monthly));
        const ny = pm === 12 ? py + 1 : py;
        const nm = pm === 12 ? 1 : pm + 1;
        planDebtMonths(debt.category_id, monthly, `${ny}-${String(nm).padStart(2, '0')}`, count);
      }
    }
  }
  res.status(201).json({
    payment: db.prepare('SELECT * FROM debt_payments WHERE id=?').get(id),
    debt: db.prepare('SELECT * FROM debts WHERE id=?').get(debt.id),
    tx_id: txId,
  });
});

// ---- Budgets (planning grid) ------------------------------------------------
app.get('/api/budgets', (req, res) => {
  const year = Number(req.query.year);
  if (!Number.isInteger(year) || year < 1900 || year > 3000) return res.status(400).json({ error: 'year is required' });
  res.json(db.prepare('SELECT * FROM budgets WHERE year=?').all(year));
});

app.put('/api/budgets', (req, res) => {
  const { category_id, year, month, amount } = req.body || {};
  if (!category_id || !Number.isInteger(year) || !(Number(month) >= 1 && Number(month) <= 12)) {
    return res.status(400).json({ error: 'category_id, year and month (1-12) are required' });
  }
  if (!db.prepare('SELECT id FROM categories WHERE id=?').get(category_id)) return res.status(400).json({ error: 'Category not found' });
  const amt = Number(amount);
  if (!Number.isFinite(amt) || amt < 0) return res.status(400).json({ error: 'amount must be a number >= 0' });
  if (amt === 0) {
    db.prepare('DELETE FROM budgets WHERE category_id=? AND year=? AND month=?').run(category_id, year, Number(month));
    return res.json({ ok: true, cleared: true });
  }
  db.prepare(
    `INSERT INTO budgets(category_id, year, month, amount) VALUES(?,?,?,?)
     ON CONFLICT(category_id, year, month) DO UPDATE SET amount=excluded.amount, updated_at=datetime('now')`,
  ).run(category_id, year, Number(month), amt);
  res.json({ ok: true });
});

app.post('/api/budgets/fill', (req, res) => {
  const { category_id, year, amount } = req.body || {};
  if (!category_id || !Number.isInteger(year)) return res.status(400).json({ error: 'category_id and year are required' });
  if (!db.prepare('SELECT id FROM categories WHERE id=?').get(category_id)) return res.status(400).json({ error: 'Category not found' });
  const amt = Number(amount);
  if (!Number.isFinite(amt) || amt < 0) return res.status(400).json({ error: 'amount must be a number >= 0' });
  if (amt === 0) {
    // Clearing a whole row — DELETE so no zero-ghost cells are left behind
    db.prepare('DELETE FROM budgets WHERE category_id=? AND year=?').run(category_id, year);
    return res.json({ ok: true, cleared: 12 });
  }
  const upsert = db.prepare(
    `INSERT INTO budgets(category_id, year, month, amount) VALUES(?,?,?,?)
     ON CONFLICT(category_id, year, month) DO UPDATE SET amount=excluded.amount, updated_at=datetime('now')`,
  );
  const tx = db.transaction((m) => upsert.run(category_id, year, m, amt));
  for (let m = 1; m <= 12; m++) tx(m);
  res.json({ ok: true, filled: 12 });
});

// ---- Budgets: copy a full year's plan (all categories + sub-categories) ----------
app.post('/api/budgets/copy', (req, res) => {
  const from = Number(req.body?.from_year);
  const to = Number(req.body?.to_year);
  if (!Number.isInteger(from) || !Number.isInteger(to)) return res.status(400).json({ error: 'from_year and to_year are required' });
  if (from === to) return res.status(400).json({ error: 'Source and target year must differ' });
  // debts must not be carried into another year when their LAST payment falls in the
  // source year (or earlier) — e.g. "debt3 ends this month" → never copied to 2027,
  // even if it's not marked paid_off yet.
  const skipCats = new Set();
  for (const d of db.prepare(`SELECT category_id, monthly_payment, balance, start_month FROM debts WHERE category_id IS NOT NULL`).all()) {
    const monthly = Number(d.monthly_payment) || 0;
    if (monthly <= 0) continue; // no monthly plan → nothing to carry
    const sm = /^\d{4}-\d{2}$/.test(d.start_month || '') ? d.start_month : (() => { const n = new Date(); return `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, '0')}`; })();
    const [sy, smm] = sm.split('-').map(Number);
    const count = Math.max(1, Math.ceil((Number(d.balance) || monthly) / monthly)); // payments left
    const lastIdx = (sy * 12 + (smm - 1)) + count - 1;                          // last payment month (absolute)
    if (Math.floor(lastIdx / 12) <= from) skipCats.add(d.category_id);
  }
  const rows = db.prepare('SELECT category_id, month, amount FROM budgets WHERE year=? AND amount > 0').all(from).filter((r) => !skipCats.has(r.category_id));
  if (!rows.length) return res.status(409).json({ error: `No plan exists in ${from} to copy from` });
  const upsert = db.prepare(
    `INSERT INTO budgets(category_id, year, month, amount) VALUES(?,?,?,?)
     ON CONFLICT(category_id, year, month) DO UPDATE SET amount=excluded.amount, updated_at=datetime('now')`,
  );
  const catOk = (id) => !!db.prepare('SELECT id FROM categories WHERE id=?').get(id);
  let copied = 0;
  const runAll = db.transaction(() => {
    for (const r of rows) {
      if (!catOk(r.category_id)) continue; // category was deleted since — skip safely
      upsert.run(r.category_id, to, r.month, r.amount);
      copied++;
    }
  });
  runAll();
  res.json({ ok: true, copied, to_year: to });
});

app.get('/api/budgets/years', (_req, res) => {
  res.json(db.prepare('SELECT year, COUNT(*) AS cells, COALESCE(SUM(amount),0) AS total FROM budgets GROUP BY year ORDER BY year DESC').all());
});

// ---- Automatic backups --------------------------------------------------------
// Full snapshots in <project>/backups/ — every 6 h + before risky actions.
// Download them from Settings → drag into MEGA. No terminal needed.
// mirrors backups.js default: <project>/backups (one level above the data dir)
const BACKUP_DIR_SAFE = path.join(path.resolve(DATA_DIR, '..'), 'backups');
app.get('/api/backups', (_req, res) => { res.json({ items: listBackups() }); });
app.post('/api/backups', (_req, res) => {
  try { const file = makeBackup('manual'); res.json({ ok: true, file }); }
  catch (e) { res.status(500).json({ error: e.message }); }
});
app.get('/api/backups/:file', (req, res) => {
  const p = backupPath(req.params.file);
  if (!fs.existsSync(p)) return res.status(404).json({ error: 'Backup not found' });
  res.setHeader('Content-Disposition', `attachment; filename="${path.basename(p)}"`);
  res.setHeader('Content-Type', path.basename(p).endsWith('.zip') ? 'application/zip' : 'application/json');
  fs.createReadStream(p).pipe(res);
});

// ---- Export / Import (FULL data — every table) ----------------------------------
// One JSON file = entire app state (categories, budgets, transactions, goals,
// accounts, investments + history, debts + payments). Wipe → import = exact restore.
app.get('/api/export', (_req, res) => {
  const data = buildExportJson();
  res.setHeader('Content-Disposition', `attachment; filename="zerotrack-export-${new Date().toISOString().slice(0, 10)}.json"`);
  res.json(data);
});

app.post('/api/import', async (req, res) => {
  // safety net: ALWAYS keep the current state before any import (so a wrong file can never destroy it)
  let safety = null;
  try { safety = makeBackup('safety'); } catch (e) { console.error('safety backup failed:', e.message); }
  let raw = req.body || {};
  // ZIP backup support: { zip_base64: "..." } → unzip, take data.json inside (the master copy)
  if (raw.zip_base64 && !Array.isArray(raw.categories)) {
    try {
      const AdmZip = (await import('adm-zip')).default;
      const zip = new AdmZip(Buffer.from(String(raw.zip_base64), 'base64'));
      const entry = zip.getEntry('data.json') || zip.getEntries().find((e) => e.entryName.endsWith('.json'));
      if (!entry) throw new Error('No data.json inside this ZIP');
      raw = JSON.parse(entry.getData().toString('utf8'));
    } catch (e) {
      return res.status(400).json({ error: 'Could not read ZIP backup: ' + e.message, safety_backup: safety });
    }
  }
  const data = raw;
  if (!Array.isArray(data.categories)) return res.status(400).json({ error: 'Not a ZeroTrack export file (JSON or our ZIP)', safety_backup: safety });
  // ID-PRESERVING restore: every row keeps its ORIGINAL id from the export.
  //   • restore into an empty (wiped) DB  → exact copy, same ids everywhere
  //   • import the SAME file twice        → upserts to identical state, zero duplicates
  //   • import into a partially-filled DB → merges by id; rows already present are not re-added
  let cats = 0, budgets = 0, debts = 0, goalsC = 0, accountsC = 0, investmentsC = 0, txsC = 0, settingsC = 0;
  const runAll = db.transaction(() => {
    // ---- categories (mains first, then subs) — upsert by original id ----------
    const catOk = (c) => c && c.id && c.name && ['income', 'expense', 'savings'].includes(c.type);
    for (const c of data.categories.filter((c) => catOk(c) && !c.parent_id)) {
      db.prepare(`INSERT INTO categories(id, name, type, parent_id, color, icon, notes) VALUES(?,?,?,?,?,?,?)
                  ON CONFLICT(id) DO UPDATE SET name=excluded.name, type=excluded.type, parent_id=NULL,
                    color=excluded.color, icon=excluded.icon, notes=excluded.notes`)
        .run(c.id, String(c.name).trim(), c.type, null, c.color ?? null, c.icon ?? null, c.notes ?? null);
      cats++;
    }
    for (const c of data.categories.filter((c) => catOk(c) && c.parent_id)) {
      if (!db.prepare(`SELECT 1 FROM categories WHERE id=?`).get(c.parent_id)) continue; // parent must be restored first
      db.prepare(`INSERT INTO categories(id, name, type, parent_id, color, icon, notes) VALUES(?,?,?,?,?,?,?)
                  ON CONFLICT(id) DO UPDATE SET name=excluded.name, type=excluded.type, parent_id=excluded.parent_id,
                    color=excluded.color, icon=excluded.icon, notes=excluded.notes`)
        .run(c.id, String(c.name).trim(), c.type, c.parent_id, c.color ?? null, c.icon ?? null, c.notes ?? null);
      cats++;
    }
    // ---- budget plan cells (upsert by category+year+month) --------------------
    for (const b of Array.isArray(data.budgets) ? data.budgets : []) {
      if (!db.prepare(`SELECT 1 FROM categories WHERE id=?`).get(b.category_id)) continue;
      if (!Number.isInteger(b.year) || !(Number(b.month) >= 1 && Number(b.month) <= 12)) continue;
      db.prepare(`INSERT INTO budgets(category_id, year, month, amount) VALUES(?,?,?,?)
                  ON CONFLICT(category_id, year, month) DO UPDATE SET amount=excluded.amount, updated_at=datetime('now')`)
        .run(b.category_id, b.year, Number(b.month), Number(b.amount) || 0);
      budgets++;
    }
    // ---- goals (upsert by original id) ----------------------------------------
    for (const g of Array.isArray(data.goals) ? data.goals : []) {
      if (!g || !g.id || !g.name) continue;
      db.prepare(`INSERT INTO goals(id, name, target_amount, status, deadline, notes, achieved_at) VALUES(?,?,?,?,?,?,?)
                  ON CONFLICT(id) DO UPDATE SET name=excluded.name, target_amount=excluded.target_amount,
                    status=excluded.status, deadline=excluded.deadline, notes=excluded.notes, achieved_at=excluded.achieved_at`)
        .run(g.id, String(g.name), Number(g.target_amount) || 0,
          g.status === 'achieved' ? 'achieved' : 'active', g.deadline ?? null, g.notes ?? null, g.achieved_at ?? null);
      goalsC++;
    }
    // ---- accounts (upsert by original id) --------------------------------------
    for (const a of Array.isArray(data.accounts) ? data.accounts : []) {
      if (!a || !a.id || !a.name) continue;
      db.prepare(`INSERT INTO accounts(id, name, kind, color, balance) VALUES(?,?,?,?,?)
                  ON CONFLICT(id) DO UPDATE SET name=excluded.name, kind=excluded.kind, color=excluded.color, balance=excluded.balance`)
        .run(a.id, String(a.name), a.kind || 'other', a.color ?? null, Number(a.balance) || 0);
      accountsC++;
    }
    // ---- debts (+ auto category + payment history) ------------------------------
    for (const d of Array.isArray(data.debts) ? data.debts : []) {
      if (!d || !d.name) continue;
      // keep the exact id when the file has one, otherwise mint a new one
      const did = d.id && typeof d.id === 'string' && d.id.length >= 8 ? d.id : rid();
      let catId = null;
      if (d.category_name) {
        const cc = db.prepare(`SELECT id FROM categories WHERE name=? AND type='expense'`).get(String(d.category_name));
        catId = cc ? cc.id : null;
      }
      db.prepare(`INSERT INTO debts(id, name, total_initial, balance, monthly_payment, interest_rate, due_day, status, notes, category_id, paid_off_at, start_month)
                  VALUES(?,?,?,?,?,?,?,?,?,?,?,?)
                  ON CONFLICT(id) DO UPDATE SET name=excluded.name, total_initial=excluded.total_initial, balance=excluded.balance,
                    monthly_payment=excluded.monthly_payment, interest_rate=excluded.interest_rate, due_day=excluded.due_day,
                    status=excluded.status, notes=excluded.notes, category_id=excluded.category_id,
                    paid_off_at=excluded.paid_off_at, start_month=excluded.start_month`)
        .run(did, String(d.name).trim(), Number(d.total_initial) || 0, Math.min(Number(d.balance) || 0, Number(d.total_initial) || 0),
          Number(d.monthly_payment) || 0, Number(d.interest_rate) || 0, d.due_day || null,
          ['active', 'paused', 'paid_off'].includes(d.status) ? d.status : 'active', d.notes ?? null, catId,
          d.paid_off_at ?? null, d.start_month ?? null);
      // payment history — delete-then-insert for an exact copy (safe: same debt id = same file)
      db.prepare(`DELETE FROM debt_payments WHERE debt_id=?`).run(did);
      for (const p of Array.isArray(d.payments) ? d.payments : []) {
        db.prepare(`INSERT INTO debt_payments(id, debt_id, date, amount, note) VALUES(?,?,?,?,?)`)
          .run(rid(), did, p.date || new Date().toISOString().slice(0, 10), Number(p.amount) || 0, p.note ?? null);
      }
      debts++;
    }
    // ---- investments (+ buy/sell/payout history) — upsert by original id --------
    for (const i of Array.isArray(data.investments) ? data.investments : []) {
      if (!i || !i.id || !i.name) continue;
      db.prepare(`INSERT INTO investments(id, name, category_id, value_in, value_out, units_total, units_sold, inv_type, config, notes, pnl_note, archived_at)
                  VALUES(?,?,?,?,?,?,?,?,?,?,?,?)
                  ON CONFLICT(id) DO UPDATE SET name=excluded.name, category_id=excluded.category_id, value_in=excluded.value_in,
                    value_out=excluded.value_out, units_total=excluded.units_total, units_sold=excluded.units_sold,
                    inv_type=excluded.inv_type, config=excluded.config, notes=excluded.notes, pnl_note=excluded.pnl_note, archived_at=excluded.archived_at`)
        .run(i.id, String(i.name), i.category_id ?? null, Number(i.value_in) || 0, Number(i.value_out) || 0,
          Number(i.units_total) || 0, Number(i.units_sold) || 0, i.inv_type || 'other',
          i.config ? (typeof i.config === 'string' ? i.config : JSON.stringify(i.config)) : null,
          i.notes ?? null, i.pnl_note ?? null, i.archived_at ?? null);
      // payments: exact copy (clear + reinsert) so history always matches the file
      db.prepare(`DELETE FROM investment_payments WHERE investment_id=?`).run(i.id);
      for (const p of Array.isArray(i.payments) ? i.payments : []) {
        const dir = ['buy', 'sell', 'payout'].includes(p.dir) ? p.dir : 'buy';
        db.prepare(`INSERT INTO investment_payments(id, investment_id, dir, amount, units, pnl, date, note) VALUES(?,?,?,?,?,?,?,?)`)
          .run(typeof p.id === 'string' && p.id.length >= 8 ? p.id : rid(), i.id, dir,
            Number(p.amount) || 0, Number(p.units) || 0, p.pnl == null ? null : Number(p.pnl),
            p.date || new Date().toISOString().slice(0, 10), p.note ?? null);
      }
      investmentsC++;
    }
    // ---- transactions (full history — upsert by original id) --------------------
    // The export is self-contained: every referenced id (category / goal / account /
    // pool) was restored above with its ORIGINAL id, so we write the exact values back.
    const fk = (v) => (v ? v : null); // '' or undefined → NULL (FK columns)
    const str = (v) => (v == null ? '' : v); // plain text reference columns
    for (const t of Array.isArray(data.transactions) ? data.transactions : []) {
      if (!t || !t.id || !t.kind || !t.date) continue;
      db.prepare(`INSERT INTO transactions(id, date, effective_date, category_id, account_id, amount, kind, note, goal_id, funded_from, dest_id, is_transfer)
                  VALUES(?,?,?,?,?,?,?,?,?,?,?,?)
                  ON CONFLICT(id) DO UPDATE SET date=excluded.date, effective_date=excluded.effective_date, category_id=excluded.category_id,
                    account_id=excluded.account_id, amount=excluded.amount, kind=excluded.kind, note=excluded.note,
                    goal_id=excluded.goal_id, funded_from=excluded.funded_from, dest_id=excluded.dest_id, is_transfer=excluded.is_transfer`)
        .run(t.id, t.date, fk(t.effective_date), fk(t.category_id), fk(t.account_id),
          Number(t.amount) || 0, ['income', 'expense', 'savings'].includes(t.kind) ? t.kind : 'expense',
          t.note ?? null, fk(t.goal_id), str(t.funded_from), str(t.dest_id), t.is_transfer ? 1 : 0);
      txsC++;
    }

    // app settings (theme, currency, name) — part of a complete restore
    const setUpsert = db.prepare(`INSERT INTO settings(key, value) VALUES(?,?)
        ON CONFLICT(key) DO UPDATE SET value=excluded.value`);
    if (data.settings && typeof data.settings === 'object') {
      for (const [k, v] of Object.entries(data.settings)) {
        setUpsert.run(String(k), String(v));
        settingsC++;
      }
    }
  });
  runAll();
  res.json({ ok: true,
    categories_restored: cats, budgets_restored: budgets, debts_restored: debts,
    goals_restored: goalsC, accounts_restored: accountsC,
    investments_restored: investmentsC, transactions_restored: txsC,
    settings_restored: settingsC,
    safety_backup: safety });
});

// ---- Transactions -------------------------------------------------------------
const KINDS = ['income', 'expense', 'savings'];

function txWithMeta(id) {
  return db.prepare(
    `SELECT t.*, c.name AS category_name, c.type AS category_type, cp.name AS parent_category_name, a.name AS account_name,
            g.name AS goal_name,
            bucketLabel(json_object('kind',t.kind,'cat',c.name,'goal',g.name,'src',fc.name)) AS bucket_label
     FROM transactions t
     LEFT JOIN categories c ON c.id = t.category_id
     LEFT JOIN accounts a ON a.id = t.account_id
     LEFT JOIN categories cp ON cp.id = c.parent_id
     LEFT JOIN goals g ON g.id = t.goal_id
     LEFT JOIN categories fc ON fc.id = t.funded_from
     LEFT JOIN goals fg ON fg.id = t.funded_from
     WHERE t.id=?`,
  ).get(id);
}

function effDate(t) {
  return t.effective_date || t.date;
}

app.get('/api/transactions', (req, res) => {
  const from = req.query.from, to = req.query.to; // YYYY-MM-DD inclusive, optional
  const goalId = typeof req.query.goal_id === 'string' ? req.query.goal_id : null;
  const BASE_SELECT = `SELECT t.*, c.name AS category_name, c.type AS category_type, a.name AS account_name,
        g.name AS goal_name,
        bucketLabel(json_object('kind',t.kind,'cat',c.name,'goal',g.name,'src',fc.name)) AS bucket_label
       FROM transactions t LEFT JOIN categories c ON c.id=t.category_id LEFT JOIN accounts a ON a.id=t.account_id
       LEFT JOIN goals g ON g.id=t.goal_id
       LEFT JOIN categories fc ON fc.id = t.funded_from
       LEFT JOIN goals fg ON fg.id = t.funded_from`;
  let rows;
  // A shifted (late) income "counts for" its effective month — so the period
  // filter and ordering use COALESCE(effective_date, date): a Nov row shifted to
  // Dec shows up in December's view and disappears from November's.
  const EFF = `COALESCE(t.effective_date, t.date)`;
  if (from && to) {
    rows = db.prepare(
      BASE_SELECT + ` WHERE ${EFF} BETWEEN ? AND ? ${goalId ? 'AND t.goal_id=?' : ''} ORDER BY ${EFF}, t.created_at`,
    ).all(goalId ? [from, to, goalId] : [from, to]);
  } else {
    rows = db.prepare(
      BASE_SELECT + ` WHERE ${goalId ? 't.goal_id=?' : '1=1'} ORDER BY ${EFF}, t.created_at`,
    ).all(goalId ? [goalId] : []);
  }
  // running balance of LEFT-TO-DECIDE (cash you can still spend).
  // Uses the SAME "where did the money come from" rules as computeBuckets,
  // so a spend that came FROM a goal/pool does not reduce this cash number —
  // it reduces that pool instead. All-time view therefore ends exactly at the
  // true L2D shown in the header / Dashboard (the two can never disagree).
  const l2dDelta = (r) => {
    const fromLeft = !r.funded_from || r.funded_from === 'left';
    if (r.kind === 'income') return r.amount;                                  // cash appears (also pool→cash returns)
    if (r.kind === 'savings') return fromLeft ? -r.amount : 0;                 // savings cut cash only when taken OUT of cash
    return (r.goal_id || !fromLeft) ? 0 : -r.amount;                           // expense cuts cash only if paid from cash
  };
  let bal = 0;
  if (from) {
    bal = db.prepare(
      `SELECT COALESCE(SUM(CASE
         WHEN kind='income' THEN amount
         WHEN kind='savings' THEN CASE WHEN COALESCE(funded_from,'') IN ('','left') THEN -amount ELSE 0 END
         WHEN goal_id IS NOT NULL OR COALESCE(funded_from,'') NOT IN ('','left') THEN 0
         ELSE -amount END),0) AS b FROM transactions WHERE COALESCE(effective_date, date) < ?`,
    ).get(from).b;
  }
  for (const r of rows) {
    bal += l2dDelta(r);
    r.running_balance = Math.round(bal * 100) / 100;
  }
  res.json(rows);
});

app.post('/api/transactions', (req, res) => {
  const b = req.body || {};
  if (!b.date || !KINDS.includes(b.kind)) {
    return res.status(400).json({ error: 'date and kind (income|expense|savings) are required' });
  }
  const amount = Number(b.amount);
  if (!Number.isFinite(amount) || amount <= 0) return res.status(400).json({ error: 'amount must be > 0' });
  // category_id is OPTIONAL for goal/pool entries (they belong to a goal or a pool, not a category).
  let categoryId = null;
  if (b.category_id) {
    if (!db.prepare('SELECT id FROM categories WHERE id=?').get(b.category_id)) return res.status(400).json({ error: 'Category not found' });
    categoryId = b.category_id;
  }
  // funded_from: 'left' (unassigned income) or a savings-pool category id. Validate it exists.
  let fundedFrom = b.funded_from || 'left';
  if (fundedFrom !== 'left' && !db.prepare('SELECT id FROM categories WHERE id=?').get(fundedFrom)) {
    return res.status(400).json({ error: 'That funding source (pool) was not found' });
  }
  let goalId = null;
  if (b.goal_id) {
    const g = db.prepare('SELECT id, status, target_amount FROM goals WHERE id=?').get(b.goal_id);
    if (!g) return res.status(400).json({ error: 'Goal not found' });
    if (g.status !== 'active') return res.status(409).json({ error: 'That goal is already closed — pick an active goal or remove the link' });
    // a contribution can't push a goal past its target → tell the client the max allowed
    if (b.kind === 'savings') {
      const done = Math.min(g.target_amount, db.prepare(`SELECT COALESCE(SUM(amount),0) s FROM transactions WHERE goal_id=? AND kind='savings'`).get(g.id).s);
      const remaining = Math.max(0, Math.round((g.target_amount - done) * 100) / 100);
      if (amount > remaining + 0.005) {
        return res.status(409).json({ error: `That's more than the goal still needs — max you can add is ${remaining}.`, max_allowed: remaining, goal_id: g.id });
      }
    }
    goalId = g.id;
  }
  const id = rid();
  db.prepare(
    `INSERT INTO transactions(id, date, effective_date, category_id, account_id, amount, kind, note, goal_id, funded_from)
     VALUES(?,?,?,?,?,?,?,?,?,?)`,
  ).run(id, b.date, b.effective_date || null, categoryId, b.account_id || null, amount, b.kind, b.note || null, goalId, fundedFrom);
  res.status(201).json(txWithMeta(id));
});

app.patch('/api/transactions/:id', (req, res) => {
  const t = db.prepare('SELECT * FROM transactions WHERE id=?').get(req.params.id);
  if (!t) return res.status(404).json({ error: 'Transaction not found' });
  const b = req.body || {};
  db.prepare(
    `UPDATE transactions SET date=?, effective_date=?, category_id=?, account_id=?, amount=?, kind=?, note=?, goal_id=?, updated_at=datetime('now') WHERE id=?`,
  ).run(
    b.date || t.date,
    'effective_date' in b ? b.effective_date : t.effective_date,
    b.category_id || t.category_id,
    'account_id' in b ? b.account_id : t.account_id,
    b.amount !== undefined && Number.isFinite(Number(b.amount)) && Number(b.amount) > 0 ? Number(b.amount) : t.amount,
    KINDS.includes(b.kind) ? b.kind : t.kind,
    b.note !== undefined ? b.note : t.note,
    'goal_id' in b ? (b.goal_id || null) : t.goal_id,
    t.id,
  );
  res.json(txWithMeta(t.id));
});

app.delete('/api/transactions/:id', (req, res) => {
  db.prepare('DELETE FROM transactions WHERE id=?').run(req.params.id);
  res.json({ ok: true });
});

// ---- Wipe everything (Settings → Danger zone) --------------------------------
// Deletes all user data but KEEPS settings + the database file, so the app keeps
// working with a clean slate. Requires confirm === 'ZERO TRACK'.
app.post('/api/wipe', (req, res) => {
  if ((req.body || {}).confirm !== 'ZERO TRACK') {
    return res.status(400).json({ error: 'Type ZERO TRACK to confirm' });
  }
  // safety net: wipe NEVER destroys the last good state
  let safety = null;
  try { safety = makeBackup('safety'); } catch (e) { console.error('safety backup failed:', e.message); }
  db.exec(`
    DELETE FROM transactions;
    DELETE FROM budgets;
    DELETE FROM debts;
    DELETE FROM debt_payments;
    DELETE FROM goals;
    DELETE FROM investments;
    DELETE FROM investment_payments;
    DELETE FROM accounts;
    DELETE FROM categories;
  `);
  res.json({ ok: true, safety_backup: safety, wiped: ['transactions', 'budgets', 'debts', 'debt_payments', 'goals', 'investments', 'investment_payments', 'accounts', 'categories'] });
});

// Shift the effective month by `by` months (1 = late income → next month; 0 = clear)
app.post('/api/transactions/:id/shift', (req, res) => {
  const t = db.prepare('SELECT * FROM transactions WHERE id=?').get(req.params.id);
  if (!t) return res.status(404).json({ error: 'Transaction not found' });
  const by = Number(req.body?.by ?? 1);
  if (!Number.isInteger(by)) return res.status(400).json({ error: 'by must be an integer' });
  if (by === 0) {
    db.prepare(`UPDATE transactions SET effective_date=NULL, updated_at=datetime('now') WHERE id=?`).run(t.id);
    return res.json(txWithMeta(t.id));
  }
  const d = new Date(`${t.date}T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + by);
  const iso = d.toISOString().slice(0, 10);
  db.prepare(`UPDATE transactions SET effective_date=?, updated_at=datetime('now') WHERE id=?`).run(iso, t.id);
  res.json(txWithMeta(t.id));
});

// ---- Money buckets (single source of truth for L2D / pools / goals) -----------
// Buckets:
//   left-to-decide  : unassigned income — the "money I can still spend or save"
//   pool <cat>      : a savings pool under a savings category (House, Money Bank…)
//   goal <id>       : a labeled target (New Phone, PC budget…) with a target
//
// A transaction is one of three moves:
//   • INCOME    = money appears in L2D (salary) OR returns from a bucket
//                 (carries a source: goal_id  → came from that goal;
//                  funded_from=pool-id        → came from that pool)
//   • SAVINGS   = money moves INTO a bucket:
//                 destination = goal_id ? goal : pool(category_id)
//                 source      = funded_from ('left' | pool-id)
//   • EXPENSE   = money LEAVES the system (a real spend). Source bucket =
//                 goal_id ? goal : pool(funded_from) — and it reduces totals.
const r2 = (v) => Math.round(v * 100) / 100;

function computeBuckets() {
  const txs = db.prepare(`SELECT kind, amount, category_id, goal_id, COALESCE(funded_from,'left') ff FROM transactions`).all();
  const poolNet = new Map();          // pool catId -> net balance
  const gContrib = new Map();         // goalId -> total contributions in (never decreases)
  const gSpent   = new Map();         // goalId -> money spent FROM the goal
  const gReturned= new Map();         // goalId -> money returned from goal → L2D
  let l2dNet = 0;

  for (const t of txs) {
    const a = t.amount;
    if (t.kind === 'income') {
      l2dNet += a;                                            // money is now in L2D
      if (t.goal_id) gReturned.set(t.goal_id, (gReturned.get(t.goal_id) || 0) + a);
      else if (t.ff !== 'left') poolNet.set(t.ff, (poolNet.get(t.ff) || 0) - a); // return from pool
    } else if (t.kind === 'savings') {
      const destGoal = t.goal_id;
      const destPool = !t.goal_id ? t.category_id : null;
      const src = t.ff;
      if (destGoal) gContrib.set(destGoal, (gContrib.get(destGoal) || 0) + a);
      else if (destPool) poolNet.set(destPool, (poolNet.get(destPool) || 0) + a);
      if (src === 'left') l2dNet -= a;
      else poolNet.set(src, (poolNet.get(src) || 0) - a);
    } else { // expense — real spending
      if (t.goal_id) gSpent.set(t.goal_id, (gSpent.get(t.goal_id) || 0) + a);
      else if (t.ff !== 'left') poolNet.set(t.ff, (poolNet.get(t.ff) || 0) - a);
      else l2dNet -= a;
    }
  }

  const catName = new Map();
  for (const c of db.prepare('SELECT id, name FROM categories').all()) catName.set(c.id, c.name);

  const poolList = Array.from(poolNet.keys()).map((id) => ({
    id, name: catName.get(id) || 'Pool', balance: r2(poolNet.get(id)),
  })).sort((a, b) => (b.balance - a.balance) || a.name.localeCompare(b.name));

  const goalList = [];
  for (const g of db.prepare('SELECT id, name, target_amount, status FROM goals').all()) {
    const contrib = r2(gContrib.get(g.id) || 0);
    const spent   = r2(gSpent.get(g.id) || 0);
    const returned= r2(gReturned.get(g.id) || 0);
    // TRUE contents right now: running balance +in −out (floor 0). After a Return
    // this drops to 0 — the card, bar and totals all reflect "money actually in it".
    const remaining = Math.max(0, r2(contrib - spent - returned));
    goalList.push({ id: g.id, name: g.name, target: g.target_amount, status: g.status,
      saved: remaining, remaining, spent, returned, balance: remaining });
  }
  goalList.sort((a, b) => (b.saved - a.saved) || a.name.localeCompare(b.name));

  const totalSaved = poolList.reduce((s, p) => s + Math.max(0, p.balance), 0)
                  + goalList.reduce((s, g) => s + g.remaining, 0);

  return { left_to_decide: r2(Math.max(0, l2dNet)), pools: poolList, goals: goalList, total_savings: r2(totalSaved) };
}

app.get('/api/buckets', (_req, res) => {
  res.json(computeBuckets());
});

// Move money between any two buckets. The client decides from/to; we translate
// into the correct transaction (kind + category + goal + funded_from) and guard
// against draining a bucket that doesn't have enough.
app.post('/api/buckets/move', (req, res) => {
  const b = req.body || {};
  const amt = Number(b.amount);
  if (!Number.isFinite(amt) || amt <= 0) return res.status(400).json({ error: 'amount must be > 0' });
  const from = b.from === 'left' ? 'left' : String(b.from);
  const to = (b.to && typeof b.to === 'object') ? b.to : { type: 'left', id: null };
  const date = b.date || new Date().toISOString().slice(0, 10);

  // helper: bucket balance — validate against what the UI sees (computeBuckets)
  const bucketsNow = computeBuckets();
  const balOf = (bucketId) => {
    if (bucketId === 'left') return null; // no hard limit on L2D
    const p = bucketsNow.pools.find((x) => x.id === bucketId);
    if (p) return p.balance;
    const g0 = bucketsNow.goals.find((x) => x.id === bucketId);
    if (g0) return g0.remaining;
    return null;
  };

  const balFrom = balOf(from);
  if (balFrom !== null && amt > balFrom + 0.005) {
    return res.status(409).json({ error: `That bucket doesn't hold that much — max you can move is ${r2(Math.max(0, balFrom))}.`, max_allowed: Math.max(0, r2(balFrom)) });
  }

  const insertTx = (o) => {
    const id = rid();
    db.prepare(`INSERT INTO transactions(id,date,effective_date,category_id,account_id,amount,kind,note,goal_id,funded_from)
                VALUES(?,?,?,?,?,?,?,?,?,?)`).run(
      id, date, null, o.category || null, null, r2(o.amount), o.kind, o.note || null, o.goal || null, o.ff || 'left');
    return id;
  };

  // TRUE running balance of a goal bucket: +contributions −spent−returned (floor 0).
  const goalBalance = (gid) => {
    const contrib = db.prepare(`SELECT COALESCE(SUM(amount),0) s FROM transactions WHERE goal_id=? AND kind='savings'`).get(gid).s;
    const out     = db.prepare(`SELECT COALESCE(SUM(amount),0) s FROM transactions WHERE goal_id=? AND kind IN ('expense','income')`).get(gid).s;
    return Math.max(0, r2(contrib - out));
  };
  // how much more a goal can ACCEPT = target − current contents (never negative)
  const goalRoom = (gid) => {
    const g = db.prepare('SELECT id,target_amount FROM goals WHERE id=?').get(gid);
    if (!g) return null;
    return Math.max(0, r2(g.target_amount - goalBalance(gid)));
  };

  // translate the move
  if (from === 'left' && to.type === 'goal') {
    // L2D → goal = contribution (capped at remaining room)
    const g = db.prepare('SELECT id,name,target_amount,status FROM goals WHERE id=?').get(to.id);
    if (!g) return res.status(404).json({ error: 'Goal not found' });
    if (g.status !== 'active') return res.status(409).json({ error: 'That goal is closed — pick an active goal' });
    const remaining = goalRoom(to.id);
    if (amt > remaining + 0.005) {
      return res.status(409).json({ error: `“${g.name}” can only take ${r2(remaining)} more — max you can add is ${r2(remaining)}.`, max_allowed: r2(remaining), goal_id: g.id });
    }
    const id = insertTx({ kind: 'savings', amount: amt, goal: g.id, note: `Saved toward ${g.name} (from Left to decide)` });
    return res.status(201).json({ ok: true, moved: r2(amt), tx_id: id });
  }
  if (from === 'left' && to.type === 'pool') {
    // L2D → pool = savings into that pool (no goal)
    const c = db.prepare('SELECT id,name,type FROM categories WHERE id=?').get(to.id);
    if (!c || c.type !== 'savings') return res.status(400).json({ error: 'Pick a savings pool as destination' });
    const id = insertTx({ kind: 'savings', amount: amt, category: c.id, note: `Set aside into “${c.name}” (from Left to decide)` });
    return res.status(201).json({ ok: true, moved: r2(amt), tx_id: id });
  }
  if (from !== 'left' && to.type === 'goal') {
    // pool → goal = move savings out of pool into goal
    const p = db.prepare('SELECT id,name,type FROM categories WHERE id=?').get(from);
    if (!p || p.type !== 'savings') return res.status(400).json({ error: 'Source must be a savings pool' });
    const g = db.prepare('SELECT id,name,target_amount,status FROM goals WHERE id=?').get(to.id);
    if (!g) return res.status(404).json({ error: 'Goal not found' });
    if (g.status !== 'active') return res.status(409).json({ error: 'That goal is closed — pick an active goal' });
    const remaining = goalRoom(to.id);
    if (amt > remaining + 0.005) {
      return res.status(409).json({ error: `“${g.name}” can only take ${r2(remaining)} more — max you can add is ${r2(remaining)}.`, max_allowed: r2(remaining), goal_id: g.id });
    }
    const id = insertTx({ kind: 'savings', amount: amt, goal: g.id, ff: p.id, note: `Moved into goal “${g.name}” (from “${p.name}” pool)` });
    return res.status(201).json({ ok: true, moved: r2(amt), tx_id: id });
  }
  if (from !== 'left' && to.type === 'pool') {
    // pool A → pool B = ONE move: savings tx with destination = B, source = A
    // (computeBuckets reads funded_from as the source, so A −amt, B +amt, L2D untouched)
    const pA = db.prepare('SELECT id,name,type FROM categories WHERE id=?').get(from);
    if (!pA || pA.type !== 'savings') return res.status(400).json({ error: 'Source must be a savings pool' });
    const pB = db.prepare('SELECT id,name,type FROM categories WHERE id=?').get(to.id);
    if (!pB || pB.type !== 'savings') return res.status(400).json({ error: 'Destination must be a savings pool' });
    if (from === to.id) return res.status(400).json({ error: 'Same pool on both sides — nothing to move' });
    const id = insertTx({ kind: 'savings', amount: amt, category: pB.id, ff: pA.id, note: `Moved from “${pA.name}” into “${pB.name}” pool` });
    return res.status(201).json({ ok: true, moved: r2(amt), tx_id: id });
  }
  if (to && to.type === 'spend') {
    // SPEND: money leaves the system as a real expense (reduces total savings).
    //   from goal → "Spent on <goal>" (optionally tagged with an expense category)
    //   from pool → expense in that category, funded_from = pool (pool goes down)
    let catId = null;
    if (b.category_id) {
      const c = db.prepare('SELECT id,name,type FROM categories WHERE id=?').get(b.category_id);
      if (!c || c.type !== 'expense') return res.status(400).json({ error: 'Pick an expense category for this spend' });
      catId = c.id;
    }
    if (from === 'left') {
      const id = insertTx({ kind: 'expense', amount: amt, category: catId, note: b.note || undefined });
      return res.status(201).json({ ok: true, moved: r2(amt), tx_id: id });
    }
    const gsrc = db.prepare('SELECT id,name FROM goals WHERE id=?').get(from);
    if (gsrc) {
      const id = insertTx({ kind: 'expense', amount: amt, category: catId, goal: from, note: `Spent on “${gsrc.name}”` });
      return res.status(201).json({ ok: true, moved: r2(amt), tx_id: id, bucket: 'goal' });
    }
    const psrc = db.prepare('SELECT id,name,type FROM categories WHERE id=?').get(from);
    if (psrc && psrc.type === 'savings') {
      const cname = catId ? db.prepare('SELECT name FROM categories WHERE id=?').get(catId).name : null;
      const id = insertTx({ kind: 'expense', amount: amt, category: catId, ff: from, note: `Paid ${cname ? `“${cname}”` : 'an expense'} from the “${psrc.name}” pool` });
      return res.status(201).json({ ok: true, moved: r2(amt), tx_id: id, bucket: 'pool' });
    }
    return res.status(400).json({ error: 'Unknown source bucket' });
  }
  if (from !== 'left' && to.type === 'left') {
    // pool/goal → L2D = income entry that references the source bucket
    let srcName;
    if (db.prepare('SELECT name FROM categories WHERE id=?').get(from)) {
      srcName = db.prepare('SELECT name FROM categories WHERE id=?').get(from).name;
    } else if (db.prepare('SELECT name FROM goals WHERE id=?').get(from)) {
      srcName = db.prepare('SELECT name FROM goals WHERE id=?').get(from).name;
      // income + goal_id = return from goal
      const id = insertTx({ kind: 'income', amount: amt, goal: from, note: `Returned to Left-to-decide (from goal “${srcName}”)` });
      return res.status(201).json({ ok: true, moved: r2(amt), tx_id: id });
    } else {
      return res.status(400).json({ error: 'Unknown source bucket' });
    }
    const id = insertTx({ kind: 'income', amount: amt, ff: from, note: `Returned to Left-to-decide (from “${srcName}” pool)` });
    return res.status(201).json({ ok: true, moved: r2(amt), tx_id: id });
  }
  if (from === 'left' && to.type === 'left') {
    return res.status(400).json({ error: 'Same bucket on both sides — nothing to move' });
  }
  return res.status(400).json({ error: 'Unsupported move' });
});

app.get('/api/summary', (_req, res) => {
  const b = computeBuckets();
  // "total_saved" = lifetime amount set aside across pools + goals (best-effort legacy field).
  const totalSaved = r2(b.pools.reduce((s, p) => s + Math.max(0, p.balance), 0) + b.goals.reduce((s, g) => s + Math.max(0, g.balance), 0));
  res.json({ total_saved: totalSaved, spent_from_pools: r2(Math.max(0, totalSaved - b.total_savings)), savings_pool: r2(b.total_savings) });
});

// ---- Goals (savings targets: PC, house, emergency fund…) ----------------------
// Money flow:
//   savings tx with goal_id  → contribution (+)
//   expense tx with goal_id  → withdrawal from that pool (−), e.g. GPU bought from PC savings
//   progress = Σ(savings→goal) − Σ(expenses from goal)
function goalWithFlow(id) {
  const g = db.prepare('SELECT * FROM goals WHERE id=?').get(id);
  if (!g) return null;
  const contrib  = db.prepare(`SELECT COALESCE(SUM(amount),0) s FROM transactions WHERE goal_id=? AND kind='savings'`).get(id).s;
  const withdraw = db.prepare(`SELECT COALESCE(SUM(amount),0) s FROM transactions WHERE goal_id=? AND kind='expense'`).get(id).s;
  // money returned from this goal to Left-to-decide
  const returned = db.prepare(`SELECT COALESCE(SUM(amount),0) s FROM transactions WHERE goal_id=? AND kind='income'`).get(id).s;
  // CURRENT CONTENTS of the bucket: +in −out (floor 0).
  // After a Return or Spend-all this is 0 → card reads "0 saved of X", bar empty.
  // (Same formula as computeBuckets in /api/buckets — the two endpoints can never disagree.)
  const r2 = (v) => Math.round(v * 100) / 100;
  const balanceNow = Math.max(0, r2(contrib - withdraw - returned));
  const saved = balanceNow;             // "saved" on the card = what's in it NOW
  const spendable = balanceNow;         // what Return/Spend-all can move
  // pace: average monthly contribution since the first saving into this pool
  const first = db.prepare(`SELECT MIN(date) d FROM transactions WHERE goal_id=? AND kind='savings'`).get(id).d;
  let pace = 0, months_elapsed = 0;
  if (first && contrib > 0) {
    const f = new Date(`${first}T00:00:00Z`); const n = new Date();
    months_elapsed = Math.max(1, (n.getUTCFullYear() - f.getUTCFullYear()) * 12 + (n.getUTCMonth() - f.getUTCMonth()));
    pace = Math.round((contrib / months_elapsed) * 100) / 100;
  }
  const rr = (v) => Math.round(v * 100) / 100;
  // how much MORE this goal can accept — target minus current contents
  const room = Math.max(0, rr(g.target_amount - balanceNow));
  return { ...g, saved: Math.max(0, saved), contributed: contrib, withdrawn: withdraw, returned: rr(returned), spendable: rr(spendable), room, first_saved_at: first, months_elapsed, pace };
}

app.get('/api/goals', (_req, res) => {
  // NOTE: wrap in an arrow — Array.map passes (el, index) and better-sqlite3 would
  // choke on the extra index parameter ("Too few parameter values").
  const rows = db.prepare('SELECT * FROM goals ORDER BY created_at DESC').all().map((r) => goalWithFlow(r.id));
  // Lifetime counter: when a goal is closed as achieved, its TARGET value counts
  // (your spec: "mark the goal as 100% achieved, add its value to Total Money Saved Lifetime").
  const lifetime = db.prepare(`SELECT COALESCE(SUM(target_amount),0) AS v FROM goals WHERE status='achieved'`).get().v;
  res.json({ goals: rows, total_saved_lifetime: Math.round(lifetime * 100) / 100 });
});

app.post('/api/goals', (req, res) => {
  const b = req.body || {};
  const name = String(b.name || '').trim();
  const target = Number(b.target_amount);
  if (!name) return res.status(400).json({ error: 'Goal name is required' });
  if (!Number.isFinite(target) || target <= 0) return res.status(400).json({ error: 'Target amount must be > 0' });
  const id = rid();
  db.prepare('INSERT INTO goals(id, name, target_amount, deadline, notes) VALUES(?,?,?,?,?)')
    .run(id, name, target, b.deadline || null, b.notes || null);
  res.status(201).json(goalWithFlow(id));
});

app.patch('/api/goals/:id', (req, res) => {
  const g = db.prepare('SELECT * FROM goals WHERE id=?').get(req.params.id);
  if (!g) return res.status(404).json({ error: 'Goal not found' });
  const b = req.body || {};
  if (b.name !== undefined && !String(b.name).trim()) return res.status(400).json({ error: 'Name cannot be empty' });
  db.prepare(
    `UPDATE goals SET name=?, target_amount=?, deadline=?, notes=?, updated_at=datetime('now') WHERE id=?`,
  ).run(
    b.name !== undefined ? String(b.name).trim() : g.name,
    b.target_amount !== undefined && Number.isFinite(Number(b.target_amount)) && Number(b.target_amount) > 0 ? Number(b.target_amount) : g.target_amount,
    'deadline' in b ? (b.deadline || null) : g.deadline,
    b.notes !== undefined ? b.notes : g.notes,
    g.id,
  );
  res.json(goalWithFlow(g.id));
});

// Close as achieved: the withdrawal (expense) that used its funds counts into the lifetime counter.
app.post('/api/goals/:id/close', (req, res) => {
  const g = db.prepare('SELECT * FROM goals WHERE id=?').get(req.params.id);
  if (!g) return res.status(404).json({ error: 'Goal not found' });
  if (g.status === 'achieved') return res.json(goalWithFlow(g.id));
  const flow = goalWithFlow(g.id);
  db.prepare(`UPDATE goals SET status='achieved', achieved_at=datetime('now'), updated_at=datetime('now') WHERE id=?`).run(g.id);
  // closed_value = what the pool actually funded (withdrawals); lifetime uses target_amount.
  res.json({ ...goalWithFlow(g.id), closed_value: Math.max(0, Math.round((flow.withdrawn || 0) * 100) / 100) });
});

app.delete('/api/goals/:id', (req, res) => {
  const g = db.prepare('SELECT id FROM goals WHERE id=?').get(req.params.id);
  if (!g) return res.status(404).json({ error: 'Goal not found' });
  // transactions keep their history but unlink (ON DELETE SET NULL also guards)
  db.prepare('UPDATE transactions SET goal_id=NULL WHERE goal_id=?').run(g.id);
  db.prepare('DELETE FROM goals WHERE id=?').run(g.id);
  res.json({ ok: true });
});

// ---- CSV export / import ------------------------------------------------------
app.get('/api/transactions.csv', (req, res) => {
  const rows = db.prepare(
    `SELECT t.date, t.effective_date, t.kind, COALESCE(c.name,'') AS category, COALESCE(a.name,'') AS account,
            t.amount, COALESCE(replace(t.note,'"','""'),'') AS note
     FROM transactions t LEFT JOIN categories c ON c.id=t.category_id LEFT JOIN accounts a ON a.id=t.account_id
     ORDER BY t.date`,
  ).all();
  const esc = (v) => {
    if (v === null || v === undefined) return '';
    const s = String(v);
    return /[",\n]/.test(s) ? `"${s}"` : s;
  };
  const lines = ['date,effective_date,kind,category,account,amount,note'];
  for (const r of rows) {
    lines.push([r.date, r.effective_date || '', r.kind, esc(r.category), esc(r.account), r.amount, esc(r.note)].join(','));
  }
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="zerotrack-transactions-${new Date().toISOString().slice(0, 10)}.csv"`);
  res.send(lines.join('\n'));
});

app.post('/api/transactions/import', (req, res) => {
  const text = String(req.body?.csv || '').trim();
  if (!text) return res.status(400).json({ error: 'No CSV content received' });
  // minimal RFC-ish parser: split lines, handle quoted fields
  const parseLine = (line) => {
    const out = []; let cur = ''; let q = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (q) {
        if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; }
        else if (ch === '"') q = false;
        else cur += ch;
      } else if (ch === '"') q = true;
      else if (ch === ',') { out.push(cur); cur = ''; }
      else cur += ch;
    }
    out.push(cur);
    return out.map((s) => s.trim());
  };
  const lines = text.split(/\r?\n/).filter((l) => l.trim() && !l.trim().startsWith('#'));
  if (lines.length < 2) return res.status(400).json({ error: 'CSV needs a header row and at least one data row' });
  const header = parseLine(lines[0]).map((h) => h.toLowerCase());
  const idx = (n) => header.indexOf(n);
  if (idx('date') < 0 || idx('amount') < 0) return res.status(400).json({ error: 'CSV must have at least date,amount columns (kind/category optional)' });
  const catByName = new Map(
    db.prepare('SELECT id, lower(name) AS n FROM categories').all().map((r) => [r.n, r.id]),
  );
  const kindByName = new Map([['income', 'income'], ['expenses', 'expense'], ['expense', 'expense'], ['saving', 'savings'], ['savings', 'savings'], ['debt', 'expense']]);
  const ins = db.prepare(
    `INSERT INTO transactions(id, date, effective_date, category_id, account_id, amount, kind, note) VALUES(?,?,?,?,?,?,?,?)`,
  );
  let imported = 0, skipped = 0;
  const errors = [];
  const txRun = db.transaction((rowsToImport) => {
    for (const line of rowsToImport) {
      try {
        const f = parseLine(line);
        const date = f[idx('date')];
        if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) { skipped++; continue; }
        const amount = Number(String(f[idx('amount')]).replace(/[€$£₹,\s]/g, ''));
        if (!Number.isFinite(amount) || amount <= 0) { skipped++; continue; }
        let kind = 'expense';
        if (idx('kind') >= 0 && f[idx('kind')]) {
          const k = kindByName.get(String(f[idx('kind')]).toLowerCase());
          if (k) kind = k;
        }
        let catId = null;
        if (idx('category') >= 0 && f[idx('category')]) {
          catId = catByName.get(String(f[idx('category')]).toLowerCase()) || null;
          if (!catId) { // create missing category on the fly (kind matches)
            const name = f[idx('category')];
            catId = rid();
            const sort = db.prepare('SELECT COALESCE(MAX(sort_order),0)+1 AS s FROM categories WHERE type=?').get(kind).s;
            db.prepare('INSERT INTO categories(id,name,type,parent_id,color,sort_order) VALUES(?,?,?,?,NULL,?)').run(catId, name, kind, null, sort);
          }
        } else if (!catId) {
          catId = catByName.get('misc') || (() => { const id2 = rid(); db.prepare(`INSERT INTO categories(id,name,type,sort_order) VALUES(?,?,?,999)`).run(id2, 'Misc', kind); return id2; })();
        }
        ins.run(rid(), date, idx('effective_date') >= 0 ? f[idx('effective_date')] || null : null, catId, null, amount, kind, idx('note') >= 0 ? f[idx('note')] || null : null);
        imported++;
      } catch (e) {
        skipped++;
        errors.push(String(line));
      }
    }
  });
  txRun(lines.slice(1));
  res.json({ ok: true, imported, skipped, errors: errors.slice(0, 5) });
});

// ---- Static frontend (production build) -----------------------------------
const webDist = path.resolve(__dirname, '../../web/dist');
if (fs.existsSync(webDist)) {
  // NO browser caching of the app shell — mobile phones (iOS Safari especially) cache
  // aggressively and would otherwise keep serving a STALE build forever.
  app.use(express.static(webDist, {
    setHeaders: (res) => { res.setHeader('Cache-Control', 'no-store, max-age=0, must-revalidate'); },
  }));
  app.get(/^(?!\/api).*/, (_req, res) => {
    res.setHeader('Cache-Control', 'no-store, max-age=0, must-revalidate');
    res.sendFile(path.join(webDist, 'index.html'));
  });
} else {
  app.get('/', (_req, res) =>
    res.send('ZeroTrack API is running. Frontend not built yet — run: npm run build'),
  );
}

// 4321 by default — 3000 is taken by Open WebUI on this network.
// Override with PORT=... if you ever need a different one.
// 8080 by default: inside this sandbox, host:8080 is already published into the
// container (open-terminal PortBindings), so LAN access just works at :8080.
// Override with PORT=... if you ever need a different one.
const PORT = process.env.PORT || 8080;
app.listen(PORT, () => {
  console.log(`✔ ZeroTrack server listening on http://localhost:${PORT}`);
  sipOnce(); // auto-invest (SIP) any pending monthly runs — safe & idempotent per month
});

// ---- Graceful shutdown (docker/podman stop → SIGTERM, Ctrl+C → SIGINT) -----
let shuttingDown = false;
function gracefulShutdown(sig) {
  if (shuttingDown) return; shuttingDown = true;
  console.log(`\n${sig} received — stopping ZeroTrack cleanly…`);
  try { stopAutoBackups(); } catch {}
  let done = false;
  const finish = () => {
    if (done) return; done = true;
    try { db.close(); } catch {} // flush SQLite WAL to the data file
    console.log('✔ closed. data is safe.');
    process.exit(0);
  };
  setTimeout(finish, 3000).unref?.();      // hard cap: never hang the container
  try { app.close(() => setTimeout(finish, 200)); } catch { finish(); }
}
process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
process.on('SIGINT', () => gracefulShutdown('SIGINT'));
