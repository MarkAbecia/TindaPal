// types only: the api modules pull in Supabase, which unit tests don't load
import type { Product } from '@/features/products/api';
import type { Wallet } from '@/features/wallets/api';

/** What the owner should look at now: active products that are low or out (out first), and
 *  active wallets at or below their low level. Same rule as the push triggers. */
export function needsAttention(products: Product[], wallets: Wallet[]) {
  const stock = products
    .filter((p) => p.status === 'active' && p.stockQty <= p.lowStockAt) // = stockLevel() low or out
    .sort((a, b) => a.stockQty - b.stockQty || a.name.localeCompare(b.name));
  const money = wallets.filter((w) => w.isActive && w.balance <= w.low);
  return { stock, money };
}
