import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, FlatList, Pressable, TextInput, View } from 'react-native';

import { Button, ChipRow, ErrorText, Text } from '@/components/ui';
import { stockLevel, useCategories, useProducts } from '@/features/products/api';
import { StockBadge } from '@/features/products/StockBadge';
import { useTodaySalesCount } from '@/features/sales/api';
import { canSellPack, cartTotal, itemCount, useCart } from '@/features/sales/cart';
import { formatPHP } from '@/lib/money';
import { palette } from '@/lib/theme';

export default function Benta() {
  const { t } = useTranslation();
  const products = useProducts();
  const categories = useCategories();
  const todayCount = useTodaySalesCount();
  const lines = useCart((s) => s.lines);
  const add = useCart((s) => s.add);
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('all');

  const sellable = (products.data ?? []).filter((p) => p.status === 'active');
  const byId = new Map(sellable.map((p) => [p.id, p]));
  const q = query.trim().toLowerCase();
  const shown = sellable.filter(
    (p) => p.name.toLowerCase().includes(q) && (category === 'all' || p.categoryId === category),
  );
  const inCart = (id: string) => lines.filter((l) => l.productId === id).reduce((n, l) => n + l.qty, 0);
  const total = cartTotal(lines, byId);

  return (
    <View className="flex-1 bg-canvas">
      <View className="gap-2 px-4 pt-3 pb-2">
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder={t('sales.searchProducts')}
          accessibilityLabel={t('sales.searchProducts')}
          placeholderTextColor={palette.muted}
          className="min-h-[48px] rounded-2xl border-2 border-line bg-card px-4 font-body text-lg text-fg"
        />
        <ChipRow
          selected={category}
          onSelect={setCategory}
          options={[
            { key: 'all', label: t('common.all') },
            ...(categories.data ?? []).map((c) => ({ key: c.id, label: c.name })),
          ]}
        />
        {todayCount.data !== undefined && (
          <Pressable
            accessibilityRole="link"
            onPress={() => router.push('/sales')}
            className="min-h-[48px] flex-row items-center gap-1 self-start"
          >
            <Text weight="semibold" className="text-base text-brand-ink">
              {t('sales.todayCount', { count: todayCount.data })}
            </Text>
            <Ionicons name="chevron-forward" size={18} color={palette.brandInk} />
          </Pressable>
        )}
      </View>

      {products.isPending ? (
        <ActivityIndicator className="mt-8" color={palette.brand} />
      ) : products.isError ? (
        <View className="gap-3 px-4">
          <ErrorText>{t('common.error')}</ErrorText>
          <Button label={t('common.retry')} onPress={() => products.refetch()} />
        </View>
      ) : (
        <FlatList
          data={shown}
          keyExtractor={(p) => p.id}
          numColumns={2}
          columnWrapperClassName="gap-2"
          contentContainerClassName="gap-2 px-4 pb-28"
          keyboardShouldPersistTaps="handled"
          ListEmptyComponent={
            <Text className="mt-8 text-center text-base text-muted">
              {sellable.length ? t('products.none') : t('sales.noProducts')}
            </Text>
          }
          renderItem={({ item: p }) => {
            const n = inCart(p.id);
            return (
              <View
                className={`flex-1 overflow-hidden rounded-2xl border-2 bg-card ${n ? 'border-brand' : 'border-line'} ${
                  stockLevel(p) === 'out' ? 'opacity-60' : ''
                }`}
              >
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={t('sales.addOne', { name: p.name })}
                  onPress={() => add(p.id)}
                  className="min-h-[96px] gap-1 p-3 active:bg-brand-soft"
                >
                  <View className="flex-row items-start justify-between gap-1">
                    <Text weight="semibold" numberOfLines={2} className="shrink text-base">
                      {p.name}
                    </Text>
                    {n > 0 && (
                      <View className="h-7 min-w-[28px] items-center justify-center rounded-full bg-brand px-1">
                        <Text weight="bold" className="text-sm text-white">
                          {n}
                        </Text>
                      </View>
                    )}
                  </View>
                  <Text weight="bold" className="text-lg text-brand-ink">
                    {formatPHP(p.price ?? 0)}
                    <Text className="text-sm text-muted"> / {p.unit}</Text>
                  </Text>
                  <StockBadge product={p} />
                </Pressable>
                {canSellPack(p) && (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={t('sales.addOne', { name: `${p.packName} ${p.name}` })}
                    onPress={() => add(p.id, 'pack')}
                    className="min-h-[48px] items-center justify-center border-t border-line bg-surface active:bg-brand-soft"
                  >
                    <Text weight="semibold" className="text-base text-brand-ink">
                      {t('sales.addPack', { pack: p.packName })} · {formatPHP(p.packPrice ?? 0)}
                    </Text>
                  </Pressable>
                )}
              </View>
            );
          }}
        />
      )}

      {lines.length > 0 && (
        <Pressable
          accessibilityRole="button"
          onPress={() => router.push('/checkout')}
          className="absolute right-4 bottom-4 left-4 min-h-[64px] flex-row items-center justify-between rounded-2xl bg-brand px-5 active:opacity-90"
        >
          <View>
            <Text className="text-base text-white">{t('sales.items', { count: itemCount(lines) })}</Text>
            <Text weight="heading" className="text-2xl text-white">
              {formatPHP(total)}
            </Text>
          </View>
          <View className="flex-row items-center gap-1">
            <Text weight="bold" className="text-xl text-white">
              {t('sales.pay')}
            </Text>
            <Ionicons name="chevron-forward" size={24} color={palette.onBrand} />
          </View>
        </Pressable>
      )}
    </View>
  );
}
