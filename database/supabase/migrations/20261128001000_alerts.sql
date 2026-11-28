-- Phase 4C: low-stock and low-wallet push alerts to the owner.
-- A trigger queues an alert only when stock or a wallet balance *crosses* its low level (not on
-- every sale below it); the backend sender delivers queued alerts through the Expo Push API to
-- the owner's registered phones and marks them sent.

create type public.alert_kind as enum ('low_stock', 'low_wallet');

-- One row per phone. Only owners register (the alerts are for them).
create table public.push_tokens (
  token text primary key check (token ~ '^(Exponent|Expo)PushToken\[[A-Za-z0-9_-]{10,100}\]$'),
  store_id uuid not null references public.stores (id),
  user_id uuid not null references auth.users (id) on delete cascade default auth.uid(),
  created_at timestamptz not null default now()
);
create index push_tokens_store_id_idx on public.push_tokens (store_id);
create index push_tokens_user_id_idx on public.push_tokens (user_id);

-- Filled by the triggers below, emptied by the backend. Clients never touch it.
create table public.notification_outbox (
  id bigint generated always as identity primary key,
  store_id uuid not null references public.stores (id),
  kind public.alert_kind not null,
  ref_id uuid not null,       -- product or wallet
  name text not null,         -- product / wallet name at the time
  amount numeric(12,2) not null, -- stock units, or the wallet balance in pesos
  unit text,                  -- products: piraso, sachet...
  created_at timestamptz not null default now(),
  sent_at timestamptz,
  attempts int not null default 0,
  last_error text
);
create index notification_outbox_unsent_idx on public.notification_outbox (created_at) where sent_at is null;
create index notification_outbox_store_id_idx on public.notification_outbox (store_id);

alter table public.push_tokens enable row level security;
alter table public.notification_outbox enable row level security;
revoke all on public.push_tokens, public.notification_outbox from anon, authenticated;

-- a phone (re)registers its own token; a shared phone that changes owner takes the token over
grant select, insert, delete on public.push_tokens to authenticated;
grant update (store_id, user_id) on public.push_tokens to authenticated;
create policy push_tokens_own on public.push_tokens for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid())
              and store_id = (select public.current_store_id())
              and (select public.is_admin()));

-- not audited: a phone's push address is not store business (and has no uuid id for audit_row)

create function public.queue_low_stock() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.status = 'active'
     and old.stock_qty > new.low_stock_at and new.stock_qty <= new.low_stock_at then
    insert into public.notification_outbox (store_id, kind, ref_id, name, amount, unit)
    values (new.store_id, 'low_stock', new.id, new.name, new.stock_qty, new.unit);
  end if;
  return null;
end $$;
revoke execute on function public.queue_low_stock() from public, anon, authenticated;

create trigger queue_low_stock after update of stock_qty on public.products
  for each row execute function public.queue_low_stock();

create function public.queue_low_wallet() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.is_active
     and old.current_balance > new.low_balance_level and new.current_balance <= new.low_balance_level then
    insert into public.notification_outbox (store_id, kind, ref_id, name, amount)
    values (new.store_id, 'low_wallet', new.id, new.name, new.current_balance);
  end if;
  return null;
end $$;
revoke execute on function public.queue_low_wallet() from public, anon, authenticated;

create trigger queue_low_wallet after update of current_balance on public.wallets
  for each row execute function public.queue_low_wallet();
