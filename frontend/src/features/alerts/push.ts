import Constants from 'expo-constants';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import { AndroidImportance } from 'expo-notifications';
import { useEffect } from 'react';
import { Platform } from 'react-native';

import type { Profile } from '@/features/profile/api';
import i18n from '@/lib/i18n';
import { supabase } from '@/lib/supabase';

// The backend sends low-stock / low-wallet pushes to every phone an owner registered here.
let registered: string | null = null;

if (Platform.OS !== 'web') {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
    }),
  });
}

async function register(storeId: string) {
  // shortcut: no pushes on web, simulators, or a build without an EAS project id (Expo Go /
  // local dev); set EAS_PROJECT_ID for a dev or store build
  const projectId = Constants.expoConfig?.extra?.eas?.projectId ?? Constants.easConfig?.projectId;
  if (Platform.OS === 'web' || !Device.isDevice || !projectId) return;
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('default', {
      name: i18n.t('alerts.channel'),
      importance: AndroidImportance.HIGH,
    });
  }
  let { status } = await Notifications.getPermissionsAsync();
  if (status !== 'granted') status = (await Notifications.requestPermissionsAsync()).status;
  if (status !== 'granted') return;
  const token = (await Notifications.getExpoPushTokenAsync({ projectId })).data;
  const { error } = await supabase.from('push_tokens').upsert({ token, store_id: storeId }, { onConflict: 'token' });
  if (!error) registered = token;
}

/** Owners only (the database refuses a bantay's token too). Best effort: alerts still show on Ulat. */
export function useOwnerPush(profile: Profile | null | undefined) {
  const storeId = profile?.role === 'admin' ? profile.store_id : null;
  useEffect(() => {
    if (storeId) register(storeId).catch(() => undefined);
  }, [storeId]);
}

/** Stop this phone's alerts, then sign out: the next person on the phone must not get them. */
export async function signOutAndForget() {
  if (registered) {
    await supabase.from('push_tokens').delete().eq('token', registered).then(
      () => undefined,
      () => undefined,
    );
    registered = null;
  }
  await supabase.auth.signOut();
}
