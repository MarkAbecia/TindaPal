import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { KeyboardAvoidingView, Platform, ScrollView, View } from 'react-native';

import { Button, ErrorText, Field, Text } from '@/components/ui';
import { type Count, recordCashCount, recordWalletCount, useCashCount, useExpectedCash, useWalletCounts } from '@/features/closing/api';
import { useProfile } from '@/features/profile/api';
import { useWallets } from '@/features/wallets/api';
import { manilaDate } from '@/lib/dates';
import { type Centavos, formatPHP, parsePesos } from '@/lib/money';
import { dbErrorKey } from '@/lib/supabase';
import { needsInternet } from '@/features/offline/ui';

/** Pagsasara: count the kaha and each wallet. The bantay sees kulang/sobra only after saving. */
function Closing() {
  const { t } = useTranslation();
  const day = manilaDate();
  const isAdmin = useProfile().data?.role === 'admin';
  const cash = useCashCount(day);
  const expected = useExpectedCash(isAdmin);
  const walletCounts = useWalletCounts(day).data;
  const wallets = (useWallets().data ?? []).filter((w) => w.isActive);
  const [redo, setRedo] = useState<string | null>(null); // 'kaha' or a wallet id the owner is recounting

  const count = cash.data?.count ?? null;
  return (
    <KeyboardAvoidingView className="flex-1" behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerClassName="gap-4 p-4 pb-10" keyboardShouldPersistTaps="handled">
        <Text className="text-base text-muted">{t('closing.intro')}</Text>

        <Card title={t('closing.kaha')}>
          {isAdmin && expected.data && (
            <Text className="text-base text-muted">
              {t('closing.expectedNow', { opening: formatPHP(expected.data.opening), expected: formatPHP(expected.data.expected) })}
            </Text>
          )}
          {count && redo !== 'kaha' ? (
            <>
              <Result count={count} />
              <Text className="text-base">{t('closing.leftIs', { amount: formatPHP(count.leftInDrawer) })}</Text>
              {isAdmin && <Button variant="secondary" label={t('closing.redo')} onPress={() => setRedo('kaha')} />}
            </>
          ) : (
            cash.data && (
              <KahaForm
                askOpening={isAdmin && !cash.data.hasEarlier}
                onSave={async (counted, left, opening) => {
                  await recordCashCount(counted, left, opening);
                  setRedo(null);
                }}
              />
            )
          )}
        </Card>

        {wallets.map((w) => {
          const done = walletCounts?.get(w.id);
          return (
            <Card key={w.id} title={w.name}>
              {done && redo !== w.id ? (
                <>
                  <Result count={done} />
                  {isAdmin && <Button variant="secondary" label={t('closing.redo')} onPress={() => setRedo(w.id)} />}
                </>
              ) : (
                <AmountForm
                  label={t('closing.walletCounted')}
                  hint={t('closing.walletHint')}
                  onSave={async (actual) => {
                    await recordWalletCount(w.id, actual);
                    setRedo(null);
                  }}
                />
              )}
            </Card>
          );
        })}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function Card({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View className="gap-3 rounded-2xl border border-line bg-card p-4">
      <Text weight="bold" className="text-lg">
        {title}
      </Text>
      {children}
    </View>
  );
}

/** Counted vs expected. Kulang in red ink, sobra in amber ink, tama in green. */
function Result({ count }: { count: Count }) {
  const { t } = useTranslation();
  const diff = count.actual - count.expected;
  const [key, color] =
    diff === 0 ? ['closing.right', 'text-brand-ink'] : diff < 0 ? ['closing.short', 'text-danger-ink'] : ['closing.over', 'text-accent-ink'];
  return (
    <View className="gap-1">
      <Text className="text-base">{t('closing.counted', { amount: formatPHP(count.actual) })}</Text>
      <Text className="text-base">{t('closing.expected', { amount: formatPHP(count.expected) })}</Text>
      <Text weight="heading" className={`text-2xl ${color}`}>
        {t(key, { amount: formatPHP(Math.abs(diff)) })}
      </Text>
    </View>
  );
}

function useSave() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(dbErrorKey(e));
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, run };
}

const pesos = (s: string) => (s.trim() ? parsePesos(s) : null);

function KahaForm({
  askOpening,
  onSave,
}: {
  askOpening: boolean;
  onSave: (counted: Centavos, left: Centavos, opening: Centavos | null) => Promise<void>;
}) {
  const { t } = useTranslation();
  const { busy, error, run } = useSave();
  const [counted, setCounted] = useState('');
  const [left, setLeft] = useState('');
  const [opening, setOpening] = useState('');
  const c = pesos(counted);
  const l = left.trim() ? pesos(left) : 0;
  const o = pesos(opening);
  const tooMuch = c !== null && l !== null && l > c;
  return (
    <>
      {askOpening && (
        <Field
          label={t('closing.opening')}
          hint={t('closing.openingHint')}
          value={opening}
          onChangeText={setOpening}
          keyboardType="decimal-pad"
          placeholder="0.00"
        />
      )}
      <Field label={t('closing.kahaCounted')} value={counted} onChangeText={setCounted} keyboardType="decimal-pad" placeholder="0.00" />
      <Field
        label={t('closing.leaveForTomorrow')}
        hint={t('closing.leaveHint')}
        value={left}
        onChangeText={setLeft}
        keyboardType="decimal-pad"
        placeholder="0.00"
        error={tooMuch ? 'closing.leaveTooMuch' : undefined}
      />
      {error && <ErrorText>{t(error)}</ErrorText>}
      <Button
        icon="checkmark"
        label={t('closing.save')}
        busy={busy}
        disabled={c === null || l === null || tooMuch || (opening.trim() !== '' && o === null)}
        onPress={() => run(() => onSave(c!, l!, askOpening ? o : null))}
      />
    </>
  );
}

function AmountForm({ label, hint, onSave }: { label: string; hint: string; onSave: (v: Centavos) => Promise<void> }) {
  const { t } = useTranslation();
  const { busy, error, run } = useSave();
  const [value, setValue] = useState('');
  const v = pesos(value);
  return (
    <>
      <Field label={label} hint={hint} value={value} onChangeText={setValue} keyboardType="decimal-pad" placeholder="0.00" />
      {error && <ErrorText>{t(error)}</ErrorText>}
      <Button icon="checkmark" label={t('closing.save')} busy={busy} disabled={v === null} onPress={() => run(() => onSave(v!))} />
    </>
  );
}

export default needsInternet(Closing);
