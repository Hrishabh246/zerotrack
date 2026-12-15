/**
 * Simple amortization projection for a debt with fixed monthly payment and
 * optional annual interest rate. Pure function — no state, easy to test.
 */
export type Projection = {
  ok: boolean;
  never?: boolean;           // payment too small to ever clear the balance
  months?: number;
  payoff_date?: string;      // YYYY-MM of the final payment
  total_interest?: number;
};

export function projectDebt(
  balance: number,
  monthly: number,
  annualRatePct: number,
  startDate = new Date(),
): Projection {
  const B = Math.max(0, Number(balance) || 0);
  const P = Number(monthly) || 0;
  const r = (Math.max(0, Number(annualRatePct) || 0) / 100) / 12;

  if (B <= 0) return { ok: true, months: 0, payoff_date: `${startDate.getFullYear()}-${String(startDate.getMonth() + 1).padStart(2, '0')}`, total_interest: 0 };
  if (P <= 0) return { ok: false };
  // Payment never even covers one month of interest → balance will never fall
  if (r > 0 && P <= B * r) return { ok: true, never: true };

  let bal = B;
  let interest = 0;
  const d = new Date(startDate.getFullYear(), startDate.getMonth(), 1);
  for (let m = 1; m <= 600; m++) {
    const i = bal * r;
    interest += i;
    bal = bal + i - P;
    d.setMonth(d.getMonth() + 1);
    if (bal <= 0.005) {
      return {
        ok: true,
        months: m,
        payoff_date: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`,
        total_interest: Math.max(0, interest),
      };
    }
  }
  return { ok: true, never: true }; // >50 years — treat as "not realistic"
}
