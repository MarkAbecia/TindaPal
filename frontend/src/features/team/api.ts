import { useQuery } from '@tanstack/react-query';

import { api } from '@/lib/api';
import { supabase } from '@/lib/supabase';
import { queryClient } from '@/stores/session';

export type Member = { id: string; fullName: string; isActive: boolean };
export type Device = { id: string; name: string; created_at: string; revoked_at: string | null };

/** Owner screen: every bantay of the store, switched off ones too. */
export function useTeam() {
  return useQuery({
    queryKey: ['team'],
    queryFn: async (): Promise<Member[]> => {
      const { data, error } = await supabase
        .from('profiles')
        .select('id, full_name, is_active')
        .eq('role', 'encoder')
        .order('full_name');
      if (error) throw error;
      return data.map((p) => ({ id: p.id, fullName: p.full_name, isActive: p.is_active }));
    },
  });
}

export function useDevices() {
  return useQuery({ queryKey: ['devices'], queryFn: () => api<Device[]>('/v1/devices') });
}

const done = (key: string) => queryClient.invalidateQueries({ queryKey: [key] });

export async function addEncoder(fullName: string, pin: string) {
  await api('/v1/users/encoders', { method: 'POST', body: { full_name: fullName, pin } });
  await done('team');
}

export async function resetPin(id: string, pin: string) {
  await api(`/v1/users/${id}/reset-pin`, { method: 'POST', body: { pin } });
}

export async function setActive(id: string, isActive: boolean) {
  await api(`/v1/users/${id}`, { method: 'PATCH', body: { is_active: isActive } });
  await done('team');
}

export async function revokeDevice(id: string) {
  await api(`/v1/devices/${id}`, { method: 'DELETE' });
  await done('devices');
}
