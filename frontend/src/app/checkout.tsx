import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, View } from 'react-native';

import { Button, Chip, ChipRow, ErrorText, Field, Text } from '@/components/ui';
import { useProducts } from '@/features/products/api';
import { type Payment, recordSale } from '@/features/sales/api';
import { canSellPack, cartTotal, lineTotal, sukli, useCart } from '@/features/sales/cart';
import { type Centavos, formatPHP, fromCentavos, parsePesos } from '@/lib/money';
import { dbErrorKey } from '@/lib/supabase';
import { palette } from '@/lib/theme';

const BILLS = [20, 50, 100, 200, 500, 1000];
// opened by URL there is no screen to go back to
const leave = () => (router.canGoBack() ? router.back() : router.replace('/'));

export default function Checkout() {
  const { t } = useTranslation();
  const { lines, clientId, add, switchAs, clear } = useCart();
  const products = new Map((useProducts().data ?? []).map((p) => [p.id, p]));
  const [payment, setPayment] = useState<Payment>('cash');
  const [given, setGiven] = useState('');
  // an error belongs to the cart it was raised for: editing the cart hides it
  const [failure, setFailure] = useState<{ key: string; lines: typeof lines } | null>(null);
  const error = failure?.lines === lines ? failure.key : null;
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<Centavos | null>(null);

  if (done !== null) {
    return (
      <View className="flex-1 items-center justify-center gap-4 bg-canvas px-6">
        <Ionicons name="checkmark-circle" size={72} color={palette.brand} />
        <Text weight="heading" className="text-3xl">
          {t('sales.recorded')}
        </Text>
        <Text weight="semibold" className="text-xl text-muted">
          {t('sales.change')}
        </Text>
        <Text weight="heading" accessibilityLiveRegion="polite" className="text-6xl leading-[72px] text-brand-ink">
          {formatPHP(done)}
        </Text>
        <View className="w-full">
          <Button icon="cart-outline" label={t('sales.newSale')} onPress={leave} />
        </View>
      </View>
    );
  }

  const total = cartTotal(lines, products);
  const paid = payment === 'cash' ? (given.trim() ? parsePesos(given) : null) : total;
  const change = sukli(paid, total);

  const finish = async () => {
    setFailure(null);
    setBusy(true);
    try {
      const result = await recordSale(clientId, payment, lines, payment === 'cash' ? paid : null);
      setDone(result.change);
      clear(); // new client id: the next sale is a new sale
    } catch (e) {
      setFailure({ key: dbErrorKey(e), lines });
    } finally {
      setBusy(false);
    }
  };

  if (!lines.length) {
    return (
      <View className="flex-1 justify-center gap-4 bg-canvas px-6">
        <Text className="text-center text-lg text-muted">{t('sales.cartEmpty')}</Text>
        <Button variant="secondary" label={t('common.back')} onPress={leave} />
      </View>
    );
  }

  return (
    <KeyboardAvoidingView className="flex-1" behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerClassName="gap-5 p-4 pb-10" keyboardShouldPersistTaps="handled">
        <View className="gap-2">
          {lines.map((line) => {
            const p = products.get(line.productId);
            const unit = line.as === 'pack' ? p?.packName : p?.unit;
            return (
              <View key={`${line.productId}:${line.as}`} className="gap-2 rounded-2xl border border-line bg-card p-3">
                <View className="flex-row items-start justify-between gap-2">
                  <Text weight="semibold" className="shrink text-lg">
                    {p?.name ?? '…'}
                  </Text>
                  <Text weight="bold" className="text-lg">
                    {formatPHP(lineTotal(line, p))}
                  </Text>
                </View>
                <View className="flex-row items-center justify-between gap-2">
                  {p && canSellPack(p) ? (
                    <Chip
                      label={`${unit} ⇄`}
                      selected={false}
                      onPress={() => switchAs(line.productId, line.as)}
                    />
                  ) : (
                    <Text className="text-base text-muted">{unit}</Text>
                  )}
                  <View className="flex-row items-center gap-3">
                    <Stepper icon="remove" label={t('sales.removeOne', { name: p?.name })} onPress={() => add(line.productId, line.as, -1)} />
                    <Text weight="bold" className="min-w-[32px] text-center text-xl">
                      {line.qty}
                    </Text>
                    <Stepper icon="add" label={t('sales.addOne', { name: p?.name })} onPress={() => add(line.productId, line.as)} />
                  </View>
                </View>
              </View>
            );
          })}
        </View>

        <View className="flex-row items-baseline justify-between">
          <Text weight="semibold" className="text-xl">
            {t('sales.total')}
          </Text>
          <Text weight="heading" className="text-4xl leading-[48px]">
            {formatPHP(total)}
          </Text>
        </View>

        <View className="gap-2">
          <Text weight="semibold" className="text-base">
            {t('sales.payment')}
          </Text>
          <View className="flex-row flex-wrap gap-2">
            {(['cash', 'gcash', 'maya'] as const).map((m) => (
              <Chip key={m} label={t(`sales.${m}`)} selected={payment === m} onPress={() => setPayment(m)} />
            ))}
            <Chip label={t('sales.utang')} selected={false} disabled onPress={() => {}} />
          </View>
          <Text className="text-sm text-muted">{t('sales.utangSoon')}</Text>
        </View>

        {payment === 'cash' && (
          <View className="gap-3">
            <Field
              label={t('sales.moneyGiven')}
              value={given}
              onChangeText={setGiven}
              keyboardType="decimal-pad"
              placeholder="0.00"
            />
            <ChipRow
              selected=""
              onSelect={(k) => setGiven(k === 'exact' ? fromCentavos(total) : k)}
              options={[
                { key: 'exact', label: t('sales.exact') },
                ...BILLS.filter((b) => b * 100 >= total).map((b) => ({ key: String(b), label: `₱${b}` })),
              ]}
            />
            {change !== null ? (
              <View className="items-center rounded-2xl bg-brand-soft p-4">
                <Text weight="semibold" className="text-lg text-brand-ink">
                  {t('sales.change')}
                </Text>
                <Text weight="heading" accessibilityLiveRegion="polite" className="text-5xl leading-[60px] text-brand-ink">
                  {formatPHP(change)}
                </Text>
              </View>
            ) : (
              paid !== null && (
                <Text weight="bold" className="text-center text-xl text-danger-ink">
                  {t('sales.short', { amount: formatPHP(total - paid) })}
                </Text>
              )
            )}
          </View>
        )}

        {error && <ErrorText>{t(error)}</ErrorText>}
        <Button icon="checkmark" label={t('sales.finish')} onPress={finish} busy={busy} disabled={change === null} />
        <Button
          variant="secondary"
          label={t('sales.clearCart')}
          onPress={() => {
            clear();
            leave();
          }}
        />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function Stepper({ icon, label, onPress }: { icon: 'add' | 'remove'; label: string; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      className="h-12 w-12 items-center justify-center rounded-full border-2 border-brand bg-card active:bg-brand-soft"
    >
      <Ionicons name={icon} size={24} color={palette.brandInk} />
    </Pressable>
  );
}
