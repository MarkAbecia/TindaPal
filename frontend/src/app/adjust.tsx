import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { KeyboardAvoidingView, Platform, ScrollView, View } from 'react-native';

import { Button, ChipRow, ErrorText, Field, Text } from '@/components/ui';
import { type AdjustReason, requestAdjustment, useProducts } from '@/features/products/api';
import { useProfile } from '@/features/profile/api';
import { dbErrorKey, dbErrorName } from '@/lib/supabase';

const REASONS: AdjustReason[] = ['sira', 'expired', 'nawala', 'recount'];
const leave = () => (router.canGoBack() ? router.back() : router.replace('/paninda'));

/** Damaged, expired, missing or miscounted stock. The bantay asks; the owner's change applies at once. */
export default function Adjust() {
  const { t } = useTranslation();
  const { product: productId } = useLocalSearchParams<{ product: string }>();
  const isAdmin = useProfile().data?.role === 'admin';
  const product = useProducts().data?.find((p) => p.id === productId);
  const [direction, setDirection] = useState<'less' | 'more'>('less');
  const [qty, setQty] = useState('');
  const [reason, setReason] = useState<AdjustReason>('sira');
  const [note, setNote] = useState('');
  const [error, setError] = useState<{ key: string; name: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);

  const n = /^\d+$/.test(qty.trim()) ? Number(qty) : 0;

  if (sent)
    return (
      <View className="flex-1 justify-center gap-4 bg-canvas px-6">
        <Text weight="heading" className="text-center text-2xl">
          {t(isAdmin ? 'adjust.applied' : 'adjust.sent')}
        </Text>
        <Button label={t('common.back')} onPress={leave} />
      </View>
    );

  const save = async () => {
    if (!product || n <= 0) return;
    setBusy(true);
    setError(null);
    try {
      await requestAdjustment(product.id, direction === 'less' ? -n : n, reason, note);
      setSent(true);
    } catch (e) {
      setError({ key: dbErrorKey(e), name: dbErrorName(e) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <KeyboardAvoidingView className="flex-1" behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerClassName="gap-4 p-4 pb-10" keyboardShouldPersistTaps="handled">
        <Text weight="heading" className="text-2xl">
          {product?.name ?? '…'}
        </Text>
        {product && (
          <Text className="text-base text-muted">{t('adjust.inStock', { count: product.stockQty, unit: product.unit })}</Text>
        )}
        <ChipRow
          selected={direction}
          onSelect={setDirection}
          options={[
            { key: 'less', label: t('adjust.less') },
            { key: 'more', label: t('adjust.more') },
          ]}
        />
        <Field
          label={t('adjust.qty', { unit: product?.unit ?? '' })}
          value={qty}
          onChangeText={setQty}
          keyboardType="number-pad"
          placeholder="0"
        />
        <View className="gap-2">
          <Text weight="semibold" className="text-base">
            {t('adjust.reason')}
          </Text>
          <ChipRow
            selected={reason}
            onSelect={setReason}
            options={REASONS.map((r) => ({ key: r, label: t(`adjust.reasons.${r}`) }))}
          />
        </View>
        <Field label={t('adjust.note')} value={note} onChangeText={setNote} maxLength={200} />
        {direction === 'less' && <Text className="text-sm text-muted">{t('adjust.lossHint')}</Text>}
        {error && <ErrorText>{t(error.key, { name: error.name })}</ErrorText>}
        <Button
          icon="checkmark"
          label={t(isAdmin ? 'adjust.save' : 'adjust.ask')}
          onPress={save}
          busy={busy}
          disabled={!product || n <= 0}
        />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
