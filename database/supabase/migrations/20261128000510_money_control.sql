-- Phase 3A: utang (customers + payments), voids, stock adjustments, expenses.
-- Balances are never stored: a customer's utang = their non-void utang sales - payments, so it
-- can't drift. Writes that move money or stock go through the functions in the next migration.

create type public.sale_status as enum ('ok', 'void');
create type public.adjustment_reason as enum ('sira', 'expired', 'nawala', 'recount');
create type public.request_status as enum ('pending', 'approved', 'rejected');
create type public.expense_category as enum
  ('kuryente', 'tubig', 'renta', 'pamasahe', 'sira_expired', 'nawala', 'iba_pa');

create table public.customers (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores (id),
  name text not null check (length(trim(name)) between 1 and 80),
  -- privacy: never the full number
  phone_last4 text check (phone_last4 ~ '^[0-9]{4}$'),
  credit_limit numeric(12,2) check (credit_limit >= 0),  -- null = no limit
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  created_by uuid references auth.users (id) default auth.uid()
);

alter table public.sales
  add column customer_id uuid references public.customers (id),
  add column status public.sale_status not null default 'ok',
  add column void_reason text check (length(void_reason) <= 200),
  add column void_requested_at timestamptz,
  add column void_requested_by uuid references auth.users (id),
  add column voided_at timestamptz,
  add column voided_by uuid references auth.users (id),
  drop constraint sales_check,
  drop constraint sales_check1,
  -- utang: nothing paid now; otherwise paid covers the total and sukli is the difference
  add constraint sales_payment_check check (
    case when payment_method = 'utang'
      then customer_id is not null and amount_paid = 0 and change_due = 0
      else amount_paid >= total and change_due = amount_paid - total end
  );

create table public.utang_payments (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores (id),
  customer_id uuid not null references public.customers (id),
  amount numeric(12,2) not null check (amount > 0),
  payment_method public.payment_method not null check (payment_method <> 'utang'),
  created_at timestamptz not null default now(),
  created_by uuid not null references auth.users (id)
);

create table public.expenses (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores (id),
  category public.expense_category not null,
  amount numeric(12,2) not null check (amount > 0),
  note text check (length(note) <= 200),
  expense_date date not null,
  -- counts against the expected cash in the kaha (Phase 3C closing)
  paid_from_drawer boolean not null default true,
  created_at timestamptz not null default now(),
  created_by uuid references auth.users (id) default auth.uid()
);

create table public.stock_adjustments (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores (id),
  product_id uuid not null references public.products (id),
  qty_change int not null check (qty_change <> 0),  -- in stock units
  reason public.adjustment_reason not null,
  note text check (length(note) <= 200),
  status public.request_status not null default 'pending',
  expense_id uuid references public.expenses (id),  -- the loss, once approved
  created_at timestamptz not null default now(),
  created_by uuid not null references auth.users (id),
  decided_at timestamptz,
  decided_by uuid references auth.users (id)
);

create index customers_store_id_created_at_idx on public.customers (store_id, created_at);
create index sales_customer_id_idx on public.sales (customer_id);
create index utang_payments_store_id_created_at_idx on public.utang_payments (store_id, created_at);
create index utang_payments_customer_id_idx on public.utang_payments (customer_id);
create index expenses_store_id_expense_date_idx on public.expenses (store_id, expense_date);
create index stock_adjustments_store_id_created_at_idx on public.stock_adjustments (store_id, created_at);
create index stock_adjustments_product_id_idx on public.stock_adjustments (product_id);
create index stock_adjustments_expense_id_idx on public.stock_adjustments (expense_id);
create index sales_void_requested_by_idx on public.sales (void_requested_by);
create index sales_voided_by_idx on public.sales (voided_by);

create trigger audit after insert or update or delete on public.customers
  for each row execute function public.audit_row('store_id');
create trigger audit after insert or update or delete on public.utang_payments
  for each row execute function public.audit_row('store_id');
create trigger audit after insert or update or delete on public.expenses
  for each row execute function public.audit_row('store_id');
create trigger audit after insert or update or delete on public.stock_adjustments
  for each row execute function public.audit_row('store_id');

-- ------------------------------------------------------------------ RLS + grants
alter table public.customers enable row level security;
alter table public.utang_payments enable row level security;
alter table public.expenses enable row level security;
alter table public.stock_adjustments enable row level security;
revoke all on public.customers, public.utang_payments, public.expenses, public.stock_adjustments
  from anon, authenticated;

-- customers: the whole store reads and adds (encoders record utang); only the admin sets a
-- credit limit or edits.
grant select on public.customers to authenticated;
grant insert (store_id, name, phone_last4, credit_limit) on public.customers to authenticated;
grant update (name, phone_last4, credit_limit, is_active) on public.customers to authenticated;
create policy customers_select on public.customers for select to authenticated
  using (store_id = (select public.current_store_id()));
create policy customers_insert on public.customers for insert to authenticated
  with check (store_id = (select public.current_store_id())
              and ((select public.is_admin()) or credit_limit is null));
create policy customers_admin_update on public.customers for update to authenticated
  using (store_id = (select public.current_store_id()) and (select public.is_admin()))
  with check (store_id = (select public.current_store_id()));

-- payments and adjustments: read by the store, written only by the functions
grant select on public.utang_payments, public.stock_adjustments to authenticated;
create policy utang_payments_select on public.utang_payments for select to authenticated
  using (store_id = (select public.current_store_id()));
create policy stock_adjustments_select on public.stock_adjustments for select to authenticated
  using (store_id = (select public.current_store_id()));

-- expenses: admin only, end to end
grant select, delete on public.expenses to authenticated;
grant insert (store_id, category, amount, note, expense_date, paid_from_drawer) on public.expenses
  to authenticated;
grant update (category, amount, note, expense_date, paid_from_drawer) on public.expenses to authenticated;
create policy expenses_admin_all on public.expenses for all to authenticated
  using (store_id = (select public.current_store_id()) and (select public.is_admin()))
  with check (store_id = (select public.current_store_id()) and (select public.is_admin()));
