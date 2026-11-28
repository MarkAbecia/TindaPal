-- Phase 3B: wallets, fees, load. Store A: admin_a, enc_a. Store B: admin_b.
begin;
create extension if not exists pgtap with schema extensions;
select plan(28);

insert into auth.users (id, email) values
  ('aaaaaaaa-0000-4000-8000-000000000001', 'admin_a@test.local'),
  ('aaaaaaaa-0000-4000-8000-000000000002', 'enc_a@test.local'),
  ('bbbbbbbb-0000-4000-8000-000000000001', 'admin_b@test.local');
insert into public.stores (id, name, owner_id) values
  ('aaaaaaaa-5555-4000-8000-000000000000', 'Store A', 'aaaaaaaa-0000-4000-8000-000000000001'),
  ('bbbbbbbb-5555-4000-8000-000000000000', 'Store B', 'bbbbbbbb-0000-4000-8000-000000000001');
insert into public.profiles (id, store_id, full_name, role, pin_hash) values
  ('aaaaaaaa-0000-4000-8000-000000000001', 'aaaaaaaa-5555-4000-8000-000000000000', 'Admin A', 'admin', null),
  ('aaaaaaaa-0000-4000-8000-000000000002', 'aaaaaaaa-5555-4000-8000-000000000000', 'Enc A', 'encoder', 'x'),
  ('bbbbbbbb-0000-4000-8000-000000000001', 'bbbbbbbb-5555-4000-8000-000000000000', 'Admin B', 'admin', null);
insert into public.products (id, store_id, name, price, stock_qty) values
  ('aaaaaaaa-7777-4000-8000-000000000001', 'aaaaaaaa-5555-4000-8000-000000000000', 'Kape', 9, 50);
insert into public.wallets (id, store_id, name, type) values
  ('aaaaaaaa-9999-4000-8000-000000000001', 'aaaaaaaa-5555-4000-8000-000000000000', 'GCash', 'gcash'),
  ('aaaaaaaa-9999-4000-8000-000000000002', 'aaaaaaaa-5555-4000-8000-000000000000', 'Load', 'load'),
  ('aaaaaaaa-9999-4000-8000-000000000003', 'aaaaaaaa-5555-4000-8000-000000000000', 'Reserve', 'cash_reserve');
insert into public.wallet_fee_rules (store_id, wallet_id, applies_to, min_amount, max_amount, fee)
select 'aaaaaaaa-5555-4000-8000-000000000000', 'aaaaaaaa-9999-4000-8000-000000000001', k::public.fee_kind, lo, hi, fee
from unnest(array['cash_in', 'cash_out']) k, (values (1, 500, 10), (500.01, 5000, 20)) f (lo, hi, fee);
insert into public.load_products (id, store_id, network, name, selling_price) values
  ('aaaaaaaa-8888-4000-8000-000000000001', 'aaaaaaaa-5555-4000-8000-000000000000', 'globe_tm', 'Regular 50', 50);
insert into public.load_costs (load_product_id, store_id, load_cost) values
  ('aaaaaaaa-8888-4000-8000-000000000001', 'aaaaaaaa-5555-4000-8000-000000000000', 48);

create function pg_temp.login(p_user uuid) returns void language plpgsql as $$
begin
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.bal(p_wallet uuid) returns numeric language sql security definer as $$
  select current_balance from public.wallets where id = p_wallet
$$;
create function pg_temp.txn(p_type public.wallet_txn_type) returns uuid language sql security definer as $$
  select id from public.wallet_transactions where type = p_type and status = 'ok' order by created_at limit 1
$$;

-- ---------------------------------------------------------------- admin of store A: opening balances
select pg_temp.login('aaaaaaaa-0000-4000-8000-000000000001');
select public.record_wallet_txn(gen_random_uuid(), 'top_up', 'aaaaaaaa-9999-4000-8000-000000000001', 1000);
select public.record_wallet_txn(gen_random_uuid(), 'top_up', 'aaaaaaaa-9999-4000-8000-000000000002', 500);
select public.record_wallet_txn(gen_random_uuid(), 'top_up', 'aaaaaaaa-9999-4000-8000-000000000003', 1000);

-- ---------------------------------------------------------------- encoder of store A
select pg_temp.login('aaaaaaaa-0000-4000-8000-000000000002');
select is((select count(*)::int from public.wallets), 3, 'encoder sees the wallet balances');
select is((select count(*)::int from public.load_costs), 0, 'encoder cannot read load costs');
select throws_ok($$update public.wallets set current_balance = 99999$$, '42501', null,
                 'encoder cannot set a balance');
select throws_ok($$insert into public.wallets (store_id, name, type)
                   values ('aaaaaaaa-5555-4000-8000-000000000000', 'Mine', 'gcash')$$, '42501', null,
                 'encoder cannot add a wallet');
select throws_ok($$insert into public.wallet_fee_rules (store_id, wallet_id, applies_to, min_amount, max_amount, fee)
                   values ('aaaaaaaa-5555-4000-8000-000000000000', 'aaaaaaaa-9999-4000-8000-000000000001',
                           'cash_in', 1, 99999, 0)$$, '42501', null, 'encoder cannot change fees');
select throws_ok($$select public.record_wallet_txn(gen_random_uuid(), 'top_up',
                   'aaaaaaaa-9999-4000-8000-000000000001', 100)$$, '42501', 'admin_only', 'encoder cannot top up');

select results_eq($$select fee, balance from public.record_wallet_txn('cccccccc-0000-4000-8000-000000000001',
                    'cash_in', 'aaaaaaaa-9999-4000-8000-000000000001', 300, p_ref_last_digits => '4821')$$,
                  $$values (10.00::numeric, 700.00::numeric)$$, 'cash-in: fee from the bracket, wallet - amount');
select results_eq($$select balance from public.record_wallet_txn('cccccccc-0000-4000-8000-000000000001',
                    'cash_in', 'aaaaaaaa-9999-4000-8000-000000000001', 300)$$,
                  $$values (700.00::numeric)$$, 'same client_id twice moves the wallet once');
select throws_ok($$select public.record_wallet_txn(gen_random_uuid(), 'cash_in',
                   'aaaaaaaa-9999-4000-8000-000000000001', 800)$$, 'P0001', 'wallet_insufficient',
                 'cash-in above the wallet balance is blocked');
select throws_ok($$select public.record_wallet_txn(gen_random_uuid(), 'cash_in',
                   'aaaaaaaa-9999-4000-8000-000000000001', 6000)$$, 'P0001', 'no_fee_rule',
                 'no fee bracket: blocked, the bantay cannot type a fee');
select throws_ok($$select public.record_wallet_txn(gen_random_uuid(), 'cash_in',
                   'aaaaaaaa-9999-4000-8000-000000000001', 100, p_ref_last_digits => '1234567890')$$,
                 '23514', null, 'only the last 4-6 digits of a reference are stored');
select results_eq($$select fee, balance from public.record_wallet_txn(gen_random_uuid(), 'cash_out',
                    'aaaaaaaa-9999-4000-8000-000000000001', 200)$$,
                  $$values (10.00::numeric, 900.00::numeric)$$, 'cash-out: wallet + amount');
select is(pg_temp.bal('aaaaaaaa-9999-4000-8000-000000000003'), 800.00::numeric,
          'cash-out payout comes out of the cash reserve');
select throws_ok($$select public.record_wallet_txn(gen_random_uuid(), 'cash_out',
                   'aaaaaaaa-9999-4000-8000-000000000001', 900)$$, 'P0001', 'reserve_insufficient',
                 'cash-out above the cash reserve is blocked');
select results_eq($$select fee, balance from public.record_wallet_txn(gen_random_uuid(), 'load',
                    'aaaaaaaa-9999-4000-8000-000000000002', null, 'aaaaaaaa-8888-4000-8000-000000000001')$$,
                  $$values (0.00::numeric, 452.00::numeric)$$, 'load: wallet - load cost');
select throws_ok($$select public.record_wallet_txn(gen_random_uuid(), 'cash_in',
                   'aaaaaaaa-9999-4000-8000-000000000002', 100)$$, '22023', 'wrong_wallet',
                 'no cash-in from the load wallet');
select is((select count(*)::int from public.wallet_txn_costs), 0, 'encoder cannot read service profit');
select public.record_sale('cccccccc-0000-4000-8000-000000000002', 'gcash',
                          '[{"product_id": "aaaaaaaa-7777-4000-8000-000000000001", "qty": 2}]');
select is(pg_temp.bal('aaaaaaaa-9999-4000-8000-000000000001'), 918.00::numeric,
          'a GCash sale lands in the GCash wallet');
select throws_ok($$select public.void_wallet_txn(pg_temp.txn('cash_in'))$$, '42501', 'admin_only',
                 'encoder cannot void a service');

-- ---------------------------------------------------------------- admin of store B
select pg_temp.login('bbbbbbbb-0000-4000-8000-000000000001');
select is((select count(*)::int from public.wallets), 0, 'other store cannot see A''s wallets');
select throws_ok($$select public.record_wallet_txn(gen_random_uuid(), 'top_up',
                   'aaaaaaaa-9999-4000-8000-000000000001', 100)$$, 'P0002', 'wallet_unavailable',
                 'other store cannot touch A''s wallet');

-- ---------------------------------------------------------------- admin of store A
select pg_temp.login('aaaaaaaa-0000-4000-8000-000000000001');
select is((select services from public.daily_summary()), 22.00::numeric,
          'Kita sa Serbisyo = cash-in fee 10 + cash-out fee 10 + load 50 - 48');
select lives_ok($$select public.void_wallet_txn(pg_temp.txn('cash_out'))$$, 'admin voids the cash-out');
select results_eq($$select pg_temp.bal('aaaaaaaa-9999-4000-8000-000000000001'),
                          pg_temp.bal('aaaaaaaa-9999-4000-8000-000000000003')$$,
                  $$values (718.00::numeric, 1000.00::numeric)$$, 'void moves both wallets back');
select throws_ok($$select public.void_wallet_txn(pg_temp.txn('sale'))$$, '22023', 'void_the_sale',
                 'a sale''s wallet money is undone by voiding the sale');
select lives_ok($$select public.void_sale((select id from public.sales))$$, 'admin voids the GCash sale');
select is(pg_temp.bal('aaaaaaaa-9999-4000-8000-000000000001'), 700.00::numeric,
          'voiding a GCash sale takes the money back out of the wallet');
insert into public.wallets (store_id, name, type)
values ('aaaaaaaa-5555-4000-8000-000000000000', 'GCash 2', 'gcash');
select throws_ok($$select public.record_sale(gen_random_uuid(), 'gcash',
                   '[{"product_id": "aaaaaaaa-7777-4000-8000-000000000001", "qty": 1}]')$$,
                 '22023', 'wallet_required', 'two GCash wallets: the phone must say which');

select * from finish();
rollback;
