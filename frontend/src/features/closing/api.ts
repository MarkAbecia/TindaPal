import { useQuery } from '@tanstack/react-query';

import { refresh } from '@/features/sales/api';
import { type Centavos, dbCentavos, fromCentavos } from '@/lib/money';
import { supabase } from '@/lib/supabase';

export type Count = { expected: Centavos; actual: Centavos };
export type CashCount = Count & { leftInDrawer: Centavos };

/** Today's kaha count, or null. `hasEarlier` = a count exists before this day (so no opening to type). */
export function useCashCount(day: string) {
  return useQuery({
    queryKey: ['cash-count', day],
    queryFn: async () => {
      const [today, earlier] = await Promise.all([
        supabase.from('cash_counts').select('expected, counted, left_in_drawer').eq('day', day).maybeSingle(),
        supabase.from('cash_counts').select('id').lt('day', day).limit(1),
      ]);
      if (today.error) throw today.error;
      if (earlier.error) throw earlier.error;
      const r = today.data;
      const count: CashCount | null = r && {
        expected: dbCentavos(r.expected),
        actual: dbCentavos(r.counted),
        leftInDrawer: dbCentavos(r.left_in_drawer),
      };
      return { count, hasEarlier: earlier.data.length > 0 };
    },
  });
}

/** Wallet counts saved today, by wallet id. */
export function useWalletCounts(day: string) {
  return useQuery({
    queryKey: ['wallet-counts', day],
    queryFn: async () => {
      const { data, error } = await supabase.from('wallet_reconciliations').select('wallet_id, expected, actual').eq('day', day);
      if (error) throw error;
      return new Map<string, Count>(
        data.map((r) => [r.wallet_id, { expected: dbCentavos(r.expected), actual: dbCentavos(r.actual) }]),
      );
    },
  });
}

/** Owner only (the bantay counts blind): what the kaha should hold right now. */
export function useExpectedCash(enabled: boolean) {
  return useQuery({
    queryKey: ['expected-cash'],
    enabled,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('expected_cash');
      if (error) throw error;
      const r = (data as { opening: number; expected: number }[])[0];
      return { opening: dbCentavos(r.opening), expected: dbCentavos(r.expected) };
    },
  });
}

const CLOSING_KEYS = ['cash-count', 'wallet-counts', 'expected-cash'];

export async function recordCashCount(counted: Centavos, leftInDrawer: Centavos, opening: Centavos | null) {
  const { error } = await supabase.rpc('record_cash_count', {
    p_counted: fromCentavos(counted),
    p_left_in_drawer: fromCentavos(leftInDrawer),
    p_opening: opening === null ? null : fromCentavos(opening),
  });
  if (error) throw error;
  await refresh(...CLOSING_KEYS);
}

export async function recordWalletCount(walletId: string, actual: Centavos) {
  const { error } = await supabase.rpc('record_wallet_count', { p_wallet_id: walletId, p_actual: fromCentavos(actual) });
  if (error) throw error;
  await refresh(...CLOSING_KEYS);
}
