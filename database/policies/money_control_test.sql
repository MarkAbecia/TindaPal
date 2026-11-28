-- Phase 3A: utang, voids, adjustments, expenses. Store A: admin_a, enc_a. Store B: admin_b.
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
insert into public.products (id, store_id, name, unit, price) values
  ('aaaaaaaa-7777-4000-8000-000000000001', 'aaaaaaaa-5555-4000-8000-000000000000', 'Kape', 'sachet', 9);

create function pg_temp.login(p_user uuid) returns void language plpgsql as $$
begin
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.kape_stock() returns int language sql security definer as $$
  select stock_qty from public.products where id = 'aaaaaaaa-7777-4000-8000-000000000001'
$$;
create function pg_temp.sale(p_client uuid) returns uuid language sql security definer as $$
  select id from public.sales where client_id = p_client
$$;

-- ---------------------------------------------------------------- encoder of store A
select pg_temp.login('aaaaaaaa-0000-4000-8000-000000000002');
select public.record_stock_in('aaaaaaaa-7777-4000-8000-000000000001', 30, 225);  -- 7.50 each

select lives_ok($$insert into public.customers (store_id, name, phone_last4)
                  values ('aaaaaaaa-5555-4000-8000-000000000000', 'Aling Nena', '1234')$$,
                'encoder adds a customer (name + last 4 digits)');
select throws_ok($$insert into public.customers (store_id, name, phone_last4)
                   values ('aaaaaaaa-5555-4000-8000-000000000000', 'Full', '09171234567')$$, '23514', null,
                 'only the last 4 digits of a phone number are stored');
select throws_ok($$insert into public.customers (store_id, name, credit_limit)
                   values ('aaaaaaaa-5555-4000-8000-000000000000', 'Mang Ben', 5000)$$, '42501', null,
                 'encoder cannot set a credit limit');
update public.customers set credit_limit = 99999;  -- RLS: matches no row for an encoder
select is((select credit_limit from public.customers), null, 'encoder cannot edit a customer');

select throws_ok($$select * from public.record_sale(gen_random_uuid(), 'utang',
                   '[{"product_id": "aaaaaaaa-7777-4000-8000-000000000001", "qty": 1}]')$$,
                 '22023', 'customer_required', 'utang needs a customer');
select results_eq($$select total, change_due from public.record_sale('cccccccc-0000-4000-8000-000000000001',
                    'utang', '[{"product_id": "aaaaaaaa-7777-4000-8000-000000000001", "qty": 2}]', null,
                    (select id from public.customers))$$,
                  $$values (18.00::numeric, 0.00::numeric)$$, 'utang sale: total on the listahan, no sukli');
select throws_ok($$insert into public.utang_payments (store_id, customer_id, amount, payment_method, created_by)
                   select store_id, id, 18, 'cash', auth.uid() from public.customers$$, '42501', null,
                 'encoder cannot insert a payment directly');
select throws_ok($$select public.record_utang_payment((select id from public.customers), 18.01)$$,
                 'P0001', 'payment_exceeds_balance', 'a payment above the balance is blocked');
select is(public.record_utang_payment((select id from public.customers), 10), 8.00::numeric,
          'payment lowers the balance (18 - 10 = 8)');
select results_eq('select balance, oldest_unpaid_at is not null from public.customer_balances()',
                  $$values (8.00::numeric, true)$$, 'Utang tab shows the balance and its age');

select throws_ok($$insert into public.expenses (store_id, category, amount, expense_date)
                   values ('aaaaaaaa-5555-4000-8000-000000000000', 'kuryente', 500, current_date)$$,
                 '42501', null, 'encoder cannot record an expense');
select is((select count(*)::int from public.expenses), 0, 'encoder cannot read expenses');

select public.record_sale('cccccccc-0000-4000-8000-000000000002', 'cash',
                          '[{"product_id": "aaaaaaaa-7777-4000-8000-000000000001", "qty": 1}]', 10);
select throws_ok($$select public.void_sale(pg_temp.sale('cccccccc-0000-4000-8000-000000000002'))$$,
                 '42501', 'admin_only', 'encoder cannot void a sale');
select lives_ok($$select public.request_void(pg_temp.sale('cccccccc-0000-4000-8000-000000000002'), 'mali ang item')$$,
                'encoder asks the admin to void a sale');
select throws_ok($$update public.sales set status = 'void'$$, '42501', null,
                 'encoder cannot change a sale directly');

select lives_ok($$select public.request_adjustment('aaaaaaaa-7777-4000-8000-000000000001', -2, 'sira', 'basa')$$,
                'encoder reports 2 damaged');
select is(pg_temp.kape_stock(), 27, 'a pending adjustment does not move stock (30 - 2 - 1)');
select throws_ok($$select public.decide_adjustment((select id from public.stock_adjustments), true)$$,
                 '42501', 'admin_only', 'encoder cannot approve an adjustment');

-- ---------------------------------------------------------------- admin of store B
select pg_temp.login('bbbbbbbb-0000-4000-8000-000000000001');
select is((select count(*)::int from public.customers), 0, 'other store cannot see A''s customers');
select throws_ok($$select public.void_sale('00000000-0000-4000-8000-000000000000')$$,
                 'P0002', 'sale_unavailable', 'unknown sale cannot be voided');
select is((select count(*)::int from public.sales), 0, 'other store cannot see A''s sales');

-- ---------------------------------------------------------------- admin of store A
select pg_temp.login('aaaaaaaa-0000-4000-8000-000000000001');
select throws_ok($$select public.void_sale(pg_temp.sale('cccccccc-0000-4000-8000-000000000001'))$$,
                 'P0001', 'utang_already_paid', 'cannot void utang the customer already paid part of');
select lives_ok($$select public.void_sale(pg_temp.sale('cccccccc-0000-4000-8000-000000000002'))$$,
                'admin voids the requested sale');
select is(pg_temp.kape_stock(), 28, 'void puts the stock back');
select lives_ok($$select public.decide_adjustment((select id from public.stock_adjustments), true)$$,
                'admin approves the damaged stock');
select results_eq($$select e.category::text, e.amount, e.paid_from_drawer from public.expenses e
                    join public.stock_adjustments a on a.expense_id = e.id$$,
                  $$values ('sira_expired', 15.00::numeric, false)$$,
                  'the loss becomes a Sira/Expired expense at average cost (2 x 7.50)');
select results_eq($$select sales_count, gross, profit, utang, expenses, net_profit from public.daily_summary()$$,
                  $$values (1, 18.00::numeric, 3.00::numeric, 18.00::numeric, 15.00::numeric, -12.00::numeric)$$,
                  'report skips the void sale; net = tubo - gastos');
select public.request_adjustment('aaaaaaaa-7777-4000-8000-000000000001', 4, 'recount');
select is(pg_temp.kape_stock(), 30, 'admin''s own adjustment applies at once (26 + 4)');

select * from finish();
rollback;
