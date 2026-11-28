import { useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ScrollView, View } from 'react-native';

import { LanguageToggle } from '@/components/LanguageToggle';
import { Button, ChipRow, ErrorText, Text } from '@/components/ui';
import { registerStorePhone, useDeviceToken } from '@/features/auth/api';
import { forgetDeviceToken } from '@/features/auth/device';
import { signOutAndForget } from '@/features/alerts/push';
import { useCanSignOut } from '@/features/offline/ui';
import { saveLanguage, useProfile } from '@/features/profile/api';
import { setThemeChoice, THEME_CHOICES, useThemeChoice } from '@/stores/theme';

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

export default function Settings() {
  const { t } = useTranslation();
  const theme = useThemeChoice((s) => s.choice);
  const queryClient = useQueryClient();
  const profile = useProfile().data;
  const token = useDeviceToken();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const isAdmin = profile?.role === 'admin';
  const canSignOut = useCanSignOut();

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setError(false);
    try {
      await fn();
      await queryClient.invalidateQueries({ queryKey: ['device-token'] });
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <ScrollView contentContainerClassName="gap-4 p-4">
      <Section title={t('settings.language')}>
        <View className="flex-row">
          <LanguageToggle
            onChange={(lang) => profile && saveLanguage(profile.id, lang).catch(() => setError(true))}
          />
        </View>
      </Section>
      <Section title={t('settings.theme')}>
        <ChipRow
          options={THEME_CHOICES.map((key) => ({ key, label: t(`settings.theme_${key}`) }))}
          selected={theme}
          onSelect={setThemeChoice}
        />
      </Section>

      {(isAdmin || token.data) && (
        <Section title={t('settings.storePhone')}>
          <Text className="text-base text-muted">
            {t(token.data ? 'settings.storePhoneOn' : 'settings.storePhoneOffBody')}
          </Text>
          {isAdmin &&
            (token.data ? (
              // forgets the token on this phone only; Users & phones switches a phone off on the server
              <Button label={t('settings.storePhoneForget')} variant="secondary" busy={busy} onPress={() => run(forgetDeviceToken)} />
            ) : (
              <Button
                label={t('settings.storePhoneSetUp')}
                icon="phone-portrait-outline"
                busy={busy}
                onPress={() => run(() => registerStorePhone(t('settings.deviceName')))}
              />
            ))}
        </Section>
      )}

      <Section title={t('closing.title')}>
        <Button icon="lock-closed-outline" label={t('closing.start')} onPress={() => router.push('/closing')} />
      </Section>

      {isAdmin && (
        <Section title={t('settings.admin')}>
          <Button variant="secondary" icon="people-outline" label={t('team.title')} onPress={() => router.push('/users')} />
          <Button variant="secondary" icon="document-text-outline" label={t('audit.title')} onPress={() => router.push('/audit')} />
        </Section>
      )}

      {isAdmin && (
        <Section title={t('settings.services')}>
          <Button variant="secondary" icon="wallet-outline" label={t('wallets.title')} onPress={() => router.push('/wallets')} />
          <Button
            variant="secondary"
            icon="phone-portrait-outline"
            label={t('wallets.loadCatalog')}
            onPress={() => router.push('/load-catalog')}
          />
        </Section>
      )}

      <Section title={t('settings.account')}>
        {profile && (
          <Text className="text-base">
            {t('settings.signedInAs', { name: profile.full_name })} ·{' '}
            {t(isAdmin ? 'settings.roleAdmin' : 'settings.roleEncoder')}
          </Text>
        )}
        <Button
          label={t(isAdmin ? 'common.signOut' : 'common.switchUser')}
          variant="secondary"
          icon="log-out-outline"
          disabled={!canSignOut}
          onPress={() => signOutAndForget()}
        />
        {!canSignOut && <Text className="text-sm text-muted">{t('sync.signOutBlocked')}</Text>}
      </Section>

      {error && <ErrorText>{t('common.error')}</ErrorText>}
    </ScrollView>
  );
}
