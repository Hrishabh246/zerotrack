// ---------------------------------------------------------------------------
// Investment TYPE registry — one custom UI + math per real-world instrument.
// Verbs are type-specific (not generic Buy/Sell everywhere):
//   ETF/Stock/Crypto/Gold → Buy / Sell
//   Mutual Fund / REIT    → Invest / Redeem
//   Fixed Deposit         → Open FD / Break–Redeem (+ Receive interest)
//   Bond                  → Purchase / Sell (+ Receive coupon)
//   Other                 → Put in / Take out
// ---------------------------------------------------------------------------
import { LineChart, CandlestickChart, Coins, Gem, PieChart, Building2, Landmark, BadgePercent, CircleDashed } from 'lucide-react';

export type InvTypeKey = 'etf' | 'stock' | 'crypto' | 'gold' | 'mutual_fund' | 'reit' | 'fd' | 'bond' | 'other';

export interface InvConfig {
  // fixed deposit
  fd_mode?: 'single' | 'rd';           // single lump-sum FD vs Recurring Deposit (monthly)
  rate_pct?: number; tenure_months?: number; start_date?: string;
  compounding?: 'simple' | 'monthly' | 'quarterly' | 'half_yearly' | 'yearly';
  break_penalty_pct?: number;
  installment?: number;                // RD: monthly amount
  // bond
  face_value?: number; coupon_pct?: number; maturity_date?: string; market_price?: number;
  // live value tracking (unit-based types use current_price, money-based use market_value)
  current_price?: number;              // per unit/share/coin/gram
  market_value?: number;               // total current worth (MF, REIT)
  // auto-invest (SIP-like monthly auto top-up) — any type
  sip_enabled?: boolean; sip_amount?: number;
}

export interface InvTypeDef {
  key: InvTypeKey;
  label: string;
  icon: any;
  desc: string;
  unitBased: boolean;
  manualPnl: boolean;
  buyLabel: string;
  sellLabel: string;
  payoutLabel?: string;               // interest / coupon received without closing
  configFields: { key: keyof InvConfig; label: string; type: 'number' | 'select' | 'date'; options?: { v: string; l: string }[]; hint?: string; placeholder?: string }[];
  compute: (inv: InvestmentLike, cfg: InvConfig) => StatLine[];
}

export interface InvestmentLike {
  value_in: number; value_out: number; units_total: number; units_sold: number; pnl_note?: string | null;
}
export interface StatLine { label: string; value: string; tone?: 'em' | 'ro' | 'gold' | 'mut' }

const r2 = (v: number) => Math.round(v * 100) / 100;
const money = (v: number) => (v < 0 ? '−' : '') + Math.abs(Math.round(v)).toLocaleString();

// ---- FD math -----------------------------------------------------------------
function fdMaturity(principal: number, ratePct: number, years: number, comp: string): number {
  const r = (ratePct || 0) / 100;
  if (!(principal > 0) || !(r >= 0) || !(years > 0)) return principal;
  switch (comp) {
    case 'monthly':     return principal * Math.pow(1 + r / 12, 12 * years);
    case 'quarterly':   return principal * Math.pow(1 + r / 4, 4 * years);
    case 'half_yearly': return principal * Math.pow(1 + r / 2, 2 * years);
    case 'yearly':      return principal * Math.pow(1 + r, years);
    default:            return principal * (1 + r * years);
  }
}
// RD estimate: n installments of M, each earning interest for the remaining months (simple).
const rdMaturity = (M: number, ratePct: number, n: number) => {
  if (!(M > 0) || !(n > 0)) return 0;
  const r = (ratePct || 0) / 100;
  return Math.round(n * M + M * r * (n * (n - 1)) / 24);
};

const addMonths = (isoDate: string, months: number): Date | null => {
  if (!isoDate || !(months > 0)) return null;
  const [y, m] = isoDate.split('-').map(Number);
  if (!Number.isFinite(y) || !(m >= 1 && m <= 12)) return null;
  return new Date(Date.UTC(y, m - 1 + months, 1));
};
const fmtDate = (d: Date | null) => d ? d.toLocaleDateString('en-US', { month: 'short', year: 'numeric' }) : '—';

// chips shared by unit-based types when a current price is set
const liveValueChips = (inv: InvestmentLike, cfg: InvConfig, unitWord: string): StatLine[] => {
  const held = Math.round((inv.units_total - (inv.units_sold || 0)) * 1000) / 1000;
  if (!(held > 0) || !(Number(cfg.current_price) > 0)) return [];
  const cur = r2(Number(cfg.current_price) * held);
  const costBasis = inv.units_total > 0 ? ((Number(inv.value_in) || 0) / inv.units_total) : 0;
  const unrlz = r2(cur - costBasis * held);
  return [
    { label: 'Current value', value: money(cur), tone: 'em' },
    { label: `Unrealized P&L`, value: `${unrlz >= 0 ? '+' : '−'}${money(Math.abs(unrlz))}`, tone: unrlz >= 0 ? 'em' : 'ro' },
  ];
};

const COMP_OPTIONS = [
  { v: 'simple', l: 'Simple interest' },
  { v: 'monthly', l: 'Monthly' },
  { v: 'quarterly', l: 'Quarterly (most banks)' },
  { v: 'half_yearly', l: 'Half-yearly' },
  { v: 'yearly', l: 'Yearly' },
];

export const INV_TYPES: InvTypeDef[] = [
  {
    key: 'etf', label: 'ETF', icon: LineChart, unitBased: true, manualPnl: false,
    buyLabel: 'Buy', sellLabel: 'Sell',
    desc: 'Exchange-traded fund — buy/sell in units like shares. Set a current price to see live value.',
    configFields: [
      { key: 'current_price', label: 'Current price / unit', type: 'number', placeholder: '25', hint: 'update anytime → card shows current value & unrealized gain/loss' },
    ],
    compute: (inv, cfg) => [
      ...(inv.units_total > 0 ? [{ label: 'Units held', value: String(Math.round((inv.units_total - (inv.units_sold || 0)) * 100) / 100), tone: 'mut' as const }] : []),
      ...liveValueChips(inv, cfg, 'unit'),
    ],
  },
  {
    key: 'stock', label: 'Stocks', icon: CandlestickChart, unitBased: true, manualPnl: false,
    buyLabel: 'Buy', sellLabel: 'Sell',
    desc: 'Individual shares — tracked per share with a live price.',
    configFields: [
      { key: 'current_price', label: 'Current price / share', type: 'number', placeholder: '250' },
    ],
    compute: (inv, cfg) => [
      ...(inv.units_total > 0 ? [{ label: 'Shares held', value: String(Math.round((inv.units_total - (inv.units_sold || 0)) * 100) / 100), tone: 'mut' as const }] : []),
      ...liveValueChips(inv, cfg, 'share'),
    ],
  },
  {
    key: 'crypto', label: 'Crypto', icon: Coins, unitBased: true, manualPnl: false,
    buyLabel: 'Buy', sellLabel: 'Sell',
    desc: 'Bitcoin, Ethereum… — very volatile, set the current price to track live gains.',
    configFields: [
      { key: 'current_price', label: 'Current price / coin', type: 'number', placeholder: '68000' },
    ],
    compute: (inv, cfg) => [
      ...(inv.units_total > 0 ? [{ label: 'Coins held', value: String(Math.round((inv.units_total - (inv.units_sold || 0)) * 1000) / 1000), tone: 'mut' as const }] : []),
      ...liveValueChips(inv, cfg, 'coin'),
    ],
  },
  {
    key: 'gold', label: 'Gold', icon: Gem, unitBased: true, manualPnl: false,
    buyLabel: 'Buy', sellLabel: 'Sell',
    desc: 'Physical/digital gold in grams — gold prices change daily, set the current ₹/$ per gram to see live value.',
    configFields: [
      { key: 'current_price', label: 'Current price / gram', type: 'number', placeholder: '70' },
    ],
    compute: (inv, cfg) => [
      ...(inv.units_total > 0 ? [{ label: 'Grams held', value: `${Math.round((inv.units_total - (inv.units_sold || 0)) * 100) / 100} g`, tone: 'mut' as const }] : []),
      ...liveValueChips(inv, cfg, 'gram'),
    ],
  },
  {
    key: 'mutual_fund', label: 'Mutual Fund', icon: PieChart, unitBased: false, manualPnl: true,
    buyLabel: 'Invest', sellLabel: 'Redeem',
    desc: 'You invest money; the NAV grows it. Set the current value to see live gain/loss; SIP can auto-invest monthly.',
    configFields: [
      { key: 'market_value', label: 'Current value (NAV worth)', type: 'number', placeholder: '12500', hint: 'your fund’s current worth — updates the P&L chip' },
    ],
    compute: (inv, cfg) => {
      const mv = cfg.market_value || 0;
      if (!(mv > 0)) return [];
      const g = r2(mv - (Number(inv.value_in) || 0));
      return [
        { label: 'Current value', value: money(mv), tone: 'em' },
        { label: 'P&L vs invested', value: `${g >= 0 ? '+' : '−'}${money(Math.abs(g))}`, tone: g >= 0 ? 'em' : 'ro' },
      ];
    },
  },
  {
    key: 'reit', label: 'REIT', icon: Building2, unitBased: false, manualPnl: true,
    buyLabel: 'Invest', sellLabel: 'Redeem',
    desc: 'Real-estate fund — invest money, set current value to track it.',
    configFields: [
      { key: 'market_value', label: 'Current value', type: 'number', placeholder: '8000' },
    ],
    compute: (inv, cfg) => {
      const mv = cfg.market_value || 0;
      if (!(mv > 0)) return [];
      const g = r2(mv - (Number(inv.value_in) || 0));
      return [
        { label: 'Current value', value: money(mv), tone: 'em' },
        { label: 'P&L vs invested', value: `${g >= 0 ? '+' : '−'}${money(Math.abs(g))}`, tone: g >= 0 ? 'em' : 'ro' },
      ];
    },
  },
  {
    key: 'fd', label: 'Fixed Deposit', icon: Landmark, unitBased: false, manualPnl: true,
    buyLabel: 'Open FD', sellLabel: 'Break–Redeem', payoutLabel: 'Receive interest',
    desc: 'Single or Recurring (RD). Set rate, tenure & compounding; get maturity value, effective rate and early-break rate. Interest can be received monthly/quarterly or reinvested.',
    configFields: [
      { key: 'fd_mode', label: 'FD type', type: 'select', options: [{ v: 'single', l: 'Single (lump sum)' }, { v: 'rd', l: 'Recurring Deposit (monthly)' }] },
      { key: 'rate_pct', label: 'Interest rate % / year', type: 'number', placeholder: '7.1' },
      { key: 'tenure_months', label: 'Tenure (months)', type: 'number', placeholder: '36' },
      { key: 'installment', label: 'Monthly installment (RD)', type: 'number', placeholder: '1000' },
      { key: 'start_date', label: 'Start date', type: 'date' },
      { key: 'compounding', label: 'Compounding', type: 'select', options: COMP_OPTIONS },
      { key: 'break_penalty_pct', label: 'Early-break penalty (% off rate)', type: 'number', placeholder: '1.0' },
    ],
    compute: (inv, cfg) => {
      const s: StatLine[] = [];
      const rate = cfg.rate_pct || 0;
      const months = cfg.tenure_months || 0;
      const isRD = cfg.fd_mode === 'rd';
      if (isRD) {
        const M = cfg.installment || 0;
        if (M > 0 && months > 0 && rate > 0) {
          s.push({ label: 'Monthly', value: money(M), tone: 'mut' });
          s.push({ label: 'Est. maturity value', value: money(rdMaturity(M, rate, months)), tone: 'em' });
          s.push({ label: 'Total invested at end', value: money(M * months), tone: 'gold' });
        } else if (M > 0) {
          s.push({ label: 'Monthly', value: money(M), tone: 'mut' });
        }
      } else {
        const P = Number(inv.value_in) || 0;
        if (P > 0 && rate > 0 && months > 0) {
          const years = months / 12;
          const mat = fdMaturity(P, rate, years, cfg.compounding || 'quarterly');
          s.push({ label: 'Maturity value', value: money(mat), tone: 'em' });
          s.push({ label: 'Interest earned', value: `+${money(mat - P)}`, tone: 'em' });
          if (years > 0) s.push({ label: 'Effective annual rate', value: `${(((Math.pow(mat / P, 1 / years) - 1) * 100)).toFixed(2)}%`, tone: 'gold' });
          if (cfg.start_date && months > 0) s.push({ label: 'Matures', value: fmtDate(addMonths(cfg.start_date, months)), tone: 'mut' });
        } else if (rate > 0) {
          s.push({ label: 'Rate', value: `${rate}%`, tone: 'mut' });
        }
      }
      const brk = rate - (cfg.break_penalty_pct || 0);
      if (rate > 0 && brk > 0) s.push({ label: 'Early-break rate', value: `${brk.toFixed(2)}%`, tone: 'ro' });
      return s;
    },
  },
  {
    key: 'bond', label: 'Bond', icon: BadgePercent, unitBased: false, manualPnl: true,
    buyLabel: 'Purchase', sellLabel: 'Sell', payoutLabel: 'Receive coupon',
    desc: 'Lend to a company/government — fixed coupon income until maturity. Record each coupon as it pays.',
    configFields: [
      { key: 'face_value', label: 'Face value per bond', type: 'number', placeholder: '1000' },
      { key: 'coupon_pct', label: 'Coupon % / year', type: 'number', placeholder: '5.5' },
      { key: 'maturity_date', label: 'Maturity date', type: 'date' },
      { key: 'market_price', label: 'Current market price', type: 'number', placeholder: '1010' },
    ],
    compute: (inv, cfg) => {
      const s: StatLine[] = [];
      const face = cfg.face_value || 0;
      const coupon = cfg.coupon_pct || 0;
      if (face > 0 && coupon > 0) {
        s.push({ label: 'Coupon / bond / yr', value: `+${money((face * coupon) / 100)}`, tone: 'em' });
        if ((Number(inv.value_in) || 0) > 0) s.push({ label: 'Income on holdings / yr', value: `+${money(((Number(inv.value_in) || 0) / face) * (face * coupon) / 100)}`, tone: 'em' });
      }
      if (cfg.maturity_date) s.push({ label: 'Matures', value: fmtDate(new Date(`${cfg.maturity_date}T00:00:00Z`)), tone: 'mut' });
      const mp = cfg.market_price || 0;
      if (mp > 0 && face > 0) {
        const g = r2(mp - face);
        s.push({ label: 'Price vs face', value: `${g >= 0 ? '+' : '−'}${money(Math.abs(g))}`, tone: g >= 0 ? 'em' : 'ro' });
      }
      return s;
    },
  },
  {
    key: 'other', label: 'Other', icon: CircleDashed, unitBased: false, manualPnl: true,
    buyLabel: 'Put in', sellLabel: 'Take out',
    desc: 'PPF, insurance policy, startup, commodity… — track money in/out with your own notes.',
    configFields: [],
    compute: () => [],
  },
];

export const invType = (key?: string | null): InvTypeDef => INV_TYPES.find((t) => t.key === key) || INV_TYPES[INV_TYPES.length - 1];
