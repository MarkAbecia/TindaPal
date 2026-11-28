-- Phase 4A: offline. Actions made without internet wait on the phone and are sent later with the
-- time they really happened (3 days back at most). Prices, fees and costs still come from the
-- database when they arrive (server wins). Goods or e-money that already changed hands are
-- recorded even past the stock or wallet balance, and flagged for the owner (needs_review),
-- instead of being refused. Every queued action carries a phone-made id so a retry never
-- records it twice.

alter table public.sales add column needs_review boolean not null default false;
alter table public.wallet_transactions add column needs_review boolean not null default false;
alter table public.utang_payments add column client_id uuid;
alter table public.utang_payments add constraint utang_payments_client_id_key unique (store_id, client_id);
alter table public.stock_ins add column client_id uuid;
alter table public.stock_ins add constraint stock_ins_client_id_key unique (store_id, client_id);
alter table public.stock_adjustments add column client_id uuid;
alter table public.stock_adjustments add constraint stock_adjustments_client_id_key unique (store_id, client_id);

-- a customer or expense made offline keeps the id the phone gave it (a retry then hits the key)
grant insert (id) on public.customers, public.expenses to authenticated;

-- Internal: when an action happened. null = now; refused if in the future or older than 3 days.
create function public.client_time(p_at timestamptz) returns timestamptz
language plpgsql stable set search_path = '' as $$
begin
  if p_at is null then return now(); end if;
  if p_at > now() + interval '5 minutes' or p_at < now() - interval '3 days' then
    raise exception 'stale_offline' using errcode = '22023';
  end if;
  return p_at;
end $$;

-- ------------------------------------------------------------------ post_payment_to_wallet + time
drop function public.post_payment_to_wallet(uuid, uuid, public.wallet_txn_type, numeric, uuid, uuid);
create function public.post_payment_to_wallet(
  p_store uuid, p_wallet uuid, p_type public.wallet_txn_type, p_amount numeric, p_sale uuid,
  p_payment uuid, p_at timestamptz
) returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_wallet is null or p_amount <= 0 then return; end if;
  update public.wallets w set current_balance = w.current_balance + p_amount where w.id = p_wallet;
  insert into public.wallet_transactions (store_id, wallet_id, type, amount, sale_id, utang_payment_id,
                                          created_at, created_by)
  values (p_store, p_wallet, p_type, p_amount, p_sale, p_payment, p_at, auth.uid());
end $$;

-- ------------------------------------------------------------------ record_sale
drop function public.record_sale(uuid, public.payment_method, jsonb, numeric, uuid, uuid);

create function public.record_sale(
  p_client_id uuid, p_payment public.payment_method, p_items jsonb, p_amount_paid numeric default null,
  p_customer_id uuid default null, p_wallet_id uuid default null,
  p_sold_at timestamptz default null, p_offline boolean default false
) returns table (sale_id uuid, total numeric, change_due numeric)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare
  v_store uuid := public.current_store_id();
  v_at timestamptz;
  v_allow_negative boolean;
  v_review boolean := false;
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

  v_at := public.client_time(p_sold_at);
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
      -- an offline sale already happened: the goods are gone, so record it and let the owner check
      if not p_offline then
        raise exception 'insufficient_stock' using errcode = 'P0001', detail = v_product.name;
      end if;
      v_review := true;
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
    if p_amount_paid <> round(p_amount_paid, 2) then
      raise exception 'amount_too_low' using errcode = '22023';
    end if;
    if v_paid < v_total then
      -- the price went up while the phone was offline: the server price wins, the owner checks
      if not p_offline then raise exception 'amount_too_low' using errcode = '22023'; end if;
      v_paid := v_total;
      v_review := true;
    end if;
  elsif p_payment = 'utang' then
    v_paid := 0;  -- the whole total goes on the customer's listahan
  else
    v_paid := v_total;  -- e-wallet: exact amount, no sukli
  end if;

  insert into public.sales (store_id, client_id, payment_method, customer_id, total, amount_paid,
                            change_due, sold_at, needs_review, created_by)
  values (v_store, p_client_id, p_payment, case when p_payment = 'utang' then p_customer_id end,
          v_total, v_paid, greatest(v_paid - v_total, 0), v_at, v_review, auth.uid())
  returning id into v_sale;
  insert into public.sale_items (sale_id, store_id, product_id, sold_as, qty, unit_qty, unit_price,
                                 unit_cost, line_total, line_cost)
  select v_sale, v_store, (l ->> 'product_id')::uuid, (l ->> 'sold_as')::public.sold_as,
         (l ->> 'qty')::int, (l ->> 'unit_qty')::int, (l ->> 'unit_price')::numeric,
         (l ->> 'unit_cost')::numeric, (l ->> 'qty')::int * (l ->> 'unit_price')::numeric,
         round((l ->> 'unit_qty')::int * (l ->> 'unit_cost')::numeric, 2)
  from jsonb_array_elements(v_lines) l;
  perform public.post_payment_to_wallet(v_store, v_wallet, 'sale', v_total, v_sale, null, v_at);

  return query select v_sale, v_total, greatest(v_paid - v_total, 0);
end $$;

-- ------------------------------------------------------------------ record_utang_payment
drop function public.record_utang_payment(uuid, numeric, public.payment_method, uuid);

create function public.record_utang_payment(
  p_customer_id uuid, p_amount numeric, p_payment public.payment_method default 'cash',
  p_wallet_id uuid default null, p_client_id uuid default null, p_paid_at timestamptz default null
) returns numeric  -- the balance left
language plpgsql security definer set search_path = '' as $$
declare
  v_store uuid := public.current_store_id();
  v_at timestamptz;
  v_balance numeric;
  v_wallet uuid;
  v_id uuid;
begin
  if v_store is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  perform 1 from public.utang_payments u where u.store_id = v_store and u.client_id = p_client_id;
  if found then return public.customer_balance(p_customer_id); end if;  -- sent twice

  v_at := public.client_time(p_paid_at);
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
  insert into public.utang_payments (store_id, client_id, customer_id, amount, payment_method, created_at, created_by)
  values (v_store, p_client_id, p_customer_id, p_amount, p_payment, v_at, auth.uid())
  returning id into v_id;
  perform public.post_payment_to_wallet(v_store, v_wallet, 'utang_payment', p_amount, null, v_id, v_at);
  return v_balance - p_amount;
end $$;

-- ------------------------------------------------------------------ record_wallet_txn
drop function public.record_wallet_txn(uuid, public.wallet_txn_type, uuid, numeric, uuid, text, text, text, boolean);

create function public.record_wallet_txn(
  p_client_id uuid, p_type public.wallet_txn_type, p_wallet_id uuid, p_amount numeric default null,
  p_load_product_id uuid default null, p_ref_last_digits text default null,
  p_customer_last4 text default null, p_note text default null, p_from_drawer boolean default true,
  p_created_at timestamptz default null, p_offline boolean default false
) returns table (txn_id uuid, fee numeric, balance numeric)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare
  v_store uuid := public.current_store_id();
  v_at timestamptz;
  v_review boolean := false;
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

  v_at := public.client_time(p_created_at);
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
      -- offline: the cash was already handed over; record it and let the owner check
      if not p_offline then raise exception 'reserve_insufficient' using errcode = 'P0001'; end if;
      v_review := true;
    end if;
    update public.wallets w set current_balance = w.current_balance - v_amount where w.id = v_reserve.id;
  end if;

  v_delta := case p_type
    when 'cash_in' then -v_amount when 'withdraw' then -v_amount when 'load' then -v_cost
    else v_amount end;  -- cash_out, top_up, adjust (signed)
  if v_delta < 0 and v_wallet.current_balance + v_delta < 0 and p_type <> 'adjust' then
    -- offline: the e-money was already sent in the real app
    if not p_offline or p_type = 'withdraw' then
      raise exception 'wallet_insufficient' using errcode = 'P0001';
    end if;
    v_review := true;
  end if;
  update public.wallets w set current_balance = w.current_balance + v_delta where w.id = v_wallet.id;

  insert into public.wallet_transactions (store_id, client_id, wallet_id, type, amount, fee,
    reserve_wallet_id, load_product_id, ref_last_digits, customer_last4, from_drawer, note,
    needs_review, created_at, created_by)
  values (v_store, p_client_id, v_wallet.id, p_type, v_amount, v_fee, v_reserve.id,
    case when p_type = 'load' then p_load_product_id end,
    nullif(trim(p_ref_last_digits), ''), nullif(trim(p_customer_last4), ''),
    case when p_type in ('top_up', 'withdraw') then coalesce(p_from_drawer, true) end,
    nullif(left(trim(p_note), 200), ''), v_review, v_at, auth.uid())
  returning id into v_id;
  if p_type in ('cash_in', 'cash_out', 'load') then
    insert into public.wallet_txn_costs (txn_id, store_id, cost, profit)
    values (v_id, v_store, coalesce(v_cost, 0),
            case when p_type = 'load' then v_amount - v_cost else v_fee end);
  end if;

  return query select v_id, v_fee, v_wallet.current_balance + v_delta;
end $$;

-- ------------------------------------------------------------------ record_stock_in + client id
drop function public.record_stock_in(uuid, int, numeric, text);

create function public.record_stock_in(
  p_product_id uuid, p_qty int, p_total_cost numeric, p_supplier text default null,
  p_client_id uuid default null
) returns table (stock_in_id uuid, stock_qty int)  -- no cost back: encoders call this too
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare
  v_store uuid := public.current_store_id();
  v_old_qty int;
  v_unit numeric(12,4);
  v_id uuid;
begin
  if v_store is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  return query select s.id, p.stock_qty from public.stock_ins s join public.products p on p.id = s.product_id
    where s.store_id = v_store and s.client_id = p_client_id;
  if found then return; end if;  -- sent twice

  if p_qty is null or p_qty <= 0 then raise exception 'invalid_qty' using errcode = '22023'; end if;
  if p_total_cost is null or p_total_cost < 0 or p_total_cost <> round(p_total_cost, 2) then
    raise exception 'invalid_amount' using errcode = '22023';
  end if;

  select p.stock_qty into v_old_qty from public.products p
  where p.id = p_product_id and p.store_id = v_store and p.status <> 'archived'
  for update;
  if not found then raise exception 'product_unavailable' using errcode = 'P0002'; end if;

  v_unit := round(p_total_cost / p_qty, 4);
  insert into public.product_costs as c (product_id, store_id, unit_cost)
  values (p_product_id, v_store, v_unit)
  on conflict (product_id) do update set
    -- weighted average; with no stock left (or oversold) the old cost means nothing
    unit_cost = case when v_old_qty <= 0 then v_unit
                     else round((v_old_qty * c.unit_cost + p_total_cost) / (v_old_qty + p_qty), 4) end,
    updated_at = now();

  update public.products p set stock_qty = p.stock_qty + p_qty where p.id = p_product_id;
  insert into public.stock_ins (store_id, client_id, product_id, qty, total_cost, unit_cost, supplier, created_by)
  values (v_store, p_client_id, p_product_id, p_qty, p_total_cost, v_unit, nullif(trim(p_supplier), ''), auth.uid())
  returning id into v_id;

  return query select v_id, v_old_qty + p_qty;
end $$;

-- ------------------------------------------------------------------ request_adjustment + client id
drop function public.request_adjustment(uuid, int, public.adjustment_reason, text);

create function public.request_adjustment(
  p_product_id uuid, p_qty_change int, p_reason public.adjustment_reason, p_note text default null,
  p_client_id uuid default null
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_store uuid := public.current_store_id();
  v_id uuid;
begin
  if v_store is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  select a.id into v_id from public.stock_adjustments a where a.store_id = v_store and a.client_id = p_client_id;
  if found then return v_id; end if;  -- sent twice
  if p_qty_change is null or p_qty_change = 0 or abs(p_qty_change) > 100000 then
    raise exception 'invalid_qty' using errcode = '22023';
  end if;
  perform 1 from public.products p where p.id = p_product_id and p.store_id = v_store;
  if not found then raise exception 'product_unavailable' using errcode = 'P0002'; end if;
  insert into public.stock_adjustments (store_id, client_id, product_id, qty_change, reason, note, created_by)
  values (v_store, p_client_id, p_product_id, p_qty_change, p_reason, nullif(left(trim(p_note), 200), ''), auth.uid())
  returning id into v_id;
  if public.is_admin() then perform public.decide_adjustment(v_id, true); end if;
  return v_id;
end $$;

-- ------------------------------------------------------------------ owner clears a review flag
create function public.clear_review(p_sale_id uuid default null, p_txn_id uuid default null) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_store uuid := public.current_store_id();
begin
  if not public.is_admin() then raise exception 'admin_only' using errcode = '42501'; end if;
  update public.sales s set needs_review = false where s.id = p_sale_id and s.store_id = v_store;
  update public.wallet_transactions t set needs_review = false where t.id = p_txn_id and t.store_id = v_store;
end $$;

revoke execute on function public.client_time(timestamptz),
  public.post_payment_to_wallet(uuid, uuid, public.wallet_txn_type, numeric, uuid, uuid, timestamptz),
  public.record_sale(uuid, public.payment_method, jsonb, numeric, uuid, uuid, timestamptz, boolean),
  public.record_utang_payment(uuid, numeric, public.payment_method, uuid, uuid, timestamptz),
  public.record_wallet_txn(uuid, public.wallet_txn_type, uuid, numeric, uuid, text, text, text, boolean, timestamptz, boolean),
  public.record_stock_in(uuid, int, numeric, text, uuid),
  public.request_adjustment(uuid, int, public.adjustment_reason, text, uuid),
  public.clear_review(uuid, uuid)
  from public, anon, authenticated;
grant execute on function
  public.record_sale(uuid, public.payment_method, jsonb, numeric, uuid, uuid, timestamptz, boolean),
  public.record_utang_payment(uuid, numeric, public.payment_method, uuid, uuid, timestamptz),
  public.record_wallet_txn(uuid, public.wallet_txn_type, uuid, numeric, uuid, text, text, text, boolean, timestamptz, boolean),
  public.record_stock_in(uuid, int, numeric, text, uuid),
  public.request_adjustment(uuid, int, public.adjustment_reason, text, uuid),
  public.clear_review(uuid, uuid)
  to authenticated;
