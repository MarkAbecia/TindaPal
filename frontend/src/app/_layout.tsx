import '../global.css';

import { Baloo2_800ExtraBold } from '@expo-google-fonts/baloo-2';
import { Inter_400Regular, Inter_600SemiBold, Inter_700Bold, useFonts } from '@expo-google-fonts/inter';
import { PersistQueryClientProvider } from '@tanstack/react-query-persist-client';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import { startSync } from '@/features/offline/outbox';
import { restoreLanguage } from '@/lib/i18n';
import { applyScheme, palettes, themeVars } from '@/lib/theme';
import { persistOptions, queryClient, useSession } from '@/stores/session';
import { restoreTheme, useScheme } from '@/stores/theme';

void SplashScreen.preventAutoHideAsync();
startSync();

export default function RootLayout() {
  const { t } = useTranslation();
  const session = useSession((s) => s.session);
  const ready = useSession((s) => s.ready);
  // a font that fails to load falls back to the system face; never block the app on it
  const [fontsLoaded, fontError] = useFonts({
    Baloo2_800ExtraBold,
    Inter_400Regular,
    Inter_600SemiBold,
    Inter_700Bold,
  });
  const [prefsReady, setPrefsReady] = useState(false);
  const done = ready && (fontsLoaded || !!fontError) && prefsReady;
  const scheme = useScheme();
  applyScheme(scheme); // before any child reads palette
  const colors = palettes[scheme]; // not palette: this component isn't remounted, so it must depend on scheme

  useEffect(() => {
    void Promise.allSettled([restoreLanguage(), restoreTheme()]).finally(() => setPrefsReady(true));
  }, []);

  useEffect(() => {
    if (done) void SplashScreen.hideAsync();
  }, [done]);

  if (!done) return null;

  return (
    <PersistQueryClientProvider client={queryClient} persistOptions={persistOptions}>
      {/* shortcut: remounting on a theme change resets navigation; fine for a Settings toggle */}
      <View key={scheme} style={[{ flex: 1 }, themeVars[scheme]]}>
        <StatusBar style={scheme === 'dark' ? 'light' : 'dark'} />
        <Stack
          screenOptions={{
            headerShown: false,
            contentStyle: { backgroundColor: colors.canvas },
            headerStyle: { backgroundColor: colors.card },
            headerTintColor: colors.brandInk,
            headerTitleStyle: { fontFamily: 'Baloo2_800ExtraBold', color: colors.fg },
          }}
        >
          <Stack.Protected guard={!!session}>
            <Stack.Screen name="(tabs)" />
            <Stack.Screen name="settings" options={{ headerShown: true, title: t('settings.title') }} />
            <Stack.Screen name="checkout" options={{ headerShown: true, title: t('sales.checkout') }} />
            <Stack.Screen name="stock-in" options={{ headerShown: true, title: t('products.stockIn') }} />
            <Stack.Screen name="product/[id]" options={{ headerShown: true, title: t('products.edit') }} />
            <Stack.Screen name="customer/[id]" options={{ headerShown: true, title: t('utang.title') }} />
            <Stack.Screen name="sales" options={{ headerShown: true, title: t('sales.todaySales') }} />
            <Stack.Screen name="approvals" options={{ headerShown: true, title: t('approvals.title') }} />
            <Stack.Screen name="adjust" options={{ headerShown: true, title: t('adjust.title') }} />
            <Stack.Screen name="expenses" options={{ headerShown: true, title: t('expenses.title') }} />
            <Stack.Screen name="service" options={{ headerShown: true, title: t('services.title') }} />
            <Stack.Screen name="wallets" options={{ headerShown: true, title: t('wallets.title') }} />
            <Stack.Screen name="load-catalog" options={{ headerShown: true, title: t('wallets.loadCatalog') }} />
            <Stack.Screen name="closing" options={{ headerShown: true, title: t('closing.title') }} />
            <Stack.Screen name="users" options={{ headerShown: true, title: t('team.title') }} />
            <Stack.Screen name="audit" options={{ headerShown: true, title: t('audit.title') }} />
            <Stack.Screen name="sync" options={{ headerShown: true, title: t('sync.title') }} />
          </Stack.Protected>
          <Stack.Protected guard={!session}>
            <Stack.Screen name="(auth)" />
          </Stack.Protected>
        </Stack>
      </View>
    </PersistQueryClientProvider>
  );
}
