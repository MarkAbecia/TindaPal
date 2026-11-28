-- ==========================================================================================
-- DEMO DATA ONLY. Local development seed: never run against production.
--   Admin:   admin@demo.tindapal.test / tindapal-demo   (email + password)
--   Encoder: "Nene (demo)", PIN 1234                    (on a registered store phone)
-- ==========================================================================================

-- ------------------------------------------------------------------ auth users
insert into auth.users (
  instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
  confirmation_token, recovery_token, email_change_token_new, email_change
) values
  ('00000000-0000-0000-0000-000000000000', 'a0000000-0000-4000-8000-00000000d001',
   'authenticated', 'authenticated', 'admin@demo.tindapal.test',
   extensions.crypt('tindapal-demo', extensions.gen_salt('bf')), now(),
   '{"provider": "email", "providers": ["email"]}', '{}', now(), now(), '', '', '', ''),
  -- encoders sign in by PIN only; this password is random and unknown
  ('00000000-0000-0000-0000-000000000000', 'e0000000-0000-4000-8000-00000000d002',
   'authenticated', 'authenticated', 'encoder-demo@encoders.tindapal.invalid',
   extensions.crypt(gen_random_uuid()::text, extensions.gen_salt('bf')), now(),
   '{"provider": "email", "providers": ["email"]}', '{}', now(), now(), '', '', '', '');

insert into auth.identities (id, user_id, provider_id, identity_data, provider, created_at, updated_at)
select gen_random_uuid(), id, id::text, json_build_object('sub', id::text, 'email', email), 'email',
       now(), now()
from auth.users where id in ('a0000000-0000-4000-8000-00000000d001', 'e0000000-0000-4000-8000-00000000d002');

-- ------------------------------------------------------------------ store, profiles, categories
insert into public.stores (id, name, address, owner_id) values
  ('50000000-0000-4000-8000-00000000d000', 'Demo Sari-Sari Store', 'Brgy. Demo, Quezon City',
   'a0000000-0000-4000-8000-00000000d001');

insert into public.profiles (id, store_id, full_name, role, pin_hash) values
  ('a0000000-0000-4000-8000-00000000d001', '50000000-0000-4000-8000-00000000d000',
   'Demo Admin', 'admin', null),
  -- PIN 1234 (hashed with app.domain.pin.hash_pin)
  ('e0000000-0000-4000-8000-00000000d002', '50000000-0000-4000-8000-00000000d000',
   'Nene (demo)', 'encoder',
   'scrypt$16384$8$1$n9TYweEpPecpVGnVOm6xvQ==$7KKJwUAOmRV+hSjOLpI5J5q/SuaA+6QE/qrs/ydxZM2JC512uOsIbs7ErmUXr2XAQJlHN42CjpRdwWVdiWx7eQ==');

insert into public.categories (store_id, name)
select '50000000-0000-4000-8000-00000000d000', unnest(array[
  'De Lata', 'Inumin', 'Sigarilyo', 'Kape at Asukal', 'Noodles', 'Snacks',
  'Sabon at Shampoo', 'Condiments', 'Bigas', 'Iba pa'
]);

-- ------------------------------------------------------------------ products + opening stock
-- Placeholder prices, not real supplier quotes. Stock goes in through record_stock_in (as the
-- demo admin) so costs and the audit log look like real use.
select set_config('request.jwt.claims',
  '{"sub": "a0000000-0000-4000-8000-00000000d001", "role": "authenticated"}', false);

create temp table seed_products (category text, name text, unit text, pack_name text, pack_size int,
  price numeric, pack_price numeric, low_stock_at int, qty int, total_cost numeric);
insert into seed_products values
  ('Sigarilyo',        'Marlboro Red',                 'stick',   'kaha', 20, 10, 190, 40, 200, 1700),
  ('Sigarilyo',        'Fortune',                      'stick',   'kaha', 20,  7, 130, 40, 200, 1200),
  ('Kape at Asukal',   'Nescafé 3-in-1 Original',      'sachet',  'tie',  10,  9,  85, 20, 100,  750),
  ('Kape at Asukal',   'Great Taste White',            'sachet',  'tie',  10,  9,  85, 20, 100,  760),
  ('Kape at Asukal',   'Bear Brand Swak 33g',          'sachet',  'tie',  12, 13, 150, 12,  48,  528),
  ('Kape at Asukal',   'Asukal na puti',               '¼ kilo',  null, null, 22, null, 8,  40,  720),
  ('De Lata',          'Century Tuna Flakes 155g',     'piraso',  null, null, 38, null, 6,  24,  768),
  ('De Lata',          'Argentina Corned Beef 150g',   'piraso',  null, null, 42, null, 6,  24,  864),
  ('De Lata',          'Ligo Sardines 155g',           'piraso',  null, null, 26, null, 10, 48, 1008),
  ('De Lata',          '555 Sardines 155g',            'piraso',  null, null, 22, null, 10, 48,  864),
  ('Noodles',          'Lucky Me Pancit Canton',       'piraso',  null, null, 16, null, 12, 60,  780),
  ('Noodles',          'Lucky Me Beef Mami',           'piraso',  null, null, 12, null, 12, 60,  600),
  ('Noodles',          'Payless Xtra Big',             'piraso',  null, null, 14, null, 12, 48,  552),
  ('Inumin',           'Coke Mismo 290ml',             'bote',    null, null, 20, null, 6,   4,   64),
  ('Inumin',           'Royal Mismo 290ml',            'bote',    null, null, 20, null, 6,  24,  384),
  ('Inumin',           'C2 Green Tea 230ml',           'bote',    null, null, 18, null, 6,  24,  336),
  ('Inumin',           'Zesto Orange',                 'piraso',  null, null, 10, null, 10, 40,  320),
  ('Inumin',           'Wilkins Distilled 500ml',      'bote',    null, null, 15, null, 6,  24,  264),
  ('Snacks',           'Piattos Cheese 40g',           'piraso',  null, null, 20, null, 6,  30,  480),
  ('Snacks',           'Nova Country Cheddar 40g',     'piraso',  null, null, 20, null, 6,  30,  480),
  ('Snacks',           'Boy Bawang Cornick',           'piraso',  null, null, 10, null, 10, 40,  320),
  ('Snacks',           'Skyflakes Crackers',           'piraso',  'pack', 10,  8,  75, 10, 60,  390),
  ('Sabon at Shampoo', 'Safeguard Bar 60g',            'piraso',  null, null, 28, null, 4,  24,  552),
  ('Sabon at Shampoo', 'Palmolive Shampoo sachet',     'sachet',  'tie',  12,  7,  80, 12,  72,  396),
  ('Sabon at Shampoo', 'Surf Powder sachet',           'sachet',  null, null,  8, null, 12, 48,  288),
  ('Sabon at Shampoo', 'Joy Dishwashing sachet',       'sachet',  null, null,  6, null, 12, 48,  240),
  ('Condiments',       'Silver Swan Toyo 200ml',       'bote',    null, null, 18, null, 4,  12,  168),
  ('Condiments',       'Datu Puti Suka 200ml',         'bote',    null, null, 16, null, 4,  12,  144),
  ('Condiments',       'Magic Sarap 8g',               'sachet',  'tie',  12,  5,  55, 12,  72,  288),
  ('Bigas',            'Dinorado',                     '¼ kilo',  null, null, 15, null, 20, 100, 1250),
  ('Bigas',            'Sinandomeng',                  '¼ kilo',  null, null, 13, null, 20, 100, 1100),
  ('Iba pa',           'Itlog (medium)',               'piraso',  'tray', 30,  9, 260, 12,  60,  450),
  ('Iba pa',           'Kandila',                      'piraso',  null, null,  5, null, 5,  20,   70),
  ('Iba pa',           'Posporo',                      'piraso',  'pack', 10,  2,  18, 10,  50,   75);

insert into public.products (store_id, category_id, name, unit, pack_name, pack_size, price,
                             pack_price, low_stock_at)
select c.store_id, c.id, s.name, s.unit, s.pack_name, s.pack_size, s.price, s.pack_price, s.low_stock_at
from seed_products s
join public.categories c on c.name = s.category and c.store_id = '50000000-0000-4000-8000-00000000d000';

select public.record_stock_in(p.id, s.qty, s.total_cost, 'Puregold (demo)')
from seed_products s join public.products p on p.name = s.name;

-- suggested by the encoder, waiting for the admin to set prices
insert into public.products (store_id, category_id, name, status, created_by)
select store_id, id, 'Choco Mucho', 'pending', 'e0000000-0000-4000-8000-00000000d002'
from public.categories where name = 'Snacks' and store_id = '50000000-0000-4000-8000-00000000d000';

-- ------------------------------------------------------------------ wallets, fees, load (demo)
-- Placeholder budgets, fee brackets and load prices: the owner sets the real ones in Settings.
insert into public.wallets (store_id, name, type, allocated_budget, low_balance_level) values
  ('50000000-0000-4000-8000-00000000d000', 'GCash', 'gcash', 5000, 1000),
  ('50000000-0000-4000-8000-00000000d000', 'Maya', 'maya', 3000, 500),
  ('50000000-0000-4000-8000-00000000d000', 'Load', 'load', 2000, 300),
  ('50000000-0000-4000-8000-00000000d000', 'Pang-cash-out', 'cash_reserve', 3000, 500);

-- opening balances go in as top-ups so the history explains them
select public.record_wallet_txn(gen_random_uuid(), 'top_up', w.id, b.amount, p_note => 'Demo opening balance',
                                p_from_drawer => false)
from public.wallets w
join (values ('GCash', 3200), ('Maya', 2500), ('Load', 1500), ('Pang-cash-out', 3000)) b (name, amount)
  on b.name = w.name;

insert into public.wallet_fee_rules (store_id, wallet_id, applies_to, min_amount, max_amount, fee)
select w.store_id, w.id, k.kind::public.fee_kind, f.lo, f.hi, f.fee
from public.wallets w
cross join (values ('cash_in'), ('cash_out')) k (kind)
cross join (values (1, 500, 10), (500.01, 1000, 20), (1000.01, 2000, 40), (2000.01, 5000, 100)) f (lo, hi, fee)
where w.type in ('gcash', 'maya');

create temp table seed_load (network text, name text, price numeric, cost numeric, promo boolean);
insert into seed_load values
  ('globe_tm',  'Regular ₱20',     20,  19.20, false),
  ('globe_tm',  'Regular ₱50',     50,  48.00, false),
  ('globe_tm',  'Go50 (demo)',     50,  48.00, true),
  ('smart_tnt', 'Regular ₱20',     20,  19.20, false),
  ('smart_tnt', 'Regular ₱50',     50,  48.00, false),
  ('smart_tnt', 'Giga Video 50 (demo)', 50, 48.00, true),
  ('dito',      'Regular ₱50',     50,  48.00, false);
insert into public.load_products (store_id, network, name, selling_price, is_promo)
select '50000000-0000-4000-8000-00000000d000', network, name, price, promo from seed_load;
insert into public.load_costs (load_product_id, store_id, load_cost)
select lp.id, lp.store_id, s.cost from seed_load s
join public.load_products lp on lp.network = s.network and lp.name = s.name;
drop table seed_load;

select set_config('request.jwt.claims', '', false);
drop table seed_products;
