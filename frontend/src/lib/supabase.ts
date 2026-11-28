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

// error keys raised by the database functions (sales_functions, money_control_functions, wallets, closing migrations)
const DB_ERRORS = ['stale_offline', 'insufficient_stock', 'amount_too_low', 'product_unavailable', 'not_sold_by_pack',
  'invalid_qty', 'invalid_amount', 'invalid_cart', 'admin_only', 'customer_required', 'customer_unavailable',
  'payment_exceeds_balance', 'invalid_payment', 'sale_unavailable', 'utang_already_paid', 'adjustment_unavailable',
  'wallet_required', 'wallet_unavailable', 'wallet_insufficient', 'reserve_insufficient', 'reserve_unavailable',
  'no_fee_rule', 'wrong_wallet', 'load_unavailable', 'note_required', 'txn_unavailable', 'void_the_sale', 'invalid_txn',
  'already_counted'];

/** i18n key for a Supabase error: the function's own key, a duplicate, or the generic message. */
export function dbErrorKey(error: unknown): string {
  const { code, message } = (error ?? {}) as { code?: string; message?: string };
  if (message && DB_ERRORS.includes(message)) return `errors.${message}`;
  if (code === '23505') return 'errors.duplicate';
  return 'common.error';
}

/** Extra detail a function raised with its key (e.g. which item ran out), for `t(key, { name })`. */
export const dbErrorName = (error: unknown) => (error as { details?: string } | null)?.details ?? '';
