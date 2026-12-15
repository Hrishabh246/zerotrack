import { getCurrencySymbol } from './currency';

export function money(v: number | null | undefined, decimals?: number): string {
  if (v === null || v === undefined || Number.isNaN(v)) return '—';
  const d = decimals !== undefined ? decimals : Math.abs(v) >= 100 ? 0 : 2;
  const sign = v < 0 ? '-' : '';
  const s = new Intl.NumberFormat('en-US', {
    minimumFractionDigits: d,
    maximumFractionDigits: d,
  }).format(Math.abs(v));
  return `${sign}${getCurrencySymbol()}${s}`;
}

export function pct(part: number, whole: number): number | null {
  if (!whole) return null;
  return Math.round((part / whole) * 100);
}
