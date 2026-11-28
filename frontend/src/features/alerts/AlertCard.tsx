import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Pressable, View } from 'react-native';

import { Badge, Text } from '@/components/ui';
import { useProducts } from '@/features/products/api';
import { useWallets } from '@/features/wallets/api';
import { formatPHP } from '@/lib/money';

import { needsAttention } from './list';

const SHOWN = 8; // the rest are one tap away in Paninda's "Paubos na" filter

/** Ulat's "needs attention" card: the same low stock / low wallet the owner gets pushes for. */
export function AlertCard() {
  const { t } = useTranslation();
  const { stock, money } = needsAttention(useProducts().data ?? [], useWallets().data ?? []);
  if (!stock.length && !money.length) return null;

  return (
    <View className="gap-2 rounded-2xl border border-line bg-card p-4">
      <Text weight="bold" className="text-lg">
        {t('alerts.title')}
      </Text>
      {money.map((w) => (
        <View key={w.id} className="min-h-12 flex-row items-center justify-between gap-3">
          <View className="flex-1 gap-1">
            <Text className="text-base">{w.name}</Text>
            <Badge tone="low" label={t('alerts.lowBalance')} />
          </View>
          <Text weight="bold" className="text-base">
            {formatPHP(w.balance)}
          </Text>
        </View>
      ))}
      {stock.slice(0, SHOWN).map((p) => (
        <Pressable
          key={p.id}
          accessibilityRole="button"
          onPress={() => router.push(`/product/${p.id}`)}
          className="min-h-12 flex-row items-center justify-between gap-3"
        >
          <View className="flex-1 gap-1">
            <Text className="text-base">{p.name}</Text>
            <Badge tone={p.stockQty <= 0 ? 'out' : 'low'} label={t(p.stockQty <= 0 ? 'stock.out' : 'stock.lowStock')} />
          </View>
          <Text className="text-base text-muted">{t('alerts.left', { count: p.stockQty, unit: p.unit })}</Text>
        </Pressable>
      ))}
      {stock.length > SHOWN && (
        <Pressable accessibilityRole="button" className="min-h-12 justify-center" onPress={() => router.push('/paninda')}>
          <Text weight="semibold" className="text-base text-brand-ink">
            {t('alerts.more', { count: stock.length - SHOWN })}
          </Text>
        </Pressable>
      )}
    </View>
  );
}
