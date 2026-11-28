-- Phase 3: sales on credit. Alone in its file: a new enum value can't be used in the
-- transaction that adds it.
alter type public.payment_method add value 'utang';
