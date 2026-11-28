import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, View } from 'react-native';

import { Button, Chip, ChipRow, ErrorText, Field, Text } from '@/components/ui';
import { useProducts } from '@/features/products/api';
import { type Payment, recordSale } from '@/features/sales/api';
import { canSellPack, cartTotal, lineTotal, sukli, useCart } from '@/features/sales/cart';
import { useCustomers } from '@/features/utang/api';
import { CustomerForm } from '@/features/utang/CustomerForm';
import { overLimit } from '@/features/utang/logic';
import { useWallets } from '@/features/wallets/api';
import { WalletPicker } from '@/features/wallets/WalletCard';
import { type Centavos, formatPHP, fromCentavos, parsePesos } from '@/lib/money';
import { dbErrorKey, dbErrorName } from '@/lib/supabase';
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
  const [failure, setFailure] = useState<{ key: string; name: string; lines: typeof lines } | null>(null);
  const error = failure?.lines === lines ? failure : null;
  const customers = useCustomers();
  const [customerId, setCustomerId] = useState<string | null>(null);
  const [customerQuery, setCustomerQuery] = useState('');
  const [addingCustomer, setAddingCustomer] = useState(false);
  const allWallets = useWallets().data ?? [];
  const [walletPick, setWalletPick] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<Centavos | null>(null);

  if (done !== null) {
    return (
      <View className="flex-1 items-center justify-center gap-4 bg-canvas px-6">
        <Ionicons name="checkmark-circle" size={72} color={palette.brand} />
        <Text weight="heading" className="text-3xl">
          {t('sales.recorded')}
        </Text>
        {payment === 'utang' ? (
          <Text weight="semibold" accessibilityLiveRegion="polite" className="text-center text-xl text-muted">
            {t('sales.onCredit')}
          </Text>
        ) : (
          <>
            <Text weight="semibold" className="text-xl text-muted">
              {t('sales.change')}
            </Text>
            <Text weight="heading" accessibilityLiveRegion="polite" className="text-6xl leading-[72px] text-brand-ink">
              {formatPHP(done)}
            </Text>
          </>
        )}
        <View className="w-full">
          <Button icon="cart-outline" label={t('sales.newSale')} onPress={leave} />
        </View>
      </View>
    );
  }

  const total = cartTotal(lines, products);
  const paid = payment === 'cash' ? (given.trim() ? parsePesos(given) : null) : total;
  const change = sukli(paid, total);
  const customer = customers.data?.find((c) => c.id === customerId);
  const q = customerQuery.trim().toLowerCase();
  const matches = (customers.data ?? []).filter((c) => c.name.toLowerCase().includes(q)).slice(0, 6);
  // two wallets of the same kind: say which one the money went to (one: the database picks it)
  const payWallets = allWallets.filter((w) => w.isActive && w.type === payment);
  const walletId = payWallets.length > 1 && payWallets.some((w) => w.id === walletPick) ? walletPick : null;
  const ready = payment === 'utang' ? !!customer : change !== null && (payWallets.length < 2 || !!walletId);

  const finish = async () => {
    setFailure(null);
    setBusy(true);
    try {
      const result = await recordSale(
        clientId,
        payment,
        lines,
        payment === 'cash' ? paid : null,
        payment === 'utang' ? customerId : null,
        walletId,
        total,
      );
      setDone(result.change);
      clear(); // new client id: the next sale is a new sale
    } catch (e) {
      setFailure({ key: dbErrorKey(e), name: dbErrorName(e), lines });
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
            {(['cash', 'gcash', 'maya', 'utang'] as const).map((m) => (
              <Chip key={m} label={t(`sales.${m}`)} selected={payment === m} onPress={() => setPayment(m)} />
            ))}
          </View>
        </View>

        {payWallets.length > 1 && (
          <View className="gap-2">
            <Text weight="semibold" className="text-base">
              {t('wallets.pickWallet')}
            </Text>
            <WalletPicker wallets={payWallets} selected={walletId} onSelect={setWalletPick} />
          </View>
        )}

        {payment === 'utang' &&
          (addingCustomer ? (
            <CustomerForm
              onCancel={() => setAddingCustomer(false)}
              onSaved={(id) => {
                setCustomerId(id);
                setAddingCustomer(false);
              }}
            />
          ) : customer ? (
            <View className="gap-2 rounded-2xl border-2 border-brand bg-card p-3">
              <View className="flex-row items-center justify-between gap-2">
                <Text weight="bold" className="shrink text-lg">
                  {customer.name}
                </Text>
                <Chip label={t('sales.changeCustomer')} selected={false} onPress={() => setCustomerId(null)} />
              </View>
              <Text className="text-base text-muted">
                {t('sales.utangAfter', { amount: formatPHP(customer.balance + total) })}
              </Text>
              {overLimit(customer.balance, customer.creditLimit, total) && (
                <Text weight="bold" accessibilityLiveRegion="polite" className="text-base text-danger-ink">
                  {t('sales.overLimitWarn', { limit: formatPHP(customer.creditLimit ?? 0) })}
                </Text>
              )}
            </View>
          ) : (
            <View className="gap-2">
              <Field
                label={t('sales.whoOwes')}
                value={customerQuery}
                onChangeText={setCustomerQuery}
                placeholder={t('common.search')}
              />
              {matches.map((c) => (
                <Pressable
                  key={c.id}
                  accessibilityRole="button"
                  onPress={() => setCustomerId(c.id)}
                  className="min-h-[56px] flex-row items-center justify-between rounded-2xl border border-line bg-card px-4 active:bg-surface"
                >
                  <Text weight="semibold" className="shrink text-lg">
                    {c.name}
                  </Text>
                  <Text className="text-base text-muted">{formatPHP(c.balance)}</Text>
                </Pressable>
              ))}
              <Button
                variant="secondary"
                icon="person-add-outline"
                label={t('utang.newCustomer')}
                onPress={() => setAddingCustomer(true)}
              />
            </View>
          ))}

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

        {error && <ErrorText>{t(error.key, { name: error.name })}</ErrorText>}
        <Button icon="checkmark" label={t('sales.finish')} onPress={finish} busy={busy} disabled={!ready} />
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
