import type { Settings } from './api';

export async function fetchSettings(): Promise<Settings> {
  const r = await fetch('/api/settings');
  if (!r.ok) throw new Error('Failed to load settings');
  return (await r.json()) as Settings;
}

// ---- Categories ------------------------------------------------------------
export type Category = {
  id: string;
  name: string;
  type: 'income' | 'expense' | 'savings';
  parent_id: string | null;
  account_id: string | null;
  color: string | null;
  notes: string | null;
  sort_order: number;
};

export async function listCategories(): Promise<Category[]> {
  const r = await fetch('/api/categories');
  if (!r.ok) throw new Error('Failed to load categories');
  return (await r.json()) as Category[];
}

export async function createCategory(b: Partial<Category>): Promise<Category> {
  const r = await fetch('/api/categories', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(b),
  });
  if (!r.ok) throw await apiErr(r);
  return (await r.json()) as Category;
}

export async function updateCategory(id: string, b: Partial<Category>): Promise<Category> {
  const r = await fetch(`/api/categories/${id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(b),
  });
  if (!r.ok) throw await apiErr(r);
  return (await r.json()) as Category;
}

export type DeleteCategoryResult = { ok: boolean; deleted_subtree: number; kept_transactions: number };
export async function deleteCategory(id: string, opts?: { force?: boolean; deleteTx?: boolean }): Promise<DeleteCategoryResult> {
  const q = new URLSearchParams();
  if (opts?.force) q.set('force', 'true');
  if (opts?.deleteTx) q.set('delete_tx', 'true');
  const r = await fetch(`/api/categories/${id}${q.toString() ? `?${q}` : ''}`, { method: 'DELETE' });
  if (!r.ok) throw await apiErr(r);
  return (await r.json()) as DeleteCategoryResult;
}

// ---- Accounts --------------------------------------------------------------
export type Account = {
  id: string;
  name: string;
  kind: string;
  color: string | null;
  sort_order: number;
  balance?: number;
};

export async function setAccountBalance(id: string, balance: number): Promise<Account> {
  const r = await fetch(`/api/accounts/${id}/balance`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ balance }),
  });
  if (!r.ok) throw await apiErr(r);
  return (await r.json()) as Account;
}

export async function listAccounts(): Promise<Account[]> {
  const r = await fetch('/api/accounts');
  if (!r.ok) throw new Error('Failed to load accounts');
  return (await r.json()) as Account[];
}

export async function createAccount(b: Partial<Account>): Promise<Account> {
  const r = await fetch('/api/accounts', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(b),
  });
  if (!r.ok) throw await apiErr(r);
  return (await r.json()) as Account;
}

export async function updateAccount(id: string, b: Partial<Account>): Promise<Account> {
  const r = await fetch(`/api/accounts/${id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(b),
  });
  if (!r.ok) throw await apiErr(r);
  return (await r.json()) as Account;
}

export async function deleteAccount(id: string): Promise<void> {
  const r = await fetch(`/api/accounts/${id}`, { method: 'DELETE' });
  if (!r.ok) throw await apiErr(r);
}

// ---- Debts ------------------------------------------------------------------
export type Debt = {
  id: string;
  name: string;
  total_initial: number;
  balance: number;
  monthly_payment: number;
  interest_rate: number;
  due_day: number | null;
  status: 'active' | 'paused' | 'paid_off';
  paid_off_at?: string | null;
  start_month?: string | null;   // YYYY-MM — payments are planned from this month
  notes: string | null;
  category_id?: string | null;
  payment_count?: number;
};

export async function listDebts(): Promise<Debt[]> {
  const r = await fetch('/api/debts');
  if (!r.ok) throw new Error('Failed to load debts');
  return (await r.json()) as Debt[];
}

export async function createDebt(b: Partial<Debt>): Promise<Debt> {
  const r = await fetch('/api/debts', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(b),
  });
  if (!r.ok) throw await apiErr(r);
  return (await r.json()) as Debt;
}

export async function updateDebt(id: string, b: Partial<Debt>): Promise<Debt> {
  const r = await fetch(`/api/debts/${id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(b),
  });
  if (!r.ok) throw await apiErr(r);
  return (await r.json()) as Debt;
}

export async function deleteDebt(id: string): Promise<void> {
  const r = await fetch(`/api/debts/${id}`, { method: 'DELETE' });
  if (!r.ok) throw await apiErr(r);
}

export type Payment = { id: string; date: string; amount: number; note: string | null };

export async function addPayment(debtId: string, b: { amount: number; date?: string; note?: string }): Promise<{ payment: Payment; debt: Debt }> {
  const r = await fetch(`/api/debts/${debtId}/payments`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(b),
  });
  if (!r.ok) throw await apiErr(r);
  return (await r.json()) as { payment: Payment; debt: Debt };
}

export async function listPayments(debtId: string): Promise<Payment[]> {
  const r = await fetch(`/api/debts/${debtId}/payments`);
  if (!r.ok) throw new Error('Failed to load payments');
  return (await r.json()) as Payment[];
}

// ---- Transactions -----------------------------------------------------------
export type Tx = {
  id: string;
  date: string;
  effective_date: string | null;
  category_id: string | null;   // null for pure goal/pool entries (they belong to a goal or pool)
  account_id: string | null;
  amount: number;
  kind: 'income' | 'expense' | 'savings';
  note: string | null;
  running_balance?: number;
  category_name?: string | null;
  parent_category_name?: string | null;
  account_name?: string | null;
  goal_id?: string | null;
  goal_name?: string | null;
  bucket_label?: string;        // server-computed human label ("Saved toward …", "Spent from …")
  funded_from?: 'left' | string; // 'left' or a savings-pool category id
};

export type BucketPool = { id: string; name: string; balance: number };
export type BucketGoal = {
  id: string; name: string; target: number; status: string;
  saved: number;        // total contributed (capped at target)
  remaining: number;    // available to spend from the goal
  spent: number; returned: number;
  balance: number;      // = remaining
};
export type Buckets = { left_to_decide: number; pools: BucketPool[]; goals: BucketGoal[]; total_savings: number };

export async function listBuckets(): Promise<Buckets> {
  const r = await fetch('/api/buckets');
  if (!r.ok) throw new Error('Failed to load money buckets');
  return (await r.json()) as Buckets;
}

export async function listTransactions(params?: { from?: string; to?: string; goal_id?: string }): Promise<Tx[]> {
  const q = new URLSearchParams();
  if (params?.from) q.set('from', params.from);
  if (params?.to) q.set('to', params.to);
  if (params?.goal_id) q.set('goal_id', params.goal_id);
  const r = await fetch(`/api/transactions?${q.toString()}`);
  if (!r.ok) throw new Error('Failed to load transactions');
  return (await r.json()) as Tx[];
}

export async function createTx(b: Partial<Tx>): Promise<Tx> {
  const r = await fetch('/api/transactions', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b),
  });
  if (!r.ok) throw await apiErr(r);
  return (await r.json()) as Tx;
}

export async function updateTx(id: string, b: Partial<Tx>): Promise<Tx> {
  const r = await fetch(`/api/transactions/${id}`, {
    method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b),
  });
  if (!r.ok) throw await apiErr(r);
  return (await r.json()) as Tx;
}

export async function deleteTx(id: string): Promise<void> {
  const r = await fetch(`/api/transactions/${id}`, { method: 'DELETE' });
  if (!r.ok) throw await apiErr(r);
}

export async function shiftTx(id: string, by: number): Promise<Tx> {
  const r = await fetch(`/api/transactions/${id}/shift`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ by }),
  });
  if (!r.ok) throw await apiErr(r);
  return (await r.json()) as Tx;
}

// ---- Goals (savings targets) -------------------------------------------------
export type Goal = {
  id: string; name: string; target_amount: number; status: 'active' | 'achieved';
  deadline: string | null; notes: string | null; achieved_at: string | null;
  saved: number;        // total contributed (capped at target)
  contributed: number;  // raw contributions in
  withdrawn: number;    // spent from the goal
  returned: number;     // returned to Left-to-decide
  spendable: number;    // what's actually IN the bucket now (saved − withdrawn − returned)
  room?: number;        // how much MORE it can accept (server-computed)
  created_at: string;
  pace?: number; months_elapsed?: number; first_saved_at?: string | null;
};

export async function listGoals(): Promise<{ goals: Goal[]; total_saved_lifetime: number }> {
  const r = await fetch('/api/goals');
  if (!r.ok) throw await apiErr(r);
  return (await r.json()) as { goals: Goal[]; total_saved_lifetime: number };
}

export async function createGoal(b: { name: string; target_amount: number; deadline?: string | null; notes?: string }): Promise<Goal> {
  const r = await fetch('/api/goals', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) });
  if (!r.ok) throw await apiErr(r);
  return (await r.json()) as Goal;
}

export async function updateGoal(id: string, b: Record<string, unknown>): Promise<Goal> {
  const r = await fetch(`/api/goals/${id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) });
  if (!r.ok) throw await apiErr(r);
  return (await r.json()) as Goal;
}

export async function listSummary(): Promise<{ total_saved: number; spent_from_pools: number; savings_pool: number }> {
  const r = await fetch('/api/summary');
  if (!r.ok) throw await apiErr(r);
  return (await r.json()) as { total_saved: number; spent_from_pools: number; savings_pool: number };
}

// Move money between two buckets (left-to-decide / pool / goal) or spend it out.
//   to: { type:'pool'|'goal', id }  → transfer
//   to: 'left'                      → return money to Left-to-decide
//   to: { type:'spend', ... }       → real spend (reduces total savings)
export async function moveMoney(move: {
  date?: string; amount: number;
  from: 'left' | string;      // bucket id: 'left' or a pool/goal category id
  to: { type: 'pool' | 'goal' | 'spend'; id?: string; category_id?: string } | 'left';
  note?: string;
}): Promise<{ ok: boolean; moved: number }> {
  const r = await fetch('/api/buckets/move', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(move),
  });
  if (!r.ok) throw await apiErr(r);
  return (await r.json()) as { ok: boolean; moved: number };
}

export async function closeGoal(id: string): Promise<Goal> {
  const r = await fetch(`/api/goals/${id}/close`, { method: 'POST' });
  if (!r.ok) throw await apiErr(r);
  return (await r.json()) as Goal;
}

export async function deleteGoal(id: string): Promise<void> {
  const r = await fetch(`/api/goals/${id}`, { method: 'DELETE' });
  if (!r.ok) throw await apiErr(r);
}

// Wipe ALL user data (transactions, budgets, debts, goals, accounts, categories).
// Settings + the database file survive — app keeps working with a clean slate.
export async function wipeAll(): Promise<{ ok: boolean }> {
  const r = await fetch('/api/wipe', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ confirm: 'ZERO TRACK' }),
  });
  if (!r.ok) throw await apiErr(r);
  return (await r.json()) as { ok: boolean };
}

// ---- Budgets ------------------------------------------------------------------
export type BudgetCell = { id: string; category_id: string; year: number; month: number; amount: number };

export async function copyBudgetYear(fromYear: number, toYear: number): Promise<{ copied: number }> {
  const r = await fetch('/api/budgets/copy', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ from_year: fromYear, to_year: toYear }),
  });
  if (!r.ok) throw await apiErr(r);
  return (await r.json()) as { copied: number };
}

export async function budgetYears(): Promise<Array<{ year: number; cells: number; total: number }>> {
  const r = await fetch('/api/budgets/years');
  if (!r.ok) throw new Error('Failed to load plan years');
  return (await r.json()) as Array<{ year: number; cells: number; total: number }>;
}

export async function fetchBudgetYear(year: number): Promise<BudgetCell[]> {
  const r = await fetch(`/api/budgets?year=${year}`);
  if (!r.ok) throw new Error('Failed to load budgets');
  return (await r.json()) as BudgetCell[];
}

export async function setBudget(category_id: string, year: number, month: number, amount: number): Promise<void> {
  const r = await fetch('/api/budgets', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ category_id, year, month, amount }),
  });
  if (!r.ok) throw await apiErr(r);
}

export async function fillBudgetMonth(category_id: string, year: number, amount: number): Promise<void> {
  const r = await fetch('/api/budgets/fill', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ category_id, year, amount }),
  });
  if (!r.ok) throw await apiErr(r);
}

// ---- Investments (Option B) ---------------------------------------------------
export type Investment = {
  id: string;
  name: string;
  category_id?: string | null;
  value_in: number;
  value_out: number;
  units_total: number;
  units_sold: number;
  pnl_note?: string | null;
  notes?: string | null;
  payment_count?: number;
  realized_pnl?: number;                // Σ pnl of sells + payouts (green = gain, red = loss)
  archived_at?: string | null;          // set → Retired section (Unretire restores it)
  inv_type?: string;                    // etf | stock | crypto | gold | mutual_fund | reit | fd | bond | other
  config?: Record<string, any> | null;  // type-specific settings (FD rate/tenure, bond coupon…)
};

export type InvestmentPayment = {
  id: string;
  investment_id: string;
  dir: 'buy' | 'sell' | 'payout';
  amount: number;
  units: number;
  pnl?: number | null;
  date: string;
  note?: string | null;
};

export async function listInvestments(): Promise<Investment[]> {
  const r = await fetch('/api/investments');
  if (!r.ok) throw new Error('Failed to load investments');
  return (await r.json()) as Investment[];
}

export async function createInvestment(b: { name: string; notes?: string; inv_type?: string; config?: Record<string, any> | null })
  : Promise<{ investment: Investment; category_id: string }> {
  const r = await fetch('/api/investments', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b),
  });
  if (!r.ok) throw await apiErr(r);
  return (await r.json()) as { investment: Investment; category_id: string };
}

export async function updateInvestment(id: string, b: Partial<Investment>): Promise<Investment> {
  const r = await fetch(`/api/investments/${id}`, {
    method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b),
  });
  if (!r.ok) throw await apiErr(r);
  return (await r.json()) as Investment;
}

export async function deleteInvestment(id: string): Promise<{ ok: boolean; category_deleted?: boolean }> {
  const r = await fetch(`/api/investments/${id}`, { method: 'DELETE' });
  if (!r.ok) throw await apiErr(r);
  return (await r.json()) as { ok: boolean; category_deleted?: boolean };
}

export async function listInvestmentPayments(id: string): Promise<InvestmentPayment[]> {
  const r = await fetch(`/api/investments/${id}/payments`);
  if (!r.ok) throw new Error('Failed to load payments');
  return (await r.json()) as InvestmentPayment[];
}

export async function addInvestmentPayment(id: string, b: { dir: 'buy' | 'sell' | 'payout'; amount: number; units?: number; pnl?: number; date?: string; note?: string })
  : Promise<{ payment: InvestmentPayment; investment: Investment; tx_id: string; pnl?: number | null }> {
  const r = await fetch(`/api/investments/${id}/payments`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b),
  });
  if (!r.ok) throw await apiErr(r);
  return (await r.json()) as any;
}

// ---- helpers -----------------------------------------------------------------
async function apiErr(r: Response): Promise<Error> {
  let j: any = null;
  try { j = await r.json(); } catch { /* not JSON */ }
  const e: any = new Error(j?.error || `HTTP ${r.status}`);
  if (j) e.body = j; // structured payload (counts etc.) for callers that need it
  return e;
}

// ---- automatic backups -------------------------------------------------------
export interface BackupItem {
  file: string; size: number; updated_at: string; age: string;
  kind: 'auto' | 'manual' | 'safety';
}
export async function listBackups(): Promise<BackupItem[]> {
  const r = await fetch('/api/backups');
  if (!r.ok) throw new Error('Failed to load backups');
  return (await r.json()).items;
}
export async function makeBackupNow(): Promise<{ file: string }> {
  const r = await fetch('/api/backups', { method: 'POST' });
  if (!r.ok) throw new Error('Backup failed');
  return r.json();
}
export function backupDownloadUrl(file: string): string {
  return `/api/backups/${encodeURIComponent(file)}`;
}
