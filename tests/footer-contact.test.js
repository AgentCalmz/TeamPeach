"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const root=path.join(__dirname,"..");
const read=rel=>fs.readFileSync(path.join(root,rel),"utf8");

test("all TeamPeach footer layouts expose the clickable public contact email",()=>{
  for(const file of [
    "public/js/main.js",
    "public/js/auth.js",
    "public/js/dashboard.js",
    "public/js/admin-shell.js",
    "public/js/admin-login.js"
  ]){
    const source=read(file);
    assert.match(source,/mailto:contact@teampeach\.org/,file+" should add the contact mailto link");
    assert.match(source,/contact@teampeach\.org/,file+" should display the contact address");
    assert.match(source,/data-teampeach-contact/,file+" should avoid duplicate links");
  }
  const unsubscribe=read("public/unsubscribe/index.html");
  assert.match(unsubscribe,/href="mailto:contact@teampeach\.org"/);
});

test("contact footer script references are cache-busted on key page types",()=>{
  assert.match(read("public/index.html"),/js\/main\.js\?v=4/);
  assert.match(read("public/login/index.html"),/\/js\/auth\.js\?v=5/);
  assert.match(read("public/dashboard/index.html"),/\/js\/dashboard\.js\?v=6/);
  assert.match(read("public/admin/login/index.html"),/\/js\/admin-login\.js\?v=2/);
});
