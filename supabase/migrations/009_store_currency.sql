-- TeamPeach store-wide catalogue currency.
-- Run after migrations 001 through 008 in Supabase SQL Editor.
-- Every enabled currency uses two minor-unit digits, matching the current
-- price_minor / 100 storage and payment-provider amount handling.

create table if not exists public.tp_store_settings (
  id text primary key default 'store' check (id = 'store'),
  currency text not null default 'USD' check (currency ~ '^[A-Z]{3}$'),
  updated_at timestamptz not null default now()
);

insert into public.tp_store_settings (id, currency)
values ('store', 'USD')
on conflict (id) do nothing;

alter table public.tp_store_settings enable row level security;
revoke all on table public.tp_store_settings from anon, authenticated;
grant select, insert, update on table public.tp_store_settings to service_role;

-- Replace the NGN-only and USD/NGN-only checks with ISO-style three-letter
-- currency checks. The application allow-list narrows which currencies can sell.
alter table public.tp_products drop constraint if exists tp_products_currency_check;
alter table public.tp_products drop constraint if exists tp_products_currency_usd_ngn_check;
alter table public.tp_products drop constraint if exists tp_products_currency_iso_code_check;
alter table public.tp_products
  alter column currency set default 'USD',
  add constraint tp_products_currency_iso_code_check check (currency ~ '^[A-Z]{3}$');

alter table public.tp_subscription_plans drop constraint if exists tp_subscription_plans_currency_check;
alter table public.tp_subscription_plans drop constraint if exists tp_subscription_plans_currency_usd_ngn_check;
alter table public.tp_subscription_plans drop constraint if exists tp_subscription_plans_currency_iso_code_check;
alter table public.tp_subscription_plans
  alter column currency set default 'USD',
  add constraint tp_subscription_plans_currency_iso_code_check check (currency ~ '^[A-Z]{3}$');

alter table public.tp_credit_packs drop constraint if exists tp_credit_packs_currency_check;
alter table public.tp_credit_packs drop constraint if exists tp_credit_packs_currency_usd_ngn_check;
alter table public.tp_credit_packs drop constraint if exists tp_credit_packs_currency_iso_code_check;
alter table public.tp_credit_packs
  alter column currency set default 'USD',
  add constraint tp_credit_packs_currency_iso_code_check check (currency ~ '^[A-Z]{3}$');

alter table public.tp_payments drop constraint if exists tp_payments_currency_check;
alter table public.tp_payments drop constraint if exists tp_payments_currency_usd_ngn_check;
alter table public.tp_payments drop constraint if exists tp_payments_currency_iso_code_check;
alter table public.tp_payments
  alter column currency set default 'USD',
  add constraint tp_payments_currency_iso_code_check check (currency ~ '^[A-Z]{3}$');

create or replace function public.tp_change_store_currency(
  p_currency text,
  p_conversion_rate numeric
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
declare
  v_target text := upper(btrim(coalesce(p_currency, '')));
  v_current text;
  v_products integer := 0;
  v_credit_packs integer := 0;
  v_unlinked_plans integer := 0;
  v_cloned_plans integer := 0;
  v_plan record;
  v_new_slug text;
begin
  if v_target not in ('USD', 'NGN', 'EUR', 'GBP', 'GHS', 'ZAR', 'MWK', 'KES', 'TZS', 'EGP') then
    raise exception 'Unsupported store currency: %', v_target;
  end if;
  if p_conversion_rate is null or p_conversion_rate <= 0 or p_conversion_rate > 10000000 then
    raise exception 'Conversion rate must be positive and no greater than 10000000';
  end if;

  select currency into v_current
    from public.tp_store_settings
   where id = 'store'
   for update;

  if v_current is null then
    raise exception 'Store currency settings row is missing';
  end if;

  if v_current = v_target then
    return jsonb_build_object('changed', false, 'from', v_current, 'to', v_target);
  end if;

  -- Convert catalogue prices. Historical payments remain in their original currency.
  update public.tp_products
     set price_minor = round(price_minor::numeric * p_conversion_rate)::bigint,
         currency = v_target,
         updated_at = now()
   where currency = v_current;
  get diagnostics v_products = row_count;

  update public.tp_credit_packs
     set price_minor = greatest(1, round(price_minor::numeric * p_conversion_rate)::bigint),
         currency = v_target,
         updated_at = now()
   where currency = v_current;
  get diagnostics v_credit_packs = row_count;

  -- Plans linked to any subscription or payment are preserved in the old currency.
  -- A new plan is cloned for future sales, without reusing provider plan IDs.
  for v_plan in
    select p.*
      from public.tp_subscription_plans p
     where p.currency = v_current
       and (
         exists (select 1 from public.tp_subscriptions s where s.plan_id = p.id)
         or exists (select 1 from public.tp_payments pay where pay.plan_id = p.id)
       )
  loop
    v_new_slug := rtrim(left(v_plan.slug, 56), '-') || '-' || lower(v_target) || '-' ||
      left(replace(v_plan.id::text, '-', ''), 8);

    update public.tp_subscription_plans
       set active = false, updated_at = now()
     where id = v_plan.id;

    insert into public.tp_subscription_plans
      (slug, name, description, price_minor, currency, monthly_credits,
       member_discount_percent, paystack_plan_code, flutterwave_payment_plan_id,
       active, sort_order, created_at, updated_at)
    values
      (v_new_slug, v_plan.name, v_plan.description,
       greatest(1, round(v_plan.price_minor::numeric * p_conversion_rate)::bigint),
       v_target, v_plan.monthly_credits, v_plan.member_discount_percent,
       null, null, v_plan.active, v_plan.sort_order, now(), now());

    v_cloned_plans := v_cloned_plans + 1;
  end loop;

  -- Plans with no subscription/payment history can be converted in place.
  update public.tp_subscription_plans p
     set price_minor = greatest(1, round(p.price_minor::numeric * p_conversion_rate)::bigint),
         currency = v_target,
         paystack_plan_code = null,
         flutterwave_payment_plan_id = null,
         updated_at = now()
   where p.currency = v_current
     and not exists (select 1 from public.tp_subscriptions s where s.plan_id = p.id)
     and not exists (select 1 from public.tp_payments pay where pay.plan_id = p.id);
  get diagnostics v_unlinked_plans = row_count;

  update public.tp_store_settings
     set currency = v_target, updated_at = now()
   where id = 'store';

  return jsonb_build_object(
    'changed', true, 'from', v_current, 'to', v_target,
    'conversionRate', p_conversion_rate,
    'productsConverted', v_products,
    'creditPacksConverted', v_credit_packs,
    'unlinkedPlansConverted', v_unlinked_plans,
    'linkedPlansCloned', v_cloned_plans,
    'paymentHistoryChanged', false
  );
end;
$function$;

revoke all on function public.tp_change_store_currency(text, numeric) from public, anon, authenticated;
grant execute on function public.tp_change_store_currency(text, numeric) to service_role;
