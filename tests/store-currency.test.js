"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const root=path.resolve(__dirname,"..");
const read=file=>fs.readFileSync(path.join(root,file),"utf8");
const migration=read("supabase/migrations/009_store_currency.sql");
const server=read("server.js");

test("store currency migration creates a protected singleton setting",()=>{
 assert.match(migration,/create table if not exists public\.tp_store_settings/i);
 assert.match(migration,/values \('store', 'USD'\)/i);
 assert.match(migration,/enable row level security/i);
 assert.match(migration,/grant select, insert, update on table public\.tp_store_settings to service_role/i);
});

test("currency conversion updates catalogue prices but preserves payment history and linked plan records",()=>{
 assert.match(migration,/for update/i);
 assert.match(migration,/round\(price_minor::numeric \* p_conversion_rate\)/i);
 assert.match(migration,/exists \(select 1 from public\.tp_subscriptions/i);
 assert.match(migration,/exists \(select 1 from public\.tp_payments/i);
 assert.match(migration,/linkedPlansCloned/i);
 assert.match(migration,/paystack_plan_code, flutterwave_payment_plan_id,[\s\S]*?null, null/i);
 assert.doesNotMatch(migration,/update public\.tp_payments/i);
 assert.match(migration,/revoke all on function public\.tp_change_store_currency/i);
});

test("admin currency route validates rates and delegates the conversion to the database",()=>{
 assert.match(server,/app\.get\("\/api\/admin\/commerce\/settings"/);
 assert.match(server,/app\.patch\("\/api\/admin\/commerce\/settings"/);
 assert.match(server,/db\.rpc\("tp_change_store_currency"/);
 assert.match(server,/conversionRate<=0/);
 assert.match(server,/supportsGatewayCurrency/);
 assert.match(server,/PAYMENT_MINIMUM_NOT_MET/);
});

test("admin and public catalogues use the selected currency and hide unsupported checkout gateways",()=>{
 const admin=read("public/admin/index.html");
 const adminJs=read("public/js/admin-commerce.js");
 const products=read("public/js/catalog.js");
 const billing=read("public/js/commerce.js");
 assert.match(admin,/admin-store-currency-select/);
 assert.match(admin,/name="conversionRate"/);
 assert.match(adminJs,/priceAmount/);
 assert.match(adminJs,/admin\/commerce\/settings/);
 assert.match(adminJs,/data-store-currency-label/);
 assert.match(products,/p\.availableGateways\|\|\{\}/);
 assert.match(billing,/p\.availableGateways\|\|g/);
});
