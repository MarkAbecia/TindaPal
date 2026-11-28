-- Phase 2: products, costs (admin only), stock-ins, sales. Stock and costs change only through the
-- SECURITY DEFINER functions in the next migration, never by direct client writes.

create type public.product_status as enum ('active', 'pending', 'archived');
create type public.payment_method as enum ('cash', 'gcash', 'maya');
create type public.sold_as as enum ('piece', 'pack');

alter table public.categories add constraint categories_id_store_key unique (id, store_id);

create table public.products (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores (id),
  category_id uuid,
  name text not null check (length(trim(name)) between 1 and 100),
  barcode text check (length(barcode) between 1 and 64),
  -- stock is counted in this smallest selling unit (piraso, sachet, 1/4 kilo...)
  unit text not null default 'piraso' check (length(trim(unit)) between 1 and 30),
  pack_name text check (length(trim(pack_name)) between 1 and 30),  -- kaha, tie, pack...
  pack_size int check (pack_size >= 2),
  price numeric(12,2) check (price >= 0),           -- per unit; null while pending
  pack_price numeric(12,2) check (pack_price >= 0),
  stock_qty int not null default 0,
  low_stock_at int not null default 5 check (low_stock_at >= 0),
  status public.product_status not null default 'active',
  created_at timestamptz not null default now(),
  created_by uuid references auth.users (id) default auth.uid(),
  foreign key (category_id, store_id) references public.categories (id, store_id),
  unique (store_id, barcode),
  constraint active_has_price check (status <> 'active' or price is not null),
  constraint pack_price_needs_size check (pack_price is null or pack_size is not null)
);

-- Weighted average cost per unit. Kept apart from products so RLS can hide it from encoders.
-- 4 decimals: averaging gives centavo fractions; rounding them each stock-in would drift.
create table public.product_costs (
  product_id uuid primary key references public.products (id),
  store_id uuid not null references public.stores (id),
  unit_cost numeric(12,4) not null check (unit_cost >= 0),
  updated_at timestamptz not null default now()
);

create table public.stock_ins (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores (id),
  product_id uuid not null references public.products (id),
  qty int not null check (qty > 0),                        -- in units
  total_cost numeric(12,2) not null check (total_cost >= 0),
  unit_cost numeric(12,4) not null check (unit_cost >= 0),
  supplier text check (length(supplier) <= 100),
  created_at timestamptz not null default now(),
  created_by uuid not null references auth.users (id)
);

create table public.sales (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores (id),
  -- generated on the phone: a double tap (or an offline retry later) can't record the sale twice
  client_id uuid not null,
  payment_method public.payment_method not null,
  total numeric(12,2) not null check (total >= 0),
  amount_paid numeric(12,2) not null check (amount_paid >= total),
  change_due numeric(12,2) not null check (change_due = amount_paid - total),
  sold_at timestamptz not null default now(),
  created_by uuid not null references auth.users (id),
  unique (store_id, client_id)
);

-- Price and cost are snapshots: later price changes or stock-ins never rewrite past profit.
create table public.sale_items (
  id uuid primary key default gen_random_uuid(),
  sale_id uuid not null references public.sales (id),
  store_id uuid not null references public.stores (id),
  product_id uuid not null references public.products (id),
  sold_as public.sold_as not null,
  qty int not null check (qty > 0),                         -- pieces or packs, as sold
  unit_qty int not null check (unit_qty > 0),               -- in stock units
  unit_price numeric(12,2) not null check (unit_price >= 0), -- per piece or per pack
  unit_cost numeric(12,4) not null check (unit_cost >= 0),   -- per stock unit
  line_total numeric(12,2) not null check (line_total >= 0),
  line_cost numeric(12,2) not null check (line_cost >= 0)
);

create index products_store_id_created_at_idx on public.products (store_id, created_at);
create index products_category_id_idx on public.products (category_id, store_id);
create index product_costs_store_id_idx on public.product_costs (store_id);
create index stock_ins_store_id_created_at_idx on public.stock_ins (store_id, created_at);
create index stock_ins_product_id_idx on public.stock_ins (product_id);
create index sales_store_id_sold_at_idx on public.sales (store_id, sold_at);
create index sale_items_sale_id_idx on public.sale_items (sale_id);
create index sale_items_store_id_idx on public.sale_items (store_id);
create index sale_items_product_id_idx on public.sale_items (product_id);

-- Audit. A stock_qty-only change on a product is already logged by its sale / stock-in row.
create trigger audit after insert or delete on public.products
  for each row execute function public.audit_row('store_id');
create trigger audit_update after update on public.products
  for each row when ((to_jsonb(old) - 'stock_qty') is distinct from (to_jsonb(new) - 'stock_qty'))
  execute function public.audit_row('store_id');
create trigger audit after insert or update or delete on public.product_costs
  for each row execute function public.audit_row('store_id');
create trigger audit after insert or update or delete on public.stock_ins
  for each row execute function public.audit_row('store_id');
create trigger audit after insert or update or delete on public.sales
  for each row execute function public.audit_row('store_id');
create trigger audit after insert or update or delete on public.sale_items
  for each row execute function public.audit_row('store_id');

-- ------------------------------------------------------------------ RLS + grants
alter table public.products enable row level security;
alter table public.product_costs enable row level security;
alter table public.stock_ins enable row level security;
alter table public.sales enable row level security;
alter table public.sale_items enable row level security;

revoke all on public.products, public.product_costs, public.stock_ins, public.sales,
  public.sale_items from anon, authenticated;

-- products: everyone in the store reads (selling price is not secret). stock_qty is never
-- client-writable. Encoders may only suggest a product: pending, without prices.
grant select on public.products to authenticated;
grant insert (store_id, category_id, name, barcode, unit, pack_name, pack_size, price, pack_price,
              low_stock_at, status) on public.products to authenticated;
grant update (category_id, name, barcode, unit, pack_name, pack_size, price, pack_price,
              low_stock_at, status) on public.products to authenticated;

create policy products_select on public.products for select to authenticated
  using (store_id = (select public.current_store_id()));
create policy products_insert on public.products for insert to authenticated
  with check (
    store_id = (select public.current_store_id())
    and ((select public.is_admin())
         or (status = 'pending' and price is null and pack_price is null))
  );
create policy products_admin_update on public.products for update to authenticated
  using (store_id = (select public.current_store_id()) and (select public.is_admin()))
  with check (store_id = (select public.current_store_id()));

-- costs, stock-ins and sale lines (cost + profit): admin read only.
grant select on public.product_costs, public.stock_ins, public.sale_items to authenticated;
create policy product_costs_admin_select on public.product_costs for select to authenticated
  using (store_id = (select public.current_store_id()) and (select public.is_admin()));
create policy stock_ins_admin_select on public.stock_ins for select to authenticated
  using (store_id = (select public.current_store_id()) and (select public.is_admin()));
create policy sale_items_admin_select on public.sale_items for select to authenticated
  using (store_id = (select public.current_store_id()) and (select public.is_admin()));

-- sales headers (totals, payment type; no cost): the whole store.
grant select on public.sales to authenticated;
create policy sales_select on public.sales for select to authenticated
  using (store_id = (select public.current_store_id()));
