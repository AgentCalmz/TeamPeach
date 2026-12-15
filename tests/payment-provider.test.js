"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const root=path.resolve(__dirname,"..");
const read=file=>fs.readFileSync(path.join(root,file),"utf8");

test("payment provider selection is a protected, persistent store setting",()=>{
 const migration=read("supabase/migrations/010_payment_provider.sql");
 const server=read("server.js");
 assert.match(migration,/add column if not exists payment_gateway text not null default 'flutterwave'/i);
 assert.match(migration,/check \(payment_gateway in \('paystack', 'flutterwave'\)\)/i);
 assert.match(server,/select\("id,currency,payment_gateway,updated_at"\)/);
 assert.match(server,/app\.patch\("\/api\/admin\/commerce\/payment-provider"/);
 assert.match(server,/payment_gateway:gateway/);
 assert.match(server,/if\(!paymentReady\(gateway\)\)/);
});

test("checkout always uses the administrator-selected provider instead of a browser-supplied gateway",()=>{
 const server=read("server.js");
 const start=server.indexOf('app.post("/api/commerce/checkout"');
 const end=server.indexOf('app.post("/api/commerce/verify-payment"',start);
 const checkout=server.slice(start,end);
 assert.match(checkout,/getStoreSettingsRow\(\),gateway=String\(storeSettings\.payment_gateway/);
 assert.doesNotMatch(checkout,/body\.gateway/);
 assert.match(checkout,/paymentReady\(gateway\)/);
 assert.match(checkout,/supportsGatewayCurrency\(gateway,currency\)/);
 assert.doesNotMatch(checkout,/Choose Paystack or Flutterwave/);
});

test("customer catalogue and billing show a single provider-neutral checkout action",()=>{
 const catalog=read("public/js/catalog.js");
 const billing=read("public/js/commerce.js");
 const server=read("server.js");
 for(const source of [catalog,billing]){
  assert.match(source,/Continue to secure checkout/);
  assert.doesNotMatch(source,/Pay with (?:Paystack|Flutterwave)|Pay with \+label/);
  assert.match(source,/checkoutButton\(/);
  assert.doesNotMatch(source,/gatewayButtons\(/);
  assert.doesNotThrow(()=>new Function(source));
 }
 assert.match(server,/checkoutAvailable:Boolean\(gateway/);
 assert.match(server,/products:\(products\.data\|\|\[\]\)\.map\(row=>publicProduct\(row,gateway\)\)/);
});

test("administrator can review readiness and select the configured provider",()=>{
 const html=read("public/admin/index.html");
 const admin=read("public/js/admin-commerce.js");
 const server=read("server.js");
 assert.match(html,/id="admin-payment-provider-form"/);
 assert.match(html,/id="admin-payment-provider-select"/);
 assert.match(admin,/admin\/commerce\/payment-provider/);
 assert.match(admin,/paymentGateways/);
 assert.match(admin,/Sync selected provider/);
 assert.match(server,/PAYMENT_PROVIDER_CURRENCY_UNSUPPORTED/);
});
