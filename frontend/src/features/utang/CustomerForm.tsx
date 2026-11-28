import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import { Button, ErrorText, Field } from '@/components/ui';
import { useProfile } from '@/features/profile/api';
import { parsePesos } from '@/lib/money';
import { dbErrorKey } from '@/lib/supabase';

import { addCustomer } from './api';
import { last4 } from './logic';

/** New customer: name + last 4 phone digits; the owner may also set a credit limit. */
export function CustomerForm({ onSaved, onCancel }: { onSaved: (id: string) => void; onCancel: () => void }) {
  const { t } = useTranslation();
  const profile = useProfile().data;
  const isAdmin = profile?.role === 'admin';
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [limit, setLimit] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const phoneBad = phone.trim() !== '' && last4(phone) === null;
  const limitValue = limit.trim() ? parsePesos(limit) : null;
  const limitBad = limit.trim() !== '' && limitValue === null;

  const save = async () => {
    if (!profile || !name.trim() || phoneBad || limitBad) return;
    setBusy(true);
    setError(null);
    try {
      onSaved(await addCustomer(profile.store_id, name, last4(phone), isAdmin ? limitValue : null));
    } catch (e) {
      setError(dbErrorKey(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <View className="gap-3 rounded-2xl border border-line bg-card p-4">
      <Field label={t('utang.name')} value={name} onChangeText={setName} maxLength={80} autoFocus />
      <Field
        label={t('utang.phone')}
        hint={t('utang.phoneHint')}
        error={phoneBad ? 'utang.phoneBad' : undefined}
        value={phone}
        onChangeText={setPhone}
        keyboardType="phone-pad"
        maxLength={16}
      />
      {isAdmin && (
        <Field
          label={t('utang.creditLimit')}
          hint={t('utang.creditLimitHint')}
          error={limitBad ? 'errors.invalid_amount' : undefined}
          value={limit}
          onChangeText={setLimit}
          keyboardType="decimal-pad"
          placeholder="0.00"
        />
      )}
      {error && <ErrorText>{t(error)}</ErrorText>}
      <Button icon="person-add-outline" label={t('common.save')} onPress={save} busy={busy} disabled={!name.trim()} />
      <Button variant="secondary" label={t('common.cancel')} onPress={onCancel} />
    </View>
  );
}
