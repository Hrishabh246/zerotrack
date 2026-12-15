import Database from 'better-sqlite3';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

/**
 * Data lives in a single folder so it is trivially portable / back-up-able.
 *   - container:  ZEROTRACK_DATA=/data  (mounted volume)
 *   - local dev:  <project>/data
 */
// Stable default regardless of cwd: <project root>/data (one level up from server/src)
const PROJECT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const DATA_DIR = process.env.ZEROTRACK_DATA || path.join(PROJECT_ROOT, 'data');
fs.mkdirSync(DATA_DIR, { recursive: true });
const DB_PATH = path.join(DATA_DIR, 'zerotrack.db');

export const db = new Database(DB_PATH);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

// ---- bucketLabel: a human label for what each transaction row means ------------
// Called from the API queries as bucketLabel(json_object(...)). Fixes rows that
// have no category (goal moves, pool spends) so they never show "(category deleted)".
db.function('bucketLabel', { deterministic: true }, (raw) => {
  let o = {};
  try { const s = typeof raw === 'string' ? raw : (raw && raw.toString ? raw.toString() : JSON.stringify(raw)); o = JSON.parse(s); } catch { return null; }
  const { kind, cat, goal, src } = o;
  if (kind === 'income') {
    if (goal) return `Returned from ${goal}`;
    if (src) return `Returned from ${src}`;
    return cat ? `Income — ${cat}` : 'Income';
  }
  if (kind === 'savings') {
    const dest = goal ? `toward ${goal}` : cat ? `into ${cat}` : 'aside';
    const s = src ? ` (from ${src})` : '';
    return `Saved ${dest}${s}`;
  }
  // expense
  if (goal) return `${cat ? cat + ' — ' : ''}Spent from ${goal}`;
  if (cat && src) return `${cat} (paid from ${src})`;
  if (cat) return cat;
  return 'General expense';
});

/**
 * Full schema. Every row that can be synced later carries uuid (id) +
 * created_at / updated_at, so an Android app or multi-device sync can
 * drop in cleanly without a data migration.
 */
export function initSchema() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS accounts (
      id           TEXT PRIMARY KEY,
      name         TEXT NOT NULL,
      kind         TEXT NOT NULL DEFAULT 'checking',   -- checking | savings | cash | investment | other
      color        TEXT,
      sort_order   INTEGER DEFAULT 0,
      created_at   TEXT DEFAULT (datetime('now')),
      updated_at   TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS categories (
      id           TEXT PRIMARY KEY,
      name         TEXT NOT NULL,
      type         TEXT NOT NULL CHECK(type IN ('income','expense','savings')),
      parent_id    TEXT REFERENCES categories(id) ON DELETE CASCADE,   -- sub-categories
      account_id   TEXT REFERENCES accounts(id)  ON DELETE SET NULL,
      color        TEXT,
      icon         TEXT,
      notes        TEXT,
      sort_order   INTEGER DEFAULT 0,
      created_at   TEXT DEFAULT (datetime('now')),
      updated_at   TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS budgets (
      id           TEXT PRIMARY KEY,
      category_id  TEXT NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
      year         INTEGER NOT NULL,
      month        INTEGER NOT NULL CHECK(month BETWEEN 1 AND 12),
      amount       REAL NOT NULL DEFAULT 0,
      created_at   TEXT DEFAULT (datetime('now')),
      updated_at   TEXT DEFAULT (datetime('now')),
      UNIQUE(category_id, year, month)
    );

    CREATE TABLE IF NOT EXISTS transactions (
      id             TEXT PRIMARY KEY,
      date           TEXT NOT NULL,              -- YYYY-MM-DD
      effective_date TEXT,                        -- set when "shift to next month" is used
      category_id    TEXT REFERENCES categories(id) ON DELETE SET NULL,  -- deletable: tx keeps living
      account_id     TEXT REFERENCES accounts(id) ON DELETE SET NULL,
      amount         REAL NOT NULL,
      kind           TEXT NOT NULL CHECK(kind IN ('income','expense','savings')), -- denormalised for speed
      note           TEXT,
      goal_id        TEXT REFERENCES goals(id) ON DELETE SET NULL,
      funded_from    TEXT DEFAULT '',             -- 'left' | category-id | goal-id  (money source)
      dest_id        TEXT DEFAULT '',             -- goal-id | category-id          (money destination)
      is_transfer    INTEGER DEFAULT 0,           -- 1 = internal move (not spending)
      created_at     TEXT DEFAULT (datetime('now')),
      updated_at     TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS debts (
      id              TEXT PRIMARY KEY,
      name            TEXT NOT NULL,
      total_initial   REAL NOT NULL DEFAULT 0,
      balance         REAL NOT NULL DEFAULT 0,
      monthly_payment REAL DEFAULT 0,
      interest_rate   REAL DEFAULT 0,    -- annual %, for payoff projection
      due_day         INTEGER,
      status          TEXT DEFAULT 'active' CHECK(status IN ('active','paused','paid_off')),
      notes           TEXT,
      created_at      TEXT DEFAULT (datetime('now')),
      updated_at      TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS debt_payments (
      id         TEXT PRIMARY KEY,
      debt_id    TEXT NOT NULL REFERENCES debts(id) ON DELETE CASCADE,
      date       TEXT NOT NULL,
      amount     REAL NOT NULL,
      note       TEXT,
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS settings (
      key   TEXT PRIMARY KEY,
      value TEXT
    );

    CREATE TABLE IF NOT EXISTS backup_log (
      id          TEXT PRIMARY KEY,
      timestamp   TEXT,
      file_name   TEXT,
      size_bytes  INTEGER,
      status      TEXT,
      destination TEXT,
      created_at  TEXT DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_tx_date      ON transactions(date);
    CREATE INDEX IF NOT EXISTS idx_tx_category  ON transactions(category_id);
    CREATE INDEX IF NOT EXISTS idx_tx_account   ON transactions(account_id);
    CREATE INDEX IF NOT EXISTS idx_budgets_cat  ON budgets(category_id);
    CREATE INDEX IF NOT EXISTS idx_debt_pay     ON debt_payments(debt_id);
  `);

  // ---- goals (savings targets: PC, house, emergency fund…) -----------------
  db.exec(`
    CREATE TABLE IF NOT EXISTS goals (
      id              TEXT PRIMARY KEY,
      name            TEXT NOT NULL,
      target_amount   REAL NOT NULL DEFAULT 0,
      status          TEXT DEFAULT 'active' CHECK(status IN ('active','achieved')),
      deadline        TEXT,                -- optional YYYY-MM-DD
      notes           TEXT,
      achieved_at     TEXT,
      created_at      TEXT DEFAULT (datetime('now')),
      updated_at      TEXT DEFAULT (datetime('now'))
    );
  `);
  db.exec(`CREATE INDEX IF NOT EXISTS idx_goals_status ON goals(status)`);

  // ---- lightweight column migrations (safe: no-op if already applied) ------
  const migrate = (table, col, def) => {
    const cols = db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name);
    if (!cols.includes(col)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${def}`);
  };
  migrate('debts', 'interest_rate', 'REAL DEFAULT 0');
  migrate('debts', 'paid_off_at', "TEXT");
  migrate('debts', 'start_month', "TEXT");   // YYYY-MM — first month payments are planned from   // date the debt was fully paid → plan cleanup anchor
  migrate('transactions', 'goal_id', 'TEXT REFERENCES goals(id) ON DELETE SET NULL');
  // Money-flow fields (2026-11-23): every transaction now records WHERE it came from
  // and WHERE it went, so we can track moves between pools / goals / L2D precisely.
  //   funded_from: 'left' | '<category-id>' (a savings pool) | '<goal-id>' (a goal)
  //   dest_id:     '' | '<goal-id>' (contribution/withdrawal to a goal) | '<category-id>' (another pool for transfers)
  //   is_transfer: 0 = real expense, 1 = internal move between buckets (not counted as spending)
  migrate('transactions', 'funded_from', "TEXT DEFAULT ''");
  migrate('transactions', 'dest_id', "TEXT DEFAULT ''");
  migrate('transactions', 'is_transfer', 'INTEGER DEFAULT 0');
  // Debt payments now record a real expense transaction (cuts Left-to-decide).
  // category_id on debt_payments links back to the auto-created "Debt: X" category.
  migrate('debts', 'category_id', "TEXT REFERENCES categories(id) ON DELETE SET NULL");

  // ---- investments (Option B, 2026-11-24) --------------------------------------
  // Buy  = money OUT of Left-to-decide (recorded as savings into auto category)
  // Sell = money BACK into Left-to-decide (recorded as INCOME — the user's rule),
  // with a P&L note computed from cost basis (units sold × average cost per unit).
  db.exec(`CREATE TABLE IF NOT EXISTS investments (
    id           TEXT PRIMARY KEY,
    name         TEXT NOT NULL,
    category_id  TEXT REFERENCES categories(id) ON DELETE SET NULL,   -- auto 'Investment: <name>'
    value_in     REAL NOT NULL DEFAULT 0,   -- total money bought in
    value_out    REAL NOT NULL DEFAULT 0,   -- total proceeds received on sells
    units_total  REAL NOT NULL DEFAULT 0,   -- optional: shares/units bought
    units_sold   REAL NOT NULL DEFAULT 0,   -- optional: shares/units sold
    pnl_note     TEXT,                      -- latest P&L line, e.g. "+230 gain (sold 12u)"
    notes        TEXT,
    created_at   TEXT DEFAULT (datetime('now')),
    updated_at   TEXT DEFAULT (datetime('now'))
  );`);
  db.exec(`CREATE TABLE IF NOT EXISTS investment_payments (
    id          TEXT PRIMARY KEY,
    investment_id TEXT NOT NULL REFERENCES investments(id) ON DELETE CASCADE,
    dir         TEXT NOT NULL CHECK(dir IN ('buy','sell')),
    amount      REAL NOT NULL,
    units       REAL DEFAULT 0,   -- optional shares/units
    pnl         REAL,             -- sell only: gain (+) / loss (−)
    date        TEXT NOT NULL,
    note        TEXT,
    created_at  TEXT DEFAULT (datetime('now'))
  );`);
  db.exec(`CREATE INDEX IF NOT EXISTS idx_invpay ON investment_payments(investment_id)`);
  // investment TYPE + per-type settings (FD rate/tenure/compounding, bond face/coupon, MF value…)
  migrate('investments', 'inv_type', "TEXT DEFAULT 'other'");
  migrate('investments', 'config', "TEXT");   // JSON object, type-specific
  migrate('investments', 'archived_at', "TEXT");   // retired (fully done) — hidden from the main list

  // ---- investment_payments: allow dir='payout' (interest/coupon income) --------
  // SQLite can't ALTER a CHECK constraint → one-time table rebuild if needed.
  const ipDef = db.prepare(`SELECT sql FROM sqlite_master WHERE type='table' AND name='investment_payments'`).get();
  if (ipDef && /dir\s+TEXT[^)]*IN\s*\(['"]?buy/.test(ipDef.sql || '') && !/payout/.test(ipDef.sql || '')) {
    db.exec(`
      PRAGMA defer_foreign_keys = ON;
      BEGIN;
      CREATE TABLE investment_payments_new (
        id          TEXT PRIMARY KEY,
        investment_id TEXT NOT NULL REFERENCES investments(id) ON DELETE CASCADE,
        dir         TEXT NOT NULL CHECK(dir IN ('buy','sell','payout')),
        amount      REAL NOT NULL,
        units       REAL DEFAULT 0,   -- optional shares/units
        pnl         REAL,             -- sell only: gain (+) / loss (−)
        date        TEXT NOT NULL,
        note        TEXT,
        created_at  TEXT DEFAULT (datetime('now'))
      );
      INSERT INTO investment_payments_new SELECT * FROM investment_payments;
      DROP TABLE investment_payments;
      ALTER TABLE investment_payments_new RENAME TO investment_payments;
      CREATE INDEX IF NOT EXISTS idx_invpay ON investment_payments(investment_id);
      COMMIT;
    `);
  }
  // accounts now carry a balance for the dashboard 'In your accounts' strip
  migrate('accounts', 'balance', 'REAL DEFAULT 0');
  db.exec(`CREATE INDEX IF NOT EXISTS idx_tx_funded_from ON transactions(funded_from)`);
  db.exec(`CREATE INDEX IF NOT EXISTS idx_tx_dest ON transactions(dest_id)`)
  db.exec(`CREATE INDEX IF NOT EXISTS idx_tx_goal ON transactions(goal_id)`);

  // ---- one-time rebuild: transactions.category_id CASCADE → SET NULL ---------
  // Lets users delete a category while KEEPING its transactions (they then show
  // as "(category deleted)"). Safe no-op if already applied. Runs once, inside a tx.
  const catFks = db.prepare('PRAGMA foreign_key_list(transactions)').all().filter((f) => f.table === 'categories');
  if (catFks.some((f) => f.on_delete === 'CASCADE')) {
    db.exec(`
      PRAGMA defer_foreign_keys = ON;
      BEGIN;
      CREATE TABLE transactions_new (
        id             TEXT PRIMARY KEY,
        date           TEXT NOT NULL,
        effective_date TEXT,
        category_id    TEXT REFERENCES categories(id) ON DELETE SET NULL,  -- deletable: tx survives
        account_id     TEXT REFERENCES accounts(id)  ON DELETE SET NULL,
        amount         REAL NOT NULL,
        kind           TEXT NOT NULL CHECK(kind IN ('income','expense','savings')),
        note           TEXT,
        goal_id        TEXT REFERENCES goals(id) ON DELETE SET NULL,
        created_at     TEXT DEFAULT (datetime('now')),
        updated_at     TEXT DEFAULT (datetime('now'))
      );
      INSERT INTO transactions_new SELECT id, date, effective_date, category_id, account_id, amount, kind, note, goal_id, created_at, updated_at FROM transactions;
      DROP TABLE transactions;
      ALTER TABLE transactions_new RENAME TO transactions;
      CREATE INDEX IF NOT EXISTS idx_tx_date       ON transactions(date);
      CREATE INDEX IF NOT EXISTS idx_tx_category   ON transactions(category_id);
      CREATE INDEX IF NOT EXISTS idx_tx_account    ON transactions(account_id);
      CREATE INDEX IF NOT EXISTS idx_tx_goal       ON transactions(goal_id);
      COMMIT;
    `);
  }

  // ---- rebuild #2 (2026-11-23): category_id may be NULL for unassigned goal contributions.
  // Runs once; safe no-op otherwise. Keeps the new flow columns intact.
  const catInfo = db.prepare('PRAGMA table_info(transactions)').all().find((c) => c.name === 'category_id');
  if (catInfo && catInfo.notnull === 1) {
    db.exec(`
      PRAGMA defer_foreign_keys = ON;
      BEGIN;
      CREATE TABLE transactions_new2 (
        id             TEXT PRIMARY KEY,
        date           TEXT NOT NULL,
        effective_date TEXT,
        category_id    TEXT REFERENCES categories(id) ON DELETE SET NULL,   -- nullable: "unassigned" goal savings
        account_id     TEXT REFERENCES accounts(id)  ON DELETE SET NULL,
        amount         REAL NOT NULL,
        kind           TEXT NOT NULL CHECK(kind IN ('income','expense','savings')),
        note           TEXT,
        goal_id        TEXT REFERENCES goals(id) ON DELETE SET NULL,
        funded_from    TEXT DEFAULT '',
        dest_id        TEXT DEFAULT '',
        is_transfer    INTEGER DEFAULT 0,
        created_at     TEXT DEFAULT (datetime('now')),
        updated_at     TEXT DEFAULT (datetime('now'))
      );
      INSERT INTO transactions_new2 SELECT * FROM transactions;
      DROP TABLE transactions;
      ALTER TABLE transactions_new2 RENAME TO transactions;
      CREATE INDEX IF NOT EXISTS idx_tx_date        ON transactions(date);
      CREATE INDEX IF NOT EXISTS idx_tx_category    ON transactions(category_id);
      CREATE INDEX IF NOT EXISTS idx_tx_account     ON transactions(account_id);
      CREATE INDEX IF NOT EXISTS idx_tx_goal        ON transactions(goal_id);
      CREATE INDEX IF NOT EXISTS idx_tx_funded_from ON transactions(funded_from);
      CREATE INDEX IF NOT EXISTS idx_tx_dest        ON transactions(dest_id);
      COMMIT;
    `);
  }

  // First-run defaults (all editable in Settings later).
  const count = db.prepare('SELECT COUNT(*) AS c FROM settings').get().c;
  if (count === 0) {
    const ins = db.prepare('INSERT INTO settings(key, value) VALUES(?, ?)');
    const seed = [
      ['app_name', 'ZeroTrack'],
      ['currency_code', 'USD'],
      ['currency_symbol', '$'],
      ['theme', 'dark'],
      ['backup_enabled', 'false'],
      ['backup_hour', '3'],
      ['retention_days', '1095'], // ~3 years of daily backups
    ];
    for (const [k, v] of seed) ins.run(k, v);
  }
}

export { DATA_DIR, DB_PATH };
