-- TeamPeach platform-wide payment provider selection.
-- Run after migration 009_store_currency.sql.
-- The initial default is Flutterwave; administrators can switch providers
-- after the corresponding current-mode secret key is configured.

alter table public.tp_store_settings
  add column if not exists payment_gateway text not null default 'flutterwave';

alter table public.tp_store_settings
  drop constraint if exists tp_store_settings_payment_gateway_check;

alter table public.tp_store_settings
  add constraint tp_store_settings_payment_gateway_check
  check (payment_gateway in ('paystack', 'flutterwave'));

update public.tp_store_settings
   set payment_gateway = 'flutterwave'
 where id = 'store'
   and (payment_gateway is null or payment_gateway not in ('paystack', 'flutterwave'));
