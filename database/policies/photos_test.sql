-- Phase 4B: product photos (public bucket, store folder) and gastos receipts (private, owner only).
-- Store A: admin_a, enc_a. Store B: admin_b.
begin;
create extension if not exists pgtap with schema extensions;
select plan(18);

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
insert into public.expenses (id, store_id, category, amount, expense_date) values
  ('aaaaaaaa-4444-4000-8000-000000000001', 'aaaaaaaa-5555-4000-8000-000000000000', 'kuryente', 500, current_date);

create function pg_temp.login(p_user uuid) returns void language plpgsql as $$
begin
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.objects(p_bucket text) returns int language sql security definer as $$
  select count(*)::int from storage.objects where bucket_id = p_bucket and name like 'aaaaaaaa-5555-%'
$$;
create function pg_temp.kape_photo() returns text language sql security definer as $$
  select photo_path from public.products where id = 'aaaaaaaa-7777-4000-8000-000000000001'
$$;
create function pg_temp.receipt() returns text language sql security definer as $$
  select receipt_path from public.expenses where id = 'aaaaaaaa-4444-4000-8000-000000000001'
$$;
-- the storage API deletes through SQL with this set; plain SQL deletes are blocked by a trigger
set local storage.allow_delete_query = 'true';

select is((select array_agg(public order by id) from storage.buckets where id in ('product-photos', 'receipts')),
          array[true, false], 'product photos are public, receipts are private');

-- ---------------------------------------------------------------- the owner
select pg_temp.login('aaaaaaaa-0000-4000-8000-000000000001');
select lives_ok($$insert into storage.objects (bucket_id, name)
                  values ('receipts', 'aaaaaaaa-5555-4000-8000-000000000000/cccccccc-0000-4000-8000-000000000003.jpg')$$,
                'the owner uploads a receipt into the store folder');
select lives_ok($$update public.expenses set receipt_path = 'aaaaaaaa-5555-4000-8000-000000000000/cccccccc-0000-4000-8000-000000000003.jpg'
                  where id = 'aaaaaaaa-4444-4000-8000-000000000001'$$, 'and attaches it to a gastos');
select is(pg_temp.receipt(), 'aaaaaaaa-5555-4000-8000-000000000000/cccccccc-0000-4000-8000-000000000003.jpg',
          'the receipt is on the gastos');
select lives_ok($$insert into storage.objects (bucket_id, name)
                  values ('product-photos', 'aaaaaaaa-5555-4000-8000-000000000000/cccccccc-0000-4000-8000-000000000004.jpg');
                  update public.products set photo_path = 'aaaaaaaa-5555-4000-8000-000000000000/cccccccc-0000-4000-8000-000000000004.jpg'
                  where id = 'aaaaaaaa-7777-4000-8000-000000000001'$$, 'the owner sets a product photo');

-- ---------------------------------------------------------------- the bantay
select pg_temp.login('aaaaaaaa-0000-4000-8000-000000000002');
select lives_ok($$insert into storage.objects (bucket_id, name)
                  values ('product-photos', 'aaaaaaaa-5555-4000-8000-000000000000/cccccccc-0000-4000-8000-000000000001.jpg')$$,
                'the bantay uploads a product photo into the store folder');
select lives_ok($$insert into public.products (store_id, name, status, photo_path)
                  values ('aaaaaaaa-5555-4000-8000-000000000000', 'Choco Mucho', 'pending',
                          'aaaaaaaa-5555-4000-8000-000000000000/cccccccc-0000-4000-8000-000000000001.jpg')$$,
                'and puts it on the pending product they suggest');
select throws_ok($$insert into storage.objects (bucket_id, name)
                   values ('product-photos', 'bbbbbbbb-5555-4000-8000-000000000000/cccccccc-0000-4000-8000-000000000002.jpg')$$,
                 '42501', null, 'not into another store''s folder');
select throws_ok($$insert into public.products (store_id, name, status, photo_path)
                   values ('aaaaaaaa-5555-4000-8000-000000000000', 'X', 'pending',
                           'bbbbbbbb-5555-4000-8000-000000000000/cccccccc-0000-4000-8000-000000000002.jpg')$$,
                 '23514', null, 'a product cannot point at another store''s photo');
select throws_ok($$insert into public.products (store_id, name, status, photo_path)
                   values ('aaaaaaaa-5555-4000-8000-000000000000', 'X', 'pending', '../secret.jpg')$$,
                 '23514', null, 'nor at a made-up path');
update public.products set photo_path = null where id = 'aaaaaaaa-7777-4000-8000-000000000001';
select is(pg_temp.kape_photo(), 'aaaaaaaa-5555-4000-8000-000000000000/cccccccc-0000-4000-8000-000000000004.jpg',
          'the bantay cannot change an existing product''s photo');
delete from storage.objects where bucket_id = 'product-photos';
select is(pg_temp.objects('product-photos'), 2, 'nor delete photos');
select throws_ok($$insert into storage.objects (bucket_id, name)
                   values ('receipts', 'aaaaaaaa-5555-4000-8000-000000000000/cccccccc-0000-4000-8000-000000000005.jpg')$$,
                 '42501', null, 'the bantay cannot upload receipts');
select is((select count(*)::int from storage.objects where bucket_id = 'receipts'), 0, 'nor see them');
update public.expenses set receipt_path = null where id = 'aaaaaaaa-4444-4000-8000-000000000001';
select is(pg_temp.receipt(), 'aaaaaaaa-5555-4000-8000-000000000000/cccccccc-0000-4000-8000-000000000003.jpg',
          'nor remove one from a gastos');

-- ---------------------------------------------------------------- another store's owner
select pg_temp.login('bbbbbbbb-0000-4000-8000-000000000001');
select is((select count(*)::int from storage.objects), 0, 'store B sees none of store A''s files');
select throws_ok($$insert into storage.objects (bucket_id, name)
                   values ('receipts', 'aaaaaaaa-5555-4000-8000-000000000000/cccccccc-0000-4000-8000-000000000006.jpg')$$,
                 '42501', null, 'nor writes into store A''s folder');

select pg_temp.login('aaaaaaaa-0000-4000-8000-000000000001');
delete from storage.objects where bucket_id = 'product-photos'
  and name = 'aaaaaaaa-5555-4000-8000-000000000000/cccccccc-0000-4000-8000-000000000004.jpg';
select is(pg_temp.objects('product-photos'), 1, 'the owner deletes a replaced photo');

select * from finish();
rollback;
