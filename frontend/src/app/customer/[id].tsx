import { Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, KeyboardAvoidingView, Platform, ScrollView, Share, View } from 'react-native';

import { Badge, Button, Chip, ErrorText, Field, Text } from '@/components/ui';
import { useProfile } from '@/features/profile/api';
import { recordPayment, setCreditLimit, useCustomerHistory, useCustomers } from '@/features/utang/api';
import { daysOld, overLimit } from '@/features/utang/logic';
import { useWallets } from '@/features/wallets/api';
import { WalletPicker } from '@/features/wallets/WalletCard';
import { currentLanguage } from '@/lib/i18n';
import { formatPHP, fromCentavos, parsePesos } from '@/lib/money';
import { dbErrorKey } from '@/lib/supabase';
import { palette } from '@/lib/theme';

const METHODS = ['cash', 'gcash', 'maya'] as const;

export default function CustomerScreen() {
  const { t } = useTranslation();
  const { id } = useLocalSearchParams<{ id: string }>();
  const isAdmin = useProfile().data?.role === 'admin';
  const customers = useCustomers();
  const history = useCustomerHistory(id);
  const customer = customers.data?.find((c) => c.id === id);
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState<(typeof METHODS)[number]>('cash');
  const [limit, setLimit] = useState<string | null>(null); // null = not editing
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const allWallets = useWallets().data ?? [];
  const [walletPick, setWalletPick] = useState<string | null>(null);

  if (customers.isPending) return <ActivityIndicator className="mt-8" color={palette.brand} />;
  if (!customer) return <ErrorText>{t('errors.customer_unavailable')}</ErrorText>;

  const value = amount.trim() ? parsePesos(amount) : null;
  const payWallets = allWallets.filter((w) => w.isActive && w.type === method);
  const walletId = payWallets.length > 1 && payWallets.some((w) => w.id === walletPick) ? walletPick : null;
  const days = daysOld(customer.oldestUnpaidAt);
  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      return true;
    } catch (e) {
      setError(dbErrorKey(e));
      return false;
    } finally {
      setBusy(false);
    }
  };
  const pay = async () => {
    if (value && (await run(() => recordPayment(customer.id, value, method, walletId)))) setAmount('');
  };
  const saveLimit = async () => {
    const next = limit?.trim() ? parsePesos(limit) : null;
    if (limit?.trim() && next === null) return setError('errors.invalid_amount');
    if (await run(() => setCreditLimit(customer.id, next))) setLimit(null);
  };
  const remind = () =>
    Share.share({ message: t('utang.reminderText', { name: customer.name, amount: formatPHP(customer.balance) }) });
  const when = (iso: string) =>
    new Date(iso).toLocaleDateString(currentLanguage() === 'tl' ? 'fil-PH' : 'en-PH', {
      month: 'short',
      day: 'numeric',
      timeZone: 'Asia/Manila',
    });

  return (
    <KeyboardAvoidingView className="flex-1" behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Stack.Screen options={{ title: customer.name }} />
      <ScrollView contentContainerClassName="gap-4 p-4 pb-10" keyboardShouldPersistTaps="handled">
        <View className="items-center gap-1 rounded-2xl border border-line bg-card p-4">
          <Text weight="semibold" className="text-lg text-muted">
            {t('utang.balance')}
          </Text>
          <Text
            weight="heading"
            className={`text-5xl leading-[60px] ${customer.balance > 0 ? 'text-danger-ink' : 'text-brand-ink'}`}
          >
            {formatPHP(customer.balance)}
          </Text>
          {days !== null && <Text className="text-base text-muted">{t('utang.daysOld', { count: days })}</Text>}
          <Text className="text-base text-muted">
            {customer.creditLimit === null
              ? t('utang.noLimit')
              : t('utang.limitIs', { amount: formatPHP(customer.creditLimit) })}
          </Text>
          {overLimit(customer.balance, customer.creditLimit) && <Badge tone="out" label={t('utang.overLimit')} />}
        </View>

        {customer.balance > 0 && (
          <View className="gap-3 rounded-2xl border border-line bg-card p-4">
            <Text weight="bold" className="text-lg">
              {t('utang.pay')}
            </Text>
            <Field
              label={t('utang.amount')}
              value={amount}
              onChangeText={setAmount}
              keyboardType="decimal-pad"
              placeholder="0.00"
            />
            <View className="flex-row flex-wrap gap-2">
              <Chip label={t('utang.payAll')} selected={false} onPress={() => setAmount(fromCentavos(customer.balance))} />
              {METHODS.map((m) => (
                <Chip key={m} label={t(`sales.${m}`)} selected={method === m} onPress={() => setMethod(m)} />
              ))}
            </View>
            <WalletPicker wallets={payWallets} selected={walletId} onSelect={setWalletPick} />
            {value !== null && value > customer.balance && (
              <ErrorText>{t('errors.payment_exceeds_balance')}</ErrorText>
            )}
            <Button
              icon="cash-outline"
              label={t('utang.recordPayment')}
              onPress={pay}
              busy={busy}
              disabled={!value || value > customer.balance || (payWallets.length > 1 && !walletId)}
            />
            <Button variant="secondary" icon="share-outline" label={t('utang.remind')} onPress={remind} />
          </View>
        )}

        {isAdmin &&
          (limit === null ? (
            <Button
              variant="secondary"
              label={t('utang.editLimit')}
              onPress={() => setLimit(customer.creditLimit === null ? '' : fromCentavos(customer.creditLimit))}
            />
          ) : (
            <View className="gap-3 rounded-2xl border border-line bg-card p-4">
              <Field
                label={t('utang.creditLimit')}
                hint={t('utang.creditLimitHint')}
                value={limit}
                onChangeText={setLimit}
                keyboardType="decimal-pad"
                placeholder="0.00"
              />
              <Button label={t('common.save')} onPress={saveLimit} busy={busy} />
              <Button variant="secondary" label={t('common.cancel')} onPress={() => setLimit(null)} />
            </View>
          ))}

        {error && <ErrorText>{t(error)}</ErrorText>}

        <View className="gap-2 rounded-2xl border border-line bg-card p-4">
          <Text weight="bold" className="text-lg">
            {t('utang.history')}
          </Text>
          {(history.data ?? []).length === 0 && <Text className="text-base text-muted">{t('utang.noHistory')}</Text>}
          {(history.data ?? []).map((h) => (
            <View key={h.id} className="flex-row items-center justify-between gap-2 py-1">
              <Text className="text-base">
                {when(h.at)} · {t(h.kind === 'utang' ? 'utang.took' : 'utang.paid')}
              </Text>
              <Text weight="bold" className={`text-base ${h.kind === 'utang' ? 'text-danger-ink' : 'text-brand-ink'}`}>
                {h.kind === 'utang' ? '+' : '−'} {formatPHP(h.amount)}
              </Text>
            </View>
          ))}
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
