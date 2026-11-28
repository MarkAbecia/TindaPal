import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, FlatList, Pressable, TextInput, View } from 'react-native';

import { Button, ChipRow, ErrorText, Text } from '@/components/ui';
import { priceLine, stockLevel, useCategories, useProducts } from '@/features/products/api';
import { findByBarcode } from '@/features/products/form';
import { ScanButton } from '@/features/products/Scanner';
import { StockBadge } from '@/features/products/StockBadge';
import { useProfile } from '@/features/profile/api';
import { productPhotoUrl } from '@/lib/photos';
import { palette } from '@/lib/theme';

export default function Paninda() {
  const { t } = useTranslation();
  const isAdmin = useProfile().data?.role === 'admin';
  const products = useProducts();
  const categories = useCategories();
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('all');

  // found: open it (owner) or record that it arrived (bantay); new: start it with the code filled in
  const onScan = (code: string) => {
    const p = findByBarcode(products.data ?? [], code);
    if (!p) router.push(`/product/new?barcode=${encodeURIComponent(code)}`);
    else router.push(isAdmin ? `/product/${p.id}` : `/stock-in?product=${p.id}`);
  };

  const q = query.trim().toLowerCase();
  const shown = (products.data ?? []).filter(
    (p) =>
      p.name.toLowerCase().includes(q) &&
      (filter === 'all' ||
        (filter === 'low' && p.status === 'active' && stockLevel(p) !== 'ok') ||
        (filter === 'pending' && p.status === 'pending') ||
        p.categoryId === filter),
  );

  return (
    <View className="flex-1 bg-canvas">
      <View className="gap-3 px-4 pt-3 pb-2">
        <View className="flex-row gap-3">
          <View className="flex-1">
            <Button icon="add" label={t('products.new')} onPress={() => router.push('/product/new')} />
          </View>
          <View className="flex-1">
            <Button
              icon="download-outline"
              variant="secondary"
              label={t('products.stockIn')}
              onPress={() => router.push('/stock-in')}
            />
          </View>
        </View>
        <View className="flex-row gap-2">
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder={t('common.search')}
            accessibilityLabel={t('common.search')}
            placeholderTextColor={palette.muted}
            className="min-h-[56px] flex-1 rounded-2xl border-2 border-line bg-card px-4 font-body text-lg text-fg"
          />
          <ScanButton onCode={onScan} />
        </View>
        <ChipRow
          selected={filter}
          onSelect={setFilter}
          options={[
            { key: 'all', label: t('common.all') },
            { key: 'low', label: t('stock.lowStock') },
            { key: 'pending', label: t('products.pending') },
            ...(categories.data ?? []).map((c) => ({ key: c.id, label: c.name })),
          ]}
        />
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
          contentContainerClassName="gap-2 px-4 pb-6"
          ListEmptyComponent={<Text className="mt-8 text-center text-base text-muted">{t('products.none')}</Text>}
          renderItem={({ item: p }) => (
            <Pressable
              accessibilityRole="button"
              // encoders can't edit products; for them a row means "this one arrived"
              onPress={() => router.push(isAdmin ? `/product/${p.id}` : `/stock-in?product=${p.id}`)}
              className="min-h-[64px] flex-row gap-3 rounded-2xl border border-line bg-card px-4 py-3 active:opacity-80"
            >
              {p.photoPath && (
                <Image
                  source={{ uri: productPhotoUrl(p.photoPath) }}
                  style={{ width: 56, height: 56, borderRadius: 12 }}
                  contentFit="cover"
                />
              )}
              <View className="flex-1 gap-1">
                <View className="flex-row items-start justify-between gap-2">
                  <Text weight="semibold" className="shrink text-lg">
                    {p.name}
                  </Text>
                  <StockBadge product={p} />
                </View>
                {priceLine(p) && <Text className="text-base text-muted">{priceLine(p)}</Text>}
                <Text className="text-base">{t('products.inStock', { count: p.stockQty, unit: p.unit })}</Text>
              </View>
            </Pressable>
          )}
        />
      )}
    </View>
  );
}
