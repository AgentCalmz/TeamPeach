"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const root=path.join(__dirname,"..");
const read=relative=>fs.readFileSync(path.join(root,relative),"utf8");

test("PeachInvestor page exposes three SEC research sections and clear disclosure dates",()=>{
 const page=read("public/tools/peachinvestor/index.html");
 for(const value of [
  "Institutional portfolios","Insider activity","Major ownership",
  "pi-search-input","pi-investor-results","pi-activity-results","pi-security-results","Stock ownership",
  "pi-investor-detail","pi-export-csv","pi-watch-filter","pi-refresh-feed",
  "quarter-end","not a live trading feed"
 ])assert.ok(page.toLowerCase().includes(value.toLowerCase()),"missing PeachInvestor content: "+value);
 assert.ok(page.includes('rel="canonical" href="https://teampeach.org/tools/peachinvestor/"'));
 assert.ok(page.includes("application/ld+json"));
 assert.ok(page.includes("/css/peachinvestor.css?v=3"),"updated PeachInvestor styles must bypass immutable v2 cache");
 assert.ok(page.includes("/js/peachinvestor.js?v=4"),"updated PeachInvestor script must bypass immutable v3 cache");
 assert.ok(page.includes("/css/peachinvestor.css?v=3"),"stock-search styles must bypass immutable v2 cache");
});

test("PeachInvestor browser processing uses the static public data feed, not a server API",()=>{
 const script=read("public/js/peachinvestor.js");
 assert.match(script,/raw\.githubusercontent\.com\/AgentCalmz\/TeamPeach\/peachinvestor-data\/public\/data\/peachinvestor/);
 assert.match(script,/localStorage\.setItem\("tp_peachinvestor_watchlist"/);
 assert.match(script,/function comparePortfolios/);
 assert.match(script,/function renderSecurities/);
 assert.match(script,/Show next 12 institutions/);
 assert.match(script,/Issuer ticker match/);
 assert.match(script,/Ticker matches are at issuer level/);
 assert.match(script,/securityIndexVersion/);
 assert.match(script,/securities\//);
 assert.match(script,/function exportCsv/);
 assert.match(script,/Portfolio and holding values are shown in US dollars as reported/);
 assert.doesNotMatch(script,/Form 13F values are reported in thousands/);
 assert.match(script,/No reported positions match that filter/);
 assert.match(script,/The SEC filing collector has not published its first update yet/);
 assert.match(script,/pi-refresh-feed/);
 assert.match(script,/finally\{/);
 assert.doesNotMatch(script,/innerHTML\s*=/);
 assert.doesNotMatch(script,/workers\.dev|supabase|\/api\//i);
});

test("PeachInvestor scheduled collector publishes data on its separate public branch",()=>{
 const workflow=read(".github/workflows/peachinvestor-feed.yml");
 assert.match(workflow,/cron: "2-57\/5 6-22 \* \* 1-5"/);
 assert.match(workflow,/timezone: "America\/New_York"/);
 assert.match(workflow,/workflow_dispatch/);
 assert.match(workflow,/push:\n    branches: \[main\]/);
 assert.match(workflow,/ref: peachinvestor-data/);
 assert.match(workflow,/git push origin HEAD:peachinvestor-data/);
 assert.match(workflow,/contents: write/);
 assert.doesNotMatch(workflow,/cloudflare|wrangler|render/i);
});

test("PeachInvestor collector identifies SEC filings and observes fair-access pacing",()=>{
 const collector=read("scripts/peachinvestor/update_feed.py");
 assert.match(collector,/data\.sec\.gov|www\.sec\.gov/);
 assert.match(collector,/User-Agent/);
 assert.match(collector,/REQUEST_INTERVAL_SECONDS\s*=\s*0\.13/);
 assert.match(collector,/MAX_ACTIVITIES\s*=\s*1200/);
 assert.match(collector,/13F-HR/);
 assert.match(collector,/SC 13D/);
 assert.match(collector,/SC 13G/);
 assert.match(collector,/\("4", "only", "insider", 1\)/);
});

test("PeachInvestor does not describe an unpopulated feed as a search miss",()=>{
 const script=read("public/js/peachinvestor.js");
 assert.match(script,/if\(!state\.index\.updatedAt\)message="The SEC filing collector has not published its first update yet/);
 assert.match(script,/if\(!index\.updatedAt\)setNotice\("The SEC filing collector has not published its first update yet/);
});
