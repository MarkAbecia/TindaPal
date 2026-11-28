import Ionicons from '@expo/vector-icons/Ionicons';
import { Redirect, router } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, Pressable, ScrollView, View } from 'react-native';

import { Button, ErrorText, Text } from '@/components/ui';
import { AlertCard } from '@/features/alerts/AlertCard';
import { useProfile } from '@/features/profile/api';
import { usePendingAdjustments } from '@/features/products/api';
import { useDailySummary, useSales, useTopProducts } from '@/features/sales/api';
import { addDays, manilaDate } from '@/lib/dates';
import { currentLanguage } from '@/lib/i18n';
import { formatPHP } from '@/lib/money';
import { palette } from '@/lib/theme';
import { needsInternet } from '@/features/offline/ui';
import { useReviewTxns } from '@/features/wallets/api';

function Ulat() {
  // UI only: report data itself is admin-only in the database functions
  if (useProfile().data?.role !== 'admin') return <Redirect href="/" />;
  return <DailyReport />;
}

function DailyReport() {
  const { t } = useTranslation();
  const today = manilaDate();
  const [day, setDay] = useState(today);
  const summary = useDailySummary(day);
  const top = useTopProducts(day);
  const pending =
    (useSales({ requestedOnly: true }).data?.length ?? 0) +
    (usePendingAdjustments().data?.length ?? 0) +
    (useSales({ review: true }).data?.length ?? 0) +
    (useReviewTxns().data?.length ?? 0);
  // noon UTC of a Manila calendar day is that same day in UTC: format it as UTC
  const label =
    day === today
      ? t('reports.today')
      : new Date(`${day}T12:00:00Z`).toLocaleDateString(currentLanguage() === 'tl' ? 'fil-PH' : 'en-PH', {
          weekday: 'short',
          month: 'short',
          day: 'numeric',
          timeZone: 'UTC',
        });

  return (
    <ScrollView className="flex-1 bg-canvas" contentContainerClassName="gap-4 p-4 pb-10">
      {pending > 0 && (
        <Button icon="alert-circle-outline" label={t('approvals.waiting', { count: pending })} onPress={() => router.push('/approvals')} />
      )}
      <AlertCard />
      <View className="flex-row gap-3">
        <View className="flex-1">
          <Button variant="secondary" icon="receipt-outline" label={t('expenses.title')} onPress={() => router.push(`/expenses?day=${day}`)} />
        </View>
        <View className="flex-1">
          <Button variant="secondary" icon="list-outline" label={t('sales.todaySales')} onPress={() => router.push('/sales')} />
        </View>
      </View>
      <View className="flex-row items-center justify-between">
        <DayButton icon="chevron-back" label={t('reports.prevDay')} onPress={() => setDay(addDays(day, -1))} />
        <Text weight="heading" className="text-2xl">
          {label}
        </Text>
        <DayButton
          icon="chevron-forward"
          label={t('reports.nextDay')}
          disabled={day >= today}
          onPress={() => setDay(addDays(day, 1))}
        />
      </View>

      {summary.isPending ? (
        <ActivityIndicator color={palette.brand} />
      ) : summary.isError ? (
        <>
          <ErrorText>{t('common.error')}</ErrorText>
          <Button label={t('common.retry')} onPress={() => summary.refetch()} />
        </>
      ) : summary.data.salesCount === 0 && summary.data.expenses === 0 && summary.data.services === 0 ? (
        <Text className="mt-6 text-center text-lg text-muted">{t('reports.noSales')}</Text>
      ) : (
        <>
          <View className="gap-3 rounded-2xl border border-line bg-card p-4">
            <Row label={t('reports.sales')} value={formatPHP(summary.data.gross)} />
            <Row label={t('reports.cogs')} value={`− ${formatPHP(summary.data.cost)}`} />
            <View className="h-px bg-line" />
            <View className="flex-row items-baseline justify-between">
              <Text weight="bold" className="text-xl text-brand-ink">
                {t('reports.grossProfit')}
              </Text>
              <Text
                weight="heading"
                className={`text-4xl leading-[48px] ${summary.data.profit < 0 ? 'text-danger-ink' : 'text-brand-ink'}`}
              >
                {formatPHP(summary.data.profit)}
              </Text>
            </View>
            <Text className="text-base text-muted">
              {t('reports.margin')} {summary.data.marginPct ?? 0}% ·{' '}
              {t('reports.salesCount', { count: summary.data.salesCount })}
            </Text>
            <Row label={t('reports.services')} value={`+ ${formatPHP(summary.data.services)}`} />
            <Row label={t('reports.expenses')} value={`− ${formatPHP(summary.data.expenses)}`} />
            <View className="h-px bg-line" />
            <View className="flex-row items-baseline justify-between">
              <Text weight="bold" className="text-xl">
                {t('reports.netProfit')}
              </Text>
              <Text
                weight="heading"
                className={`text-3xl leading-[40px] ${summary.data.netProfit < 0 ? 'text-danger-ink' : 'text-brand-ink'}`}
              >
                {formatPHP(summary.data.netProfit)}
              </Text>
            </View>
          </View>

          <View className="gap-2 rounded-2xl border border-line bg-card p-4">
            <Text weight="bold" className="text-lg">
              {t('reports.byPayment')}
            </Text>
            {(['cash', 'gcash', 'maya', 'utang'] as const).map((m) => (
              <Row key={m} label={t(`sales.${m}`)} value={formatPHP(summary.data.byPayment[m])} />
            ))}
          </View>

          <View className="gap-2 rounded-2xl border border-line bg-card p-4">
            <Text weight="bold" className="text-lg">
              {t('reports.top')}
            </Text>
            {(top.data ?? []).map((p, i) => (
              <View key={p.productId} className="flex-row items-center justify-between gap-2 py-1">
                <View className="shrink">
                  <Text weight="semibold" className="text-base">
                    {i + 1}. {p.name}
                  </Text>
                  <Text className="text-sm text-muted">{t('reports.sold', { count: p.unitQty })}</Text>
                </View>
                <Text weight="bold" className="text-base text-brand-ink">
                  {formatPHP(p.profit)}
                </Text>
              </View>
            ))}
          </View>
        </>
      )}
      {day === today && (
        <Button variant="secondary" icon="lock-closed-outline" label={t('closing.start')} onPress={() => router.push('/closing')} />
      )}
    </ScrollView>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <View className="flex-row items-baseline justify-between gap-2">
      <Text className="text-lg">{label}</Text>
      <Text weight="semibold" className="text-lg">
        {value}
      </Text>
    </View>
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
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      className={`h-12 w-12 items-center justify-center rounded-full border-2 border-brand bg-card ${disabled ? 'opacity-30' : ''}`}
    >
      <Ionicons name={icon} size={24} color={palette.brandInk} />
    </Pressable>
  );
}

export default needsInternet(Ulat);
