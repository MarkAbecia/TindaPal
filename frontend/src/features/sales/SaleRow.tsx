import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, View } from 'react-native';

import { Badge, Button, ErrorText, Field, Text } from '@/components/ui';
import { useProfile } from '@/features/profile/api';
import { formatPHP } from '@/lib/money';
import { dbErrorKey } from '@/lib/supabase';

import { rejectVoid, requestVoid, type SaleHeader, voidSale } from './api';

const saleTime = (iso: string) =>
  new Date(iso).toLocaleTimeString('en-PH', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Manila' });

/** One sale header. Bantay: ask for a void. Owner: void now, or turn the request down. */
export function SaleRow({ sale, open, onToggle }: { sale: SaleHeader; open: boolean; onToggle: () => void }) {
  const { t } = useTranslation();
  const isAdmin = useProfile().data?.role === 'admin';
  const [reason, setReason] = useState(sale.voidReason ?? '');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const isVoid = sale.status === 'void';

  const act = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      onToggle();
    } catch (e) {
      setError(dbErrorKey(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <View className={`rounded-2xl border border-line bg-card ${isVoid ? 'opacity-60' : ''}`}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open, disabled: isVoid }}
        disabled={isVoid}
        onPress={onToggle}
        className="min-h-[56px] flex-row items-center justify-between gap-3 p-3"
      >
        <View className="shrink gap-1">
          <Text weight="semibold" className="text-base">
            {saleTime(sale.soldAt)} · {t(`sales.${sale.payment}`)}
            {sale.customer ? ` · ${sale.customer}` : ''}
          </Text>
          {sale.voidReason && <Text className="text-sm text-muted">{sale.voidReason}</Text>}
          {isVoid ? (
            <Badge tone="pending" label={t('sales.voided')} />
          ) : (
            sale.voidRequested && <Badge tone="low" label={t('sales.voidRequested')} />
          )}
        </View>
        <Text weight="bold" className={`text-lg ${isVoid ? 'line-through' : ''}`}>
          {formatPHP(sale.total)}
        </Text>
      </Pressable>
      {open && (
        <View className="gap-3 border-t border-line p-3">
          <Field label={t('sales.voidReason')} value={reason} onChangeText={setReason} maxLength={200} />
          {error && <ErrorText>{t(error)}</ErrorText>}
          <Button
            variant={isAdmin ? 'primary' : 'secondary'}
            icon="close-circle-outline"
            label={t(isAdmin ? 'sales.voidNow' : 'sales.askVoid')}
            onPress={() => act(() => (isAdmin ? voidSale(sale.id, reason) : requestVoid(sale.id, reason)))}
            busy={busy}
            disabled={!reason.trim() || (!isAdmin && sale.voidRequested)}
          />
          {isAdmin && sale.voidRequested && (
            <Button variant="secondary" label={t('approvals.reject')} onPress={() => act(() => rejectVoid(sale.id))} />
          )}
        </View>
      )}
    </View>
  );
}
