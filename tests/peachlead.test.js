"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),root=path.join(__dirname,"..");
const read=p=>fs.readFileSync(path.join(root,p),"utf8");
test("PeachLead is admin-gated and absent from public tool catalogue",()=>{
 const server=read("server.js"),page=read("public/admin/peachlead/index.html"),admin=read("public/admin/index.html"),catalog=read("public/tools/index.html");
 assert.ok(server.includes("app.get(/^\\/admin\\/peachlead$/"));
 assert.doesNotMatch(server,/app\.get\("\/admin\/peachlead",/);
 assert.match(server,/app\.get\("\/admin\/peachlead\/",authenticated,isAdmin/);assert.match(server,/app\.get\("\/admin\/peachlead\/index\.html",authenticated,isAdmin/);
 assert.match(server,/app\.get\("\/api\/admin\/peachlead\/status",authenticated,isAdmin/);
 assert.match(server,/app\.post\("\/api\/admin\/peachlead\/search",csrf,authLimit,authenticated,isAdmin/);
 assert.match(server,/app\.post\("\/api\/admin\/peachlead\/website-to-leads",csrf,authLimit,authenticated,isAdmin/);
 assert.match(page,/noindex,nofollow/);assert.match(admin,/admin\/peachlead/);assert.doesNotMatch(catalog,/PeachLead/);
});
test("PeachLead uses server-side keyless Tavily and existing TeamPeach AI credits",()=>{
 const server=read("server.js"),client=read("public/js/peachlead.js");
 assert.match(server,/X-Tavily-Access-Mode/);assert.match(server,/TAVILY_API_KEY/);assert.match(server,/tp_credit_balance/);assert.match(server,/tp_credit_apply/);
 assert.match(server,/searchConfigured:Boolean\(String\(process\.env\.TAVILY_API_KEY/);assert.match(server,/await peachLeadDebit\(q\.user\.id/);
 assert.doesNotMatch(client,/DEEPSEEK_API_KEY|TAVILY_API_KEY|api\.deepseek\.com|api\.tavily\.com/);
 assert.doesNotThrow(()=>new Function(client));
});

test("Website-to-lead separates seller offers and qualifies actual operating businesses",()=>{
 const server=read("server.js"),client=read("public/js/peachlead.js"),page=read("public/admin/peachlead/index.html");
 assert.match(server,/peachLeadReadSellerSite\(website\)/);
 assert.match(server,/Extract up to four DISTINCT commercial products or services/);
 assert.match(server,/ONE narrow search query to find operating organisations/);
 assert.match(server,/matchedOffers/);
 assert.match(server,/companyName:host/);
 assert.match(server,/const candidates=enriched\.items\.filter/);
 assert.match(server,/fitScore<70/);
 assert.match(server,/results:qualified/);
 assert.match(server,/researchLinks=offerings\.map/);
 assert.match(server,/they do not supply advertiser records to this lead list/);
 assert.match(client,/offerFocus:f\.get\("offerFocus"\)/);
 assert.match(client,/links\(d\.researchLinks\|\|\[\]\)/);
 assert.match(client,/item\.fitScore\+"\/100 fit"/);
 assert.match(page,/name="offerFocus"/);
 assert.match(page,/not advertiser records and are not included as discovered leads/);
});

test("PeachLead saves leads locally and labels advertising links as manual research",()=>{
 const server=read("server.js"),client=read("public/js/peachlead.js"),page=read("public/admin/peachlead/index.html");
 assert.match(client,/localStorage\.setItem/);assert.match(client,/peachlead-prospects\.csv/);
 assert.match(server,/facebook\.com\/ads\/library/);assert.match(server,/adstransparency\.google\.com/);
 assert.match(page,/peachlead-basic-form/);assert.match(page,/peachlead-website-form/);
 assert.match(page,/Optional manual research by product/);
});