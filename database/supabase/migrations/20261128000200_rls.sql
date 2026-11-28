-- Row Level Security + column grants. Clients (anon/authenticated) get only what is listed here;
-- everything privileged (PIN hashes, devices, creating encoders) goes through the FastAPI backend.

alter table public.stores enable row level security;
alter table public.profiles enable row level security;
alter table public.categories enable row level security;
alter table public.store_devices enable row level security;
alter table public.audit_logs enable row level security;

-- Supabase grants everything to anon/authenticated by default; start from nothing.
revoke all on public.stores, public.profiles, public.categories, public.store_devices,
  public.audit_logs from anon, authenticated;

-- ------------------------------------------------------------------ stores
grant select on public.stores to authenticated;
grant update (name, address, allow_negative_stock) on public.stores to authenticated;

create policy stores_select on public.stores for select to authenticated
  using (id = (select public.current_store_id()));
create policy stores_update on public.stores for update to authenticated
  using (id = (select public.current_store_id()) and (select public.is_admin()))
  with check (id = (select public.current_store_id()));

-- ------------------------------------------------------------------ profiles
-- No pin_hash / lockout columns: selecting them fails with permission denied.
grant select (id, store_id, full_name, role, language, is_active, created_at)
  on public.profiles to authenticated;
-- Users may change only their own language. Names, roles and PINs change via the backend.
grant update (language) on public.profiles to authenticated;

create policy profiles_select on public.profiles for select to authenticated
  using (store_id = (select public.current_store_id()));
create policy profiles_update_own on public.profiles for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

-- ------------------------------------------------------------------ categories
grant select, insert, update, delete on public.categories to authenticated;

create policy categories_select on public.categories for select to authenticated
  using (store_id = (select public.current_store_id()));
create policy categories_admin_insert on public.categories for insert to authenticated
  with check (store_id = (select public.current_store_id()) and (select public.is_admin()));
create policy categories_admin_update on public.categories for update to authenticated
  using (store_id = (select public.current_store_id()) and (select public.is_admin()))
  with check (store_id = (select public.current_store_id()));
create policy categories_admin_delete on public.categories for delete to authenticated
  using (store_id = (select public.current_store_id()) and (select public.is_admin()));

-- ------------------------------------------------------------------ audit_logs (admin read-only)
grant select on public.audit_logs to authenticated;

create policy audit_logs_admin_select on public.audit_logs for select to authenticated
  using (store_id = (select public.current_store_id()) and (select public.is_admin()));

-- store_devices: RLS on, no grants, no policies -> backend only.
