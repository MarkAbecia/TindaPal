import AsyncStorage from '@react-native-async-storage/async-storage';
import type { Session } from '@supabase/supabase-js';
import { createAsyncStoragePersister } from '@tanstack/query-async-storage-persister';
import { type Query, QueryClient } from '@tanstack/react-query';
import { create } from 'zustand';

import { supabase } from '@/lib/supabase';

const DAY = 24 * 60 * 60 * 1000;

export const queryClient = new QueryClient({
  // kept a day so the saved copy can fill the screens when the phone starts offline
  defaultOptions: { queries: { staleTime: 30_000, retry: 1, gcTime: DAY } },
});

/** Only what selling needs is saved on the phone; costs, reports and the audit log never are. */
const SAVED = new Set(['products', 'categories', 'customers', 'wallets', 'profile']);
export const persistOptions = {
  persister: createAsyncStoragePersister({ storage: AsyncStorage, key: 'tindapal-cache' }),
  maxAge: DAY,
  dehydrateOptions: {
    shouldDehydrateQuery: (q: Query) =>
      q.state.status === 'success' && SAVED.has(String(q.queryKey[0])) && q.queryKey[1] !== 'load-costs',
  },
};

type SessionState = { session: Session | null; ready: boolean };

export const useSession = create<SessionState>(() => ({ session: null, ready: false }));

supabase.auth.onAuthStateChange((event, session) => {
  useSession.setState({ session, ready: true });
  if (event === 'SIGNED_OUT') {
    // next user on the shared phone sees nothing cached
    queryClient.clear();
    void persistOptions.persister.removeClient();
  }
});
