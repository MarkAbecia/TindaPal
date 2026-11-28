import Ionicons from '@expo/vector-icons/Ionicons';
import { router, Tabs } from 'expo-router';
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button, ErrorText } from '@/components/ui';
import { useOwnerPush } from '@/features/alerts/push';
import { canSeeTab, TABS } from '@/features/auth/roles';
import { SyncBadge, useCanSignOut } from '@/features/offline/ui';
import { useProfile } from '@/features/profile/api';
import { setLanguage } from '@/lib/i18n';
import { supabase } from '@/lib/supabase';
import { palette } from '@/lib/theme';

export default function TabsLayout() {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const profile = useProfile();
  const saved = profile.data?.language;
  const canSignOut = useCanSignOut();
  useOwnerPush(profile.data);

  // the user's saved language wins on login
  useEffect(() => {
    if (saved) void setLanguage(saved);
  }, [saved]);

  if (profile.isPending) {
    return (
      <View className="flex-1 items-center justify-center bg-canvas">
        <ActivityIndicator color={palette.brand} />
      </View>
    );
  }
  if (!profile.data) {
    return (
      <View className="flex-1 justify-center gap-4 bg-canvas px-6">
        <ErrorText>{t(profile.isError ? 'common.error' : 'auth.noProfile')}</ErrorText>
        {profile.isError && <Button label={t('common.retry')} onPress={() => profile.refetch()} />}
        <Button
          label={t('common.signOut')}
          variant="secondary"
          disabled={!canSignOut}
          onPress={() => supabase.auth.signOut()}
        />
      </View>
    );
  }

  const role = profile.data.role;
  return (
    <Tabs
      screenOptions={{
        headerStyle: { backgroundColor: palette.card },
        headerTitleStyle: { fontFamily: 'Baloo2_800ExtraBold', fontSize: 24, color: palette.fg },
        headerRight: () => (
          <View className="flex-row items-center">
            <SyncBadge />
            <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('settings.title')}
            onPress={() => router.push('/settings')}
            className="mr-2 h-12 w-12 items-center justify-center rounded-full active:bg-brand-soft"
          >
              <Ionicons name="settings-outline" size={26} color={palette.brandInk} />
            </Pressable>
          </View>
        ),
        tabBarActiveTintColor: palette.brandInk,
        tabBarInactiveTintColor: palette.muted,
        tabBarLabelStyle: { fontFamily: 'Inter_600SemiBold', fontSize: 12 },
        tabBarStyle: {
          backgroundColor: palette.card,
          height: 64 + insets.bottom,
          paddingTop: 6,
          paddingBottom: insets.bottom + 6,
        },
      }}
    >
      {TABS.map((tab) => (
        <Tabs.Screen
          key={tab.name}
          name={tab.name}
          options={{
            title: t(tab.titleKey),
            href: canSeeTab(tab, role) ? undefined : null,
            tabBarIcon: ({ color, size }) => <Ionicons name={tab.icon} size={size} color={color as string} />,
          }}
        />
      ))}
    </Tabs>
  );
}
