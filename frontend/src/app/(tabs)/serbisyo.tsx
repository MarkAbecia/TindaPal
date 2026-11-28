import { router } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, Pressable, ScrollView, View } from 'react-native';

import { Badge, Button, ErrorText, Text } from '@/components/ui';
import { useProfile } from '@/features/profile/api';
import { useTodayWalletTxns, useWallets, voidWalletTxn, type WalletTxn } from '@/features/wallets/api';
import { WalletCard } from '@/features/wallets/WalletCard';
import { formatPHP } from '@/lib/money';
import { dbErrorKey } from '@/lib/supabase';
import { palette } from '@/lib/theme';

const ACTIONS = [
  { type: 'cash_in', icon: 'arrow-up-circle-outline' },
  { type: 'cash_out', icon: 'arrow-down-circle-outline' },
  { type: 'load', icon: 'phone-portrait-outline' },
] as const;

export default function Serbisyo() {
  const { t } = useTranslation();
  const wallets = useWallets();
  const txns = useTodayWalletTxns();
  const active = (wallets.data ?? []).filter((w) => w.isActive);
  const names = new Map((wallets.data ?? []).map((w) => [w.id, w.name]));

  return (
    <ScrollView className="flex-1 bg-canvas" contentContainerClassName="gap-4 p-4 pb-10">
      <View className="gap-3">
        {ACTIONS.map((a) => (
          <Button key={a.type} icon={a.icon} label={t(`wallets.${a.type}`)} onPress={() => router.push(`/service?type=${a.type}`)} />
        ))}
      </View>

      {wallets.isPending ? (
        <ActivityIndicator color={palette.brand} />
      ) : wallets.isError ? (
        <>
          <ErrorText>{t('common.error')}</ErrorText>
          <Button label={t('common.retry')} onPress={() => wallets.refetch()} />
        </>
      ) : active.length === 0 ? (
        <Text className="text-center text-base text-muted">{t('wallets.none')}</Text>
      ) : (
        active.map((w) => <WalletCard key={w.id} wallet={w} />)
      )}

      <View className="gap-2 rounded-2xl border border-line bg-card p-4">
        <Text weight="bold" className="text-lg">
          {t('wallets.today')}
        </Text>
        {(txns.data ?? []).length === 0 && <Text className="text-base text-muted">{t('wallets.noTxns')}</Text>}
        {(txns.data ?? []).map((x) => (
          <TxnRow key={x.id} txn={x} wallet={names.get(x.walletId) ?? ''} />
        ))}
      </View>
    </ScrollView>
  );
}

function TxnRow({ txn, wallet }: { txn: WalletTxn; wallet: string }) {
  const { t } = useTranslation();
  const isAdmin = useProfile().data?.role === 'admin';
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const isVoid = txn.status === 'void';
  // money from a sale or utang payment is undone by voiding that sale
  const canVoid = isAdmin && !isVoid && txn.type !== 'sale' && txn.type !== 'utang_payment';
  const time = new Date(txn.at).toLocaleTimeString('en-PH', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Manila' });

  const undo = async () => {
    setBusy(true);
    setError(null);
    try {
      await voidWalletTxn(txn.id);
      setOpen(false);
    } catch (e) {
      setError(dbErrorKey(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <View className={isVoid ? 'opacity-60' : ''}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open, disabled: !canVoid }}
        disabled={!canVoid}
        onPress={() => setOpen(!open)}
        className="min-h-[48px] flex-row items-center justify-between gap-2 py-1"
      >
        <View className="shrink">
          <Text weight="semibold" className="text-base">
            {time} · {t(`wallets.${txn.type}`)} · {wallet}
          </Text>
          {(txn.ref || txn.note) && (
            <Text className="text-sm text-muted">{[txn.ref && `Ref …${txn.ref}`, txn.note].filter(Boolean).join(' · ')}</Text>
          )}
          {isVoid && <Badge tone="pending" label={t('sales.voided')} />}
        </View>
        <View className="items-end">
          <Text weight="bold" className={`text-base ${isVoid ? 'line-through' : ''}`}>
            {formatPHP(txn.amount)}
          </Text>
          {txn.fee > 0 && <Text className="text-sm text-muted">{t('wallets.feeIs', { fee: formatPHP(txn.fee) })}</Text>}
        </View>
      </Pressable>
      {open && (
        <View className="gap-2 pb-2">
          {error && <ErrorText>{t(error)}</ErrorText>}
          <Button variant="secondary" icon="close-circle-outline" label={t('wallets.void')} onPress={undo} busy={busy} />
        </View>
      )}
    </View>
  );
}
