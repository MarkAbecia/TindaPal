import { onlineManager } from '@tanstack/react-query';

import { flush, type Item, submit, useOutbox } from './outbox';
import { pendingStock, pendingUtang, pendingWallets } from './overlay';

// hoisted above the imports by babel-jest
/* eslint-disable @typescript-eslint/no-require-imports -- jest.mock factories can't use import */
jest.mock('@react-native-async-storage/async-storage', () => require('@react-native-async-storage/async-storage/jest/async-storage-mock'));
jest.mock('@react-native-community/netinfo', () => require('@react-native-community/netinfo/jest/netinfo-mock'));
/* eslint-enable @typescript-eslint/no-require-imports */
jest.mock('@/lib/supabase', () => ({
  supabase: { rpc: jest.fn() },
  dbErrorKey: (e: { message: string }) => `errors.${e.message}`,
  dbErrorName: () => '',
}));
jest.mock('@/stores/session', () => ({ queryClient: { invalidateQueries: jest.fn() } }));

const item = (id: string, kind: Item['kind'], args: Record<string, unknown>, extra: Partial<Item> = {}): Item => ({
  id,
  kind,
  args,
  at: '2026-11-28T01:00:00.000Z',
  ...extra,
});
const sale = (id: string, total: number) => item(id, 'sale', { p_items: [] }, { localTotal: total, amount: total });
const refused = (message: string) => Object.assign(new Error(message), { code: 'P0001' });
const noAnswer = () => Object.assign(new Error('Failed to fetch'), { code: '' });

beforeEach(() => {
  onlineManager.setOnline(true);
  useOutbox.setState({ items: [], failed: [], notices: [], syncing: false });
});

test('sends oldest first, each once, and notes a sale the server priced differently', async () => {
  useOutbox.setState({ items: [sale('a', 1800), sale('b', 900)] });
  const sent: string[] = [];
  await flush(async (i, queued) => {
    expect(queued).toBe(true);
    sent.push(i.id);
    return [{ total: i.id === 'a' ? 18 : 12 }];
  });
  expect(sent).toEqual(['a', 'b']);
  const s = useOutbox.getState();
  expect(s.items).toEqual([]);
  expect(s.notices).toEqual([{ id: 'b', at: sale('b', 0).at, localTotal: 900, total: 1200 }]);
});

test('no answer from the server: stops and keeps the rest in order for the next try', async () => {
  useOutbox.setState({ items: [sale('a', 100), sale('b', 100), sale('c', 100)] });
  const sender = jest.fn(async (i: Item) => {
    if (i.id === 'b') throw noAnswer();
    return [{ total: 1 }];
  });
  await flush(sender);
  expect(sender).toHaveBeenCalledTimes(2);
  expect(useOutbox.getState().items.map((i) => i.id)).toEqual(['b', 'c']);
  expect(useOutbox.getState().failed).toEqual([]);
});

test('refused by the database: moves to the failed list and the rest still go', async () => {
  useOutbox.setState({ items: [sale('a', 100), item('b', 'payment', {}), sale('c', 100)] });
  await flush(async (i) => {
    if (i.id === 'b') throw refused('payment_exceeds_balance');
    return [{ total: 1 }];
  });
  const s = useOutbox.getState();
  expect(s.items).toEqual([]);
  expect(s.failed.map((f) => [f.id, f.error])).toEqual([['b', 'errors.payment_exceeds_balance']]);
});

test('offline, nothing is sent', async () => {
  onlineManager.setOnline(false);
  useOutbox.setState({ items: [sale('a', 100)] });
  const sender = jest.fn();
  await flush(sender);
  expect(sender).not.toHaveBeenCalled();
  expect(await submit('expense', { id: 'x' }, { amount: 500 })).toBeNull();
  expect(useOutbox.getState().items.map((i) => i.kind)).toEqual(['sale', 'expense']);
});

test('online, a refusal goes back to the screen and nothing is queued', async () => {
  const { supabase } = jest.requireMock('@/lib/supabase');
  supabase.rpc.mockResolvedValueOnce({ data: null, error: refused('insufficient_stock') });
  await expect(submit('sale', { p_items: [] })).rejects.toThrow('insufficient_stock');
  expect(useOutbox.getState().items).toEqual([]);
});

test('the screens add what is still waiting', () => {
  const items = [
    item('1', 'sale', { p_payment: 'utang', p_customer_id: 'nena', p_items: [{ product_id: 'kape', qty: 2 }, { product_id: 'yosi', qty: 1, as: 'pack' }] }, { localTotal: 5000 }),
    item('2', 'stock_in', { p_product_id: 'kape', p_qty: 10 }),
    item('3', 'customer', { id: 'ben', name: 'Ben', phone_last4: null }),
    item('4', 'payment', { p_customer_id: 'nena' }, { amount: 2000 }),
    item('5', 'wallet', { p_type: 'cash_in', p_wallet_id: 'gcash' }, { amount: 30000 }),
    item('6', 'wallet', { p_type: 'cash_out', p_wallet_id: 'maya' }, { amount: 10000 }),
  ];
  expect(pendingStock(items, (id) => (id === 'yosi' ? 20 : null))).toEqual(new Map([['kape', 8], ['yosi', -20]]));
  const utang = pendingUtang(items);
  expect(utang.added).toEqual([{ id: 'ben', name: 'Ben', phoneLast4: null }]);
  expect(utang.delta).toEqual(new Map([['nena', 3000]]));
  expect(pendingWallets(items, 'kaha')).toEqual(new Map([['gcash', -30000], ['maya', 10000], ['kaha', -10000]]));
});
