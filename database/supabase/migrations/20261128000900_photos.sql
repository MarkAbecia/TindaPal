-- Phase 4B: product photos and gastos receipts.
-- Files live in Supabase Storage under '<store id>/<random uuid>.jpg' (the phone shrinks them first).
--   product-photos: public bucket (random names, nothing secret in a sardines photo). Anyone in the
--     store may upload (a bantay adds one to the pending product they create); only the owner
--     changes a product's photo afterwards or deletes files.
--   receipts: private, owner only (what was paid is the owner's business).

alter table public.products add column photo_path text
  constraint products_photo_path_check
  check (photo_path ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.jpg$' and split_part(photo_path, '/', 1) = store_id::text);
alter table public.expenses add column receipt_path text
  constraint expenses_receipt_path_check
  check (receipt_path ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.jpg$' and split_part(receipt_path, '/', 1) = store_id::text);

-- insert: the bantay's own pending product (products_insert policy). update: owner only
-- (products_admin_update / expenses_admin_all).
grant insert (photo_path) on public.products to authenticated;
grant update (photo_path) on public.products to authenticated;
grant update (receipt_path) on public.expenses to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('product-photos', 'product-photos', true, 1048576, array['image/jpeg']),
  ('receipts', 'receipts', false, 2097152, array['image/jpeg'])
on conflict (id) do nothing;

-- the first folder of the object name is the store id
create policy product_photos_select on storage.objects for select to authenticated
  using (bucket_id = 'product-photos'
         and (storage.foldername(name))[1] = (select public.current_store_id())::text);
create policy product_photos_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'product-photos'
              and (storage.foldername(name))[1] = (select public.current_store_id())::text);
create policy product_photos_admin_delete on storage.objects for delete to authenticated
  using (bucket_id = 'product-photos'
         and (storage.foldername(name))[1] = (select public.current_store_id())::text
         and (select public.is_admin()));

create policy receipts_admin_all on storage.objects for all to authenticated
  using (bucket_id = 'receipts'
         and (storage.foldername(name))[1] = (select public.current_store_id())::text
         and (select public.is_admin()))
  with check (bucket_id = 'receipts'
              and (storage.foldername(name))[1] = (select public.current_store_id())::text
              and (select public.is_admin()));
