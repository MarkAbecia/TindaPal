import Ionicons from '@expo/vector-icons/Ionicons';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, View } from 'react-native';

import { Button, Chip, ChipRow, ErrorText, Field, Text } from '@/components/ui';
import { useProfile } from '@/features/profile/api';
import {
  addFeeRule,
  deleteFeeRule,
  ownerWalletTxn,
  saveWallet,
  useFeeRules,
  useWallets,
  type Wallet,
  type WalletType,
} from '@/features/wallets/api';
import type { FeeKind } from '@/features/wallets/logic';
import { WalletCard } from '@/features/wallets/WalletCard';
import { formatPHP, fromCentavos, parsePesos } from '@/lib/money';
import { dbErrorKey } from '@/lib/supabase';
import { palette } from '@/lib/theme';
import { needsInternet } from '@/features/offline/ui';

const TYPES: WalletType[] = ['gcash', 'maya', 'load', 'cash_reserve'];

/** Owner only: budgets, fee brackets and moving money in and out of each wallet. */
function Wallets() {
  const { t } = useTranslation();
  const wallets = useWallets();
  const [adding, setAdding] = useState(false);

  return (
    <KeyboardAvoidingView className="flex-1" behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerClassName="gap-4 p-4 pb-10" keyboardShouldPersistTaps="handled">
        {(wallets.data ?? []).map((w) => (
          <WalletSettings key={w.id} wallet={w} />
        ))}
        {adding ? (
          <WalletForm onDone={() => setAdding(false)} />
        ) : (
          <Button variant="secondary" icon="add" label={t('wallets.add')} onPress={() => setAdding(true)} />
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

/** Shared busy/error handling for the small forms on this screen. */
function useAction() {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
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
  return { error, setError, busy, run };
}

function WalletSettings({ wallet }: { wallet: Wallet }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState<'edit' | 'money' | null>(null);
  return (
    <View className={`gap-2 ${wallet.isActive ? '' : 'opacity-60'}`}>
      <WalletCard wallet={wallet} />
      <View className="flex-row gap-2">
        <View className="flex-1">
          <Button variant="secondary" label={t('wallets.moveMoney')} onPress={() => setOpen(open === 'money' ? null : 'money')} />
        </View>
        <View className="flex-1">
          <Button variant="secondary" label={t('wallets.edit')} onPress={() => setOpen(open === 'edit' ? null : 'edit')} />
        </View>
      </View>
      {open === 'money' && <MoveMoney wallet={wallet} onDone={() => setOpen(null)} />}
      {open === 'edit' && <WalletForm wallet={wallet} onDone={() => setOpen(null)} />}
      {(wallet.type === 'gcash' || wallet.type === 'maya') && <FeeRules wallet={wallet} />}
    </View>
  );
}

function MoveMoney({ wallet, onDone }: { wallet: Wallet; onDone: () => void }) {
  const { t } = useTranslation();
  const [kind, setKind] = useState<'top_up' | 'withdraw' | 'adjust_up' | 'adjust_down'>('top_up');
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [fromDrawer, setFromDrawer] = useState(true);
  const { error, busy, run } = useAction();
  const value = amount.trim() ? parsePesos(amount) : null;
  const isAdjust = kind === 'adjust_up' || kind === 'adjust_down';

  const save = async () => {
    if (!value) return;
    const type = isAdjust ? 'adjust' : kind;
    if (await run(() => ownerWalletTxn(type, wallet.id, kind === 'adjust_down' ? -value : value, note, fromDrawer)))
      onDone();
  };

  return (
    <View className="gap-3 rounded-2xl border border-line bg-card p-4">
      <ChipRow
        selected={kind}
        onSelect={setKind}
        options={(['top_up', 'withdraw', 'adjust_up', 'adjust_down'] as const).map((k) => ({ key: k, label: t(`wallets.moves.${k}`) }))}
      />
      <Field label={t('wallets.amount')} value={amount} onChangeText={setAmount} keyboardType="decimal-pad" placeholder="0.00" />
      <Field label={t(isAdjust ? 'wallets.reason' : 'expenses.note')} value={note} onChangeText={setNote} maxLength={200} />
      {!isAdjust && (
        <View className="flex-row">
          <Chip
            label={`${fromDrawer ? '✓ ' : ''}${t(kind === 'top_up' ? 'wallets.fromDrawer' : 'wallets.toDrawer')}`}
            selected={fromDrawer}
            onPress={() => setFromDrawer(!fromDrawer)}
          />
        </View>
      )}
      {error && <ErrorText>{t(error)}</ErrorText>}
      <Button label={t('common.save')} onPress={save} busy={busy} disabled={!value || (isAdjust && !note.trim())} />
    </View>
  );
}

function WalletForm({ wallet, onDone }: { wallet?: Wallet; onDone: () => void }) {
  const { t } = useTranslation();
  const storeId = useProfile().data?.store_id;
  const [name, setName] = useState(wallet?.name ?? '');
  const [type, setType] = useState<WalletType>(wallet?.type ?? 'gcash');
  const [budget, setBudget] = useState(wallet ? fromCentavos(wallet.budget) : '');
  const [low, setLow] = useState(wallet ? fromCentavos(wallet.low) : '');
  const { error, setError, busy, run } = useAction();

  const save = async (isActive = true) => {
    const b = budget.trim() ? parsePesos(budget) : 0;
    const l = low.trim() ? parsePesos(low) : 0;
    if (!storeId || b === null || l === null) return setError('errors.invalid_amount');
    if (await run(() => saveWallet(storeId, { name, type, budget: b, low: l, isActive }, wallet?.id))) onDone();
  };

  return (
    <View className="gap-3 rounded-2xl border border-line bg-card p-4">
      <Field label={t('utang.name')} value={name} onChangeText={setName} maxLength={40} />
      {!wallet && (
        <ChipRow selected={type} onSelect={setType} options={TYPES.map((k) => ({ key: k, label: t(`wallets.types.${k}`) }))} />
      )}
      <Field label={t('wallets.budget')} value={budget} onChangeText={setBudget} keyboardType="decimal-pad" placeholder="0.00" />
      <Field label={t('wallets.lowLevel')} value={low} onChangeText={setLow} keyboardType="decimal-pad" placeholder="0.00" />
      {error && <ErrorText>{t(error)}</ErrorText>}
      <Button label={t('common.save')} onPress={() => save(wallet?.isActive ?? true)} busy={busy} disabled={!name.trim()} />
      {wallet && (
        <Button
          variant="secondary"
          label={t(wallet.isActive ? 'wallets.deactivate' : 'wallets.activate')}
          onPress={() => save(!wallet.isActive)}
        />
      )}
      <Button variant="secondary" label={t('common.cancel')} onPress={onDone} />
    </View>
  );
}

function FeeRules({ wallet }: { wallet: Wallet }) {
  const { t } = useTranslation();
  const storeId = useProfile().data?.store_id;
  const rules = (useFeeRules().data ?? []).filter((r) => r.walletId === wallet.id);
  const [kind, setKind] = useState<FeeKind>('cash_in');
  const [min, setMin] = useState('');
  const [max, setMax] = useState('');
  const [fee, setFee] = useState('');
  const { error, setError, busy, run } = useAction();

  const add = async () => {
    const [a, b, f] = [parsePesos(min), parsePesos(max), parsePesos(fee)];
    if (!storeId || a === null || b === null || f === null || b < a) return setError('errors.invalid_amount');
    if (await run(() => addFeeRule(storeId, wallet.id, kind, a, b, f))) {
      setMin('');
      setMax('');
      setFee('');
    }
  };

  return (
    <View className="gap-2 rounded-2xl border border-line bg-card p-4">
      <Text weight="bold" className="text-base">
        {t('wallets.fees', { name: wallet.name })}
      </Text>
      {rules.length === 0 && <Text className="text-sm text-muted">{t('wallets.noFees')}</Text>}
      {rules.map((r) => (
        <View key={r.id} className="flex-row items-center justify-between gap-2">
          <Text className="shrink text-base">
            {t(`wallets.${r.appliesTo}`)}: {formatPHP(r.min)}–{formatPHP(r.max)} → {formatPHP(r.fee)}
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('wallets.deleteFee')}
            onPress={() => run(() => deleteFeeRule(r.id))}
            className="h-12 w-12 items-center justify-center"
          >
            <Ionicons name="trash-outline" size={22} color={palette.muted} />
          </Pressable>
        </View>
      ))}
      <ChipRow
        selected={kind}
        onSelect={setKind}
        options={(['cash_in', 'cash_out'] as const).map((k) => ({ key: k, label: t(`wallets.${k}`) }))}
      />
      <View className="flex-row gap-2">
        <View className="flex-1">
          <Field label={t('wallets.from')} value={min} onChangeText={setMin} keyboardType="decimal-pad" placeholder="0.00" />
        </View>
        <View className="flex-1">
          <Field label={t('wallets.to')} value={max} onChangeText={setMax} keyboardType="decimal-pad" placeholder="0.00" />
        </View>
        <View className="flex-1">
          <Field label={t('wallets.fee')} value={fee} onChangeText={setFee} keyboardType="decimal-pad" placeholder="0.00" />
        </View>
      </View>
      {error && <ErrorText>{t(error)}</ErrorText>}
      <Button variant="secondary" icon="add" label={t('wallets.addFee')} onPress={add} busy={busy} disabled={!min || !max || !fee} />
    </View>
  );
}

export default needsInternet(Wallets);
