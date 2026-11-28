import 'react-native-url-polyfill/auto';

import { createClient } from '@supabase/supabase-js';
import { AppState } from 'react-native';

import { env } from './env';
import { secureStorage } from './secure-storage';

export const supabase = createClient(env.supabaseUrl, env.supabaseAnonKey, {
  auth: {
    storage: secureStorage,
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: false,
  },
});

// Refresh tokens only while the app is in the foreground.
AppState.addEventListener('change', (state) => {
  if (state === 'active') supabase.auth.startAutoRefresh();
  else supabase.auth.stopAutoRefresh();
});

// error keys raised by the database functions (see the sales_functions migration)
const DB_ERRORS = ['insufficient_stock', 'amount_too_low', 'product_unavailable', 'not_sold_by_pack',
  'invalid_qty', 'invalid_amount', 'invalid_cart', 'admin_only'];

/** i18n key for a Supabase error: the function's own key, a duplicate, or the generic message. */
export function dbErrorKey(error: unknown): string {
  const { code, message } = (error ?? {}) as { code?: string; message?: string };
  if (message && DB_ERRORS.includes(message)) return `errors.${message}`;
  if (code === '23505') return 'errors.duplicate';
  return 'common.error';
}
