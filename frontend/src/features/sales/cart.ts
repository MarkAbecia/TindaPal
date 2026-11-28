import { create } from 'zustand';

import type { Centavos } from '@/lib/money';

export type SoldAs = 'piece' | 'pack';
export type CartLine = { productId: string; as: SoldAs; qty: number };
/** What the cart needs to price a product (display only: the database re-prices every sale). */
export type Priced = { id: string; price: Centavos | null; packPrice: Centavos | null; packSize: number | null };

export const canSellPack = (p: Priced) => p.packSize !== null && p.packPrice !== null;

/** Add `delta` of a product (negative removes); a line that reaches 0 disappears. */
export function addItem(lines: CartLine[], productId: string, as: SoldAs = 'piece', delta = 1): CartLine[] {
  const i = lines.findIndex((l) => l.productId === productId && l.as === as);
  if (i === -1) return delta > 0 ? [...lines, { productId, as, qty: delta }] : lines;
  const qty = lines[i].qty + delta;
  return qty > 0 ? lines.map((l, j) => (j === i ? { ...l, qty } : l)) : lines.filter((_, j) => j !== i);
}

/** Switch a line between piece and pack, merging into an existing line of that kind. */
export function switchAs(lines: CartLine[], productId: string, from: SoldAs): CartLine[] {
  const line = lines.find((l) => l.productId === productId && l.as === from);
  if (!line) return lines;
  const rest = lines.filter((l) => l !== line);
  return addItem(rest, productId, from === 'piece' ? 'pack' : 'piece', line.qty);
}

export function lineTotal(line: CartLine, product: Priced | undefined): Centavos {
  const price = line.as === 'pack' ? product?.packPrice : product?.price;
  return (price ?? 0) * line.qty;
}

export function cartTotal(lines: CartLine[], products: Map<string, Priced>): Centavos {
  return lines.reduce((sum, l) => sum + lineTotal(l, products.get(l.productId)), 0);
}

export const itemCount = (lines: CartLine[]) => lines.reduce((n, l) => n + l.qty, 0);

/** Sukli, or null when the money given doesn't cover the total yet. */
export function sukli(paid: Centavos | null, total: Centavos): Centavos | null {
  return paid !== null && paid >= total ? paid - total : null;
}

// shortcut: Math.random v4 UUID; it is only an idempotency key, not a secret. Use expo-crypto if one is ever needed.
export const uuid = () =>
  'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  });

type CartState = {
  lines: CartLine[];
  /** Sent with the sale so a double tap or retry is recorded once; new after each sale. */
  clientId: string;
  add: (productId: string, as?: SoldAs, delta?: number) => void;
  switchAs: (productId: string, from: SoldAs) => void;
  clear: () => void;
};

export const useCart = create<CartState>((set) => ({
  lines: [],
  clientId: uuid(),
  add: (productId, as, delta) => set((s) => ({ lines: addItem(s.lines, productId, as, delta) })),
  switchAs: (productId, from) => set((s) => ({ lines: switchAs(s.lines, productId, from) })),
  clear: () => set({ lines: [], clientId: uuid() }),
}));
