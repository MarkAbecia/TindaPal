-- Phase 3B: e-wallet and load services (brief section 6). Each wallet is its own money pool.
-- current_balance is stored (the brief wants a live balance), but only the functions below move
-- it, always with the wallet row locked. Load costs and per-transaction profit are admin-only
-- tables, like product_costs and sale_items.

create type public.wallet_type as enum ('gcash', 'maya', 'load', 'cash_reserve');
create type public.fee_kind as enum ('cash_in', 'cash_out');
create type public.wallet_txn_type as enum
  ('cash_in', 'cash_out', 'load', 'top_up', 'withdraw', 'adjust', 'sale', 'utang_payment');

create table public.wallets (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores (id),
  name text not null check (length(trim(name)) between 1 and 40),
  type public.wallet_type not null,
  allocated_budget numeric(12,2) not null default 0 check (allocated_budget >= 0),
  current_balance numeric(12,2) not null default 0,
  low_balance_level numeric(12,2) not null default 0 check (low_balance_level >= 0),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (id, store_id)
);

create table public.wallet_fee_rules (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null,
  wallet_id uuid not null,
  applies_to public.fee_kind not null,
  min_amount numeric(12,2) not null check (min_amount > 0),
  max_amount numeric(12,2) not null,
  fee numeric(12,2) not null check (fee >= 0),
  check (max_amount >= min_amount),
  foreign key (wallet_id, store_id) references public.wallets (id, store_id) on delete cascade
);

create table public.load_products (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores (id),
  network text not null check (network in ('globe_tm', 'smart_tnt', 'dito')),
  name text not null check (length(trim(name)) between 1 and 60),
  selling_price numeric(12,2) not null check (selling_price > 0),
  is_promo boolean not null default false,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (id, store_id)
);

-- admin only: what the loading app charges the store
create table public.load_costs (
  load_product_id uuid primary key,
  store_id uuid not null,
  load_cost numeric(12,2) not null check (load_cost >= 0),
  foreign key (load_product_id, store_id) references public.load_products (id, store_id) on delete cascade
);

create table public.wallet_transactions (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores (id),
  client_id uuid,
  wallet_id uuid not null,
  type public.wallet_txn_type not null,
  -- what the customer deals in: the cash-in/out amount, the load's selling price, the top-up;
  -- only an adjustment is signed
  amount numeric(12,2) not null check (amount <> 0),
  fee numeric(12,2) not null default 0 check (fee >= 0),
  reserve_wallet_id uuid,  -- cash-out: where the payout cash came from
  load_product_id uuid references public.load_products (id),
  sale_id uuid references public.sales (id),
  utang_payment_id uuid references public.utang_payments (id),
  ref_last_digits text check (ref_last_digits ~ '^[0-9]{4,6}$'),  -- privacy: never the full ref
  customer_last4 text check (customer_last4 ~ '^[0-9]{4}$'),
  from_drawer boolean,  -- top-up / withdraw: did the cash come from / go into the kaha
  note text check (length(note) <= 200),
  status public.sale_status not null default 'ok',
  created_at timestamptz not null default now(),
  created_by uuid not null references auth.users (id),
  voided_at timestamptz,
  voided_by uuid references auth.users (id),
  unique (store_id, client_id),
  check (amount > 0 or type = 'adjust'),
  foreign key (wallet_id, store_id) references public.wallets (id, store_id),
  foreign key (reserve_wallet_id, store_id) references public.wallets (id, store_id)
);

-- admin only: services income per transaction (cash-in/out: the fee; load: price - cost)
create table public.wallet_txn_costs (
  txn_id uuid primary key references public.wallet_transactions (id),
  store_id uuid not null references public.stores (id),
  cost numeric(12,2) not null,
  profit numeric(12,2) not null
);

create index wallets_store_id_idx on public.wallets (store_id);
create index wallet_fee_rules_wallet_id_idx on public.wallet_fee_rules (wallet_id, applies_to);
create index wallet_fee_rules_store_id_idx on public.wallet_fee_rules (store_id);
create index load_products_store_id_idx on public.load_products (store_id);
create index load_costs_store_id_idx on public.load_costs (store_id);
create index wallet_transactions_store_id_created_at_idx on public.wallet_transactions (store_id, created_at);
create index wallet_transactions_wallet_id_idx on public.wallet_transactions (wallet_id);
create index wallet_transactions_reserve_wallet_id_idx on public.wallet_transactions (reserve_wallet_id);
create index wallet_transactions_load_product_id_idx on public.wallet_transactions (load_product_id);
create index wallet_transactions_sale_id_idx on public.wallet_transactions (sale_id);
create index wallet_transactions_utang_payment_id_idx on public.wallet_transactions (utang_payment_id);
create index wallet_transactions_created_by_idx on public.wallet_transactions (created_by);
create index wallet_transactions_voided_by_idx on public.wallet_transactions (voided_by);
create index wallet_txn_costs_store_id_idx on public.wallet_txn_costs (store_id);

-- a balance move is already logged as its wallet_transactions row
create trigger audit after insert or delete on public.wallets
  for each row execute function public.audit_row('store_id');
create trigger audit_update after update on public.wallets
  for each row when ((to_jsonb(old) - 'current_balance') is distinct from (to_jsonb(new) - 'current_balance'))
  execute function public.audit_row('store_id');
create trigger audit after insert or update or delete on public.wallet_fee_rules
  for each row execute function public.audit_row('store_id');
create trigger audit after insert or update or delete on public.load_products
  for each row execute function public.audit_row('store_id');
create trigger audit after insert or update or delete on public.load_costs
  for each row execute function public.audit_row('store_id');
create trigger audit after insert or update or delete on public.wallet_transactions
  for each row execute function public.audit_row('store_id');
create trigger audit after insert or update or delete on public.wallet_txn_costs
  for each row execute function public.audit_row('store_id');

-- ------------------------------------------------------------------ RLS + grants
alter table public.wallets enable row level security;
alter table public.wallet_fee_rules enable row level security;
alter table public.load_products enable row level security;
alter table public.load_costs enable row level security;
alter table public.wallet_transactions enable row level security;
alter table public.wallet_txn_costs enable row level security;
revoke all on public.wallets, public.wallet_fee_rules, public.load_products, public.load_costs,
  public.wallet_transactions, public.wallet_txn_costs from anon, authenticated;

-- the bantay sees balances, fees (to tell the customer) and load prices; the owner sets them
grant select on public.wallets, public.wallet_fee_rules, public.load_products, public.wallet_transactions
  to authenticated;
grant insert (store_id, name, type, allocated_budget, low_balance_level) on public.wallets to authenticated;
grant update (name, allocated_budget, low_balance_level, is_active) on public.wallets to authenticated;
grant insert (store_id, wallet_id, applies_to, min_amount, max_amount, fee), delete
  on public.wallet_fee_rules to authenticated;
grant update (min_amount, max_amount, fee) on public.wallet_fee_rules to authenticated;
grant insert (store_id, network, name, selling_price, is_promo) on public.load_products to authenticated;
grant update (network, name, selling_price, is_promo, is_active) on public.load_products to authenticated;
grant select, insert (load_product_id, store_id, load_cost), update (load_cost) on public.load_costs
  to authenticated;
grant select on public.wallet_txn_costs to authenticated;

create policy wallets_select on public.wallets for select to authenticated
  using (store_id = (select public.current_store_id()));
create policy wallets_admin_insert on public.wallets for insert to authenticated
  with check (store_id = (select public.current_store_id()) and (select public.is_admin()));
create policy wallets_admin_update on public.wallets for update to authenticated
  using (store_id = (select public.current_store_id()) and (select public.is_admin()))
  with check (store_id = (select public.current_store_id()));

create policy wallet_fee_rules_select on public.wallet_fee_rules for select to authenticated
  using (store_id = (select public.current_store_id()));
create policy wallet_fee_rules_admin_insert on public.wallet_fee_rules for insert to authenticated
  with check (store_id = (select public.current_store_id()) and (select public.is_admin()));
create policy wallet_fee_rules_admin_update on public.wallet_fee_rules for update to authenticated
  using (store_id = (select public.current_store_id()) and (select public.is_admin()))
  with check (store_id = (select public.current_store_id()));
create policy wallet_fee_rules_admin_delete on public.wallet_fee_rules for delete to authenticated
  using (store_id = (select public.current_store_id()) and (select public.is_admin()));

create policy load_products_select on public.load_products for select to authenticated
  using (store_id = (select public.current_store_id()));
create policy load_products_admin_insert on public.load_products for insert to authenticated
  with check (store_id = (select public.current_store_id()) and (select public.is_admin()));
create policy load_products_admin_update on public.load_products for update to authenticated
  using (store_id = (select public.current_store_id()) and (select public.is_admin()))
  with check (store_id = (select public.current_store_id()));

create policy load_costs_admin_all on public.load_costs for all to authenticated
  using (store_id = (select public.current_store_id()) and (select public.is_admin()))
  with check (store_id = (select public.current_store_id()) and (select public.is_admin()));

create policy wallet_transactions_select on public.wallet_transactions for select to authenticated
  using (store_id = (select public.current_store_id()));
create policy wallet_txn_costs_admin_select on public.wallet_txn_costs for select to authenticated
  using (store_id = (select public.current_store_id()) and (select public.is_admin()));

-- ------------------------------------------------------------------ functions
-- Internal: the wallet a GCash/Maya payment lands in. One active wallet of that type: that one.
-- Several: the phone must say which. None set up yet: no wallet (the sale still records).
create function public.payment_wallet(p_store uuid, p_payment public.payment_method, p_wallet uuid)
returns uuid language plpgsql stable security definer set search_path = '' as $$
declare
  v_ids uuid[];
begin
  if p_payment not in ('gcash', 'maya') then return null; end if;
  select array_agg(w.id) into v_ids from public.wallets w
  where w.store_id = p_store and w.is_active and w.type::text = p_payment::text;
  if p_wallet is not null then
    if not p_wallet = any (coalesce(v_ids, '{}')) then
      raise exception 'wallet_unavailable' using errcode = 'P0002';
    end if;
    return p_wallet;
  end if;
  if cardinality(v_ids) > 1 then raise exception 'wallet_required' using errcode = '22023'; end if;
  return v_ids[1];
end $$;

-- Internal: money received by GCash/Maya goes up that wallet's balance.
create function public.post_payment_to_wallet(
  p_store uuid, p_wallet uuid, p_type public.wallet_txn_type, p_amount numeric, p_sale uuid,
  p_payment uuid
) returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_wallet is null or p_amount <= 0 then return; end if;
  update public.wallets w set current_balance = w.current_balance + p_amount where w.id = p_wallet;
  insert into public.wallet_transactions (store_id, wallet_id, type, amount, sale_id, utang_payment_id, created_by)
  values (p_store, p_wallet, p_type, p_amount, p_sale, p_payment, auth.uid());
end $$;

-- Cash-in, cash-out and load (anyone in the store); top-up, withdraw and adjust (owner only).
-- Fees come from the fee brackets and costs from load_costs, never from the phone.
create function public.record_wallet_txn(
  p_client_id uuid, p_type public.wallet_txn_type, p_wallet_id uuid, p_amount numeric default null,
  p_load_product_id uuid default null, p_ref_last_digits text default null,
  p_customer_last4 text default null, p_note text default null, p_from_drawer boolean default true
) returns table (txn_id uuid, fee numeric, balance numeric)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare
  v_store uuid := public.current_store_id();
  v_wallet public.wallets;
  v_reserve public.wallets;
  v_amount numeric(12,2) := p_amount;
  v_fee numeric(12,2) := 0;
  v_cost numeric(12,2);
  v_delta numeric(12,2);
  v_id uuid;
begin
  if v_store is null then raise exception 'not_signed_in' using errcode = '42501'; end if;

  return query select t.id, t.fee, w.current_balance from public.wallet_transactions t
    join public.wallets w on w.id = t.wallet_id
    where t.store_id = v_store and t.client_id = p_client_id;
  if found then return; end if;

  if p_client_id is null or p_type is null or p_type in ('sale', 'utang_payment') then
    raise exception 'invalid_txn' using errcode = '22023';
  end if;
  if p_type in ('top_up', 'withdraw', 'adjust') and not public.is_admin() then
    raise exception 'admin_only' using errcode = '42501';
  end if;
  if p_type = 'adjust' and nullif(trim(p_note), '') is null then
    raise exception 'note_required' using errcode = '22023';
  end if;

  select * into v_wallet from public.wallets w
  where w.id = p_wallet_id and w.store_id = v_store and w.is_active for update;
  if not found then raise exception 'wallet_unavailable' using errcode = 'P0002'; end if;
  if (p_type in ('cash_in', 'cash_out') and v_wallet.type not in ('gcash', 'maya'))
     or (p_type = 'load' and v_wallet.type <> 'load') then
    raise exception 'wrong_wallet' using errcode = '22023';
  end if;

  if p_type = 'load' then
    select lp.selling_price, lc.load_cost into v_amount, v_cost
    from public.load_products lp join public.load_costs lc on lc.load_product_id = lp.id
    where lp.id = p_load_product_id and lp.store_id = v_store and lp.is_active;
    if not found then raise exception 'load_unavailable' using errcode = 'P0002'; end if;
  elsif v_amount is null or v_amount = 0 or v_amount <> round(v_amount, 2)
        or (v_amount < 0 and p_type <> 'adjust') then
    raise exception 'invalid_amount' using errcode = '22023';
  end if;

  if p_type in ('cash_in', 'cash_out') then
    select r.fee into v_fee from public.wallet_fee_rules r
    where r.wallet_id = v_wallet.id and r.applies_to = p_type::text::public.fee_kind
      and v_amount between r.min_amount and r.max_amount
    order by r.min_amount desc limit 1;
    -- no bracket: the owner decides, the bantay never types a fee
    if not found then raise exception 'no_fee_rule' using errcode = 'P0001'; end if;
  end if;

  if p_type = 'cash_out' then
    select * into v_reserve from public.wallets w
    where w.store_id = v_store and w.is_active and w.type = 'cash_reserve'
    order by w.created_at limit 1 for update;
    if not found then raise exception 'reserve_unavailable' using errcode = 'P0002'; end if;
    if v_reserve.current_balance < v_amount then
      raise exception 'reserve_insufficient' using errcode = 'P0001';
    end if;
    update public.wallets w set current_balance = w.current_balance - v_amount where w.id = v_reserve.id;
  end if;

  v_delta := case p_type
    when 'cash_in' then -v_amount when 'withdraw' then -v_amount when 'load' then -v_cost
    else v_amount end;  -- cash_out, top_up, adjust (signed)
  if v_delta < 0 and v_wallet.current_balance + v_delta < 0 and p_type <> 'adjust' then
    raise exception 'wallet_insufficient' using errcode = 'P0001';
  end if;
  update public.wallets w set current_balance = w.current_balance + v_delta where w.id = v_wallet.id;

  insert into public.wallet_transactions (store_id, client_id, wallet_id, type, amount, fee,
    reserve_wallet_id, load_product_id, ref_last_digits, customer_last4, from_drawer, note, created_by)
  values (v_store, p_client_id, v_wallet.id, p_type, v_amount, v_fee, v_reserve.id,
    case when p_type = 'load' then p_load_product_id end,
    nullif(trim(p_ref_last_digits), ''), nullif(trim(p_customer_last4), ''),
    case when p_type in ('top_up', 'withdraw') then coalesce(p_from_drawer, true) end,
    nullif(left(trim(p_note), 200), ''), auth.uid())
  returning id into v_id;
  if p_type in ('cash_in', 'cash_out', 'load') then
    insert into public.wallet_txn_costs (txn_id, store_id, cost, profit)
    values (v_id, v_store, coalesce(v_cost, 0),
            case when p_type = 'load' then v_amount - v_cost else v_fee end);
  end if;

  return query select v_id, v_fee, v_wallet.current_balance + v_delta;
end $$;

-- Owner: undo a service transaction (both wallets move back; income drops off the report).
create function public.void_wallet_txn(p_txn_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_store uuid := public.current_store_id();
  t public.wallet_transactions;
  v_cost numeric;
begin
  if not public.is_admin() then raise exception 'admin_only' using errcode = '42501'; end if;
  select * into t from public.wallet_transactions x
  where x.id = p_txn_id and x.store_id = v_store and x.status = 'ok' for update;
  if not found then raise exception 'txn_unavailable' using errcode = 'P0002'; end if;
  -- money taken for a sale or an utang payment is undone by voiding that sale
  if t.type in ('sale', 'utang_payment') then raise exception 'void_the_sale' using errcode = '22023'; end if;

  perform 1 from public.wallets w where w.id in (t.wallet_id, t.reserve_wallet_id) order by w.id for update;
  select c.cost into v_cost from public.wallet_txn_costs c where c.txn_id = t.id;
  update public.wallets w set current_balance = w.current_balance - case t.type
    when 'cash_in' then -t.amount when 'withdraw' then -t.amount when 'load' then -v_cost
    else t.amount end
  where w.id = t.wallet_id;
  if t.type = 'cash_out' then
    update public.wallets w set current_balance = w.current_balance + t.amount where w.id = t.reserve_wallet_id;
  end if;
  update public.wallet_transactions x set status = 'void', voided_at = now(), voided_by = auth.uid()
  where x.id = t.id;
end $$;

-- ------------------------------------------------------------------ sales + utang payments into wallets
drop function public.record_sale(uuid, public.payment_method, jsonb, numeric, uuid);

create function public.record_sale(
  p_client_id uuid, p_payment public.payment_method, p_items jsonb, p_amount_paid numeric default null,
  p_customer_id uuid default null, p_wallet_id uuid default null
) returns table (sale_id uuid, total numeric, change_due numeric)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare
  v_store uuid := public.current_store_id();
  v_allow_negative boolean;
  v_wallet uuid;
  v_sale uuid;
  v_total numeric(12,2) := 0;
  v_paid numeric(12,2);
  v_item record;
  v_product public.products;
  v_unit_qty int;
  v_price numeric(12,2);
  v_cost numeric(12,4);
  v_left int;
  v_lines jsonb := '[]'::jsonb;
begin
  if v_store is null then raise exception 'not_signed_in' using errcode = '42501'; end if;

  -- same phone sale sent twice: answer with the first one
  return query select s.id, s.total, s.change_due from public.sales s
    where s.store_id = v_store and s.client_id = p_client_id;
  if found then return; end if;

  if p_client_id is null or p_payment is null or jsonb_typeof(p_items) is distinct from 'array'
     or jsonb_array_length(p_items) = 0 or jsonb_array_length(p_items) > 200 then
    raise exception 'invalid_cart' using errcode = '22023';
  end if;
  if p_payment = 'utang' then
    if p_customer_id is null then raise exception 'customer_required' using errcode = '22023'; end if;
    perform 1 from public.customers c
    where c.id = p_customer_id and c.store_id = v_store and c.is_active for update;
    if not found then raise exception 'customer_unavailable' using errcode = 'P0002'; end if;
  end if;
  v_wallet := public.payment_wallet(v_store, p_payment, p_wallet_id);
  if v_wallet is not null then perform 1 from public.wallets w where w.id = v_wallet for update; end if;
  select st.allow_negative_stock into v_allow_negative from public.stores st where st.id = v_store;

  -- lock in id order so two phones selling the same items can't deadlock
  perform 1 from public.products p
  where p.store_id = v_store
    and p.id in (select (e ->> 'product_id')::uuid from jsonb_array_elements(p_items) e)
  order by p.id for update;

  -- price every line first, so the sale is written once with its final total (one audit row)
  for v_item in
    select (e ->> 'product_id')::uuid as product_id, (e ->> 'qty')::int as qty,
           coalesce(e ->> 'as', 'piece') as sold_as
    from jsonb_array_elements(p_items) e
  loop
    select * into v_product from public.products p
    where p.id = v_item.product_id and p.store_id = v_store and p.status = 'active';
    if not found then raise exception 'product_unavailable' using errcode = 'P0002'; end if;
    if v_item.qty is null or v_item.qty <= 0 or v_item.qty > 10000 then
      raise exception 'invalid_qty' using errcode = '22023';
    end if;

    if v_item.sold_as = 'pack' then
      if v_product.pack_size is null or v_product.pack_price is null then
        raise exception 'not_sold_by_pack' using errcode = '22023';
      end if;
      v_unit_qty := v_item.qty * v_product.pack_size;
      v_price := v_product.pack_price;
    elsif v_item.sold_as = 'piece' then
      v_unit_qty := v_item.qty;
      v_price := v_product.price;
    else
      raise exception 'invalid_cart' using errcode = '22023';
    end if;

    update public.products p set stock_qty = p.stock_qty - v_unit_qty
    where p.id = v_product.id returning p.stock_qty into v_left;
    if v_left < 0 and not v_allow_negative then
      raise exception 'insufficient_stock' using errcode = 'P0001', detail = v_product.name;
    end if;

    -- no stock-in yet means no known cost: 0, so the report shows full price as tubo
    select c.unit_cost into v_cost from public.product_costs c where c.product_id = v_product.id;
    v_cost := coalesce(v_cost, 0);

    v_lines := v_lines || jsonb_build_object('product_id', v_product.id, 'sold_as', v_item.sold_as,
      'qty', v_item.qty, 'unit_qty', v_unit_qty, 'unit_price', v_price, 'unit_cost', v_cost);
    v_total := v_total + v_item.qty * v_price;
  end loop;

  if p_payment = 'cash' then
    v_paid := coalesce(p_amount_paid, v_total);
    if v_paid < v_total or p_amount_paid <> round(p_amount_paid, 2) then
      raise exception 'amount_too_low' using errcode = '22023';
    end if;
  elsif p_payment = 'utang' then
    v_paid := 0;  -- the whole total goes on the customer's listahan
  else
    v_paid := v_total;  -- e-wallet: exact amount, no sukli
  end if;

  insert into public.sales (store_id, client_id, payment_method, customer_id, total, amount_paid,
                            change_due, created_by)
  values (v_store, p_client_id, p_payment, case when p_payment = 'utang' then p_customer_id end,
          v_total, v_paid, greatest(v_paid - v_total, 0), auth.uid())
  returning id into v_sale;
  insert into public.sale_items (sale_id, store_id, product_id, sold_as, qty, unit_qty, unit_price,
                                 unit_cost, line_total, line_cost)
  select v_sale, v_store, (l ->> 'product_id')::uuid, (l ->> 'sold_as')::public.sold_as,
         (l ->> 'qty')::int, (l ->> 'unit_qty')::int, (l ->> 'unit_price')::numeric,
         (l ->> 'unit_cost')::numeric, (l ->> 'qty')::int * (l ->> 'unit_price')::numeric,
         round((l ->> 'unit_qty')::int * (l ->> 'unit_cost')::numeric, 2)
  from jsonb_array_elements(v_lines) l;
  perform public.post_payment_to_wallet(v_store, v_wallet, 'sale', v_total, v_sale, null);

  return query select v_sale, v_total, greatest(v_paid - v_total, 0);
end $$;

drop function public.record_utang_payment(uuid, numeric, public.payment_method);

create function public.record_utang_payment(
  p_customer_id uuid, p_amount numeric, p_payment public.payment_method default 'cash',
  p_wallet_id uuid default null
) returns numeric  -- the balance left
language plpgsql security definer set search_path = '' as $$
declare
  v_store uuid := public.current_store_id();
  v_balance numeric;
  v_wallet uuid;
  v_id uuid;
begin
  if v_store is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  if p_amount is null or p_amount <= 0 or p_amount <> round(p_amount, 2) then
    raise exception 'invalid_amount' using errcode = '22023';
  end if;
  if p_payment is null or p_payment = 'utang' then raise exception 'invalid_payment' using errcode = '22023'; end if;
  perform 1 from public.customers c where c.id = p_customer_id and c.store_id = v_store for update;
  if not found then raise exception 'customer_unavailable' using errcode = 'P0002'; end if;
  v_wallet := public.payment_wallet(v_store, p_payment, p_wallet_id);
  if v_wallet is not null then perform 1 from public.wallets w where w.id = v_wallet for update; end if;

  v_balance := public.customer_balance(p_customer_id);
  if p_amount > v_balance then raise exception 'payment_exceeds_balance' using errcode = 'P0001'; end if;
  insert into public.utang_payments (store_id, customer_id, amount, payment_method, created_by)
  values (v_store, p_customer_id, p_amount, p_payment, auth.uid())
  returning id into v_id;
  perform public.post_payment_to_wallet(v_store, v_wallet, 'utang_payment', p_amount, null, v_id);
  return v_balance - p_amount;
end $$;

-- void_sale: as before, plus a GCash/Maya sale's money comes back out of its wallet
create or replace function public.void_sale(p_sale_id uuid, p_reason text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_store uuid := public.current_store_id();
  v_sale public.sales;
  v_item record;
  v_stock int;
  v_txn public.wallet_transactions;
begin
  if not public.is_admin() then raise exception 'admin_only' using errcode = '42501'; end if;
  select * into v_sale from public.sales s where s.id = p_sale_id and s.store_id = v_store for update;
  if not found or v_sale.status = 'void' then
    raise exception 'sale_unavailable' using errcode = 'P0002';
  end if;
  if v_sale.payment_method = 'utang' then
    perform 1 from public.customers c where c.id = v_sale.customer_id for update;
    -- payments already cover part of this sale: sort that out with the customer first
    if public.customer_balance(v_sale.customer_id) < v_sale.total then
      raise exception 'utang_already_paid' using errcode = 'P0001';
    end if;
  end if;

  select * into v_txn from public.wallet_transactions t where t.sale_id = p_sale_id and t.status = 'ok';
  if found then
    update public.wallets w set current_balance = w.current_balance - v_txn.amount where w.id = v_txn.wallet_id;
    update public.wallet_transactions t set status = 'void', voided_at = now(), voided_by = auth.uid()
    where t.id = v_txn.id;
  end if;

  perform 1 from public.products p
  where p.id in (select i.product_id from public.sale_items i where i.sale_id = p_sale_id)
  order by p.id for update;

  for v_item in
    select i.product_id, sum(i.unit_qty)::int as qty, sum(i.unit_qty * i.unit_cost) as cost
    from public.sale_items i where i.sale_id = p_sale_id group by i.product_id
  loop
    select p.stock_qty into v_stock from public.products p where p.id = v_item.product_id;
    insert into public.product_costs as c (product_id, store_id, unit_cost)
    values (v_item.product_id, v_store, round(v_item.cost / v_item.qty, 4))
    on conflict (product_id) do update set
      unit_cost = case when v_stock <= 0 then round(v_item.cost / v_item.qty, 4)
                       else round((v_stock * c.unit_cost + v_item.cost) / (v_stock + v_item.qty), 4) end,
      updated_at = now();
    update public.products p set stock_qty = p.stock_qty + v_item.qty where p.id = v_item.product_id;
  end loop;

  update public.sales s
  set status = 'void', voided_at = now(), voided_by = auth.uid(),
      void_reason = coalesce(nullif(left(trim(p_reason), 200), ''), s.void_reason)
  where s.id = p_sale_id;
end $$;

-- ------------------------------------------------------------------ report: + Kita sa Serbisyo
drop function public.daily_summary(date);

create function public.daily_summary(p_day date default null)
returns table (day date, sales_count int, gross numeric, cost numeric, profit numeric,
               margin_pct numeric, cash numeric, gcash numeric, maya numeric, utang numeric,
               services numeric, expenses numeric, net_profit numeric)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
declare
  v_store uuid := public.current_store_id();
  v_day date := coalesce(p_day, public.store_today());
  b record;
begin
  if not public.is_admin() then raise exception 'admin_only' using errcode = '42501'; end if;
  select * into b from public.store_day_bounds(v_store, v_day);
  return query
  with s as (
    select * from public.sales x
    where x.store_id = v_store and x.status = 'ok' and x.sold_at >= b.day_start and x.sold_at < b.day_end
  ), t as (
    select count(*)::int as n, coalesce(sum(s.total), 0) as gross,
           coalesce(sum(s.total) filter (where s.payment_method = 'cash'), 0) as cash,
           coalesce(sum(s.total) filter (where s.payment_method = 'gcash'), 0) as gcash,
           coalesce(sum(s.total) filter (where s.payment_method = 'maya'), 0) as maya,
           coalesce(sum(s.total) filter (where s.payment_method = 'utang'), 0) as utang
    from s
  ), c as (
    select coalesce(sum(i.line_cost), 0) as cost from public.sale_items i join s on s.id = i.sale_id
  ), w as (
    select coalesce(sum(k.profit), 0) as income
    from public.wallet_transactions x join public.wallet_txn_costs k on k.txn_id = x.id
    where x.store_id = v_store and x.status = 'ok' and x.created_at >= b.day_start and x.created_at < b.day_end
  ), e as (
    select coalesce(sum(x.amount), 0) as amount from public.expenses x
    where x.store_id = v_store and x.expense_date = v_day
  )
  select v_day, t.n, t.gross, c.cost, t.gross - c.cost,
         case when t.gross > 0 then round((t.gross - c.cost) / t.gross * 100, 1) end,
         t.cash, t.gcash, t.maya, t.utang, w.income, e.amount, t.gross - c.cost + w.income - e.amount
  from t, c, w, e;
end $$;

revoke execute on function public.payment_wallet(uuid, public.payment_method, uuid),
  public.post_payment_to_wallet(uuid, uuid, public.wallet_txn_type, numeric, uuid, uuid),
  public.record_wallet_txn(uuid, public.wallet_txn_type, uuid, numeric, uuid, text, text, text, boolean),
  public.void_wallet_txn(uuid),
  public.record_sale(uuid, public.payment_method, jsonb, numeric, uuid, uuid),
  public.record_utang_payment(uuid, numeric, public.payment_method, uuid),
  public.daily_summary(date)
  from public, anon, authenticated;
grant execute on function
  public.record_wallet_txn(uuid, public.wallet_txn_type, uuid, numeric, uuid, text, text, text, boolean),
  public.void_wallet_txn(uuid),
  public.record_sale(uuid, public.payment_method, jsonb, numeric, uuid, uuid),
  public.record_utang_payment(uuid, numeric, public.payment_method, uuid),
  public.daily_summary(date)
  to authenticated;
