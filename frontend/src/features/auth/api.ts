import { useQuery } from '@tanstack/react-query';

import { api, ApiError } from '@/lib/api';
import { supabase } from '@/lib/supabase';

import { forgetDeviceToken, getDeviceToken, saveDeviceToken } from './device';

export type Encoder = { id: string; full_name: string };

export function useDeviceToken() {
  return useQuery({ queryKey: ['device-token'], queryFn: async () => (await getDeviceToken()) ?? null });
}

/** Encoders of this store phone's store; null when this phone isn't (or is no longer) a store phone. */
export function useEncoders(token: string | null | undefined) {
  return useQuery({
    queryKey: ['encoders', token],
    enabled: !!token,
    queryFn: async () => {
      try {
        return await api<Encoder[]>('/v1/devices/encoders', { headers: { 'X-Device-Token': token! } });
      } catch (e) {
        if (e instanceof ApiError && e.status === 401) {
          await forgetDeviceToken(); // revoked or unknown token
          return null;
        }
        throw e;
      }
    },
  });
}

export async function signInAdmin(email: string, password: string) {
  const { error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) throw error;
}

export async function signInWithPin(profileId: string, pin: string) {
  const token = await getDeviceToken();
  const session = await api<{ access_token: string; refresh_token: string }>('/v1/auth/pin', {
    method: 'POST',
    body: { profile_id: profileId, pin },
    headers: token ? { 'X-Device-Token': token } : {},
  });
  const { error } = await supabase.auth.setSession(session);
  if (error) throw error;
}

export async function registerStorePhone(name: string) {
  const { token } = await api<{ id: string; token: string }>('/v1/devices', {
    method: 'POST',
    body: { name },
  });
  await saveDeviceToken(token);
}
