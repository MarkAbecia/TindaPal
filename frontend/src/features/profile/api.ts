import { useQuery } from '@tanstack/react-query';

import type { Role } from '@/features/auth/roles';
import type { Language } from '@/lib/i18n';
import { supabase } from '@/lib/supabase';
import { useSession } from '@/stores/session';

export type Profile = {
  id: string;
  store_id: string;
  full_name: string;
  role: Role;
  language: Language | null;
};

/** The signed-in user's own profile (RLS limits reads to their store). null = no profile. */
export function useProfile() {
  const userId = useSession((s) => s.session?.user.id);
  return useQuery({
    queryKey: ['profile', userId],
    enabled: !!userId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('profiles')
        .select('id, store_id, full_name, role, language')
        .eq('id', userId!)
        .maybeSingle();
      if (error) throw error;
      return data as Profile | null;
    },
  });
}

export async function saveLanguage(userId: string, language: Language) {
  const { error } = await supabase.from('profiles').update({ language }).eq('id', userId);
  if (error) throw error;
}
