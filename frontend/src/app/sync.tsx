import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ScrollView, View } from 'react-native';

import { Button, Text } from '@/components/ui';
import { discardFailed, dismissNotice, flush, type Item, useOnline, useOutbox } from '@/features/offline/outbox';
import { formatPHP } from '@/lib/money';

const time = (iso: string) =>
  new Date(iso).toLocaleString('en-PH', { timeZone: 'Asia/Manila', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

function Row({ item, children }: { item: Item; children?: React.ReactNode }) {
  const { t } = useTranslation();
  return (
    <View className="gap-1 rounded-2xl border border-line bg-card p-3">
      <View className="flex-row justify-between gap-2">
        <Text weight="semibold" className="shrink text-base">
          {t(`sync.kind.${item.kind}`)}
          {item.amount != null ? ` · ${formatPHP(item.amount)}` : ''}
        </Text>
        <Text className="text-sm text-muted">{time(item.at)}</Text>
      </View>
      {children}
    </View>
  );
}

/** What is still on the phone, what the server refused, and prices that changed while offline. */
export default function Sync() {
  const { t } = useTranslation();
  const online = useOnline();
  const { items, failed, notices, syncing } = useOutbox();
  const [sure, setSure] = useState<string | null>(null);

  return (
    <ScrollView contentContainerClassName="gap-3 p-4 pb-10">
      <Text className="text-base text-muted">{online ? t('sync.intro') : t('sync.offlineIntro')}</Text>
      <Button icon="sync-outline" label={t('sync.now')} busy={syncing} disabled={!online || !items.length} onPress={() => void flush()} />

      {failed.length > 0 && (
        <>
          <Text weight="bold" className="mt-2 text-lg text-danger-ink">
            {t('sync.failedTitle')}
          </Text>
          <Text className="text-sm text-muted">{t('sync.failedHint')}</Text>
          {failed.map((f) => (
            <Row key={f.id} item={f}>
              <Text className="text-sm text-danger-ink">{t(f.error, { name: f.name })}</Text>
              <Button
                variant="secondary"
                label={t(sure === f.id ? 'sync.discardSure' : 'sync.discard')}
                onPress={() => (sure === f.id ? discardFailed(f.id) : setSure(f.id))}
              />
            </Row>
          ))}
        </>
      )}

      {notices.length > 0 && (
        <>
          <Text weight="bold" className="mt-2 text-lg">
            {t('sync.priceTitle')}
          </Text>
          {notices.map((n) => (
            <View key={n.id} className="gap-2 rounded-2xl border border-line bg-surface p-3">
              <Text className="text-base">
                {t('sync.priceChanged', { time: time(n.at), phone: formatPHP(n.localTotal), saved: formatPHP(n.total) })}
              </Text>
              <Button variant="secondary" label={t('sync.ok')} onPress={() => dismissNotice(n.id)} />
            </View>
          ))}
        </>
      )}

      <Text weight="bold" className="mt-2 text-lg">
        {t('sync.waitingTitle', { count: items.length })}
      </Text>
      {items.length ? (
        items.map((i) => <Row key={i.id} item={i} />)
      ) : (
        <Text className="text-base text-muted">{t('sync.allSent')}</Text>
      )}
    </ScrollView>
  );
}
