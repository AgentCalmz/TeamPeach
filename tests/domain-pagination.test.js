"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");

const root=path.join(__dirname,"..");
const read=rel=>fs.readFileSync(path.join(root,rel),"utf8");
const paginationScript=read("public/js/domain-intelligence.js");

test("domain listing pagination changes pages without forcing the viewport to the top",()=>{
  const match=paginationScript.match(/function changePage\(direction\)\s*\{([\s\S]*?)\n  \}/);
  assert.ok(match,"The shared domain listing page-change handler should exist.");
  assert.match(match[1],/const nextPage=Math\.max\(1,Math\.min\(count,currentPage\+direction\)\)/);
  assert.match(match[1],/currentPage=nextPage/);
  assert.match(match[1],/renderResults\(\)/);
  assert.doesNotMatch(match[1],/scrollIntoView|scrollTo/);
});

test("Domain Intelligence and Business Radar share the corrected paginated listing",()=>{
  for(const page of [
    "public/tools/domain-intelligence/index.html",
    "public/tools/business-radar/index.html"
  ]){
    const html=read(page);
    assert.match(html,/id="di-pagination"/);
    assert.match(html,/\/js\/domain-intelligence\.js\?v=/);
  }
});
