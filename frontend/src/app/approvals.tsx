import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ScrollView, View } from 'react-native';

import { Button, ErrorText, Text } from '@/components/ui';
import { decideAdjustment, type PendingAdjustment, usePendingAdjustments } from '@/features/products/api';
import { useSales } from '@/features/sales/api';
import { SaleRow } from '@/features/sales/SaleRow';
import { dbErrorKey, dbErrorName } from '@/lib/supabase';

/** Owner: what the bantay asked for. The database refuses these calls from anyone else. */
export default function Approvals() {
  const { t } = useTranslation();
  const voids = useSales({ requestedOnly: true });
  const adjustments = usePendingAdjustments();
  const [open, setOpen] = useState<string | null>(null);
  const none = voids.data?.length === 0 && adjustments.data?.length === 0;

  return (
    <ScrollView contentContainerClassName="gap-4 p-4 pb-10">
      {(voids.isError || adjustments.isError) && <ErrorText>{t('common.error')}</ErrorText>}
      {none && <Text className="mt-8 text-center text-lg text-muted">{t('approvals.none')}</Text>}

      {!!voids.data?.length && (
        <View className="gap-2">
          <Text weight="bold" className="text-lg">
            {t('approvals.voids')}
          </Text>
          {voids.data.map((s) => (
            <SaleRow key={s.id} sale={s} open={open === s.id} onToggle={() => setOpen(open === s.id ? null : s.id)} />
          ))}
        </View>
      )}

      {!!adjustments.data?.length && (
        <View className="gap-2">
          <Text weight="bold" className="text-lg">
            {t('approvals.adjustments')}
          </Text>
          {adjustments.data.map((a) => (
            <AdjustmentRow key={a.id} adjustment={a} />
          ))}
        </View>
      )}
    </ScrollView>
  );
}

function AdjustmentRow({ adjustment: a }: { adjustment: PendingAdjustment }) {
  const { t } = useTranslation();
  const [error, setError] = useState<{ key: string; name: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const decide = async (approve: boolean) => {
    setBusy(true);
    setError(null);
    try {
      await decideAdjustment(a.id, approve);
    } catch (e) {
      setError({ key: dbErrorKey(e), name: dbErrorName(e) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <View className="gap-3 rounded-2xl border border-line bg-card p-3">
      <View className="flex-row items-start justify-between gap-2">
        <View className="shrink">
          <Text weight="semibold" className="text-lg">
            {a.product}
          </Text>
          <Text className="text-base text-muted">
            {t(`adjust.reasons.${a.reason}`)}
            {a.note ? ` · ${a.note}` : ''}
          </Text>
        </View>
        <Text weight="bold" className={`text-xl ${a.qtyChange < 0 ? 'text-danger-ink' : 'text-brand-ink'}`}>
          {a.qtyChange > 0 ? `+${a.qtyChange}` : a.qtyChange}
        </Text>
      </View>
      {error && <ErrorText>{t(error.key, { name: error.name })}</ErrorText>}
      <View className="flex-row gap-3">
        <View className="flex-1">
          <Button icon="checkmark" label={t('approvals.approve')} onPress={() => decide(true)} busy={busy} />
        </View>
        <View className="flex-1">
          <Button variant="secondary" label={t('approvals.reject')} onPress={() => decide(false)} disabled={busy} />
        </View>
      </View>
    </View>
  );
}
