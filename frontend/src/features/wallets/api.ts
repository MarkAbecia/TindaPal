import { useQuery } from '@tanstack/react-query';

import { refresh } from '@/features/sales/api';
import { uuid } from '@/features/sales/cart';
import { submit, useOutbox } from '@/features/offline/outbox';
import { pendingWallets } from '@/features/offline/overlay';
import { manilaDate } from '@/lib/dates';
import { type Centavos, dbCentavos, fromCentavos } from '@/lib/money';
import { supabase } from '@/lib/supabase';

import type { FeeKind, FeeRule } from './logic';

export type WalletType = 'gcash' | 'maya' | 'load' | 'cash_reserve';
export type Wallet = {
  id: string;
  name: string;
  type: WalletType;
  budget: Centavos;
  balance: Centavos;
  low: Centavos;
  isActive: boolean;
};
export type Network = 'globe_tm' | 'smart_tnt' | 'dito';
export type LoadProduct = { id: string; network: Network; name: string; price: Centavos; isPromo: boolean; isActive: boolean };
export type TxnType = 'cash_in' | 'cash_out' | 'load' | 'top_up' | 'withdraw' | 'adjust' | 'sale' | 'utang_payment';
export type WalletTxn = {
  id: string;
  walletId: string;
  type: TxnType;
  amount: Centavos;
  fee: Centavos;
  at: string;
  status: 'ok' | 'void';
  ref: string | null;
  note: string | null;
};

const WALLET_KEYS = ['wallets', 'wallet-txns'];

/** Balances from the server, plus cash-ins and cash-outs still waiting in the outbox. */
export function useWallets() {
  const query = useServerWallets();
  const items = useOutbox((s) => s.items);
  if (!query.data || !items.length) return query;
  const reserve = query.data.find((w) => w.isActive && w.type === 'cash_reserve')?.id ?? null;
  const pending = pendingWallets(items, reserve);
  return { ...query, data: query.data.map((w) => ({ ...w, balance: w.balance + (pending.get(w.id) ?? 0) })) };
}

function useServerWallets() {
  return useQuery({
    queryKey: ['wallets'],
    queryFn: async (): Promise<Wallet[]> => {
      const { data, error } = await supabase
        .from('wallets')
        .select('id, name, type, allocated_budget, current_balance, low_balance_level, is_active')
        .order('created_at');
      if (error) throw error;
      return data.map((w) => ({
        id: w.id,
        name: w.name,
        type: w.type,
        budget: dbCentavos(w.allocated_budget),
        balance: dbCentavos(w.current_balance),
        low: dbCentavos(w.low_balance_level),
        isActive: w.is_active,
      }));
    },
  });
}

export function useFeeRules() {
  return useQuery({
    queryKey: ['wallets', 'fee-rules'],
    queryFn: async (): Promise<FeeRule[]> => {
      const { data, error } = await supabase
        .from('wallet_fee_rules')
        .select('id, wallet_id, applies_to, min_amount, max_amount, fee')
        .order('min_amount');
      if (error) throw error;
      return data.map((r) => ({
        id: r.id,
        walletId: r.wallet_id,
        appliesTo: r.applies_to,
        min: dbCentavos(r.min_amount),
        max: dbCentavos(r.max_amount),
        fee: dbCentavos(r.fee),
      }));
    },
  });
}

export function useLoadProducts() {
  return useQuery({
    queryKey: ['wallets', 'load-products'],
    queryFn: async (): Promise<LoadProduct[]> => {
      const { data, error } = await supabase
        .from('load_products')
        .select('id, network, name, selling_price, is_promo, is_active')
        .order('network')
        .order('selling_price');
      if (error) throw error;
      return data.map((l) => ({
        id: l.id,
        network: l.network,
        name: l.name,
        price: dbCentavos(l.selling_price),
        isPromo: l.is_promo,
        isActive: l.is_active,
      }));
    },
  });
}

/** Owner only (RLS): what each load costs the store. */
export function useLoadCosts(enabled: boolean) {
  return useQuery({
    queryKey: ['wallets', 'load-costs'],
    enabled,
    queryFn: async () => {
      const { data, error } = await supabase.from('load_costs').select('load_product_id, load_cost');
      if (error) throw error;
      return new Map(data.map((c) => [c.load_product_id as string, dbCentavos(c.load_cost)]));
    },
  });
}

/** Today's service transactions (no cost or profit: the bantay sees these). */
export type ReviewTxn = { id: string; wallet: string; type: string; amount: Centavos; at: string };

/** Owner: cash-ins and cash-outs recorded offline past a wallet's balance. */
export function useReviewTxns() {
  return useQuery({
    queryKey: ['approvals', 'review-txns'],
    queryFn: async (): Promise<ReviewTxn[]> => {
      const { data, error } = await supabase
        .from('wallet_transactions')
        .select('id, type, amount, created_at, wallets!wallet_transactions_wallet_id_store_id_fkey(name)')
        .eq('needs_review', true)
        .order('created_at', { ascending: false });
      if (error) throw error;
      return data.map((x) => ({
        id: x.id,
        wallet: (x.wallets as unknown as { name: string }).name,
        type: x.type,
        amount: dbCentavos(x.amount),
        at: x.created_at,
      }));
    },
  });
}

export function useTodayWalletTxns() {
  const day = manilaDate();
  return useQuery({
    queryKey: ['wallet-txns', day],
    queryFn: async (): Promise<WalletTxn[]> => {
      const { data, error } = await supabase
        .from('wallet_transactions')
        .select('id, wallet_id, type, amount, fee, created_at, status, ref_last_digits, note')
        .gte('created_at', `${day}T00:00:00+08:00`)
        .order('created_at', { ascending: false })
        .limit(100);
      if (error) throw error;
      return data.map((x) => ({
        id: x.id,
        walletId: x.wallet_id,
        type: x.type,
        amount: dbCentavos(x.amount),
        fee: dbCentavos(x.fee),
        at: x.created_at,
        status: x.status,
        ref: x.ref_last_digits,
        note: x.note,
      }));
    },
  });
}

/** The database works out the fee and checks every balance; `clientId` stops a double tap. */
export async function recordWalletTxn(input: {
  clientId: string;
  type: TxnType;
  walletId: string;
  amount?: Centavos | null;
  loadProductId?: string | null;
  ref?: string | null;
  customerLast4?: string | null;
  note?: string;
  fromDrawer?: boolean;
}) {
  const sent = await submit(
    'wallet',
    {
      p_client_id: input.clientId,
      p_type: input.type,
      p_wallet_id: input.walletId,
      p_amount: input.amount == null ? null : fromCentavos(input.amount),
      p_load_product_id: input.loadProductId ?? null,
      p_ref_last_digits: input.ref ?? null,
      p_customer_last4: input.customerLast4 ?? null,
      p_note: input.note || null,
      p_from_drawer: input.fromDrawer ?? true,
    },
    { amount: input.amount ?? null },
  );
  if (!sent) return null; // offline: waits in the outbox
  await refresh(...WALLET_KEYS);
  const row = (sent.data as { fee: number; balance: number }[])[0];
  return { fee: dbCentavos(row.fee), balance: dbCentavos(row.balance) };
}

export async function voidWalletTxn(id: string) {
  const { error } = await supabase.rpc('void_wallet_txn', { p_txn_id: id });
  if (error) throw error;
  await refresh(...WALLET_KEYS);
}

/** A one-off owner move (top-up, withdraw, adjust): a fresh idempotency key per tap. */
export const ownerWalletTxn = (type: 'top_up' | 'withdraw' | 'adjust', walletId: string, amount: Centavos, note: string, fromDrawer: boolean) =>
  recordWalletTxn({ clientId: uuid(), type, walletId, amount, note, fromDrawer });

// ------------------------------------------------------------------ owner settings
export async function saveWallet(
  storeId: string,
  input: { name: string; type: WalletType; budget: Centavos; low: Centavos; isActive?: boolean },
  id?: string,
) {
  const row = {
    name: input.name.trim(),
    allocated_budget: fromCentavos(input.budget),
    low_balance_level: fromCentavos(input.low),
  };
  const { error } = id
    ? await supabase
        .from('wallets')
        .update({ ...row, is_active: input.isActive ?? true })
        .eq('id', id)
    : await supabase.from('wallets').insert({ ...row, store_id: storeId, type: input.type });
  if (error) throw error;
  await refresh(...WALLET_KEYS);
}

export async function addFeeRule(storeId: string, walletId: string, kind: FeeKind, min: Centavos, max: Centavos, fee: Centavos) {
  const { error } = await supabase.from('wallet_fee_rules').insert({
    store_id: storeId,
    wallet_id: walletId,
    applies_to: kind,
    min_amount: fromCentavos(min),
    max_amount: fromCentavos(max),
    fee: fromCentavos(fee),
  });
  if (error) throw error;
  await refresh(...WALLET_KEYS);
}

export async function deleteFeeRule(id: string) {
  const { error } = await supabase.from('wallet_fee_rules').delete().eq('id', id);
  if (error) throw error;
  await refresh(...WALLET_KEYS);
}

export async function saveLoadProduct(
  storeId: string,
  input: { network: Network; name: string; price: Centavos; cost: Centavos; isPromo: boolean; isActive?: boolean },
  id?: string,
) {
  const row = {
    network: input.network,
    name: input.name.trim(),
    selling_price: fromCentavos(input.price),
    is_promo: input.isPromo,
  };
  let productId = id;
  if (id) {
    const { error } = await supabase
      .from('load_products')
      .update({ ...row, is_active: input.isActive ?? true })
      .eq('id', id);
    if (error) throw error;
  } else {
    const { data, error } = await supabase
      .from('load_products')
      .insert({ ...row, store_id: storeId })
      .select('id')
      .single();
    if (error) throw error;
    productId = data.id as string;
  }
  // shortcut: two writes, not one transaction; a load without a cost row is refused at sale time
  const cost = fromCentavos(input.cost);
  const { error } = id
    ? await supabase.from('load_costs').update({ load_cost: cost }).eq('load_product_id', id)
    : await supabase.from('load_costs').insert({ load_product_id: productId, store_id: storeId, load_cost: cost });
  if (error) throw error;
  await refresh(...WALLET_KEYS);
}
