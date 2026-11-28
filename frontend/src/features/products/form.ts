import { z } from 'zod';

import { type Centavos, fromCentavos, parsePesos } from '@/lib/money';

import type { Product, ProductInput, ProductStatus } from './api';

/** The product form as typed (strings); messages are i18n keys. */
export type ProductForm = {
  name: string;
  barcode: string;
  categoryId: string | null;
  unit: string;
  price: string;
  hasPack: boolean;
  packName: string;
  packSize: string;
  packPrice: string;
  lowStockAt: string;
};

export const money = (v: string): Centavos | null => {
  const c = parsePesos(v);
  return c !== null && c >= 0 ? c : null;
};

/** Encoders only name a product (it stays pending); admins also price it. */
export const productSchema = (isAdmin: boolean) =>
  z
    .object({
      name: z.string().trim().min(1, 'products.nameRequired').max(100),
      barcode: z.string().trim().max(64, 'products.badBarcode'),
      categoryId: z.string().nullable(),
      unit: z.string().trim().min(1, 'products.unitRequired').max(30),
      price: z.string(),
      hasPack: z.boolean(),
      packName: z.string(),
      packSize: z.string(),
      packPrice: z.string(),
      lowStockAt: z.string().regex(/^\d{1,6}$/, 'products.badWhole'),
    })
    .superRefine((v, ctx) => {
      if (!isAdmin) return;
      if (!v.price.trim()) ctx.addIssue({ code: 'custom', path: ['price'], message: 'products.priceRequired' });
      else if (money(v.price) === null) ctx.addIssue({ code: 'custom', path: ['price'], message: 'products.badAmount' });
      const size = /^\d{1,5}$/.test(v.packSize) ? Number(v.packSize) : 0;
      if (v.hasPack && (!v.packName.trim() || size < 2 || money(v.packPrice) === null)) {
        ctx.addIssue({ code: 'custom', path: ['packPrice'], message: 'products.packIncomplete' });
      }
    });

/** Validated form -> row. Encoders send no prices or pack (RLS would refuse a priced row). */
export function toInput(v: ProductForm, isAdmin: boolean, status: ProductStatus): ProductInput {
  const pack = isAdmin && v.hasPack;
  return {
    name: v.name.trim(),
    barcode: v.barcode.trim() || null,
    categoryId: v.categoryId,
    unit: v.unit.trim(),
    price: isAdmin ? money(v.price) : null,
    packName: pack ? v.packName.trim() : null,
    packSize: pack ? Number(v.packSize) : null,
    packPrice: pack ? money(v.packPrice) : null,
    lowStockAt: Number(v.lowStockAt),
    status,
  };
}

export function fromProduct(p?: Product, barcode?: string): ProductForm {
  return {
    name: p?.name ?? '',
    barcode: p?.barcode ?? barcode ?? '',
    categoryId: p?.categoryId ?? null,
    unit: p?.unit ?? 'piraso',
    price: p?.price != null ? fromCentavos(p.price) : '',
    hasPack: p?.packPrice != null,
    packName: p?.packName ?? '',
    packSize: p?.packSize != null ? String(p.packSize) : '',
    packPrice: p?.packPrice != null ? fromCentavos(p.packPrice) : '',
    lowStockAt: String(p?.lowStockAt ?? 5),
  };
}

/** The product a scanned code belongs to (archived ones are not loaded). */
export const findByBarcode = (products: Product[], code: string) => products.find((p) => p.barcode === code.trim());

/** Tubo for one unit and the margin %, for display. null until a cost is known. */
export function unitProfit(price: Centavos | null, cost: Centavos | undefined) {
  if (price === null || cost === undefined) return null;
  const profit = price - cost;
  return { profit, marginPct: price > 0 ? Math.round((profit * 1000) / price) / 10 : null };
}
