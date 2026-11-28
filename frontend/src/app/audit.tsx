import Ionicons from '@expo/vector-icons/Ionicons';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, Pressable, ScrollView, View } from 'react-native';

import { ChipRow, ErrorText, Text } from '@/components/ui';
import { useAuditLog } from '@/features/audit/api';
import { addDays, manilaDate } from '@/lib/dates';
import { currentLanguage } from '@/lib/i18n';
import { palette } from '@/lib/theme';
import { needsInternet } from '@/features/offline/ui';

const ENTITIES = [
  'all', 'sales', 'products', 'stock_adjustments', 'expenses', 'utang_payments', 'customers',
  'wallet_transactions', 'cash_counts', 'wallet_reconciliations', 'profiles', 'store_devices',
] as const;

/** Owner only (RLS): who changed what, one Manila day at a time. */
function Audit() {
  const { t } = useTranslation();
  const today = manilaDate();
  const [day, setDay] = useState(today);
  const [entity, setEntity] = useState<(typeof ENTITIES)[number]>('all');
  const log = useAuditLog(day, entity === 'all' ? null : entity);
  const locale = currentLanguage() === 'tl' ? 'fil-PH' : 'en-PH';
  const dayLabel =
    day === today
      ? t('reports.today')
      : new Date(`${day}T12:00:00Z`).toLocaleDateString(locale, { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });

  return (
    <ScrollView contentContainerClassName="gap-4 p-4 pb-10">
      <View className="flex-row items-center justify-between">
        <DayButton icon="chevron-back" label={t('reports.prevDay')} onPress={() => setDay(addDays(day, -1))} />
        <Text weight="heading" className="text-2xl">
          {dayLabel}
        </Text>
        <DayButton
          icon="chevron-forward"
          label={t('reports.nextDay')}
          disabled={day >= today}
          onPress={() => setDay(addDays(day, 1))}
        />
      </View>
      <ChipRow
        selected={entity}
        onSelect={setEntity}
        options={ENTITIES.map((e) => ({ key: e, label: t(`audit.entities.${e}`) }))}
      />
      {log.isPending && <ActivityIndicator color={palette.brand} />}
      {log.isError && <ErrorText>{t('common.error')}</ErrorText>}
      {log.data?.length === 0 && <Text className="text-base text-muted">{t('audit.empty')}</Text>}
      {log.data?.map((e) => (
        <View key={e.id} className="gap-1 rounded-2xl border border-line bg-card p-3">
          <Text weight="semibold" className="text-base">
            {new Date(e.at).toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Manila' })} ·{' '}
            {t(`audit.actions.${e.action}`)} · {t(`audit.entities.${e.entity}`, { defaultValue: e.entity })}
          </Text>
          <Text className="text-sm text-muted">{e.who ?? t('audit.system')}</Text>
          {e.changes.slice(0, 6).map((c) => (
            <Text key={c} className="text-sm">
              {c}
            </Text>
          ))}
        </View>
      ))}
    </ScrollView>
  );
}

function DayButton({
  icon,
  label,
  onPress,
  disabled,
}: {
  icon: 'chevron-back' | 'chevron-forward';
  label: string;
  onPress: () => void;
  disabled?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={disabled}
      onPress={onPress}
      className={`h-12 w-12 items-center justify-center rounded-full border-2 border-line bg-card ${disabled ? 'opacity-40' : ''}`}
    >
      <Ionicons name={icon} size={24} color={palette.brandInk} />
    </Pressable>
  );
}

export default needsInternet(Audit);
