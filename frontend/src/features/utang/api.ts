import { useQuery } from '@tanstack/react-query';

import { type Payment, refresh } from '@/features/sales/api';
import { type Centavos, dbCentavos, fromCentavos } from '@/lib/money';
import { supabase } from '@/lib/supabase';

export type Customer = {
  id: string;
  name: string;
  phoneLast4: string | null;
  creditLimit: Centavos | null;
  balance: Centavos;
  oldestUnpaidAt: string | null;
};

type Row = {
  id: string;
  name: string;
  phone_last4: string | null;
  credit_limit: number | null;
  balance: number;
  oldest_unpaid_at: string | null;
};

/** Active customers with their balance, biggest utang first (computed in the database). */
export function useCustomers() {
  return useQuery({
    queryKey: ['customers'],
    queryFn: async (): Promise<Customer[]> => {
      const { data, error } = await supabase.rpc('customer_balances');
      if (error) throw error;
      return (data as Row[]).map((r) => ({
        id: r.id,
        name: r.name,
        phoneLast4: r.phone_last4,
        creditLimit: r.credit_limit === null ? null : dbCentavos(r.credit_limit),
        balance: dbCentavos(r.balance),
        oldestUnpaidAt: r.oldest_unpaid_at,
      }));
    },
  });
}

/** The database refuses a credit limit from an encoder. */
export async function addCustomer(storeId: string, name: string, phoneLast4: string | null, limit: Centavos | null) {
  const { data, error } = await supabase
    .from('customers')
    .insert({
      store_id: storeId,
      name: name.trim(),
      phone_last4: phoneLast4,
      credit_limit: limit === null ? null : fromCentavos(limit),
    })
    .select('id')
    .single();
  if (error) throw error;
  await refresh('customers');
  return data.id as string;
}

export async function setCreditLimit(id: string, limit: Centavos | null) {
  const { error } = await supabase
    .from('customers')
    .update({ credit_limit: limit === null ? null : fromCentavos(limit) })
    .eq('id', id);
  if (error) throw error;
  await refresh('customers');
}

export async function recordPayment(
  customerId: string,
  amount: Centavos,
  method: Exclude<Payment, 'utang'>,
  walletId: string | null = null,
) {
  const { error } = await supabase.rpc('record_utang_payment', {
    p_customer_id: customerId,
    p_amount: fromCentavos(amount),
    p_payment: method,
    p_wallet_id: walletId,
  });
  if (error) throw error;
  await refresh('customers', 'customer-history');
}

export type HistoryItem = { id: string; at: string; kind: 'utang' | 'payment'; amount: Centavos };

/** Utang sales and payments, newest first. */
export function useCustomerHistory(customerId: string) {
  return useQuery({
    queryKey: ['customer-history', customerId],
    queryFn: async (): Promise<HistoryItem[]> => {
      const [sales, payments] = await Promise.all([
        supabase
          .from('sales')
          .select('id, sold_at, total')
          .eq('customer_id', customerId)
          .eq('payment_method', 'utang')
          .eq('status', 'ok')
          .order('sold_at', { ascending: false })
          .limit(50),
        supabase
          .from('utang_payments')
          .select('id, created_at, amount')
          .eq('customer_id', customerId)
          .order('created_at', { ascending: false })
          .limit(50),
      ]);
      if (sales.error) throw sales.error;
      if (payments.error) throw payments.error;
      return [
        ...sales.data.map((s) => ({ id: s.id, at: s.sold_at, kind: 'utang' as const, amount: dbCentavos(s.total) })),
        ...payments.data.map((p) => ({
          id: p.id,
          at: p.created_at,
          kind: 'payment' as const,
          amount: dbCentavos(p.amount),
        })),
      ].sort((a, b) => b.at.localeCompare(a.at));
    },
  });
}
