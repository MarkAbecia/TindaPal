import { manilaDate } from '@/lib/dates';
import type { Centavos } from '@/lib/money';

/** Whole Manila calendar days since `iso` (0 = today). */
export function daysOld(iso: string | null, now: Date = new Date()): number | null {
  if (!iso) return null;
  const ms = Date.parse(`${manilaDate(now)}T00:00:00Z`) - Date.parse(`${manilaDate(new Date(iso))}T00:00:00Z`);
  return Math.round(ms / 86_400_000);
}

/** Over the credit limit after adding `adding`: a warning, never a block. null limit = no limit. */
export const overLimit = (balance: Centavos, limit: Centavos | null, adding: Centavos = 0) =>
  limit !== null && balance + adding > limit;

/** Only the last 4 digits of a phone number are ever kept. */
export const last4 = (input: string) => {
  const digits = input.replace(/\D/g, '');
  return digits.length >= 4 ? digits.slice(-4) : null;
};
