-- Phase 4A: offline actions. Phone time (3 days back at most), no double recording on retry,
-- offline oversell / short wallet recorded and flagged, only the owner clears a flag.
-- Store A: admin_a, enc_a.
begin;
create extension if not exists pgtap with schema extensions;
select plan(25);

insert into auth.users (id, email) values
  ('aaaaaaaa-0000-4000-8000-000000000001', 'admin_a@test.local'),
  ('aaaaaaaa-0000-4000-8000-000000000002', 'enc_a@test.local');
insert into public.stores (id, name, owner_id) values
  ('aaaaaaaa-5555-4000-8000-000000000000', 'Store A', 'aaaaaaaa-0000-4000-8000-000000000001');
insert into public.profiles (id, store_id, full_name, role, pin_hash) values
  ('aaaaaaaa-0000-4000-8000-000000000001', 'aaaaaaaa-5555-4000-8000-000000000000', 'Admin A', 'admin', null),
  ('aaaaaaaa-0000-4000-8000-000000000002', 'aaaaaaaa-5555-4000-8000-000000000000', 'Enc A', 'encoder', 'x');
insert into public.products (id, store_id, name, price) values
  ('aaaaaaaa-7777-4000-8000-000000000001', 'aaaaaaaa-5555-4000-8000-000000000000', 'Kape', 9);
insert into public.wallets (id, store_id, name, type) values
  ('aaaaaaaa-9999-4000-8000-000000000001', 'aaaaaaaa-5555-4000-8000-000000000000', 'GCash', 'gcash');
insert into public.wallet_fee_rules (store_id, wallet_id, applies_to, min_amount, max_amount, fee) values
  ('aaaaaaaa-5555-4000-8000-000000000000', 'aaaaaaaa-9999-4000-8000-000000000001', 'cash_in', 1, 5000, 10);

create function pg_temp.login(p_user uuid) returns void language plpgsql as $$
begin
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.stock() returns int language sql security definer as $$
  select stock_qty from public.products where id = 'aaaaaaaa-7777-4000-8000-000000000001'
$$;
create function pg_temp.sale(p_client uuid) returns public.sales language sql security definer as $$
  select * from public.sales where client_id = p_client
$$;

select pg_temp.login('aaaaaaaa-0000-4000-8000-000000000001');
select public.record_stock_in('aaaaaaaa-7777-4000-8000-000000000001', 5, 40,
                              p_client_id => 'dddddddd-0000-4000-8000-000000000001');
select public.record_stock_in('aaaaaaaa-7777-4000-8000-000000000001', 5, 40,
                              p_client_id => 'dddddddd-0000-4000-8000-000000000001');
select is(pg_temp.stock(), 5, 'a stock-in sent twice adds the stock once');
select public.record_wallet_txn(gen_random_uuid(), 'top_up', 'aaaaaaaa-9999-4000-8000-000000000001', 100,
                                p_from_drawer => false);

-- ---------------------------------------------------------------- the bantay, offline
select pg_temp.login('aaaaaaaa-0000-4000-8000-000000000002');

select public.record_sale('cccccccc-0000-4000-8000-000000000001', 'cash',
  '[{"product_id": "aaaaaaaa-7777-4000-8000-000000000001", "qty": 1}]', 10,
  p_sold_at => now() - interval '1 day', p_offline => true);
select is((pg_temp.sale('cccccccc-0000-4000-8000-000000000001')).sold_at, now() - interval '1 day',
          'an offline sale keeps the time it was made');
select throws_ok($$select public.record_sale(gen_random_uuid(), 'cash',
                   '[{"product_id": "aaaaaaaa-7777-4000-8000-000000000001", "qty": 1}]', 10,
                   p_sold_at => now() - interval '4 days')$$, '22023', 'stale_offline',
                 'older than 3 days is refused');
select throws_ok($$select public.record_sale(gen_random_uuid(), 'cash',
                   '[{"product_id": "aaaaaaaa-7777-4000-8000-000000000001", "qty": 1}]', 10,
                   p_sold_at => now() + interval '1 hour')$$, '22023', 'stale_offline',
                 'a time in the future is refused');
select lives_ok($$select public.record_sale('cccccccc-0000-4000-8000-000000000001', 'cash',
                  '[{"product_id": "aaaaaaaa-7777-4000-8000-000000000001", "qty": 1}]', 10,
                  p_sold_at => now() - interval '9 days')$$,
                'a retry of a recorded sale is answered, whatever its time');
select is(pg_temp.stock(), 4, 'the retried sale took the stock once');

select throws_ok($$select public.record_sale(gen_random_uuid(), 'cash',
                   '[{"product_id": "aaaaaaaa-7777-4000-8000-000000000001", "qty": 9}]', 100)$$,
                 'P0001', 'insufficient_stock', 'online: overselling is still blocked');
select public.record_sale('cccccccc-0000-4000-8000-000000000002', 'cash',
  '[{"product_id": "aaaaaaaa-7777-4000-8000-000000000001", "qty": 9}]', 100, p_offline => true);
select is(pg_temp.stock(), -5, 'offline: the sale is recorded and stock goes below zero');
select is((pg_temp.sale('cccccccc-0000-4000-8000-000000000002')).needs_review, true,
          'the offline oversell is flagged for the owner');

-- price went up from 9 to 12 while the phone was offline (and a recount put stock at 10)
reset role;
update public.products set price = 12, stock_qty = 10 where id = 'aaaaaaaa-7777-4000-8000-000000000001';
select pg_temp.login('aaaaaaaa-0000-4000-8000-000000000002');
select throws_ok($$select public.record_sale(gen_random_uuid(), 'cash',
                   '[{"product_id": "aaaaaaaa-7777-4000-8000-000000000001", "qty": 1}]', 10)$$,
                 '22023', 'amount_too_low', 'online: paying less than the price is refused');
select results_eq($$select total, change_due from public.record_sale('cccccccc-0000-4000-8000-000000000003', 'cash',
                    '[{"product_id": "aaaaaaaa-7777-4000-8000-000000000001", "qty": 1}]', 10, p_offline => true)$$,
                  $$values (12.00::numeric, 0.00::numeric)$$, 'offline: the server price wins');
select ok((pg_temp.sale('cccccccc-0000-4000-8000-000000000003')).needs_review, 'and the sale is flagged');

select throws_ok($$select public.record_wallet_txn(gen_random_uuid(), 'cash_in',
                   'aaaaaaaa-9999-4000-8000-000000000001', 300)$$, 'P0001', 'wallet_insufficient',
                 'online: a cash-in above the wallet balance is blocked');
select results_eq($$select fee, balance from public.record_wallet_txn('cccccccc-0000-4000-8000-000000000004',
                    'cash_in', 'aaaaaaaa-9999-4000-8000-000000000001', 300,
                    p_created_at => now() - interval '2 hours', p_offline => true)$$,
                  $$values (10.00::numeric, -200.00::numeric)$$,
                  'offline: the cash-in is recorded (fee from the server), the wallet goes negative');
select is((select needs_review from public.wallet_transactions where client_id = 'cccccccc-0000-4000-8000-000000000004'),
          true, 'and the transaction is flagged');

insert into public.customers (id, store_id, name)
values ('aaaaaaaa-6666-4000-8000-000000000001', 'aaaaaaaa-5555-4000-8000-000000000000', 'Aling Nena');
select throws_ok($$insert into public.customers (id, store_id, name)
                   values ('aaaaaaaa-6666-4000-8000-000000000001', 'aaaaaaaa-5555-4000-8000-000000000000', 'Aling Nena')$$,
                 '23505', null, 'a customer added offline and sent twice is kept once');
select public.record_sale(gen_random_uuid(), 'utang',
  '[{"product_id": "aaaaaaaa-7777-4000-8000-000000000001", "qty": 2}]', null,
  'aaaaaaaa-6666-4000-8000-000000000001', p_offline => true);
select is(public.record_utang_payment('aaaaaaaa-6666-4000-8000-000000000001', 5,
            p_client_id => 'cccccccc-0000-4000-8000-000000000005', p_paid_at => now() - interval '1 hour'),
          19.00::numeric, 'an offline utang payment lowers the balance (24 - 5)');
select is(public.record_utang_payment('aaaaaaaa-6666-4000-8000-000000000001', 5,
            p_client_id => 'cccccccc-0000-4000-8000-000000000005'),
          19.00::numeric, 'sent twice: counted once');
select is((select created_at from public.utang_payments), now() - interval '1 hour',
          'the payment keeps the time it was made');

select is(public.request_adjustment('aaaaaaaa-7777-4000-8000-000000000001', -1, 'sira',
            p_client_id => 'cccccccc-0000-4000-8000-000000000006'),
          public.request_adjustment('aaaaaaaa-7777-4000-8000-000000000001', -1, 'sira',
            p_client_id => 'cccccccc-0000-4000-8000-000000000006'),
          'an adjustment request sent twice is one request');
select is((select count(*)::int from public.stock_adjustments), 1, 'only one request was made');

select throws_ok($$select public.clear_review(p_sale_id => (pg_temp.sale('cccccccc-0000-4000-8000-000000000002')).id)$$,
                 '42501', 'admin_only', 'the bantay cannot clear a flag');

-- ---------------------------------------------------------------- the owner
select pg_temp.login('aaaaaaaa-0000-4000-8000-000000000001');
select results_eq($$select sales_count, gross from public.daily_summary(((now() - interval '1 day') at time zone 'Asia/Manila')::date)$$,
                  $$values (1, 9.00::numeric)$$, 'yesterday''s offline sale is in yesterday''s report');
select public.clear_review(p_sale_id => (pg_temp.sale('cccccccc-0000-4000-8000-000000000002')).id,
                           p_txn_id => (select id from public.wallet_transactions where client_id = 'cccccccc-0000-4000-8000-000000000004'));
select is((pg_temp.sale('cccccccc-0000-4000-8000-000000000002')).needs_review, false, 'the owner clears a sale flag');
select is((select needs_review from public.wallet_transactions where client_id = 'cccccccc-0000-4000-8000-000000000004'),
          false, 'and a transaction flag');

select * from finish();
rollback;
