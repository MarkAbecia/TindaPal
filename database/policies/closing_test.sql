-- Phase 3C: Pagsasara (kaha count, wallet counts) + the Phase 3 "encoders never see cost" check.
-- Store A: admin_a, enc_a. Store B: admin_b.
begin;
create extension if not exists pgtap with schema extensions;
select plan(27);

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
insert into public.products (id, store_id, name, price) values
  ('aaaaaaaa-7777-4000-8000-000000000001', 'aaaaaaaa-5555-4000-8000-000000000000', 'Kape', 9);
insert into public.customers (id, store_id, name) values
  ('aaaaaaaa-6666-4000-8000-000000000001', 'aaaaaaaa-5555-4000-8000-000000000000', 'Aling Nena');
insert into public.wallets (id, store_id, name, type) values
  ('aaaaaaaa-9999-4000-8000-000000000001', 'aaaaaaaa-5555-4000-8000-000000000000', 'GCash', 'gcash'),
  ('aaaaaaaa-9999-4000-8000-000000000002', 'aaaaaaaa-5555-4000-8000-000000000000', 'Load', 'load'),
  ('aaaaaaaa-9999-4000-8000-000000000003', 'aaaaaaaa-5555-4000-8000-000000000000', 'Reserve', 'cash_reserve');
insert into public.wallet_fee_rules (store_id, wallet_id, applies_to, min_amount, max_amount, fee)
select 'aaaaaaaa-5555-4000-8000-000000000000', 'aaaaaaaa-9999-4000-8000-000000000001', k::public.fee_kind, 1, 5000, 10
from unnest(array['cash_in', 'cash_out']) k;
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
create function pg_temp.today() returns date language sql as $$
  select (now() at time zone 'Asia/Manila')::date
$$;

-- ---------------------------------------------------------------- the day (kaha starts at 0)
select pg_temp.login('aaaaaaaa-0000-4000-8000-000000000001');
select public.record_stock_in('aaaaaaaa-7777-4000-8000-000000000001', 30, 225);
-- opening wallet money comes from outside the kaha
select public.record_wallet_txn(gen_random_uuid(), 'top_up', w, 1000, p_from_drawer => false)
from unnest(array['aaaaaaaa-9999-4000-8000-000000000001', 'aaaaaaaa-9999-4000-8000-000000000002',
                  'aaaaaaaa-9999-4000-8000-000000000003']::uuid[]) w;

select pg_temp.login('aaaaaaaa-0000-4000-8000-000000000002');
select public.record_sale(gen_random_uuid(), 'cash',
  '[{"product_id": "aaaaaaaa-7777-4000-8000-000000000001", "qty": 2}]', 20);              -- +18
select public.record_sale(gen_random_uuid(), 'utang',
  '[{"product_id": "aaaaaaaa-7777-4000-8000-000000000001", "qty": 1}]', null,
  'aaaaaaaa-6666-4000-8000-000000000001');                                                -- 0
select public.record_utang_payment('aaaaaaaa-6666-4000-8000-000000000001', 5);           -- +5 cash
select public.record_wallet_txn(gen_random_uuid(), 'cash_in', 'aaaaaaaa-9999-4000-8000-000000000001', 300);  -- +310
select public.record_wallet_txn(gen_random_uuid(), 'cash_out', 'aaaaaaaa-9999-4000-8000-000000000001', 200); -- +10
select public.record_wallet_txn(gen_random_uuid(), 'load', 'aaaaaaaa-9999-4000-8000-000000000002',
                                p_load_product_id => 'aaaaaaaa-8888-4000-8000-000000000001');                -- +50

select pg_temp.login('aaaaaaaa-0000-4000-8000-000000000001');
insert into public.expenses (store_id, category, amount, expense_date)
values ('aaaaaaaa-5555-4000-8000-000000000000', 'kuryente', 30, pg_temp.today());          -- -30
select public.record_wallet_txn(gen_random_uuid(), 'withdraw', 'aaaaaaaa-9999-4000-8000-000000000001', 100); -- +100
select public.record_sale(gen_random_uuid(), 'gcash',
  '[{"product_id": "aaaaaaaa-7777-4000-8000-000000000001", "qty": 1}]', null);            -- GCash, not kaha

select results_eq('select opening, expected from public.expected_cash()',
                  $$values (0::numeric, 463.00::numeric)$$,
                  'expected kaha = 18 + 5 + 310 + 10 + 50 - 30 + 100 (GCash sale and utang left out)');

-- an earlier count 3 days ago left 200; 2 days ago (not counted) a 20 expense came out of the kaha
reset role;
insert into public.cash_counts (store_id, day, opening, expected, counted, left_in_drawer, created_by)
values ('aaaaaaaa-5555-4000-8000-000000000000', pg_temp.today() - 3, 0, 500, 500, 200,
        'aaaaaaaa-0000-4000-8000-000000000001');
insert into public.expenses (store_id, category, amount, expense_date)
values ('aaaaaaaa-5555-4000-8000-000000000000', 'kuryente', 20, pg_temp.today() - 2);
select pg_temp.login('aaaaaaaa-0000-4000-8000-000000000001');
select results_eq('select opening, expected from public.expected_cash()',
                  $$values (180.00::numeric, 643.00::numeric)$$,
                  'opening = last count''s left-in-drawer + uncounted days (200 - 20)');

-- ---------------------------------------------------------------- the bantay closes
select pg_temp.login('aaaaaaaa-0000-4000-8000-000000000002');
select throws_ok('select * from public.expected_cash()', '42501', 'admin_only',
                 'encoder cannot peek at the expected kaha');
select throws_ok($$insert into public.cash_counts (store_id, day, opening, expected, counted, left_in_drawer, created_by)
                   values ('aaaaaaaa-5555-4000-8000-000000000000', current_date + 9, 0, 0, 0, 0, auth.uid())$$,
                 '42501', null, 'encoder cannot write a count directly');
select throws_ok('select * from public.record_cash_count(640, 300, 999)', '42501', 'admin_only',
                 'encoder cannot set the opening cash');
select throws_ok('select * from public.record_cash_count(640, 641)', '22023', 'invalid_amount',
                 'cannot leave more than was counted');
select results_eq('select expected, counted, difference from public.record_cash_count(640, 300)',
                  $$values (643.00::numeric, 640.00::numeric, -3.00::numeric)$$,
                  'count saved, then kulang ₱3 is shown');
select throws_ok('select * from public.record_cash_count(643, 300)', 'P0001', 'already_counted',
                 'encoder cannot redo the count');
select is((select counted from public.cash_counts where day = pg_temp.today()), 640.00::numeric,
          'encoder sees the saved count');

select results_eq($$select expected, actual, difference
                    from public.record_wallet_count('aaaaaaaa-9999-4000-8000-000000000001', 800)$$,
                  $$values (809.00::numeric, 800.00::numeric, -9.00::numeric)$$,
                  'GCash: 1000 - 300 + 200 - 100 + 9 expected, 800 counted');
select is(pg_temp.bal('aaaaaaaa-9999-4000-8000-000000000001'), 800.00::numeric,
          'the wallet now holds what was counted');
select is((select amount from public.wallet_transactions where type = 'adjust'), -9.00::numeric,
          'the difference is posted as an adjustment');
select throws_ok($$select * from public.record_wallet_count('aaaaaaaa-9999-4000-8000-000000000001', 809)$$,
                 'P0001', 'already_counted', 'encoder cannot redo a wallet count');
select throws_ok($$select * from public.record_wallet_count('aaaaaaaa-9999-4000-8000-000000000001', -1)$$,
                 '22023', 'invalid_amount', 'a negative count is refused');

-- Phase 3 done-when: the bantay never reads cost or profit
select is((select count(*)::int from public.product_costs), 0, 'encoder: no product costs');
select is((select count(*)::int from public.sale_items), 0, 'encoder: no sale lines (cost, profit)');
select is((select count(*)::int from public.load_costs), 0, 'encoder: no load costs');
select is((select count(*)::int from public.wallet_txn_costs), 0, 'encoder: no service profit');
select throws_ok('select * from public.daily_summary()', '42501', 'admin_only', 'encoder: no profit report');
select is((select count(*)::int from public.audit_logs), 0, 'encoder: no audit log');

-- ---------------------------------------------------------------- the owner redoes
select pg_temp.login('aaaaaaaa-0000-4000-8000-000000000001');
select results_eq('select expected, counted, difference from public.record_cash_count(643, 300, 999)',
                  $$values (643.00::numeric, 643.00::numeric, 0.00::numeric)$$,
                  'owner redo; the opening comes from the earlier count, not the typed figure');
select is((select count(*)::int from public.audit_logs where entity = 'cash_counts' and action = 'update'), 1,
          'the redo is in the audit log');
select results_eq($$select difference from public.record_wallet_count('aaaaaaaa-9999-4000-8000-000000000001', 800)$$,
                  $$values (0.00::numeric)$$, 'owner redo of a matching wallet count');
select is((select count(*)::int from public.wallet_transactions where type = 'adjust'), 1,
          'no adjustment when the count matches');

-- ---------------------------------------------------------------- another store
select pg_temp.login('bbbbbbbb-0000-4000-8000-000000000001');
select is((select count(*)::int from public.cash_counts), 0, 'store B sees no store A counts');
select throws_ok($$select * from public.record_wallet_count('aaaaaaaa-9999-4000-8000-000000000001', 0)$$,
                 'P0002', 'wallet_unavailable', 'store B cannot count a store A wallet');
select results_eq('select opening, expected from public.expected_cash()', $$values (0::numeric, 0::numeric)$$,
                  'store B kaha is its own');

select * from finish();
rollback;
