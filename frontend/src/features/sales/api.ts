import { useQuery } from '@tanstack/react-query';

import { type Centavos, dbCentavos, fromCentavos } from '@/lib/money';
import { supabase } from '@/lib/supabase';
import { queryClient } from '@/stores/session';

import type { CartLine } from './cart';

export type Payment = 'cash' | 'gcash' | 'maya';

/** The database prices the sale; the phone only sends what and how many. */
export async function recordSale(clientId: string, payment: Payment, lines: CartLine[], paid: Centavos | null) {
  const { data, error } = await supabase.rpc('record_sale', {
    p_client_id: clientId,
    p_payment: payment,
    p_items: lines.map((l) => ({ product_id: l.productId, qty: l.qty, as: l.as })),
    p_amount_paid: paid === null ? null : fromCentavos(paid),
  });
  if (error) throw error;
  await Promise.all(
    ['products', 'today-sales-count', 'daily-summary', 'top-products'].map((key) =>
      queryClient.invalidateQueries({ queryKey: [key] }),
    ),
  );
  const row = (data as { total: number; change_due: number }[])[0];
  return { total: dbCentavos(row.total), change: dbCentavos(row.change_due) };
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

export type DailySummary = {
  salesCount: number;
  gross: Centavos;
  cost: Centavos;
  profit: Centavos;
  marginPct: number | null;
  byPayment: Record<Payment, Centavos>;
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
        byPayment: { cash: c('cash'), gcash: c('gcash'), maya: c('maya') },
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
