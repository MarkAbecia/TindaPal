-- Money logic. SECURITY DEFINER (they write tables clients can't), so each one scopes every
-- query to the caller's store itself. Errors raise a short key the app translates.

create function public.record_stock_in(
  p_product_id uuid, p_qty int, p_total_cost numeric, p_supplier text default null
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
  insert into public.stock_ins (store_id, product_id, qty, total_cost, unit_cost, supplier, created_by)
  values (v_store, p_product_id, p_qty, p_total_cost, v_unit, nullif(trim(p_supplier), ''), auth.uid())
  returning id into v_id;

  return query select v_id, v_old_qty + p_qty;
end $$;

-- p_items: [{"product_id": uuid, "qty": int, "as": "piece" | "pack"}]. Prices and costs come
-- from the database; anything else the phone sends is ignored.
create function public.record_sale(
  p_client_id uuid, p_payment public.payment_method, p_items jsonb, p_amount_paid numeric default null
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
  v_lines jsonb := '[]';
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
  else
    v_paid := v_total;  -- e-wallet: exact amount, no sukli
  end if;

  insert into public.sales (store_id, client_id, payment_method, total, amount_paid, change_due, created_by)
  values (v_store, p_client_id, p_payment, v_total, v_paid, v_paid - v_total, auth.uid())
  returning id into v_sale;
  insert into public.sale_items (sale_id, store_id, product_id, sold_as, qty, unit_qty, unit_price,
                                 unit_cost, line_total, line_cost)
  select v_sale, v_store, (l ->> 'product_id')::uuid, (l ->> 'sold_as')::public.sold_as,
         (l ->> 'qty')::int, (l ->> 'unit_qty')::int, (l ->> 'unit_price')::numeric,
         (l ->> 'unit_cost')::numeric, (l ->> 'qty')::int * (l ->> 'unit_price')::numeric,
         round((l ->> 'unit_qty')::int * (l ->> 'unit_cost')::numeric, 2)
  from jsonb_array_elements(v_lines) l;

  return query select v_sale, v_total, v_paid - v_total;
end $$;

-- [start, end) of a calendar day in the store's timezone (Asia/Manila)
create function public.store_day_bounds(p_store uuid, p_day date, out day_start timestamptz,
                                        out day_end timestamptz)
language sql stable security definer set search_path = '' as $$
  select (p_day::timestamp at time zone s.timezone), ((p_day + 1)::timestamp at time zone s.timezone)
  from public.stores s where s.id = p_store
$$;

create function public.store_today() returns date
language sql stable security definer set search_path = '' as $$
  select (now() at time zone s.timezone)::date from public.stores s where s.id = public.current_store_id()
$$;

create function public.daily_summary(p_day date default null)
returns table (day date, sales_count int, gross numeric, cost numeric, profit numeric,
               margin_pct numeric, cash numeric, gcash numeric, maya numeric)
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
    where x.store_id = v_store and x.sold_at >= b.day_start and x.sold_at < b.day_end
  ), t as (
    select count(*)::int as n, coalesce(sum(s.total), 0) as gross,
           coalesce(sum(s.total) filter (where s.payment_method = 'cash'), 0) as cash,
           coalesce(sum(s.total) filter (where s.payment_method = 'gcash'), 0) as gcash,
           coalesce(sum(s.total) filter (where s.payment_method = 'maya'), 0) as maya
    from s
  ), c as (
    select coalesce(sum(i.line_cost), 0) as cost from public.sale_items i join s on s.id = i.sale_id
  )
  select v_day, t.n, t.gross, c.cost, t.gross - c.cost,
         case when t.gross > 0 then round((t.gross - c.cost) / t.gross * 100, 1) end,
         t.cash, t.gcash, t.maya
  from t, c;
end $$;

create function public.top_products(p_day date default null, p_limit int default 5)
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
  where s.store_id = v_store and s.sold_at >= b.day_start and s.sold_at < b.day_end
  group by p.id, p.name
  order by 5 desc, 4 desc
  limit least(greatest(coalesce(p_limit, 5), 1), 50);
end $$;

-- The one number an encoder sees on the Ulat tab.
create function public.today_sales_count() returns int
language sql stable security definer set search_path = '' as $$
  select count(*)::int
  from public.sales s, public.store_day_bounds(public.current_store_id(), public.store_today()) b
  where s.store_id = public.current_store_id() and s.sold_at >= b.day_start and s.sold_at < b.day_end
$$;

revoke execute on function public.record_stock_in(uuid, int, numeric, text),
  public.record_sale(uuid, public.payment_method, jsonb, numeric),
  public.store_day_bounds(uuid, date), public.store_today(), public.daily_summary(date),
  public.top_products(date, int), public.today_sales_count()
  from public, anon, authenticated;
grant execute on function public.record_stock_in(uuid, int, numeric, text),
  public.record_sale(uuid, public.payment_method, jsonb, numeric),
  public.store_today(), public.daily_summary(date), public.top_products(date, int),
  public.today_sales_count()
  to authenticated;
