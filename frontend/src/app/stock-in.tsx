import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FlatList, KeyboardAvoidingView, Platform, Pressable, ScrollView, TextInput, View } from 'react-native';

import { Button, ChipRow, ErrorText, Field, Text } from '@/components/ui';
import { type Product, recordStockIn, useProducts } from '@/features/products/api';
import { money } from '@/features/products/form';
import { StockBadge } from '@/features/products/StockBadge';
import { dbErrorKey } from '@/lib/supabase';
import { palette } from '@/lib/theme';

/** Bagong Dating: qty + what the receipt says. The encoder never sees the resulting cost. */
export default function StockIn() {
  const { t } = useTranslation();
  const params = useLocalSearchParams<{ product?: string }>();
  const products = useProducts();
  const [productId, setProductId] = useState(params.product ?? null);
  const [saved, setSaved] = useState<string | null>(null);
  const product = products.data?.find((p) => p.id === productId);

  if (!product) {
    return (
      <Picker
        products={products.data ?? []}
        saved={saved}
        onPick={(id) => {
          setSaved(null);
          setProductId(id);
        }}
      />
    );
  }
  return (
    <DeliveryForm
      key={product.id}
      product={product}
      onChange={() => setProductId(null)}
      onSaved={(stock) => {
        setSaved(stock === null ? t('sync.savedOffline') : t('stock.saved', { count: stock, unit: product.unit }));
        setProductId(null);
      }}
    />
  );
}

function Picker({
  products,
  saved,
  onPick,
}: {
  products: Product[];
  saved: string | null;
  onPick: (id: string) => void;
}) {
  const { t } = useTranslation();
  const [query, setQuery] = useState('');
  const q = query.trim().toLowerCase();
  return (
    <View className="flex-1 gap-3 px-4 pt-4">
      {saved && (
        <Text
          weight="semibold"
          accessibilityLiveRegion="polite"
          className="rounded-xl bg-brand-soft px-4 py-3 text-base text-brand-ink"
        >
          {saved}
        </Text>
      )}
      <Text weight="heading" className="text-2xl">
        {t('stock.pickProduct')}
      </Text>
      <TextInput
        value={query}
        onChangeText={setQuery}
        placeholder={t('common.search')}
        accessibilityLabel={t('common.search')}
        placeholderTextColor={palette.muted}
        className="min-h-[48px] rounded-2xl border-2 border-line bg-card px-4 font-body text-lg text-fg"
      />
      <FlatList
        data={products.filter((p) => p.name.toLowerCase().includes(q))}
        keyExtractor={(p) => p.id}
        keyboardShouldPersistTaps="handled"
        contentContainerClassName="gap-2 pb-6"
        ListEmptyComponent={<Text className="mt-6 text-center text-base text-muted">{t('products.none')}</Text>}
        renderItem={({ item: p }) => (
          <Pressable
            accessibilityRole="button"
            onPress={() => onPick(p.id)}
            className="min-h-[56px] flex-row items-center justify-between gap-2 rounded-2xl border border-line bg-card px-4 py-3 active:opacity-80"
          >
            <View className="shrink gap-0.5">
              <Text weight="semibold" className="text-lg">
                {p.name}
              </Text>
              <Text className="text-base text-muted">
                {t('products.inStock', { count: p.stockQty, unit: p.unit })}
              </Text>
            </View>
            <StockBadge product={p} />
          </Pressable>
        )}
      />
    </View>
  );
}

function DeliveryForm({
  product,
  onChange,
  onSaved,
}: {
  product: Product;
  onChange: () => void;
  onSaved: (stock: number | null) => void; // null: saved on the phone, sent later
}) {
  const { t } = useTranslation();
  const [by, setBy] = useState<'unit' | 'pack'>('unit');
  const [qty, setQty] = useState('');
  const [total, setTotal] = useState('');
  const [supplier, setSupplier] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const count = /^\d{1,5}$/.test(qty) ? Number(qty) : 0;
  const units = by === 'pack' && product.packSize ? count * product.packSize : count;
  const cost = money(total);

  const submit = async () => {
    if (units <= 0) return setError('products.badWhole');
    if (cost === null) return setError('products.badAmount');
    setError(null);
    setBusy(true);
    try {
      onSaved(await recordStockIn(product.id, units, cost, supplier.trim()));
    } catch (e) {
      setError(dbErrorKey(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <KeyboardAvoidingView className="flex-1" behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerClassName="gap-5 p-4 pb-10" keyboardShouldPersistTaps="handled">
        <View className="gap-1 rounded-2xl bg-surface p-4">
          <Text weight="heading" className="text-2xl">
            {product.name}
          </Text>
          <Text className="text-base">{t('products.inStock', { count: product.stockQty, unit: product.unit })}</Text>
        </View>
        {product.packSize !== null && product.packName && (
          <ChipRow
            selected={by}
            onSelect={setBy}
            options={[
              { key: 'unit', label: product.unit },
              { key: 'pack', label: product.packName },
            ]}
          />
        )}
        <Field label={t('stock.qty')} value={qty} onChangeText={setQty} keyboardType="number-pad" />
        {by === 'pack' && units > 0 && (
          <Text className="-mt-3 text-base text-muted">{t('stock.equals', { count: units, unit: product.unit })}</Text>
        )}
        <Field
          label={t('stock.totalCost')}
          value={total}
          onChangeText={setTotal}
          keyboardType="decimal-pad"
          placeholder="0.00"
        />
        <Field
          label={`${t('stock.supplier')} (${t('common.optional')})`}
          value={supplier}
          onChangeText={setSupplier}
          maxLength={100}
        />
        {error && <ErrorText>{t(error)}</ErrorText>}
        <Button icon="download-outline" label={t('stock.save')} onPress={submit} busy={busy} />
        <Button variant="secondary" label={t('stock.change')} onPress={onChange} />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
