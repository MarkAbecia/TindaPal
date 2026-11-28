import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import type { ComponentType } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, View } from 'react-native';

import { Text } from '@/components/ui';
import { palette } from '@/lib/theme';

import { useOnline, useOutbox } from './outbox';

/** Header cloud: synced, waiting (n), offline, or something the server refused. Opens the sync screen. */
export function SyncBadge() {
  const { t } = useTranslation();
  const online = useOnline();
  const waiting = useOutbox((s) => s.items.length);
  const failed = useOutbox((s) => s.failed.length);
  const icon = failed ? 'alert-circle' : !online ? 'cloud-offline-outline' : waiting ? 'cloud-upload-outline' : 'cloud-done-outline';
  const color = failed ? palette.danger : !online ? palette.muted : palette.brandInk;
  const label = failed
    ? t('sync.failedCount', { count: failed })
    : !online
      ? t('sync.offline')
      : waiting
        ? t('sync.waitingCount', { count: waiting })
        : t('sync.synced');
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={() => router.push('/sync')}
      className="h-12 min-w-12 flex-row items-center justify-center gap-1 rounded-full px-2 active:bg-brand-soft"
    >
      <Ionicons name={icon} size={26} color={color} />
      {waiting + failed > 0 && (
        <Text weight="bold" className={failed ? 'text-danger-ink' : 'text-brand-ink'}>
          {waiting + failed}
        </Text>
      )}
    </Pressable>
  );
}

/** Screens that change prices, settings or money already recorded need the server's answer. */
export function needsInternet<P extends object>(Screen: ComponentType<P>) {
  return function OnlineOnly(props: P) {
    const { t } = useTranslation();
    if (useOnline()) return <Screen {...props} />;
    return (
      <View className="flex-1 items-center justify-center gap-3 bg-canvas px-8">
        <Ionicons name="cloud-offline-outline" size={48} color={palette.muted} />
        <Text weight="bold" className="text-center text-xl">
          {t('sync.needsInternet')}
        </Text>
        <Text className="text-center text-base text-muted">{t('sync.needsInternetHint')}</Text>
      </View>
    );
  };
}

/** The bantay must not hand the phone over (or sign out) while sales are still on it. */
export const useCanSignOut = () => useOutbox((s) => !s.items.length && !s.failed.length);
