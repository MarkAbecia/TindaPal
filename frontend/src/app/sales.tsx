import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, FlatList, View } from 'react-native';

import { Button, ErrorText, Text } from '@/components/ui';
import { useTodaySales } from '@/features/sales/api';
import { SaleRow } from '@/features/sales/SaleRow';
import { palette } from '@/lib/theme';
import { needsInternet } from '@/features/offline/ui';

/** Today's sales. A mistake is fixed by voiding (the owner) and ringing it up again. */
function Sales() {
  const { t } = useTranslation();
  const sales = useTodaySales();
  const [open, setOpen] = useState<string | null>(null);

  if (sales.isPending) return <ActivityIndicator className="mt-8" color={palette.brand} />;
  if (sales.isError)
    return (
      <View className="gap-3 p-4">
        <ErrorText>{t('common.error')}</ErrorText>
        <Button label={t('common.retry')} onPress={() => sales.refetch()} />
      </View>
    );

  return (
    <FlatList
      data={sales.data}
      keyExtractor={(s) => s.id}
      contentContainerClassName="gap-2 p-4 pb-10"
      ListHeaderComponent={<Text className="pb-2 text-base text-muted">{t('sales.voidHint')}</Text>}
      ListEmptyComponent={<Text className="mt-8 text-center text-base text-muted">{t('reports.noSales')}</Text>}
      renderItem={({ item }) => (
        <SaleRow sale={item} open={open === item.id} onToggle={() => setOpen(open === item.id ? null : item.id)} />
      )}
    />
  );
}

export default needsInternet(Sales);
