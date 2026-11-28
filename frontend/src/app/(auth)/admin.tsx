import { zodResolver } from '@hookform/resolvers/zod';
import { router } from 'expo-router';
import { useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { KeyboardAvoidingView, Platform, ScrollView, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { z } from 'zod';

import { LanguageToggle } from '@/components/LanguageToggle';
import { LogoIcon } from '@/components/Logo';
import { Button, ErrorText, Text } from '@/components/ui';
import { signInAdmin } from '@/features/auth/api';
import { palette } from '@/lib/theme';

// messages are i18n keys, translated where shown
const schema = z.object({
  email: z.email('auth.emailInvalid'),
  password: z.string().min(1, 'auth.passwordRequired'),
});
type Form = z.infer<typeof schema>;

export default function AdminSignIn() {
  const { t } = useTranslation();
  const [failed, setFailed] = useState(false);
  const { control, handleSubmit, formState } = useForm<Form>({
    resolver: zodResolver(schema),
    defaultValues: { email: '', password: '' },
  });

  const submit = handleSubmit(async ({ email, password }) => {
    setFailed(false);
    try {
      await signInAdmin(email.trim(), password);
    } catch {
      setFailed(true);
    }
  });

  const field = (name: keyof Form, label: string, secure = false) => (
    <Controller
      control={control}
      name={name}
      render={({ field: { value, onChange, onBlur }, fieldState }) => (
        <View className="gap-1">
          <Text weight="semibold" className="text-base">
            {label}
          </Text>
          <TextInput
            value={value}
            onChangeText={onChange}
            onBlur={onBlur}
            accessibilityLabel={label}
            secureTextEntry={secure}
            autoCapitalize="none"
            autoComplete={secure ? 'current-password' : 'email'}
            keyboardType={secure ? 'default' : 'email-address'}
            placeholderTextColor={palette.muted}
            className={`min-h-[56px] rounded-2xl border-2 bg-card px-4 font-body text-lg text-fg ${
              fieldState.error ? 'border-danger' : 'border-line'
            }`}
          />
          {fieldState.error?.message && (
            <Text className="text-base text-danger-ink">{t(fieldState.error.message)}</Text>
          )}
        </View>
      )}
    />
  );

  return (
    <SafeAreaView className="flex-1 bg-canvas">
      <KeyboardAvoidingView className="flex-1" behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerClassName="grow gap-6 px-6 py-8" keyboardShouldPersistTaps="handled">
          <View className="flex-row items-center justify-between">
            <Button label={t('common.back')} variant="secondary" icon="chevron-back" onPress={() => router.back()} />
            <LanguageToggle />
          </View>
          <View className="items-center gap-3">
            <LogoIcon size={72} />
            <Text weight="heading" className="text-3xl">
              {t('auth.adminSignIn')}
            </Text>
          </View>
          {field('email', t('auth.email'))}
          {field('password', t('auth.password'), true)}
          {failed && <ErrorText>{t('auth.badLogin')}</ErrorText>}
          <Button label={t('auth.signIn')} onPress={submit} busy={formState.isSubmitting} />
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
