import { router } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, FlatList, Pressable, TextInput, View } from 'react-native';

import { Badge, Button, ErrorText, Text } from '@/components/ui';
import { useCustomers } from '@/features/utang/api';
import { CustomerForm } from '@/features/utang/CustomerForm';
import { daysOld, overLimit } from '@/features/utang/logic';
import { formatPHP } from '@/lib/money';
import { palette } from '@/lib/theme';

export default function Utang() {
  const { t } = useTranslation();
  const customers = useCustomers();
  const [query, setQuery] = useState('');
  const [adding, setAdding] = useState(false);

  const q = query.trim().toLowerCase();
  const shown = (customers.data ?? []).filter((c) => c.name.toLowerCase().includes(q));
  const owed = (customers.data ?? []).reduce((sum, c) => sum + c.balance, 0);

  return (
    <View className="flex-1 bg-canvas">
      <View className="gap-3 px-4 pt-3 pb-2">
        {adding ? (
          <CustomerForm
            onCancel={() => setAdding(false)}
            onSaved={(id) => {
              setAdding(false);
              router.push(`/customer/${id}`);
            }}
          />
        ) : (
          <Button icon="person-add-outline" label={t('utang.newCustomer')} onPress={() => setAdding(true)} />
        )}
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder={t('common.search')}
          accessibilityLabel={t('common.search')}
          placeholderTextColor={palette.muted}
          className="min-h-[48px] rounded-2xl border-2 border-line bg-card px-4 font-body text-lg text-fg"
        />
        {customers.data && (
          <Text weight="semibold" className="text-base text-muted">
            {t('utang.totalOwed', { amount: formatPHP(owed) })}
          </Text>
        )}
      </View>

      {customers.isPending ? (
        <ActivityIndicator className="mt-8" color={palette.brand} />
      ) : customers.isError ? (
        <View className="gap-3 px-4">
          <ErrorText>{t('common.error')}</ErrorText>
          <Button label={t('common.retry')} onPress={() => customers.refetch()} />
        </View>
      ) : (
        <FlatList
          data={shown}
          keyExtractor={(c) => c.id}
          contentContainerClassName="gap-2 px-4 pb-6"
          ListEmptyComponent={<Text className="mt-8 text-center text-base text-muted">{t('utang.none')}</Text>}
          renderItem={({ item: c }) => {
            const days = daysOld(c.oldestUnpaidAt);
            return (
              <Pressable
                accessibilityRole="button"
                onPress={() => router.push(`/customer/${c.id}`)}
                className="min-h-[64px] flex-row items-center justify-between gap-3 rounded-2xl border border-line bg-card p-3 active:bg-surface"
              >
                <View className="shrink gap-1">
                  <Text weight="semibold" className="text-lg">
                    {c.name}
                    {c.phoneLast4 ? <Text className="text-base text-muted">{`  ••${c.phoneLast4}`}</Text> : null}
                  </Text>
                  <View className="flex-row flex-wrap gap-2">
                    {days !== null && (
                      <Text className={`text-sm ${days >= 30 ? 'text-danger-ink' : 'text-muted'}`}>
                        {t('utang.daysOld', { count: days })}
                      </Text>
                    )}
                    {overLimit(c.balance, c.creditLimit) && <Badge tone="out" label={t('utang.overLimit')} />}
                  </View>
                </View>
                <Text weight="bold" className={`text-xl ${c.balance > 0 ? 'text-danger-ink' : 'text-brand-ink'}`}>
                  {formatPHP(c.balance)}
                </Text>
              </Pressable>
            );
          }}
        />
      )}
    </View>
  );
}
