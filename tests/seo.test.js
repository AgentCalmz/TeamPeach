"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const root=path.join(__dirname,"..");
const read=relative=>fs.readFileSync(path.join(root,relative),"utf8");
function pngCrc32(data){
 let crc=0xffffffff;
 for(const byte of data){
  crc^=byte;
  for(let bit=0;bit<8;bit++)crc=(crc&1)?(crc>>>1)^0xedb88320:crc>>>1;
 }
 return (crc^0xffffffff)>>>0;
}

const indexablePages=[
 ["public/index.html","https://teampeach.org/"],
 ["public/tools/index.html","https://teampeach.org/tools/"],
 ["public/tools/peachchat/index.html","https://teampeach.org/tools/peachchat/"],
 ["public/tools/peachbrief/index.html","https://teampeach.org/tools/peachbrief/"],
 ["public/tools/domain-intelligence/index.html","https://teampeach.org/tools/domain-intelligence/"],
 ["public/tools/peachjobs/index.html","https://teampeach.org/tools/peachjobs/"],
 ["public/tools/business-radar/index.html","https://teampeach.org/tools/business-radar/"],
 ["public/tools/domain-trend-analyzer/index.html","https://teampeach.org/tools/domain-trend-analyzer/"],
 ["public/tools/brand-protection-monitor/index.html","https://teampeach.org/tools/brand-protection-monitor/"],
 ["public/tools/domain-revival/index.html","https://teampeach.org/tools/domain-revival/"],
 ["public/tools/peachinvestor/index.html","https://teampeach.org/tools/peachinvestor/"],
 ["public/products/index.html","https://teampeach.org/products/"],
 ["public/journal/index.html","https://teampeach.org/journal/"],
 ["public/journal/what-is-an-ai-agent/index.html","https://teampeach.org/journal/what-is-an-ai-agent/"],
 ["public/journal/choosing-an-ai-tool/index.html","https://teampeach.org/journal/choosing-an-ai-tool/"],
 ["public/journal/business-tasks-worth-automating/index.html","https://teampeach.org/journal/business-tasks-worth-automating/"]
];

test("every static indexable landing page has canonical, descriptive and share metadata",()=>{
 for(const [file,canonical] of indexablePages){
  const html=read(file),head=(html.match(/<head[\s\S]*?<\/head>/i)||[])[0]||"";
  assert.match(head,/<title>[^<]{12,}<\/title>/i,file+" needs a descriptive title");
  assert.match(head,/<meta[^>]+name=["']description["'][^>]+content=["'][^"']{50,200}["']/i,file+" needs a useful meta description");
  assert.ok(head.includes('<link rel="canonical" href="'+canonical+'">'),file+" canonical mismatch");
  assert.match(head,/<meta[^>]+name=["']robots["'][^>]+content=["']index,follow/i,file+" must remain indexable");
  assert.match(head,/property=["']og:title["']/i,file+" needs Open Graph title");
  assert.match(head,/property=["']og:description["']/i,file+" needs Open Graph description");
  assert.match(head,/property=["']og:url["']/i,file+" needs Open Graph URL");
  assert.match(head,/property=["']og:image["']/i,file+" needs Open Graph image");
  assert.match(head,/name=["']twitter:card["']/i,file+" needs Twitter card metadata");
  assert.match(head,/name=["']twitter:image["']/i,file+" needs Twitter image metadata");
  assert.equal([...html.matchAll(/<h1[ >]/gi)].length,1,file+" should have one primary H1");
  const schemas=[...head.matchAll(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)];
  assert.ok(schemas.length>0,file+" needs structured data");
  for(const match of schemas)assert.doesNotThrow(()=>JSON.parse(match[1]),file+" contains invalid JSON-LD");
 }
});

test("sitemap lists canonical public pages and omits legacy, private and noindex routes",()=>{
 const sitemap=read("public/sitemap.xml"),rootSitemap=read("sitemap.xml");
 assert.equal(sitemap,rootSitemap,"root and public sitemaps should stay in sync");
 for(const [,url] of indexablePages){
  const pathOnly=url.replace("https://teampeach.org","");
  assert.ok(sitemap.includes("<loc>"+url+"</loc>"),"missing "+pathOnly);
 }
 assert.doesNotMatch(sitemap,/seo-content-brief|ai-chatbot|\/(?:api|admin|dashboard|account|login|register|verify-email|forgot-password|unsubscribe)\//i);
});

test("robots rules expose the public site to Google, Bing and OpenAI search discovery",()=>{
 for(const file of ["robots.txt","public/robots.txt"]){
  const robots=read(file);
  for(const agent of ["*","Bingbot","OAI-SearchBot","facebookexternalhit","WhatsApp"]){
   const group=robots.split(/\n(?=User-agent:)/i).find(section=>section.split("\n",1)[0]==="User-agent: "+agent);
   assert.ok(group,"missing "+agent+" group in "+file);
   assert.match(group,/Allow: \//);
   for(const route of ["/tools/","/products/","/journal/"])assert.ok(group.includes("Allow: "+route),agent+" should be allowed to crawl "+route);
   for(const route of ["/api/","/admin/","/dashboard/","/account/","/login/","/register/","/verify-email/","/forgot-password/","/unsubscribe/"])assert.ok(group.includes("Disallow: "+route),agent+" should not crawl "+route);
  }
  assert.ok(robots.includes("Sitemap: https://teampeach.org/sitemap.xml"));
 }
});

test("private utility pages stay noindex and legacy product URLs consolidate to canonical pages",()=>{
 const privatePages=[
  "public/account/index.html","public/admin/index.html","public/admin/login/index.html",
  "public/dashboard/index.html","public/dashboard/tools/index.html","public/login/index.html",
  "public/register/index.html","public/forgot-password/index.html","public/verify-email/index.html",
  "public/unsubscribe/index.html","public/assistant/index.html","public/chatbot-preview/index.html"
 ];
 for(const file of privatePages)assert.match(read(file),/name=["']robots["'] content=["']noindex,nofollow["']/i,file+" should stay out of search");
 const peachchatOld=read("public/tools/ai-chatbot/index.html");
 const peachbriefOld=read("public/tools/seo-content-brief/index.html");
 assert.match(peachchatOld,/noindex,follow/);
 assert.match(peachbriefOld,/noindex,follow/);
 assert.ok(peachchatOld.includes('rel="canonical" href="https://teampeach.org/tools/peachchat/"'));
 assert.ok(peachbriefOld.includes('rel="canonical" href="https://teampeach.org/tools/peachbrief/"'));
 const server=read("server.js");
 assert.ok(server.includes('app.get(/^\\/tools\\/ai-chatbot'));
 assert.ok(server.includes('app.get(/^\\/tools\\/seo-content-brief'));
});


test("domain intelligence prioritises new-domain discovery with transparent business signals",()=>{
 const page=read("public/tools/domain-intelligence/index.html");
 const script=read("public/js/domain-intelligence.js");
 for(const id of ["di-load-domains","di-new-search","di-tld-filter","di-signal-filter","di-explorer-results","di-pagination","di-search-form"]){
  assert.ok(page.includes('id="'+id+'"'),"missing discovery control "+id);
 }
 assert.match(page,/NEW DOMAIN EXPLORER/i);
 assert.match(page,/AI lead research/i);
 assert.match(page,/public domain discovery and lifecycle data/i);
 assert.match(page,/Business Radar/);
 assert.match(script,/\/v1\/new-domains/);
 assert.match(script,/DecompressionStream/);
 assert.match(script,/PAGE_SIZE=30/);
 assert.match(script,/\/v1\/domain\?domain=/,"the secondary exact-domain lookup should remain available");
});

test("the public tools catalogue consistently reports eight published tools",()=>{
 const page=read("public/tools/index.html");
 assert.ok(page.includes("<strong>09</strong>"));
 assert.match(page,/"numberOfItems"\s*:\s*9/);
 for(const route of [
  "/tools/peachchat/","/tools/peachbrief/","/tools/peachjobs/",
  "/tools/domain-intelligence/","/tools/business-radar/",
  "/tools/domain-trend-analyzer/","/tools/brand-protection-monitor/","/tools/domain-revival/","/tools/peachinvestor/"
 ])assert.ok(page.includes(route),"catalogue should list "+route);
});
test("all nine tool pages expose WebApplication and FAQ structured data",()=>{
 for(const slug of ["peachchat","peachbrief","peachjobs","domain-intelligence","business-radar","domain-trend-analyzer","brand-protection-monitor","domain-revival","peachinvestor"]){
  const html=read("public/tools/"+slug+"/index.html");
  const schemas=[...html.matchAll(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)];
  const graph=schemas.flatMap(match=>{const json=JSON.parse(match[1]);return json["@graph"]||[json];});
  const app=graph.find(item=>item["@type"]==="WebApplication");
  assert.ok(app,slug+" needs WebApplication schema");
  assert.ok(graph.some(item=>item["@type"]==="FAQPage"),slug+" needs FAQPage schema");
  assert.equal(app.inLanguage,"en-NG",slug+" should declare its content language");
 }
});

test("homepage metadata and answer copy describe the complete published tools collection",()=>{
 const html=read("public/index.html");
 assert.match(html,/<title>TeamPeach \| Practical AI Tools, Business Research &amp; Automation<\/title>/);
 assert.match(html,/nine TeamPeach AI and business tools/i);
 assert.match(html,/property="og:locale" content="en_NG"/);
 assert.match(html,/job discovery, domain intelligence, business research, market trends and brand protection/i);
 const schemas=[...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map(item=>JSON.parse(item[1]));
 assert.ok(schemas.some(item=>item["@type"]==="Organization"&&item.areaServed?.name==="Nigeria"));
 assert.ok(schemas.some(item=>item["@type"]==="WebSite"&&item.inLanguage==="en-NG"));
});


test("WhatsApp and social previews use one dedicated 1200x630 TeamPeach logo image",()=>{
 const shareImage="https://teampeach.org/assets/teampeach-whatsapp-v3.png";
 for(const [file] of indexablePages){
  const head=(read(file).match(/<head[\s\S]*?<\/head>/i)||[])[0]||"";
  assert.ok(head.includes('<meta property="og:image" content="'+shareImage+'">'),file+" should use the TeamPeach logo image");
  assert.ok(head.includes('<meta property="og:image:width" content="400">'),file+" should declare 1200px width");
  assert.ok(head.includes('<meta property="og:image:height" content="210">'),file+" should declare 630px height");
  assert.ok(head.includes('<meta name="twitter:image" content="'+shareImage+'">'),file+" should use the same social image");
  assert.equal((head.match(/property=["']og:image["']/gi)||[]).length,1,file+" should have one Open Graph image");
 }
 const image=fs.readFileSync(path.join(root,"public/assets/teampeach-whatsapp-v3.png"));
 assert.equal(image.subarray(0,8).toString("hex"),"89504e470d0a1a0a","share image must be a PNG");
 assert.equal(image.readUInt32BE(16),400);
 assert.ok(image.readUInt32BE(16)>=300,"WhatsApp share image must be at least 300px wide");
 assert.equal(image.readUInt32BE(20),210);
 assert.ok(image.length<20000,"the logo-only share image should stay lightweight");
 let offset=8,foundEnd=false;
 while(offset<image.length){
  const length=image.readUInt32BE(offset),type=image.subarray(offset+4,offset+8).toString("ascii"),end=offset+12+length;
  assert.ok(end<=image.length,"PNG chunk "+type+" must fit inside the file");
  assert.equal(pngCrc32(image.subarray(offset+4,offset+8+length)),image.readUInt32BE(offset+8+length),"PNG chunk "+type+" must have a valid CRC");
  offset=end;
  if(type==="IEND"){foundEnd=true;break;}
 }
 assert.equal(foundEnd,true,"PNG must include an IEND chunk");
 assert.equal(offset,image.length,"PNG must not have trailing data");
});

test("versioned static assets receive long-lived immutable caching while HTML remains revalidated",()=>{
 const server=read("server.js");
 assert.ok(server.includes('const hasVersionQuery=/[?&]v=[^&#]+/.test(requestUrl);'));
 assert.ok(server.includes("max-age=31536000, immutable"));
 assert.ok(server.includes('isHtml?"no-cache"'));
});
