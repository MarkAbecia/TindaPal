import { useQuery } from '@tanstack/react-query';

import { submit } from '@/features/offline/outbox';
import { manilaDate } from '@/lib/dates';
import { type Centavos, dbCentavos, fromCentavos } from '@/lib/money';
import { supabase } from '@/lib/supabase';
import { queryClient } from '@/stores/session';

import type { CartLine } from './cart';

export type Payment = 'cash' | 'gcash' | 'maya' | 'utang';

// every screen that shows money or stock: refetch after anything moves it
const MONEY_KEYS = ['products', 'today-sales-count', 'today-sales', 'daily-summary', 'top-products', 'approvals', 'wallets', 'wallet-txns'];

export const refresh = (...keys: string[]) =>
  Promise.all([...MONEY_KEYS, ...keys].map((key) => queryClient.invalidateQueries({ queryKey: [key] })));

/** The database prices the sale; the phone only sends what and how many. Offline it waits in
 * the outbox (`queued`), and the sukli is worked out from the total the phone showed. */
export async function recordSale(
  clientId: string,
  payment: Payment,
  lines: CartLine[],
  paid: Centavos | null,
  customerId: string | null,
  walletId: string | null,
  localTotal: Centavos,
) {
  const sent = await submit(
    'sale',
    {
      p_client_id: clientId,
      p_payment: payment,
      p_items: lines.map((l) => ({ product_id: l.productId, qty: l.qty, as: l.as })),
      p_amount_paid: paid === null ? null : fromCentavos(paid),
      p_customer_id: customerId,
      p_wallet_id: walletId,
    },
    { amount: localTotal, localTotal },
  );
  if (!sent) return { total: localTotal, change: paid === null ? 0 : Math.max(paid - localTotal, 0), queued: true };
  await refresh('customers', 'customer-history');
  const row = (sent.data as { total: number; change_due: number }[])[0];
  return { total: dbCentavos(row.total), change: dbCentavos(row.change_due), queued: false };
}

export function useTodaySalesCount() {
  return useQuery({
    queryKey: ['today-sales-count'],
    queryFn: async () => {
      const { data, error } = await supabase.rpc('today_sales_count');
      if (error) throw error;
      return data as number;
    },
  });
}

export type SaleHeader = {
  id: string;
  soldAt: string;
  payment: Payment;
  total: Centavos;
  status: 'ok' | 'void';
  customer: string | null;
  voidReason: string | null;
  voidRequested: boolean;
};

/** Sale headers (no cost): the bantay sees these too. `requestedOnly` = waiting for the owner. */
/** `review`: sales recorded offline past the stock or the cash given, for the owner to check. */
export function useSales(opts: { day?: string; requestedOnly?: boolean; review?: boolean }) {
  return useQuery({
    queryKey: [opts.requestedOnly || opts.review ? 'approvals' : 'today-sales', opts.review ? 'review' : 'sales', opts.day ?? null],
    queryFn: async (): Promise<SaleHeader[]> => {
      let q = supabase
        .from('sales')
        .select('id, sold_at, payment_method, total, status, void_reason, void_requested_at, customers(name)')
        .order('sold_at', { ascending: false })
        .limit(200);
      if (opts.requestedOnly) q = q.eq('status', 'ok').not('void_requested_at', 'is', null);
      if (opts.review) q = q.eq('needs_review', true);
      if (opts.day) {
        const next = new Date(Date.parse(`${opts.day}T00:00:00+08:00`) + 86_400_000).toISOString();
        q = q.gte('sold_at', `${opts.day}T00:00:00+08:00`).lt('sold_at', next);
      }
      const { data, error } = await q;
      if (error) throw error;
      return data.map((s) => ({
        id: s.id,
        soldAt: s.sold_at,
        payment: s.payment_method,
        total: dbCentavos(s.total),
        status: s.status,
        customer: (s.customers as unknown as { name: string } | null)?.name ?? null,
        voidReason: s.void_reason,
        voidRequested: s.void_requested_at !== null,
      }));
    },
  });
}

export const useTodaySales = () => useSales({ day: manilaDate() });

/** Owner: the flagged offline sale or wallet transaction has been checked. */
export async function clearReview(target: { saleId?: string; txnId?: string }) {
  const { error } = await supabase.rpc('clear_review', { p_sale_id: target.saleId ?? null, p_txn_id: target.txnId ?? null });
  if (error) throw error;
  await refresh();
}

/** Bantay: ask the owner. Owner: void now (stock back, off the report). */
export async function requestVoid(saleId: string, reason: string) {
  const { error } = await supabase.rpc('request_void', { p_sale_id: saleId, p_reason: reason });
  if (error) throw error;
  await refresh();
}

export async function voidSale(saleId: string, reason: string | null = null) {
  const { error } = await supabase.rpc('void_sale', { p_sale_id: saleId, p_reason: reason });
  if (error) throw error;
  await refresh('customers', 'customer-history');
}

export async function rejectVoid(saleId: string) {
  const { error } = await supabase.rpc('reject_void', { p_sale_id: saleId });
  if (error) throw error;
  await refresh();
}

export type DailySummary = {
  salesCount: number;
  gross: Centavos;
  cost: Centavos;
  profit: Centavos;
  marginPct: number | null;
  byPayment: Record<Payment, Centavos>;
  services: Centavos;
  expenses: Centavos;
  netProfit: Centavos;
};

/** Admin only: the database refuses encoders. `day` is a Manila YYYY-MM-DD. */
export function useDailySummary(day: string) {
  return useQuery({
    queryKey: ['daily-summary', day],
    queryFn: async (): Promise<DailySummary> => {
      const { data, error } = await supabase.rpc('daily_summary', { p_day: day });
      if (error) throw error;
      const r = (data as Record<string, number | null>[])[0];
      const c = (k: string) => dbCentavos(r[k] ?? 0);
      return {
        salesCount: r.sales_count ?? 0,
        gross: c('gross'),
        cost: c('cost'),
        profit: c('profit'),
        marginPct: r.margin_pct,
        byPayment: { cash: c('cash'), gcash: c('gcash'), maya: c('maya'), utang: c('utang') },
        services: c('services'),
        expenses: c('expenses'),
        netProfit: c('net_profit'),
      };
    },
  });
}

export type TopProduct = { productId: string; name: string; unitQty: number; revenue: Centavos; profit: Centavos };

export function useTopProducts(day: string) {
  return useQuery({
    queryKey: ['top-products', day],
    queryFn: async (): Promise<TopProduct[]> => {
      const { data, error } = await supabase.rpc('top_products', { p_day: day, p_limit: 5 });
      if (error) throw error;
      return (data as { product_id: string; name: string; unit_qty: number; revenue: number; profit: number }[]).map(
        (r) => ({
          productId: r.product_id,
          name: r.name,
          unitQty: r.unit_qty,
          revenue: dbCentavos(r.revenue),
          profit: dbCentavos(r.profit),
        }),
      );
    },
  });
}
