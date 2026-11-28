-- RLS + column grants. Store A: admin_a, enc_a. Store B: admin_b. Run: supabase test db policies
begin;
create extension if not exists pgtap with schema extensions;
select plan(22);

insert into auth.users (id, email) values
  ('aaaaaaaa-0000-4000-8000-000000000001', 'admin_a@test.local'),
  ('aaaaaaaa-0000-4000-8000-000000000002', 'enc_a@test.local'),
  ('bbbbbbbb-0000-4000-8000-000000000001', 'admin_b@test.local');
insert into public.stores (id, name, owner_id) values
  ('aaaaaaaa-5555-4000-8000-000000000000', 'Store A', 'aaaaaaaa-0000-4000-8000-000000000001'),
  ('bbbbbbbb-5555-4000-8000-000000000000', 'Store B', 'bbbbbbbb-0000-4000-8000-000000000001');
insert into public.profiles (id, store_id, full_name, role, pin_hash) values
  ('aaaaaaaa-0000-4000-8000-000000000001', 'aaaaaaaa-5555-4000-8000-000000000000', 'Admin A', 'admin', null),
  ('aaaaaaaa-0000-4000-8000-000000000002', 'aaaaaaaa-5555-4000-8000-000000000000', 'Enc A', 'encoder', 'scrypt$secret'),
  ('bbbbbbbb-0000-4000-8000-000000000001', 'bbbbbbbb-5555-4000-8000-000000000000', 'Admin B', 'admin', null);
insert into public.categories (store_id, name) values
  ('aaaaaaaa-5555-4000-8000-000000000000', 'Inumin'),
  ('bbbbbbbb-5555-4000-8000-000000000000', 'Snacks');

-- Run the rest of a statement as this user (SECURITY INVOKER, so SET LOCAL ROLE sticks).
create function pg_temp.login(p_user uuid) returns void language plpgsql as $$
begin
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;

-- ---------------------------------------------------------------- anon
set local role anon;
select throws_ok('select 1 from public.stores', '42501', null, 'anon cannot read stores');
select throws_ok('select 1 from public.profiles', '42501', null, 'anon cannot read profiles');
reset role;

-- ---------------------------------------------------------------- encoder of store A
select pg_temp.login('aaaaaaaa-0000-4000-8000-000000000002');
select results_eq('select name from public.stores', $$values ('Store A')$$, 'encoder sees only own store');
select is((select count(*)::int from public.profiles), 2, 'encoder sees only own store''s people');
select is((select count(*)::int from public.categories), 1, 'encoder sees only own store''s categories');
select throws_ok('select pin_hash from public.profiles', '42501', null, 'encoder cannot read pin_hash');
select throws_ok('select failed_pin_attempts from public.profiles', '42501', null,
                 'encoder cannot read lockout state');
select throws_ok($$update public.profiles set role = 'admin' where id = auth.uid()$$, '42501', null,
                 'encoder cannot promote themself');
select throws_ok($$update public.profiles set pin_hash = 'x' where id = auth.uid()$$, '42501', null,
                 'encoder cannot set a PIN hash');
select lives_ok($$update public.profiles set language = 'tl' where id = auth.uid()$$,
                'encoder can change own language');
update public.profiles set language = 'tl' where id = 'aaaaaaaa-0000-4000-8000-000000000001';
select throws_ok($$insert into public.categories (store_id, name)
                   values ('aaaaaaaa-5555-4000-8000-000000000000', 'X')$$, '42501', null,
                 'encoder cannot add categories');
update public.stores set name = 'Hacked' where id = 'aaaaaaaa-5555-4000-8000-000000000000';
select is((select count(*)::int from public.audit_logs), 0, 'encoder cannot read the audit log');
select throws_ok('select 1 from public.store_devices', '42501', null, 'clients cannot read devices');

-- ---------------------------------------------------------------- admin of store A
select pg_temp.login('aaaaaaaa-0000-4000-8000-000000000001');
select is((select language::text from public.profiles where id = auth.uid()), null,
          'encoder could not change the admin''s language');
select is((select name from public.stores), 'Store A', 'encoder could not rename the store');
select lives_ok($$insert into public.categories (store_id, name)
                  values ('aaaaaaaa-5555-4000-8000-000000000000', 'Bigas')$$, 'admin can add categories');
select throws_ok($$insert into public.categories (store_id, name)
                   values ('bbbbbbbb-5555-4000-8000-000000000000', 'X')$$, '42501', null,
                 'admin cannot add categories to another store');
select ok((select count(*) from public.audit_logs) > 0, 'admin reads own store''s audit log');
select is((select count(*)::int from public.audit_logs
           where store_id <> 'aaaaaaaa-5555-4000-8000-000000000000'), 0,
          'admin sees no other store''s audit log');
-- (by name: now() is the same for every row in one transaction, so "latest" would tie)
select is((select user_id from public.audit_logs where entity = 'categories' and action = 'insert'
           and after ->> 'name' = 'Bigas'), auth.uid(), 'audit log records who made the change');

-- ---------------------------------------------------------------- as owner
reset role;
select is((select count(*)::int from public.audit_logs where before ? 'pin_hash' or after ? 'pin_hash'),
          0, 'audit log never stores PIN hashes');
select is((select language::text from public.profiles where id = 'aaaaaaaa-0000-4000-8000-000000000002'),
          'tl', 'encoder''s own language change was saved');

select * from finish();
rollback;
