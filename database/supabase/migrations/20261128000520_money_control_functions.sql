-- Phase 3A functions. Same rules as the sales functions: SECURITY DEFINER, every query scoped to
-- current_store_id(), amounts from the database, short error keys for the app.

-- ------------------------------------------------------------------ utang balances
-- Internal: a customer's balance (non-void utang sales - payments). Callers lock the customer.
create function public.customer_balance(p_customer uuid) returns numeric
language sql stable security definer set search_path = '' as $$
  select coalesce((select sum(s.total) from public.sales s
                   where s.customer_id = p_customer and s.payment_method = 'utang' and s.status = 'ok'), 0)
       - coalesce((select sum(p.amount) from public.utang_payments p where p.customer_id = p_customer), 0)
$$;

-- For the Utang tab (SECURITY INVOKER: RLS applies). Payments settle the oldest utang first, so
-- oldest_unpaid_at is the first utang sale not yet covered by everything paid so far.
create function public.customer_balances()
returns table (id uuid, name text, phone_last4 text, credit_limit numeric, balance numeric,
               oldest_unpaid_at timestamptz)
language sql stable set search_path = '' as $$
  with u as (
    select s.customer_id, s.sold_at, s.total,
           sum(s.total) over (partition by s.customer_id order by s.sold_at, s.id) as running
    from public.sales s where s.payment_method = 'utang' and s.status = 'ok'
  ), p as (
    select x.customer_id, sum(x.amount) as paid from public.utang_payments x group by x.customer_id
  )
  select c.id, c.name, c.phone_last4, c.credit_limit,
         coalesce((select sum(u.total) from u where u.customer_id = c.id), 0) - coalesce(p.paid, 0),
         (select min(u.sold_at) from u where u.customer_id = c.id and u.running > coalesce(p.paid, 0))
  from public.customers c left join p on p.customer_id = c.id
  where c.is_active
  order by 5 desc, c.name
$$;

create function public.record_utang_payment(
  p_customer_id uuid, p_amount numeric, p_payment public.payment_method default 'cash'
) returns numeric  -- the balance left
language plpgsql security definer set search_path = '' as $$
declare
  v_store uuid := public.current_store_id();
  v_balance numeric;
begin
  if v_store is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  if p_amount is null or p_amount <= 0 or p_amount <> round(p_amount, 2) then
    raise exception 'invalid_amount' using errcode = '22023';
  end if;
  if p_payment is null or p_payment = 'utang' then raise exception 'invalid_payment' using errcode = '22023'; end if;
  perform 1 from public.customers c where c.id = p_customer_id and c.store_id = v_store for update;
  if not found then raise exception 'customer_unavailable' using errcode = 'P0002'; end if;

  v_balance := public.customer_balance(p_customer_id);
  if p_amount > v_balance then raise exception 'payment_exceeds_balance' using errcode = 'P0001'; end if;
  insert into public.utang_payments (store_id, customer_id, amount, payment_method, created_by)
  values (v_store, p_customer_id, p_amount, p_payment, auth.uid());
  return v_balance - p_amount;
end $$;

-- ------------------------------------------------------------------ record_sale (+ utang)
drop function public.record_sale(uuid, public.payment_method, jsonb, numeric);

create function public.record_sale(
  p_client_id uuid, p_payment public.payment_method, p_items jsonb, p_amount_paid numeric default null,
  p_customer_id uuid default null
) returns table (sale_id uuid, total numeric, change_due numeric)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare
  v_store uuid := public.current_store_id();
  v_allow_negative boolean;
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

  return query select v_sale, v_total, greatest(v_paid - v_total, 0);
end $$;

-- ------------------------------------------------------------------ voids
-- Anyone in the store may ask; only the admin voids.
create function public.request_void(p_sale_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if public.current_store_id() is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  update public.sales s
  set void_requested_at = now(), void_requested_by = auth.uid(),
      void_reason = nullif(left(trim(p_reason), 200), '')
  where s.id = p_sale_id and s.store_id = public.current_store_id() and s.status = 'ok';
  if not found then raise exception 'sale_unavailable' using errcode = 'P0002'; end if;
end $$;

create function public.reject_void(p_sale_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'admin_only' using errcode = '42501'; end if;
  update public.sales s set void_requested_at = null, void_requested_by = null, void_reason = null
  where s.id = p_sale_id and s.store_id = public.current_store_id() and s.status = 'ok';
  if not found then raise exception 'sale_unavailable' using errcode = 'P0002'; end if;
end $$;

-- Puts the stock back at the cost it left with (re-averaged) and drops the sale from reports.
create function public.void_sale(p_sale_id uuid, p_reason text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_store uuid := public.current_store_id();
  v_sale public.sales;
  v_item record;
  v_stock int;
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

-- ------------------------------------------------------------------ stock adjustments
create function public.decide_adjustment(p_adjustment_id uuid, p_approve boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_store uuid := public.current_store_id();
  v_adj public.stock_adjustments;
  v_product public.products;
  v_cost numeric;
  v_expense uuid;
begin
  if not public.is_admin() then raise exception 'admin_only' using errcode = '42501'; end if;
  select * into v_adj from public.stock_adjustments a
  where a.id = p_adjustment_id and a.store_id = v_store and a.status = 'pending' for update;
  if not found then raise exception 'adjustment_unavailable' using errcode = 'P0002'; end if;

  if p_approve then
    select * into v_product from public.products p where p.id = v_adj.product_id for update;
    if v_product.stock_qty + v_adj.qty_change < 0
       and not (select st.allow_negative_stock from public.stores st where st.id = v_store) then
      raise exception 'insufficient_stock' using errcode = 'P0001', detail = v_product.name;
    end if;
    update public.products p set stock_qty = p.stock_qty + v_adj.qty_change where p.id = v_product.id;

    -- a loss is an expense at today's average cost, so net profit shows it
    if v_adj.qty_change < 0 then
      select c.unit_cost into v_cost from public.product_costs c where c.product_id = v_product.id;
      if round(-v_adj.qty_change * coalesce(v_cost, 0), 2) > 0 then
        insert into public.expenses (store_id, category, amount, note, expense_date, paid_from_drawer, created_by)
        values (v_store,
                case when v_adj.reason in ('sira', 'expired') then 'sira_expired' else 'nawala' end::public.expense_category,
                round(-v_adj.qty_change * v_cost, 2),
                left(v_product.name || ' x' || (-v_adj.qty_change), 200),
                public.store_today(), false, auth.uid())
        returning id into v_expense;
      end if;
    end if;
  end if;

  update public.stock_adjustments a
  set status = case when p_approve then 'approved' else 'rejected' end::public.request_status,
      decided_at = now(), decided_by = auth.uid(), expense_id = v_expense
  where a.id = p_adjustment_id;
end $$;

-- Encoders ask; an admin's own adjustment is approved at once.
create function public.request_adjustment(
  p_product_id uuid, p_qty_change int, p_reason public.adjustment_reason, p_note text default null
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_store uuid := public.current_store_id();
  v_id uuid;
begin
  if v_store is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  if p_qty_change is null or p_qty_change = 0 or abs(p_qty_change) > 100000 then
    raise exception 'invalid_qty' using errcode = '22023';
  end if;
  perform 1 from public.products p where p.id = p_product_id and p.store_id = v_store;
  if not found then raise exception 'product_unavailable' using errcode = 'P0002'; end if;
  insert into public.stock_adjustments (store_id, product_id, qty_change, reason, note, created_by)
  values (v_store, p_product_id, p_qty_change, p_reason, nullif(left(trim(p_note), 200), ''), auth.uid())
  returning id into v_id;
  if public.is_admin() then perform public.decide_adjustment(v_id, true); end if;
  return v_id;
end $$;

-- ------------------------------------------------------------------ reports (void-aware)
drop function public.daily_summary(date);

create function public.daily_summary(p_day date default null)
returns table (day date, sales_count int, gross numeric, cost numeric, profit numeric,
               margin_pct numeric, cash numeric, gcash numeric, maya numeric, utang numeric,
               expenses numeric, net_profit numeric)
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
  ), e as (
    select coalesce(sum(x.amount), 0) as amount from public.expenses x
    where x.store_id = v_store and x.expense_date = v_day
  )
  select v_day, t.n, t.gross, c.cost, t.gross - c.cost,
         case when t.gross > 0 then round((t.gross - c.cost) / t.gross * 100, 1) end,
         t.cash, t.gcash, t.maya, t.utang, e.amount, t.gross - c.cost - e.amount
  from t, c, e;
end $$;

create or replace function public.top_products(p_day date default null, p_limit int default 5)
returns table (product_id uuid, name text, unit_qty bigint, revenue numeric, profit numeric)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
declare
  v_store uuid := public.current_store_id();
  b record;
begin
  if not public.is_admin() then raise exception 'admin_only' using errcode = '42501'; end if;
  select * into b from public.store_day_bounds(v_store, coalesce(p_day, public.store_today()));
  return query
  select p.id, p.name, sum(i.unit_qty)::bigint, sum(i.line_total), sum(i.line_total - i.line_cost)
  from public.sale_items i
  join public.sales s on s.id = i.sale_id
  join public.products p on p.id = i.product_id
  where s.store_id = v_store and s.status = 'ok' and s.sold_at >= b.day_start and s.sold_at < b.day_end
  group by p.id, p.name
  order by 5 desc, 4 desc
  limit least(greatest(coalesce(p_limit, 5), 1), 50);
end $$;

create or replace function public.today_sales_count() returns int
language sql stable security definer set search_path = '' as $$
  select count(*)::int
  from public.sales s, public.store_day_bounds(public.current_store_id(), public.store_today()) b
  where s.store_id = public.current_store_id() and s.status = 'ok'
    and s.sold_at >= b.day_start and s.sold_at < b.day_end
$$;

revoke execute on function public.customer_balance(uuid), public.customer_balances(),
  public.record_utang_payment(uuid, numeric, public.payment_method),
  public.record_sale(uuid, public.payment_method, jsonb, numeric, uuid),
  public.request_void(uuid, text), public.reject_void(uuid), public.void_sale(uuid, text),
  public.decide_adjustment(uuid, boolean),
  public.request_adjustment(uuid, int, public.adjustment_reason, text),
  public.daily_summary(date)
  from public, anon, authenticated;
grant execute on function public.customer_balances(),
  public.record_utang_payment(uuid, numeric, public.payment_method),
  public.record_sale(uuid, public.payment_method, jsonb, numeric, uuid),
  public.request_void(uuid, text), public.reject_void(uuid), public.void_sale(uuid, text),
  public.decide_adjustment(uuid, boolean),
  public.request_adjustment(uuid, int, public.adjustment_reason, text),
  public.daily_summary(date)
  to authenticated;
