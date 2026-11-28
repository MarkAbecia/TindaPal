-- Phase 1 foundation: stores, profiles (admin/encoder with PIN), categories, devices, audit log.

create type public.user_role as enum ('admin', 'encoder');
create type public.app_language as enum ('en', 'tl');

create table public.stores (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 1 and 100),
  address text check (length(address) <= 300),
  owner_id uuid not null references auth.users (id),
  timezone text not null default 'Asia/Manila',
  allow_negative_stock boolean not null default false,
  created_at timestamptz not null default now()
);

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  store_id uuid not null references public.stores (id),
  full_name text not null check (length(trim(full_name)) between 1 and 80),
  role public.user_role not null,
  -- null until the user picks one; the app then uses the phone's language
  language public.app_language,
  -- scrypt hash written only by the backend; no client role may read it (see rls migration)
  pin_hash text,
  failed_pin_attempts int not null default 0 check (failed_pin_attempts >= 0),
  pin_locked_until timestamptz,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  created_by uuid references auth.users (id),
  constraint encoder_has_pin check (role <> 'encoder' or pin_hash is not null)
);

create table public.categories (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores (id),
  name text not null check (length(trim(name)) between 1 and 60),
  created_at timestamptz not null default now(),
  created_by uuid references auth.users (id),
  unique (store_id, name)
);

-- A shared store phone. The raw token lives only in that phone's SecureStore.
create table public.store_devices (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores (id),
  name text not null check (length(trim(name)) between 1 and 60),
  token_hash text not null unique,
  revoked_at timestamptz,
  created_at timestamptz not null default now(),
  created_by uuid not null references auth.users (id)
);

create table public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores (id),
  user_id uuid references auth.users (id),
  action text not null,
  entity text not null,
  entity_id uuid,
  before jsonb,
  after jsonb,
  created_at timestamptz not null default now()
);

create index profiles_store_id_created_at_idx on public.profiles (store_id, created_at);
create index categories_store_id_created_at_idx on public.categories (store_id, created_at);
create index store_devices_store_id_created_at_idx on public.store_devices (store_id, created_at);
create index audit_logs_store_id_created_at_idx on public.audit_logs (store_id, created_at);
create index stores_owner_id_idx on public.stores (owner_id);
create index audit_logs_user_id_idx on public.audit_logs (user_id);

-- ------------------------------------------------------------------ helpers
-- SECURITY DEFINER so policies on profiles can call them without recursing into profiles' own RLS.
create function public.current_store_id() returns uuid
language sql stable security definer set search_path = '' as $$
  select store_id from public.profiles where id = auth.uid() and is_active
$$;

create function public.is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.profiles where id = auth.uid() and role = 'admin' and is_active
  )
$$;

revoke execute on function public.current_store_id(), public.is_admin() from public, anon;
grant execute on function public.current_store_id(), public.is_admin() to authenticated;

-- ------------------------------------------------------------------ audit trigger
-- TG_ARGV[0] names the column holding the store id ('id' for stores itself).
-- Secrets are stripped so the log never holds a PIN or device-token hash.
create function public.audit_row() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  b jsonb := case when tg_op <> 'INSERT' then to_jsonb(old) - 'pin_hash' - 'token_hash' end;
  a jsonb := case when tg_op <> 'DELETE' then to_jsonb(new) - 'pin_hash' - 'token_hash' end;
begin
  if b = a then return null; end if; -- no-op update
  insert into public.audit_logs (store_id, user_id, action, entity, entity_id, before, after)
  values (
    (coalesce(a, b) ->> tg_argv[0])::uuid,
    auth.uid(),
    lower(tg_op),
    tg_table_name,
    (coalesce(a, b) ->> 'id')::uuid,
    b,
    a
  );
  return null;
end $$;

create trigger audit after insert or update or delete on public.stores
  for each row execute function public.audit_row('id');
create trigger audit after insert or update or delete on public.profiles
  for each row execute function public.audit_row('store_id');
create trigger audit after insert or update or delete on public.categories
  for each row execute function public.audit_row('store_id');
create trigger audit after insert or update or delete on public.store_devices
  for each row execute function public.audit_row('store_id');
