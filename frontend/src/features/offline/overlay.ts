import type { Centavos } from '@/lib/money';

import type { Item } from './outbox';

/** What the screens add on top of the server's numbers while actions wait in the outbox. */

type SaleLine = { product_id: string; qty: number; as?: 'piece' | 'pack' };

const bump = <K>(m: Map<K, number>, key: K, n: number) => m.set(key, (m.get(key) ?? 0) + n);

/** Stock units still to come off (waiting sales) or go on (waiting stock-ins), by product. */
export function pendingStock(items: Item[], packSize: (productId: string) => number | null): Map<string, number> {
  const m = new Map<string, number>();
  for (const i of items) {
    if (i.kind === 'sale') {
      for (const l of i.args.p_items as SaleLine[]) {
        bump(m, l.product_id, -(l.as === 'pack' ? l.qty * (packSize(l.product_id) ?? 1) : l.qty));
      }
    } else if (i.kind === 'stock_in') {
      bump(m, i.args.p_product_id as string, i.args.p_qty as number);
    }
  }
  return m;
}

/** Customers added offline, and each customer's utang change still to be sent. */
export function pendingUtang(items: Item[]) {
  const added: { id: string; name: string; phoneLast4: string | null }[] = [];
  const delta = new Map<string, Centavos>();
  for (const i of items) {
    if (i.kind === 'customer') {
      added.push({ id: i.args.id as string, name: i.args.name as string, phoneLast4: (i.args.phone_last4 as string) ?? null });
    } else if (i.kind === 'sale' && i.args.p_payment === 'utang') {
      bump(delta, i.args.p_customer_id as string, i.localTotal ?? 0);
    } else if (i.kind === 'payment') {
      bump(delta, i.args.p_customer_id as string, -(i.amount ?? 0));
    }
  }
  return { added, delta };
}

/** Wallet balance changes still to be sent: cash-in sends e-money out, cash-out takes it in and
 * pays from the reserve. Load is left out: its cost (what leaves the wallet) is owner-only. */
export function pendingWallets(items: Item[], reserveId: string | null): Map<string, Centavos> {
  const m = new Map<string, Centavos>();
  for (const i of items) {
    if (i.kind !== 'wallet') continue;
    const wallet = i.args.p_wallet_id as string;
    const amount = i.amount ?? 0;
    if (i.args.p_type === 'cash_in') bump(m, wallet, -amount);
    if (i.args.p_type === 'cash_out') {
      bump(m, wallet, amount);
      if (reserveId) bump(m, reserveId, -amount);
    }
  }
  return m;
}
