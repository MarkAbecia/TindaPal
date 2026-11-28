import type { Product } from '@/features/products/api';
import type { Wallet } from '@/features/wallets/api';

import { needsAttention } from './list';

const product = (name: string, stockQty: number, status: Product['status'] = 'active'): Product => ({
  id: name, categoryId: null, name, unit: 'piraso', packName: null, packSize: null, price: 900,
  packPrice: null, stockQty, lowStockAt: 5, status, barcode: null, photoPath: null,
});
const wallet = (name: string, balance: number, isActive = true): Wallet => ({
  id: name, name, type: 'gcash', budget: 0, balance, low: 50000, isActive,
});

test('lists low and out products (out first) and wallets at or below their low level', () => {
  const { stock, money } = needsAttention(
    [product('Kape', 4), product('Asin', 0), product('Bigas', 6), product('Lumang', 0, 'archived'), product('Tuyo', 5)],
    [wallet('GCash', 50000), wallet('Maya', 50001), wallet('Luma', 0, false)],
  );
  expect(stock.map((p) => p.name)).toEqual(['Asin', 'Kape', 'Tuyo']);
  expect(money.map((w) => w.name)).toEqual(['GCash']);
});
