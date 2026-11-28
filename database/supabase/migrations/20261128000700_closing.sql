-- Phase 3C: Pagsasara (closing). One kaha count and one count per wallet per store day.
-- The bantay counts first and sees kulang/sobra only after saving; only the owner can redo a
-- count (the redo is audited). Saving a wallet count posts an audited adjustment so tomorrow
-- starts from what was really there.

create table public.cash_counts (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores (id),
  day date not null,
  opening numeric(12,2) not null,
  expected numeric(12,2) not null,
  counted numeric(12,2) not null check (counted >= 0),
  left_in_drawer numeric(12,2) not null check (left_in_drawer >= 0 and left_in_drawer <= counted),
  created_at timestamptz not null default now(),
  created_by uuid not null references auth.users (id),
  updated_at timestamptz,
  unique (store_id, day)
);

create table public.wallet_reconciliations (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null,
  wallet_id uuid not null,
  day date not null,
  expected numeric(12,2) not null,
  actual numeric(12,2) not null check (actual >= 0),
  created_at timestamptz not null default now(),
  created_by uuid not null references auth.users (id),
  updated_at timestamptz,
  unique (wallet_id, day),
  foreign key (wallet_id, store_id) references public.wallets (id, store_id)
);

create index cash_counts_created_by_idx on public.cash_counts (created_by);
create index wallet_reconciliations_store_id_day_idx on public.wallet_reconciliations (store_id, day);
create index wallet_reconciliations_created_by_idx on public.wallet_reconciliations (created_by);

create trigger audit after insert or update or delete on public.cash_counts
  for each row execute function public.audit_row('store_id');
create trigger audit after insert or update or delete on public.wallet_reconciliations
  for each row execute function public.audit_row('store_id');

alter table public.cash_counts enable row level security;
alter table public.wallet_reconciliations enable row level security;
revoke all on public.cash_counts, public.wallet_reconciliations from anon, authenticated;
-- written only by the functions below
grant select on public.cash_counts, public.wallet_reconciliations to authenticated;
create policy cash_counts_select on public.cash_counts for select to authenticated
  using (store_id = (select public.current_store_id()));
create policy wallet_reconciliations_select on public.wallet_reconciliations for select to authenticated
  using (store_id = (select public.current_store_id()));

-- ------------------------------------------------------------------ expected kaha
-- Internal: cash that went into (+) or out of (-) the kaha over store days [p_from, p_to].
-- shortcut: a sale voided on a later day drops out of its own day and its refund is not
-- subtracted on the day it was given; move voids to a dated ledger if stores void across days.
create function public.drawer_flow(p_store uuid, p_from date, p_to date) returns numeric
language sql stable security definer set search_path = '' as $$
  with b as (
    select (select day_start from public.store_day_bounds(p_store, p_from)) as t0,
           (select day_end from public.store_day_bounds(p_store, p_to)) as t1
  )
  select
    coalesce((select sum(s.total) from public.sales s, b
              where s.store_id = p_store and s.status = 'ok' and s.payment_method = 'cash'
                and s.sold_at >= b.t0 and s.sold_at < b.t1), 0)
  + coalesce((select sum(u.amount) from public.utang_payments u, b
              where u.store_id = p_store and u.payment_method = 'cash'
                and u.created_at >= b.t0 and u.created_at < b.t1), 0)
  + coalesce((select sum(case x.type
                when 'cash_in' then x.amount + x.fee   -- customer hands over amount + fee
                when 'cash_out' then x.fee             -- payout comes from the reserve, fee into the kaha
                when 'load' then x.amount
                when 'top_up' then case when x.from_drawer then -x.amount else 0 end
                when 'withdraw' then case when x.from_drawer then x.amount else 0 end
                else 0 end)
              from public.wallet_transactions x, b
              where x.store_id = p_store and x.status = 'ok'
                and x.created_at >= b.t0 and x.created_at < b.t1), 0)
  - coalesce((select sum(e.amount) from public.expenses e
              where e.store_id = p_store and e.paid_from_drawer
                and e.expense_date between p_from and p_to), 0)
$$;

-- Internal: what the kaha should hold at the end of p_day. Opening = what was left in the
-- drawer at the last count before p_day, plus the cash flow of any uncounted days in between.
-- No earlier count: p_first_opening (the owner's figure on the first day) or 0.
create function public.expected_drawer(p_store uuid, p_day date, p_first_opening numeric default null,
                                       out opening numeric, out expected numeric)
language plpgsql stable security definer set search_path = '' as $$
declare
  c record;
begin
  select x.day, x.left_in_drawer into c from public.cash_counts x
  where x.store_id = p_store and x.day < p_day order by x.day desc limit 1;
  if found then
    opening := c.left_in_drawer + public.drawer_flow(p_store, c.day + 1, p_day - 1);
  else
    opening := coalesce(p_first_opening, 0);
  end if;
  expected := opening + public.drawer_flow(p_store, p_day, p_day);
end $$;

-- Owner only: the expected kaha right now (the bantay counts blind).
create function public.expected_cash(p_day date default null)
returns table (day date, opening numeric, expected numeric)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
declare
  v_store uuid := public.current_store_id();
  v_day date := coalesce(p_day, public.store_today());
  v_first numeric;
begin
  if not public.is_admin() then raise exception 'admin_only' using errcode = '42501'; end if;
  select x.opening into v_first from public.cash_counts x where x.store_id = v_store and x.day = v_day;
  return query select v_day, e.opening, e.expected from public.expected_drawer(v_store, v_day, v_first) e;
end $$;

-- Today's kaha count. p_opening (owner only) sets the starting cash when there is no earlier count.
create function public.record_cash_count(p_counted numeric, p_left_in_drawer numeric,
                                         p_opening numeric default null)
returns table (expected numeric, counted numeric, difference numeric)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare
  v_store uuid := public.current_store_id();
  v_day date := public.store_today();
  v_admin boolean := public.is_admin();
  v_old public.cash_counts;
  e record;
begin
  if v_store is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  if p_opening is not null and not v_admin then raise exception 'admin_only' using errcode = '42501'; end if;
  if p_counted is null or p_left_in_drawer is null or p_counted < 0 or p_left_in_drawer < 0
     or p_left_in_drawer > p_counted or p_counted <> round(p_counted, 2)
     or p_left_in_drawer <> round(p_left_in_drawer, 2) or p_opening < 0 or p_opening <> round(p_opening, 2) then
    raise exception 'invalid_amount' using errcode = '22023';
  end if;

  select * into v_old from public.cash_counts x where x.store_id = v_store and x.day = v_day for update;
  if found and not v_admin then raise exception 'already_counted' using errcode = 'P0001'; end if;

  select * into e from public.expected_drawer(v_store, v_day, coalesce(p_opening, v_old.opening));
  if v_old.id is null then
    insert into public.cash_counts (store_id, day, opening, expected, counted, left_in_drawer, created_by)
    values (v_store, v_day, e.opening, e.expected, p_counted, p_left_in_drawer, auth.uid());
  else
    update public.cash_counts x set opening = e.opening, expected = e.expected, counted = p_counted,
      left_in_drawer = p_left_in_drawer, updated_at = now(), created_by = auth.uid()
    where x.id = v_old.id;
  end if;
  return query select e.expected, p_counted, p_counted - e.expected;
end $$;

-- Today's count of one wallet (or the cash-out reserve). A difference is posted as an adjustment.
create function public.record_wallet_count(p_wallet_id uuid, p_actual numeric)
returns table (expected numeric, actual numeric, difference numeric)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare
  v_store uuid := public.current_store_id();
  v_day date := public.store_today();
  v_wallet public.wallets;
  v_old_id uuid;
begin
  if v_store is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  if p_actual is null or p_actual < 0 or p_actual <> round(p_actual, 2) then
    raise exception 'invalid_amount' using errcode = '22023';
  end if;
  select * into v_wallet from public.wallets w
  where w.id = p_wallet_id and w.store_id = v_store and w.is_active for update;
  if not found then raise exception 'wallet_unavailable' using errcode = 'P0002'; end if;

  select r.id into v_old_id from public.wallet_reconciliations r
  where r.wallet_id = v_wallet.id and r.day = v_day for update;
  if found and not public.is_admin() then raise exception 'already_counted' using errcode = 'P0001'; end if;

  if p_actual <> v_wallet.current_balance then
    update public.wallets w set current_balance = p_actual where w.id = v_wallet.id;
    insert into public.wallet_transactions (store_id, wallet_id, type, amount, note, created_by)
    values (v_store, v_wallet.id, 'adjust', p_actual - v_wallet.current_balance, 'Pagsasara', auth.uid());
  end if;
  if v_old_id is null then
    insert into public.wallet_reconciliations (store_id, wallet_id, day, expected, actual, created_by)
    values (v_store, v_wallet.id, v_day, v_wallet.current_balance, p_actual, auth.uid());
  else
    update public.wallet_reconciliations r set expected = v_wallet.current_balance, actual = p_actual,
      updated_at = now(), created_by = auth.uid()
    where r.id = v_old_id;
  end if;
  return query select v_wallet.current_balance, p_actual, p_actual - v_wallet.current_balance;
end $$;

revoke execute on function public.drawer_flow(uuid, date, date),
  public.expected_drawer(uuid, date, numeric),
  public.expected_cash(date),
  public.record_cash_count(numeric, numeric, numeric),
  public.record_wallet_count(uuid, numeric)
  from public, anon, authenticated;
grant execute on function public.expected_cash(date),
  public.record_cash_count(numeric, numeric, numeric),
  public.record_wallet_count(uuid, numeric)
  to authenticated;
