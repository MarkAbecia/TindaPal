import { useTranslation } from 'react-i18next';

import { Badge } from '@/components/ui';

import { type Product, stockLevel } from './api';

/** Pending / Ubos na / Paubos na, or nothing when stock is fine. */
export function StockBadge({ product }: { product: Product }) {
  const { t } = useTranslation();
  if (product.status === 'pending') return <Badge tone="pending" label={t('products.pending')} />;
  const level = stockLevel(product);
  if (level === 'out') return <Badge tone="out" label={t('stock.out')} />;
  if (level === 'low') return <Badge tone="low" label={t('stock.lowStock')} />;
  return null;
}
