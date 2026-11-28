import type { Session } from '@supabase/supabase-js';
import { QueryClient } from '@tanstack/react-query';
import { create } from 'zustand';

import { supabase } from '@/lib/supabase';

export const queryClient = new QueryClient({
  defaultOptions: { queries: { staleTime: 30_000, retry: 1 } },
});

type SessionState = { session: Session | null; ready: boolean };

export const useSession = create<SessionState>(() => ({ session: null, ready: false }));

supabase.auth.onAuthStateChange((event, session) => {
  useSession.setState({ session, ready: true });
  if (event === 'SIGNED_OUT') queryClient.clear(); // next user on the shared phone sees nothing cached
});
