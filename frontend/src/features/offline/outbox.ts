import AsyncStorage from '@react-native-async-storage/async-storage';
import NetInfo from '@react-native-community/netinfo';
import { onlineManager } from '@tanstack/react-query';
import { useSyncExternalStore } from 'react';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

import { uuid } from '@/features/sales/cart';
import { type Centavos, dbCentavos } from '@/lib/money';
import { dbErrorKey, dbErrorName, supabase } from '@/lib/supabase';
import { queryClient } from '@/stores/session';

/**
 * The outbox: what the bantay records without internet waits here (saved on the phone) and is
 * sent oldest first when the internet is back. Each action carries its phone-made id, so sending
 * it again never records it twice; the database re-prices it (server wins) and flags an oversell.
 */
export type Kind = 'sale' | 'wallet' | 'payment' | 'stock_in' | 'adjust' | 'customer' | 'expense';
export type Item = {
  id: string;
  kind: Kind;
  args: Record<string, unknown>; // the RPC parameters / row, as the online call would send them
  at: string; // when it happened on the phone (ISO)
  amount?: Centavos | null; // for the screens: what it was worth
  localTotal?: Centavos; // sale: the total the phone showed the customer
};
export type Failed = Item & { error: string; name: string };
export type Notice = { id: string; at: string; localTotal: Centavos; total: Centavos };

// rpc, the parameter that carries the phone's time, and whether it takes p_offline
const RPC: Partial<Record<Kind, [string, string | null, boolean]>> = {
  sale: ['record_sale', 'p_sold_at', true],
  wallet: ['record_wallet_txn', 'p_created_at', true],
  payment: ['record_utang_payment', 'p_paid_at', false],
  stock_in: ['record_stock_in', null, false],
  adjust: ['request_adjustment', null, false],
};
const TABLE = { customer: 'customers', expense: 'expenses' } as const;

/** Sends one action. `queued`: it waited on the phone, so it carries its own time and may be flagged. */
export async function send(item: Item, queued: boolean): Promise<unknown> {
  const rpc = RPC[item.kind];
  if (rpc) {
    const [name, timeParam, takesOffline] = rpc;
    const { data, error } = await supabase.rpc(name, {
      ...item.args,
      ...(queued && timeParam ? { [timeParam]: item.at } : {}),
      ...(takesOffline ? { p_offline: queued } : {}),
    });
    if (error) throw error;
    return data;
  }
  const { error } = await supabase.from(TABLE[item.kind as keyof typeof TABLE]).insert(item.args);
  // already there: an earlier try reached the server just before the connection dropped
  if (error && !(queued && error.code === '23505')) throw error;
  return null;
}

/** No answer from the server, or a session that needs refreshing: try again later. Anything else
 * is the database refusing the action, which waiting won't change. */
export function isRetryable(e: unknown) {
  const code = (e as { code?: unknown } | null)?.code;
  return typeof code !== 'string' || code === '' || code.startsWith('PGRST3');
}

type State = { items: Item[]; failed: Failed[]; notices: Notice[]; syncing: boolean };

export const useOutbox = create<State>()(
  persist(() => ({ items: [], failed: [], notices: [], syncing: false }) as State, {
    name: 'tindapal-outbox',
    storage: createJSONStorage(() => AsyncStorage),
    partialize: ({ items, failed, notices }) => ({ items, failed, notices }),
  }),
);

/** Online: sent now, and a refusal comes back to the screen. Offline (or no answer): it waits
 * on the phone and this returns null. */
export async function submit(kind: Kind, args: Record<string, unknown>, extra: Pick<Item, 'amount' | 'localTotal'> = {}) {
  const item: Item = { id: uuid(), kind, args, at: new Date().toISOString(), ...extra };
  if (onlineManager.isOnline()) {
    try {
      return { data: await send(item, false) };
    } catch (e) {
      if (!isRetryable(e)) throw e;
    }
  }
  useOutbox.setState((s) => ({ items: [...s.items, item] }));
  return null;
}

const saleTotal = (data: unknown) => dbCentavos((data as { total: number }[])[0].total);
let running = false;

/** Sends what is waiting, oldest first. Stops at the first one the server can't be reached for;
 * one the database refuses moves to `failed` for the owner to see. */
export async function flush(sender: typeof send = send): Promise<void> {
  if (running || !onlineManager.isOnline()) return;
  running = true;
  useOutbox.setState({ syncing: true });
  let sent = 0;
  let blocked = false;
  try {
    for (const item of useOutbox.getState().items) {
      try {
        const data = await sender(item, true);
        sent++;
        const total = item.kind === 'sale' && item.localTotal !== undefined ? saleTotal(data) : null;
        useOutbox.setState((s) => ({
          items: s.items.filter((i) => i.id !== item.id),
          notices:
            total !== null && total !== item.localTotal
              ? [...s.notices, { id: item.id, at: item.at, localTotal: item.localTotal!, total }]
              : s.notices,
        }));
      } catch (e) {
        if (isRetryable(e)) {
          blocked = true;
          break;
        }
        useOutbox.setState((s) => ({
          items: s.items.filter((i) => i.id !== item.id),
          failed: [...s.failed, { ...item, error: dbErrorKey(e), name: dbErrorName(e) }],
        }));
      }
    }
  } finally {
    running = false;
    useOutbox.setState({ syncing: false });
  }
  if (sent) await queryClient.invalidateQueries();
  // more came in while this round was sending
  if (!blocked && useOutbox.getState().items.length) await flush(sender);
}

export const discardFailed = (id: string) => useOutbox.setState((s) => ({ failed: s.failed.filter((f) => f.id !== id) }));
export const dismissNotice = (id: string) => useOutbox.setState((s) => ({ notices: s.notices.filter((n) => n.id !== id) }));

/** Once, at app start: follow the phone's connection and send whenever it comes back. */
export function startSync() {
  onlineManager.setEventListener((setOnline) => NetInfo.addEventListener((s) => setOnline(s.isConnected !== false)));
  onlineManager.subscribe((online) => {
    if (online) void flush();
  });
  useOutbox.persist.onFinishHydration(() => void flush());
  setInterval(() => {
    if (useOutbox.getState().items.length) void flush();
  }, 60_000);
}

export const useOnline = () =>
  useSyncExternalStore(
    (cb) => onlineManager.subscribe(cb),
    () => onlineManager.isOnline(),
  );
