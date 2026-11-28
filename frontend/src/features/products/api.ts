import { useQuery } from '@tanstack/react-query';

import { submit, useOutbox } from '@/features/offline/outbox';
import { pendingStock } from '@/features/offline/overlay';
import { uuid } from '@/features/sales/cart';
import { type Centavos, dbCentavos, formatPHP, fromCentavos } from '@/lib/money';
import { supabase } from '@/lib/supabase';
import { queryClient } from '@/stores/session';

export type ProductStatus = 'active' | 'pending' | 'archived';

export type Product = {
  id: string;
  categoryId: string | null;
  name: string;
  unit: string;
  packName: string | null;
  packSize: number | null;
  price: Centavos | null;
  packPrice: Centavos | null;
  stockQty: number;
  lowStockAt: number;
  status: ProductStatus;
  barcode: string | null;
  photoPath: string | null; // in the public product-photos bucket
};

export type Category = { id: string; name: string };

type Row = {
  id: string;
  category_id: string | null;
  name: string;
  unit: string;
  pack_name: string | null;
  pack_size: number | null;
  price: number | null;
  pack_price: number | null;
  stock_qty: number;
  low_stock_at: number;
  status: ProductStatus;
  barcode: string | null;
  photo_path: string | null;
};

const centavosOrNull = (v: number | null) => (v === null ? null : dbCentavos(v));
const dbOrNull = (v: Centavos | null) => (v === null ? null : fromCentavos(v));

export const stockLevel = (p: Product): 'out' | 'low' | 'ok' =>
  p.stockQty <= 0 ? 'out' : p.stockQty <= p.lowStockAt ? 'low' : 'ok';

/** "₱9.00 / sachet · ₱85.00 / tie", or null while it has no price. */
export function priceLine(p: Product) {
  if (p.price === null) return null;
  const piece = `${formatPHP(p.price)} / ${p.unit}`;
  return p.packPrice !== null ? `${piece} · ${formatPHP(p.packPrice)} / ${p.packName}` : piece;
}

/** Active and pending products of the store (archived ones are hidden). Stock includes sales
 * and stock-ins still waiting in the outbox. */
export function useProducts() {
  const query = useServerProducts();
  const items = useOutbox((s) => s.items);
  if (!query.data || !items.length) return query;
  const packs = new Map(query.data.map((p) => [p.id, p.packSize]));
  const pending = pendingStock(items, (id) => packs.get(id) ?? null);
  return { ...query, data: query.data.map((p) => ({ ...p, stockQty: p.stockQty + (pending.get(p.id) ?? 0) })) };
}

function useServerProducts() {
  return useQuery({
    queryKey: ['products'],
    queryFn: async (): Promise<Product[]> => {
      const { data, error } = await supabase
        .from('products')
        .select('id, category_id, name, unit, pack_name, pack_size, price, pack_price, stock_qty, low_stock_at, status, barcode, photo_path')
        .neq('status', 'archived')
        .order('name');
      if (error) throw error;
      return (data as Row[]).map((r) => ({
        id: r.id,
        categoryId: r.category_id,
        name: r.name,
        unit: r.unit,
        packName: r.pack_name,
        packSize: r.pack_size,
        price: centavosOrNull(r.price),
        packPrice: centavosOrNull(r.pack_price),
        stockQty: r.stock_qty,
        lowStockAt: r.low_stock_at,
        status: r.status,
        barcode: r.barcode,
        photoPath: r.photo_path,
      }));
    },
  });
}

export function useCategories() {
  return useQuery({
    queryKey: ['categories'],
    queryFn: async (): Promise<Category[]> => {
      const { data, error } = await supabase.from('categories').select('id, name').order('name');
      if (error) throw error;
      return data;
    },
  });
}

/** Average cost per unit, rounded to the centavo for display. Admin only (RLS returns nothing
 * to encoders), so only call it with `enabled` for admins. */
export function useCosts(enabled: boolean) {
  return useQuery({
    queryKey: ['product-costs'],
    enabled,
    queryFn: async () => {
      const { data, error } = await supabase.from('product_costs').select('product_id, unit_cost');
      if (error) throw error;
      return new Map(data.map((c) => [c.product_id as string, dbCentavos(c.unit_cost as number)]));
    },
  });
}

export type ProductInput = {
  categoryId: string | null;
  name: string;
  unit: string;
  packName: string | null;
  packSize: number | null;
  price: Centavos | null;
  packPrice: Centavos | null;
  lowStockAt: number;
  status: ProductStatus;
  barcode: string | null;
  photoPath?: string | null; // undefined: leave the photo as it is
};

/** Insert (no id) or update. RLS decides what a role may write: encoders only insert pending rows. */
export async function saveProduct(storeId: string, input: ProductInput, id?: string) {
  const row = {
    category_id: input.categoryId,
    name: input.name,
    unit: input.unit,
    pack_name: input.packName,
    pack_size: input.packSize,
    price: dbOrNull(input.price),
    pack_price: dbOrNull(input.packPrice),
    low_stock_at: input.lowStockAt,
    status: input.status,
    barcode: input.barcode,
    ...(input.photoPath !== undefined ? { photo_path: input.photoPath } : {}),
  };
  const { error } = id
    ? await supabase.from('products').update(row).eq('id', id)
    : await supabase.from('products').insert({ ...row, store_id: storeId });
  if (error) throw error;
  await queryClient.invalidateQueries({ queryKey: ['products'] });
}

/** qty in stock units; totalCost is what the receipt says for the whole delivery. */
/** null: offline, waiting in the outbox. */
export async function recordStockIn(productId: string, qty: number, totalCost: Centavos, supplier: string) {
  const sent = await submit(
    'stock_in',
    {
      p_product_id: productId,
      p_qty: qty,
      p_total_cost: fromCentavos(totalCost),
      p_supplier: supplier || null,
      p_client_id: uuid(),
    },
    { amount: totalCost },
  );
  if (!sent) return null;
  await Promise.all(
    ['products', 'product-costs'].map((key) => queryClient.invalidateQueries({ queryKey: [key] })),
  );
  return (sent.data as { stock_qty: number }[])[0].stock_qty;
}

export type AdjustReason = 'sira' | 'expired' | 'nawala' | 'recount';

/** Bantay: waits for the owner. Owner: applied at once (a loss becomes an expense). */
export async function requestAdjustment(productId: string, qtyChange: number, reason: AdjustReason, note: string) {
  const sent = await submit('adjust', {
    p_product_id: productId,
    p_qty_change: qtyChange,
    p_reason: reason,
    p_note: note || null,
    p_client_id: uuid(),
  });
  if (sent) await refreshAfterAdjustment();
}

export async function decideAdjustment(id: string, approve: boolean) {
  const { error } = await supabase.rpc('decide_adjustment', { p_adjustment_id: id, p_approve: approve });
  if (error) throw error;
  await refreshAfterAdjustment();
}

const refreshAfterAdjustment = () =>
  Promise.all(
    ['products', 'approvals', 'daily-summary', 'expenses'].map((key) =>
      queryClient.invalidateQueries({ queryKey: [key] }),
    ),
  );

export type PendingAdjustment = { id: string; product: string; qtyChange: number; reason: AdjustReason; note: string | null };

export function usePendingAdjustments() {
  return useQuery({
    queryKey: ['approvals', 'adjustments'],
    queryFn: async (): Promise<PendingAdjustment[]> => {
      const { data, error } = await supabase
        .from('stock_adjustments')
        .select('id, qty_change, reason, note, products(name)')
        .eq('status', 'pending')
        .order('created_at');
      if (error) throw error;
      return data.map((a) => ({
        id: a.id,
        product: (a.products as unknown as { name: string }).name,
        qtyChange: a.qty_change,
        reason: a.reason,
        note: a.note,
      }));
    },
  });
}
