import { zodResolver } from '@hookform/resolvers/zod';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, KeyboardAvoidingView, Platform, ScrollView, View } from 'react-native';

import { PhotoField } from '@/components/PhotoField';
import { Button, Chip, ChipRow, ErrorText, Field, Text } from '@/components/ui';
import {
  type Category,
  type Product,
  type ProductStatus,
  saveProduct,
  useCategories,
  useCosts,
  useProducts,
} from '@/features/products/api';
import { ScanButton } from '@/features/products/Scanner';
import { fromProduct, money, type ProductForm, productSchema, toInput, unitProfit } from '@/features/products/form';
import { useProfile } from '@/features/profile/api';
import { type Centavos, formatPHP } from '@/lib/money';
import { productPhotoUrl, removePhoto } from '@/lib/photos';
import { dbErrorKey } from '@/lib/supabase';
import { palette } from '@/lib/theme';
import { needsInternet } from '@/features/offline/ui';

type TextName = 'name' | 'barcode' | 'unit' | 'price' | 'packName' | 'packSize' | 'packPrice' | 'lowStockAt';

function ProductScreen() {
  const { t } = useTranslation();
  // barcode: a scanned code nobody has yet (Benta / Paninda send it here)
  const { id, barcode } = useLocalSearchParams<{ id: string; barcode?: string }>();
  const isNew = id === 'new';
  const profile = useProfile().data;
  const isAdmin = profile?.role === 'admin';
  const products = useProducts();
  const categories = useCategories();
  const costs = useCosts(isAdmin && !isNew);
  const product = isNew ? undefined : products.data?.find((p) => p.id === id);

  if (!profile || (!isNew && products.isPending)) {
    return <ActivityIndicator className="mt-8" color={palette.brand} />;
  }
  if (!isNew && !product) {
    return (
      <View className="p-4">
        <ErrorText>{t('products.none')}</ErrorText>
      </View>
    );
  }
  return (
    <>
      <Stack.Screen options={{ title: t(isNew ? 'products.new' : 'products.edit') }} />
      <ProductEditor
        product={product}
        barcode={barcode}
        isAdmin={isAdmin}
        storeId={profile.store_id}
        categories={categories.data ?? []}
        cost={product && costs.data?.get(product.id)}
      />
    </>
  );
}

function ProductEditor({
  product,
  barcode,
  isAdmin,
  storeId,
  categories,
  cost,
}: {
  product?: Product;
  barcode?: string;
  isAdmin: boolean;
  storeId: string;
  categories: Category[];
  cost?: Centavos;
}) {
  const { t } = useTranslation();
  const [error, setError] = useState<string | null>(null);
  // undefined: photo unchanged; a bantay adds one only to the product they are suggesting
  const [photoPath, setPhotoPath] = useState<string | null | undefined>(undefined);
  const { control, handleSubmit, formState, setValue } = useForm<ProductForm>({
    resolver: zodResolver(productSchema(isAdmin)),
    defaultValues: fromProduct(product, barcode),
  });
  const [unitValue, hasPack, price, packName, packSizeValue, packPrice] = useWatch({
    control,
    name: ['unit', 'hasPack', 'price', 'packName', 'packSize', 'packPrice'],
  });
  const unit = unitValue.trim() || t('products.unit');

  const save = (status: ProductStatus) =>
    handleSubmit(async (values) => {
      setError(null);
      try {
        await saveProduct(storeId, { ...toInput(values, isAdmin, status), photoPath }, product?.id);
        if (photoPath !== undefined && product?.photoPath) void removePhoto('product-photos', product.photoPath);
        if (router.canGoBack()) router.back();
        else router.replace('/paninda');
      } catch (e) {
        // the only unique column a product has besides its id
        setError((e as { code?: string }).code === '23505' ? 'products.barcodeTaken' : dbErrorKey(e));
      }
    })();

  const text = (name: TextName, label: string, opts: { numeric?: 'decimal' | 'whole'; hint?: string } = {}) => (
    <Controller
      control={control}
      name={name}
      render={({ field: { value, onChange, onBlur }, fieldState }) => (
        <Field
          label={label}
          value={value}
          onChangeText={onChange}
          onBlur={onBlur}
          hint={opts.hint}
          error={fieldState.error?.message}
          keyboardType={opts.numeric === 'decimal' ? 'decimal-pad' : opts.numeric === 'whole' ? 'number-pad' : 'default'}
        />
      )}
    />
  );

  const piece = unitProfit(money(price), cost);
  const packSize = Number(packSizeValue);
  const pack =
    hasPack && cost !== undefined && packSize >= 2 ? unitProfit(money(packPrice), cost * packSize) : null;

  return (
    <KeyboardAvoidingView className="flex-1" behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerClassName="gap-5 p-4 pb-10" keyboardShouldPersistTaps="handled">
        {text('name', t('products.name'))}
        <View className="flex-row items-end gap-2">
          <View className="flex-1">{text('barcode', t('products.barcode'), { numeric: 'whole', hint: t('products.barcodeHint') })}</View>
          <View className={formState.errors.barcode ? 'mb-8' : 'mb-6'}>
            <ScanButton onCode={(code) => setValue('barcode', code, { shouldDirty: true })} />
          </View>
        </View>
        {(isAdmin || !product) && (
          <PhotoField
            label={t('photos.product')}
            bucket="product-photos"
            storeId={storeId}
            preview={product?.photoPath ? productPhotoUrl(product.photoPath) : null}
            onChange={setPhotoPath}
          />
        )}
        <View className="gap-2">
          <Text weight="semibold" className="text-base">
            {t('products.category')}
          </Text>
          <Controller
            control={control}
            name="categoryId"
            render={({ field: { value, onChange } }) => (
              <ChipRow
                selected={value ?? 'none'}
                onSelect={(k) => onChange(k === 'none' ? null : k)}
                options={[
                  { key: 'none', label: t('products.noCategory') },
                  ...categories.map((c) => ({ key: c.id, label: c.name })),
                ]}
              />
            )}
          />
        </View>
        {text('unit', t('products.unit'), { hint: t('products.unitHint') })}

        {isAdmin ? (
          <>
            {text('price', t('products.price', { unit }), { numeric: 'decimal' })}
            <Controller
              control={control}
              name="hasPack"
              render={({ field: { value, onChange } }) => (
                <View className="flex-row">
                  <Chip label={t('products.pack')} selected={value} onPress={() => onChange(!value)} />
                </View>
              )}
            />
            {hasPack && (
              <View className="gap-4 rounded-2xl bg-surface p-4">
                {text('packName', t('products.packName'))}
                {text('packSize', t('products.packSize', { unit }), { numeric: 'whole' })}
                {text('packPrice', t('products.packPrice'), { numeric: 'decimal' })}
              </View>
            )}
            {product && (
              <View className="gap-1 rounded-2xl border-2 border-brand bg-brand-soft p-4">
                {cost === undefined ? (
                  <Text className="text-base">{t('products.noCost')}</Text>
                ) : (
                  <>
                    <Text className="text-base">
                      {t('products.cost', { unit: product.unit })}: {formatPHP(cost)}
                    </Text>
                    {piece && <ProfitLine label={t('products.profitPer', { unit })} {...piece} />}
                    {pack && <ProfitLine label={t('products.profitPer', { unit: packName })} {...pack} />}
                  </>
                )}
              </View>
            )}
          </>
        ) : (
          <Text className="rounded-2xl bg-surface p-4 text-base">{t('products.pendingNote')}</Text>
        )}

        {text('lowStockAt', t('products.lowStockAt'), { numeric: 'whole' })}
        {error && <ErrorText>{t(error)}</ErrorText>}

        <Button
          label={t(isAdmin && product?.status === 'pending' ? 'products.approve' : 'common.save')}
          onPress={() => save(isAdmin ? 'active' : 'pending')}
          busy={formState.isSubmitting}
        />
        {product && (
          <Button
            icon="download-outline"
            variant="secondary"
            label={t('products.stockIn')}
            onPress={() => router.push(`/stock-in?product=${product.id}`)}
          />
        )}
        {product?.status === 'active' && (
          <Button
            icon="construct-outline"
            variant="secondary"
            label={t('adjust.title')}
            onPress={() => router.push(`/adjust?product=${product.id}`)}
          />
        )}
        {isAdmin && product && (
          <Button
            icon="archive-outline"
            variant="secondary"
            label={t('products.archive')}
            onPress={() => save('archived')}
          />
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function ProfitLine({ label, profit, marginPct }: { label: string; profit: Centavos; marginPct: number | null }) {
  const { t } = useTranslation();
  return (
    <Text weight="bold" className={`text-lg ${profit < 0 ? 'text-danger-ink' : 'text-brand-ink'}`}>
      {label}: {formatPHP(profit)}
      {marginPct !== null && ` · ${t('products.margin', { pct: marginPct })}`}
    </Text>
  );
}

export default needsInternet(ProductScreen);
