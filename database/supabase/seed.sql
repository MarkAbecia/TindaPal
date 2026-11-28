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
