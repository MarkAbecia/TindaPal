import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, Pressable, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { LanguageToggle } from '@/components/LanguageToggle';
import { LogoIcon, Wordmark } from '@/components/Logo';
import { Button, Text } from '@/components/ui';
import { useDeviceToken, useEncoders } from '@/features/auth/api';
import { palette } from '@/lib/theme';

/** Login home: on the store phone, helpers pick their name; the owner signs in by email. */
export default function Welcome() {
  const { t } = useTranslation();
  const token = useDeviceToken();
  const encoders = useEncoders(token.data);
  const isStorePhone = !!token.data && encoders.data !== null;

  return (
    <SafeAreaView className="flex-1 bg-canvas">
      <ScrollView contentContainerClassName="grow gap-8 px-6 py-8">
        <View className="flex-row justify-end">
          <LanguageToggle />
        </View>
        <View className="items-center gap-2">
          <LogoIcon size={96} />
          <Wordmark />
          <Text weight="semibold" className="text-lg text-muted">
            {t('app.tagline')}
          </Text>
        </View>

        {token.isPending || (isStorePhone && encoders.isPending) ? (
          <ActivityIndicator color={palette.brand} />
        ) : isStorePhone ? (
          <View className="gap-3">
            <Text weight="heading" className="text-2xl">
              {t('auth.whoIsOnDuty')}
            </Text>
            {encoders.isError && <Button label={t('common.retry')} onPress={() => encoders.refetch()} />}
            {encoders.data?.length === 0 && <Text className="text-base text-muted">{t('auth.noEncoders')}</Text>}
            {encoders.data?.map((e) => (
              <Pressable
                key={e.id}
                accessibilityRole="button"
                onPress={() => router.push({ pathname: '/pin', params: { id: e.id, name: e.full_name } })}
                className="min-h-[64px] flex-row items-center gap-4 rounded-2xl border border-line bg-card px-4 active:opacity-80"
              >
                <View className="h-11 w-11 items-center justify-center rounded-full bg-brand-soft">
                  <Text weight="bold" className="text-lg text-brand-ink">
                    {e.full_name.charAt(0).toUpperCase()}
                  </Text>
                </View>
                <Text weight="semibold" className="flex-1 text-lg">
                  {e.full_name}
                </Text>
                <Ionicons name="chevron-forward" size={22} color={palette.muted} />
              </Pressable>
            ))}
          </View>
        ) : (
          <Text className="text-center text-base text-muted">{t('auth.storePhoneOff')}</Text>
        )}

        <View className="mt-auto">
          <Button
            label={t('auth.adminSignIn')}
            icon="key-outline"
            variant={isStorePhone ? 'secondary' : 'primary'}
            onPress={() => router.push('/admin')}
          />
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}
