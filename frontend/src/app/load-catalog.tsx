import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, View } from 'react-native';

import { Badge, Button, Chip, ChipRow, ErrorText, Field, Text } from '@/components/ui';
import { useProfile } from '@/features/profile/api';
import { type LoadProduct, type Network, saveLoadProduct, useLoadCosts, useLoadProducts } from '@/features/wallets/api';
import { formatPHP, fromCentavos, parsePesos } from '@/lib/money';
import { dbErrorKey } from '@/lib/supabase';
import { needsInternet } from '@/features/offline/ui';

const NETWORKS: Network[] = ['globe_tm', 'smart_tnt', 'dito'];

/** Owner only: load and promo prices, and what each costs the store (costs are admin-only in RLS). */
function LoadCatalog() {
  const { t } = useTranslation();
  const loads = useLoadProducts();
  const costs = useLoadCosts(true);
  const [editing, setEditing] = useState<string | null>(null); // product id, 'new', or null

  return (
    <KeyboardAvoidingView className="flex-1" behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerClassName="gap-2 p-4 pb-10" keyboardShouldPersistTaps="handled">
        {editing === 'new' ? (
          <LoadForm onDone={() => setEditing(null)} />
        ) : (
          <Button icon="add" label={t('wallets.addLoad')} onPress={() => setEditing('new')} />
        )}
        {(loads.data ?? []).map((l) =>
          editing === l.id ? (
            <LoadForm key={l.id} load={l} cost={costs.data?.get(l.id) ?? 0} onDone={() => setEditing(null)} />
          ) : (
            <Pressable
              key={l.id}
              accessibilityRole="button"
              onPress={() => setEditing(l.id)}
              className={`min-h-[56px] flex-row items-center justify-between gap-2 rounded-2xl border border-line bg-card p-3 active:bg-surface ${l.isActive ? '' : 'opacity-60'}`}
            >
              <View className="shrink gap-1">
                <Text weight="semibold" className="text-base">
                  {t(`wallets.networks.${l.network}`)} · {l.name}
                </Text>
                {l.isPromo && <Badge tone="low" label={t('wallets.promo')} />}
              </View>
              <View className="items-end">
                <Text weight="bold" className="text-base">
                  {formatPHP(l.price)}
                </Text>
                {costs.data?.has(l.id) && (
                  <Text className="text-sm text-brand-ink">
                    {t('wallets.loadProfit', { amount: formatPHP(l.price - (costs.data.get(l.id) ?? 0)) })}
                  </Text>
                )}
              </View>
            </Pressable>
          ),
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function LoadForm({ load, cost, onDone }: { load?: LoadProduct; cost?: number; onDone: () => void }) {
  const { t } = useTranslation();
  const storeId = useProfile().data?.store_id;
  const [network, setNetwork] = useState<Network>(load?.network ?? 'globe_tm');
  const [name, setName] = useState(load?.name ?? '');
  const [price, setPrice] = useState(load ? fromCentavos(load.price) : '');
  const [costText, setCostText] = useState(load ? fromCentavos(cost ?? 0) : '');
  const [isPromo, setIsPromo] = useState(load?.isPromo ?? false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const save = async (isActive = true) => {
    const [p, c] = [parsePesos(price), parsePesos(costText)];
    if (!storeId || !p || c === null) return setError('errors.invalid_amount');
    setBusy(true);
    setError(null);
    try {
      await saveLoadProduct(storeId, { network, name, price: p, cost: c, isPromo, isActive }, load?.id);
      onDone();
    } catch (e) {
      setError(dbErrorKey(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <View className="gap-3 rounded-2xl border-2 border-brand bg-card p-4">
      <ChipRow selected={network} onSelect={setNetwork} options={NETWORKS.map((n) => ({ key: n, label: t(`wallets.networks.${n}`) }))} />
      <Field label={t('utang.name')} value={name} onChangeText={setName} maxLength={60} placeholder="Regular ₱50" />
      <View className="flex-row gap-2">
        <View className="flex-1">
          <Field label={t('wallets.price')} value={price} onChangeText={setPrice} keyboardType="decimal-pad" placeholder="0.00" />
        </View>
        <View className="flex-1">
          <Field label={t('wallets.loadCost')} value={costText} onChangeText={setCostText} keyboardType="decimal-pad" placeholder="0.00" />
        </View>
      </View>
      <View className="flex-row">
        <Chip label={`${isPromo ? '✓ ' : ''}${t('wallets.promo')}`} selected={isPromo} onPress={() => setIsPromo(!isPromo)} />
      </View>
      {error && <ErrorText>{t(error)}</ErrorText>}
      <Button label={t('common.save')} onPress={() => save(load?.isActive ?? true)} busy={busy} disabled={!name.trim() || !price || !costText} />
      {load && (
        <Button variant="secondary" label={t(load.isActive ? 'wallets.deactivate' : 'wallets.activate')} onPress={() => save(!load.isActive)} />
      )}
      <Button variant="secondary" label={t('common.cancel')} onPress={onDone} />
    </View>
  );
}

export default needsInternet(LoadCatalog);
