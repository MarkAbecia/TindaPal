import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { PinPad } from '@/components/PinPad';
import { Button, ErrorText, Text } from '@/components/ui';
import { signInWithPin } from '@/features/auth/api';
import { ApiError } from '@/lib/api';

export default function PinScreen() {
  const { t } = useTranslation();
  const { id, name } = useLocalSearchParams<{ id: string; name: string }>();
  const [attempt, setAttempt] = useState(0); // new key clears the pad after a wrong PIN
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (pin: string) => {
    setBusy(true);
    setError(null);
    try {
      await signInWithPin(id, pin); // the root layout switches to the tabs on success
    } catch (e) {
      const status = e instanceof ApiError ? e.status : 0;
      setError(t(status === 401 ? 'auth.wrongPin' : status === 423 ? 'auth.locked' : 'common.error'));
      setAttempt((a) => a + 1);
    } finally {
      setBusy(false);
    }
  };

  return (
    <SafeAreaView className="flex-1 bg-canvas">
      <ScrollView contentContainerClassName="grow gap-6 px-6 py-6">
        <View className="flex-row">
          <Button label={t('common.back')} variant="secondary" icon="chevron-back" onPress={() => router.back()} />
        </View>
        <View className="items-center gap-1">
          <Text weight="heading" className="text-3xl">
            {name}
          </Text>
          <Text weight="semibold" className="text-lg">
            {t('auth.enterPin')}
          </Text>
          <Text className="text-base text-muted">{t('auth.pinHint')}</Text>
        </View>
        {error && <ErrorText>{error}</ErrorText>}
        <PinPad key={attempt} onSubmit={submit} busy={busy} />
      </ScrollView>
    </SafeAreaView>
  );
}
