import type { Centavos } from '@/lib/money';

export type FeeKind = 'cash_in' | 'cash_out';
export type FeeRule = { id: string; walletId: string; appliesTo: FeeKind; min: Centavos; max: Centavos; fee: Centavos };

/** Preview only, same pick as the database: the matching bracket with the highest minimum. null = no bracket. */
export function feeFor(rules: FeeRule[], walletId: string, kind: FeeKind, amount: Centavos): Centavos | null {
  const match = rules
    .filter((r) => r.walletId === walletId && r.appliesTo === kind && amount >= r.min && amount <= r.max)
    .sort((a, b) => b.min - a.min)[0];
  return match ? match.fee : null;
}

/** amber at the low level, red at zero or below */
export const walletLevel = (balance: Centavos, low: Centavos): 'ok' | 'low' | 'empty' =>
  balance <= 0 ? 'empty' : balance <= low ? 'low' : 'ok';

/** Share of the budget left, 0..1, for the budget bar. */
export const budgetShare = (balance: Centavos, budget: Centavos) =>
  budget <= 0 ? (balance > 0 ? 1 : 0) : Math.min(Math.max(balance / budget, 0), 1);

/** GCash/Maya reference: keep only the last 4-6 digits. */
export const refDigits = (input: string) => {
  const digits = input.replace(/\D/g, '');
  return digits.length >= 4 ? digits.slice(-6) : null;
};
