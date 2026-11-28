import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { KeyboardAvoidingView, Platform, ScrollView, View } from 'react-native';

import { Badge, Button, ErrorText, Field, Text } from '@/components/ui';
import { addEncoder, type Member, resetPin, revokeDevice, setActive, useDevices, useTeam } from '@/features/team/api';
import { currentLanguage } from '@/lib/i18n';
import { needsInternet } from '@/features/offline/ui';

const PIN = /^[0-9]{4,6}$/;

/** Owner only (the backend refuses anyone else): bantays, their PINs, and the store phones. */
function Users() {
  const { t } = useTranslation();
  const team = useTeam().data ?? [];
  const devices = useDevices().data ?? [];
  const [name, setName] = useState('');
  const [pin, setPin] = useState('');
  const [confirm, setConfirm] = useState<string | null>(null); // id waiting for a second tap
  const { busy, error, run } = useRun();
  const when = (iso: string) =>
    new Date(iso).toLocaleDateString(currentLanguage() === 'tl' ? 'fil-PH' : 'en-PH', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      timeZone: 'Asia/Manila',
    });

  return (
    <KeyboardAvoidingView className="flex-1" behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerClassName="gap-4 p-4 pb-10" keyboardShouldPersistTaps="handled">
        <Section title={t('team.encoders')}>
          {team.length === 0 && <Text className="text-base text-muted">{t('team.none')}</Text>}
          {team.map((m) => (
            <MemberRow key={m.id} member={m} />
          ))}
        </Section>

        <Section title={t('team.add')}>
          <Field label={t('team.name')} value={name} onChangeText={setName} maxLength={80} />
          <Field
            label={t('team.pin')}
            hint={t('team.pinHint')}
            value={pin}
            onChangeText={setPin}
            keyboardType="number-pad"
            secureTextEntry
            maxLength={6}
          />
          <Button
            icon="person-add-outline"
            label={t('team.add')}
            busy={busy}
            disabled={!name.trim() || !PIN.test(pin)}
            onPress={() =>
              run(async () => {
                await addEncoder(name.trim(), pin);
                setName('');
                setPin('');
              })
            }
          />
        </Section>

        <Section title={t('team.phones')}>
          <Text className="text-base text-muted">{t('team.phonesHint')}</Text>
          {devices.map((d) => (
            <View key={d.id} className="gap-2 border-t border-line pt-3">
              <View className="flex-row items-center justify-between gap-2">
                <Text weight="semibold" className="shrink text-base">
                  {d.name} · {when(d.created_at)}
                </Text>
                {d.revoked_at && <Badge tone="pending" label={t('team.phoneOff')} />}
              </View>
              {!d.revoked_at && (
                <Button
                  variant="secondary"
                  icon="close-circle-outline"
                  label={t(confirm === d.id ? 'team.phoneOffSure' : 'team.phoneOffAction')}
                  busy={busy}
                  onPress={() =>
                    confirm === d.id ? run(() => revokeDevice(d.id)).then(() => setConfirm(null)) : setConfirm(d.id)
                  }
                />
              )}
            </View>
          ))}
        </Section>
        {error && <ErrorText>{t('common.error')}</ErrorText>}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function MemberRow({ member }: { member: Member }) {
  const { t } = useTranslation();
  const [newPin, setNewPin] = useState<string | null>(null); // null = not changing
  const [sure, setSure] = useState(false);
  const [saved, setSaved] = useState(false);
  const { busy, error, run } = useRun();
  return (
    <View className="gap-2 border-t border-line pt-3">
      <View className="flex-row items-center justify-between gap-2">
        <Text weight="semibold" className="shrink text-lg">
          {member.fullName}
        </Text>
        {!member.isActive && <Badge tone="pending" label={t('team.off')} />}
      </View>
      {newPin === null ? (
        <View className="flex-row gap-2">
          <View className="flex-1">
            <Button variant="secondary" label={t('team.changePin')} onPress={() => (setNewPin(''), setSaved(false))} />
          </View>
          <View className="flex-1">
            <Button
              variant="secondary"
              label={t(member.isActive ? (sure ? 'team.offSure' : 'team.turnOff') : 'team.turnOn')}
              busy={busy}
              onPress={() =>
                member.isActive && !sure ? setSure(true) : run(() => setActive(member.id, !member.isActive)).then(() => setSure(false))
              }
            />
          </View>
        </View>
      ) : (
        <>
          <Field
            label={t('team.newPin')}
            hint={t('team.pinHint')}
            value={newPin}
            onChangeText={setNewPin}
            keyboardType="number-pad"
            secureTextEntry
            maxLength={6}
          />
          <Button
            label={t('common.save')}
            busy={busy}
            disabled={!PIN.test(newPin)}
            onPress={() =>
              run(async () => {
                await resetPin(member.id, newPin);
                setNewPin(null);
                setSaved(true);
              })
            }
          />
          <Button variant="secondary" label={t('common.cancel')} onPress={() => setNewPin(null)} />
        </>
      )}
      {saved && <Text className="text-base text-brand-ink">{t('team.pinSaved')}</Text>}
      {error && <ErrorText>{t('common.error')}</ErrorText>}
    </View>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View className="gap-3 rounded-2xl border border-line bg-card p-4">
      <Text weight="bold" className="text-lg">
        {title}
      </Text>
      {children}
    </View>
  );
}

function useRun() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setError(false);
    try {
      await fn();
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, run };
}

export default needsInternet(Users);
