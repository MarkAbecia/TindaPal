-- Phase 2 permissions + money rules. Store A: admin_a, enc_a. Store B: admin_b.
begin;
create extension if not exists pgtap with schema extensions;
select plan(25);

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
insert into public.products (id, store_id, name, unit, pack_name, pack_size, price, pack_price) values
  ('aaaaaaaa-7777-4000-8000-000000000001', 'aaaaaaaa-5555-4000-8000-000000000000', 'Kape', 'sachet',
   'tie', 10, 9, 85),
  ('bbbbbbbb-7777-4000-8000-000000000001', 'bbbbbbbb-5555-4000-8000-000000000000', 'Other', 'piraso',
   null, null, 5, null);

create function pg_temp.login(p_user uuid) returns void language plpgsql as $$
begin
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;

-- ---------------------------------------------------------------- encoder of store A
select pg_temp.login('aaaaaaaa-0000-4000-8000-000000000002');
select is((select count(*)::int from public.products), 1, 'encoder sees only own store''s products');
select lives_ok($$select * from public.record_stock_in('aaaaaaaa-7777-4000-8000-000000000001', 30, 225)$$,
                'encoder records a stock-in (qty + receipt amount)');
select is((select count(*)::int from public.product_costs), 0, 'encoder cannot read product costs');
select is((select count(*)::int from public.stock_ins), 0, 'encoder cannot read stock-in costs');
select throws_ok($$update public.products set stock_qty = 999$$, '42501', null,
                 'encoder cannot set stock directly');
update public.products set price = 1;  -- RLS: matches no row for an encoder
select is((select price from public.products), 9.00::numeric, 'encoder cannot change prices');
select throws_ok($$insert into public.products (store_id, name, price)
                   values ('aaaaaaaa-5555-4000-8000-000000000000', 'Cheap', 1)$$, '42501', null,
                 'encoder cannot add a priced product');
select lives_ok($$insert into public.products (store_id, name, status)
                  values ('aaaaaaaa-5555-4000-8000-000000000000', 'Suggestion', 'pending')$$,
                'encoder can suggest a pending product');
select throws_ok($$insert into public.sales (store_id, client_id, payment_method, total, amount_paid,
                   change_due, created_by) values ('aaaaaaaa-5555-4000-8000-000000000000',
                   gen_random_uuid(), 'cash', 0, 0, 0, auth.uid())$$, '42501', null,
                 'encoder cannot insert sales directly');

-- phone claims a price of 0.01: ignored, the database price (9 / 85) is used
select results_eq($$select total, change_due from public.record_sale(
                    'cccccccc-0000-4000-8000-000000000001', 'cash',
                    '[{"product_id": "aaaaaaaa-7777-4000-8000-000000000001", "qty": 2, "price": 0.01},
                      {"product_id": "aaaaaaaa-7777-4000-8000-000000000001", "qty": 1, "as": "pack"}]',
                    200)$$,
                  $$values (103.00::numeric, 97.00::numeric)$$,
                  'record_sale uses database prices; computes total and sukli');
select results_eq($$select total from public.record_sale('cccccccc-0000-4000-8000-000000000001', 'cash',
                    '[{"product_id": "aaaaaaaa-7777-4000-8000-000000000001", "qty": 5}]', 500)$$,
                  $$values (103.00::numeric)$$, 'same client_id twice records one sale');
select is((select stock_qty from public.products where id = 'aaaaaaaa-7777-4000-8000-000000000001'),
          18, 'stock went down by 2 pieces + 1 tie of 10');
select throws_ok($$select * from public.record_sale(gen_random_uuid(), 'cash',
                   '[{"product_id": "aaaaaaaa-7777-4000-8000-000000000001", "qty": 19}]', 1000)$$,
                 'P0001', 'insufficient_stock', 'cannot oversell');
select throws_ok($$select * from public.record_sale(gen_random_uuid(), 'cash',
                   '[{"product_id": "aaaaaaaa-7777-4000-8000-000000000001", "qty": 1}]', 5)$$,
                 '22023', 'amount_too_low', 'cash below the total is refused');
select throws_ok($$select * from public.record_sale(gen_random_uuid(), 'gcash',
                   '[{"product_id": "bbbbbbbb-7777-4000-8000-000000000001", "qty": 1}]')$$,
                 'P0002', 'product_unavailable', 'cannot sell another store''s product');
select is((select count(*)::int from public.sales), 1, 'encoder sees own store''s sales headers');
select is((select count(*)::int from public.sale_items), 0, 'encoder cannot read sale lines (cost/profit)');
select throws_ok('select * from public.daily_summary()', '42501', 'admin_only',
                 'encoder cannot run the daily report');
select throws_ok('select * from public.top_products()', '42501', 'admin_only',
                 'encoder cannot run top products');
select is(public.today_sales_count(), 1, 'encoder sees today''s sales count');

-- ---------------------------------------------------------------- admin of store A
select pg_temp.login('aaaaaaaa-0000-4000-8000-000000000001');
select is((select unit_cost from public.product_costs), 7.5000::numeric, 'admin reads the unit cost');
select is((select count(*)::int from public.audit_logs where entity = 'sales' and action <> 'insert'), 0,
          'a sale is written once (no follow-up update in the audit log)');
select results_eq('select gross, cost, profit from public.daily_summary()',
                  $$values (103.00::numeric, 90.00::numeric, 13.00::numeric)$$,
                  'Benta - Puhunan = Tubo (103 - 12 units x 7.50 = 13)');

-- ---------------------------------------------------------------- admin of store B
select pg_temp.login('bbbbbbbb-0000-4000-8000-000000000001');
select is((select sales_count from public.daily_summary()), 0, 'other store''s report sees none of A''s sales');

reset role;
select set_config('request.jwt.claims', '', true);
set local role anon;
select throws_ok($$select * from public.record_sale(gen_random_uuid(), 'cash', '[]')$$, '42501', null,
                 'anon cannot call record_sale');

select * from finish();
rollback;
