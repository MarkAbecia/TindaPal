-- Phase 4C: low-stock / low-wallet alerts queue only on crossing; push tokens are the owner's own;
-- the alert queue is backend-only.
-- Store A: admin_a, enc_a. Store B: admin_b.
begin;
create extension if not exists pgtap with schema extensions;
select plan(14);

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
insert into public.products (id, store_id, name, price, unit, low_stock_at) values
  ('aaaaaaaa-7777-4000-8000-000000000001', 'aaaaaaaa-5555-4000-8000-000000000000', 'Kape', 9, 'sachet', 5);
insert into public.wallets (id, store_id, name, type, low_balance_level) values
  ('aaaaaaaa-9999-4000-8000-000000000001', 'aaaaaaaa-5555-4000-8000-000000000000', 'GCash', 'gcash', 500);
insert into public.wallet_fee_rules (store_id, wallet_id, applies_to, min_amount, max_amount, fee) values
  ('aaaaaaaa-5555-4000-8000-000000000000', 'aaaaaaaa-9999-4000-8000-000000000001', 'cash_in', 1, 5000, 10);

create function pg_temp.login(p_user uuid) returns void language plpgsql as $$
begin
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.alerts(p_kind text) returns int language sql security definer as $$
  select count(*)::int from public.notification_outbox where kind::text = p_kind
$$;
create function pg_temp.outbox(p_kind text) returns setof public.notification_outbox
language sql security definer as $$
  select * from public.notification_outbox where kind::text = p_kind
$$;
create function pg_temp.sell(p_qty int) returns void language sql as $$
  select null from public.record_sale(gen_random_uuid(), 'cash',
    jsonb_build_array(jsonb_build_object('product_id', 'aaaaaaaa-7777-4000-8000-000000000001', 'qty', p_qty)), 1000)
$$;

-- ---------------------------------------------------------------- crossings
select pg_temp.login('aaaaaaaa-0000-4000-8000-000000000001');
select public.record_stock_in('aaaaaaaa-7777-4000-8000-000000000001', 10, 80);
select is(pg_temp.alerts('low_stock'), 0, 'stocking up queues nothing');
select pg_temp.sell(4);
select is(pg_temp.alerts('low_stock'), 0, 'still above the low level (6 > 5): nothing');
select pg_temp.sell(2);
select results_eq($$select name, amount, unit from pg_temp.outbox('low_stock')$$,
                  $$values ('Kape'::text, 4.00::numeric, 'sachet'::text)$$,
                  'crossing to 4 (low level 5) queues one alert with the stock left');
select pg_temp.sell(1);
select is(pg_temp.alerts('low_stock'), 1, 'selling more below the level does not alert again');
select public.record_stock_in('aaaaaaaa-7777-4000-8000-000000000001', 10, 80);
select pg_temp.sell(10);
select is(pg_temp.alerts('low_stock'), 2, 'after a restock, the next crossing alerts again');

select public.record_wallet_txn(gen_random_uuid(), 'top_up', 'aaaaaaaa-9999-4000-8000-000000000001', 1000,
                                p_from_drawer => false);
select is(pg_temp.alerts('low_wallet'), 0, 'a top-up queues nothing');
select pg_temp.login('aaaaaaaa-0000-4000-8000-000000000002');
select public.record_wallet_txn(gen_random_uuid(), 'cash_in', 'aaaaaaaa-9999-4000-8000-000000000001', 600);
select results_eq($$select store_id, name, amount from pg_temp.outbox('low_wallet')$$,
                  $$values ('aaaaaaaa-5555-4000-8000-000000000000'::uuid, 'GCash'::text, 400.00::numeric)$$,
                  'a bantay''s cash-in that drops GCash to 400 (low level 500) alerts the owner');

-- ---------------------------------------------------------------- who sees what
select throws_ok('select count(*) from public.notification_outbox', '42501', null,
                 'the bantay cannot read the alert queue');
select throws_ok($$insert into public.push_tokens (token, store_id)
                   values ('ExponentPushToken[bantay-phone-0001]', 'aaaaaaaa-5555-4000-8000-000000000000')$$,
                 '42501', null, 'a bantay cannot register for owner alerts');

select pg_temp.login('aaaaaaaa-0000-4000-8000-000000000001');
select throws_ok('select count(*) from public.notification_outbox', '42501', null,
                 'nor can the owner: only the backend sends alerts');
select lives_ok($$insert into public.push_tokens (token, store_id)
                  values ('ExponentPushToken[owner-phone-00001]', 'aaaaaaaa-5555-4000-8000-000000000000')$$,
                'the owner registers their phone');
select throws_ok($$insert into public.push_tokens (token, store_id)
                   values ('https://evil.example/hook', 'aaaaaaaa-5555-4000-8000-000000000000')$$,
                 '23514', null, 'only Expo push tokens are accepted');

select pg_temp.login('bbbbbbbb-0000-4000-8000-000000000001');
select is((select count(*)::int from public.push_tokens), 0, 'another owner cannot see the phone');
select throws_ok($$insert into public.push_tokens (token, store_id)
                   values ('ExponentPushToken[sneaky-phone-0001]', 'aaaaaaaa-5555-4000-8000-000000000000')$$,
                 '42501', null, 'nor register a phone for store A');

select * from finish();
rollback;
