import Ionicons from '@expo/vector-icons/Ionicons';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { KeyboardAvoidingView, Platform, ScrollView, View } from 'react-native';

import { Button, Chip, ChipRow, ErrorText, Field, Text } from '@/components/ui';
import { uuid } from '@/features/sales/cart';
import { last4 } from '@/features/utang/logic';
import { type Network, recordWalletTxn, useFeeRules, useLoadProducts, useWallets } from '@/features/wallets/api';
import { feeFor, refDigits } from '@/features/wallets/logic';
import { WalletPicker } from '@/features/wallets/WalletCard';
import { formatPHP, parsePesos } from '@/lib/money';
import { dbErrorKey } from '@/lib/supabase';
import { palette } from '@/lib/theme';

const NETWORKS: Network[] = ['globe_tm', 'smart_tnt', 'dito'];
const leave = () => (router.canGoBack() ? router.back() : router.replace('/serbisyo'));

/** Cash-in, cash-out or load. The database sets the fee and load cost and checks every balance. */
export default function Service() {
  const { t } = useTranslation();
  const { type: param } = useLocalSearchParams<{ type: string }>();
  const type = param === 'cash_out' || param === 'load' ? param : 'cash_in';
  const wallets = (useWallets().data ?? []).filter(
    (w) => w.isActive && (type === 'load' ? w.type === 'load' : w.type === 'gcash' || w.type === 'maya'),
  );
  const rules = useFeeRules().data ?? [];
  const loads = (useLoadProducts().data ?? []).filter((l) => l.isActive);
  const [clientId, setClientId] = useState(uuid);
  const [picked, setPicked] = useState<string | null>(null);
  const [amount, setAmount] = useState('');
  const [network, setNetwork] = useState<Network>('globe_tm');
  const [loadId, setLoadId] = useState<string | null>(null);
  const [ref, setRef] = useState('');
  const [phone, setPhone] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);

  const walletId = picked ?? wallets[0]?.id ?? null;
  const value = amount.trim() ? parsePesos(amount) : null;
  const fee = walletId && value && type !== 'load' ? feeFor(rules, walletId, type, value) : null;
  const load = loads.find((l) => l.id === loadId);
  const refBad = ref.trim() !== '' && refDigits(ref) === null;
  const phoneBad = phone.trim() !== '' && last4(phone) === null;
  const ready = !!walletId && !refBad && !phoneBad && (type === 'load' ? !!load : !!value && fee !== null);

  const summary =
    type === 'cash_in' && value && fee !== null
      ? t('wallets.cashInSummary', { total: formatPHP(value + fee), amount: formatPHP(value), fee: formatPHP(fee) })
      : type === 'cash_out' && value && fee !== null
        ? t('wallets.cashOutSummary', { amount: formatPHP(value), fee: formatPHP(fee) })
        : type === 'load' && load
          ? t('wallets.loadSummary', { price: formatPHP(load.price) })
          : null;

  const save = async () => {
    if (!walletId || !ready) return;
    setBusy(true);
    setError(null);
    try {
      await recordWalletTxn({
        clientId,
        type,
        walletId,
        amount: type === 'load' ? null : value,
        loadProductId: type === 'load' ? loadId : null,
        ref: refDigits(ref),
        customerLast4: last4(phone),
      });
      setDone(summary);
    } catch (e) {
      setError(dbErrorKey(e));
    } finally {
      setBusy(false);
    }
  };
  const again = () => {
    setClientId(uuid());
    setAmount('');
    setRef('');
    setPhone('');
    setLoadId(null);
    setDone(null);
  };

  if (done !== null)
    return (
      <View className="flex-1 items-center justify-center gap-4 bg-canvas px-6">
        <Stack.Screen options={{ title: t(`wallets.${type}`) }} />
        <Ionicons name="checkmark-circle" size={72} color={palette.brand} />
        <Text weight="heading" className="text-3xl">
          {t('wallets.recorded')}
        </Text>
        {done && (
          <Text weight="semibold" accessibilityLiveRegion="polite" className="text-center text-xl">
            {done}
          </Text>
        )}
        <View className="w-full gap-3">
          <Button icon="add" label={t('wallets.another')} onPress={again} />
          <Button variant="secondary" label={t('common.back')} onPress={leave} />
        </View>
      </View>
    );

  return (
    <KeyboardAvoidingView className="flex-1" behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Stack.Screen options={{ title: t(`wallets.${type}`) }} />
      <ScrollView contentContainerClassName="gap-4 p-4 pb-10" keyboardShouldPersistTaps="handled">
        {wallets.length === 0 && <ErrorText>{t('errors.wallet_unavailable')}</ErrorText>}
        <WalletPicker wallets={wallets} selected={walletId} onSelect={setPicked} />

        {type === 'load' ? (
          <>
            <ChipRow
              selected={network}
              onSelect={(n) => {
                setNetwork(n);
                setLoadId(null);
              }}
              options={NETWORKS.map((n) => ({ key: n, label: t(`wallets.networks.${n}`) }))}
            />
            <View className="flex-row flex-wrap gap-2">
              {loads
                .filter((l) => l.network === network)
                .map((l) => (
                  <Chip
                    key={l.id}
                    label={`${l.name} · ${formatPHP(l.price)}`}
                    selected={loadId === l.id}
                    onPress={() => setLoadId(l.id)}
                  />
                ))}
            </View>
          </>
        ) : (
          <>
            <Field
              label={t('wallets.amount')}
              value={amount}
              onChangeText={setAmount}
              keyboardType="decimal-pad"
              placeholder="0.00"
            />
            {value !== null && fee === null && walletId && <ErrorText>{t('errors.no_fee_rule')}</ErrorText>}
            <Field
              label={t('wallets.ref')}
              hint={t('wallets.refHint')}
              error={refBad ? 'wallets.refBad' : undefined}
              value={ref}
              onChangeText={setRef}
              keyboardType="number-pad"
              maxLength={20}
            />
          </>
        )}
        <Field
          label={t('wallets.customerPhone')}
          hint={t('utang.phoneHint')}
          error={phoneBad ? 'utang.phoneBad' : undefined}
          value={phone}
          onChangeText={setPhone}
          keyboardType="phone-pad"
          maxLength={16}
        />

        {summary && (
          <View className="rounded-2xl bg-brand-soft p-4">
            <Text weight="bold" accessibilityLiveRegion="polite" className="text-center text-lg text-brand-ink">
              {summary}
            </Text>
          </View>
        )}
        {error && <ErrorText>{t(error)}</ErrorText>}
        <Button icon="checkmark" label={t('wallets.save')} onPress={save} busy={busy} disabled={!ready} />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
