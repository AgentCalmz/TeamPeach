"use strict";
(function(){
 const $=selector=>document.querySelector(selector),basic=$("#peachlead-basic-form"),website=$("#peachlead-website-form"),feedback=$("#peachlead-feedback"),tbody=$("#peachlead-results"),storeKey="teampeach:peachlead:leads:v1";
 let token="",leads=[],busy=false;
 const safeUrl=value=>{try{const u=new URL(value);return ["http:","https:"].includes(u.protocol)?u.href:"";}catch(_){return"";}};
 const csv=value=>{let text=String(value??"");if(/^[\s\u0000-\u001f]*[=+\-@]/.test(text))text="'"+text;return '"'+text.replace(/"/g,'""')+'"';};
 function say(message,state){feedback.textContent=message||"";feedback.dataset.state=state||"";}
 function save(){try{localStorage.setItem(storeKey,JSON.stringify(leads.slice(0,400)));}catch(_){say("Browser storage is full. Export your leads and clear older records.","error");}}
 function render(){
  $("#peachlead-result-count").textContent=leads.length;$("#peachlead-export").disabled=!leads.length;
  if(!leads.length){tbody.innerHTML='<tr><td colspan="5" class="peachlead-empty">No qualified businesses saved yet. Run a discovery search to get started.</td></tr>';return;}
  tbody.replaceChildren();
  for(const item of leads){
   const row=document.createElement("tr"),cell=(v,cls)=>{const td=document.createElement("td");if(cls){const el=document.createElement("div");el.className=cls;el.textContent=v||"—";td.append(el);}else td.textContent=v||"—";row.append(td);return td;};
   const company=cell(item.companyName,"peachlead-company");
   const details=document.createElement("span");details.className="peachlead-muted";
   details.textContent=[item.targetOffer,item.companyType,item.industry,item.location].filter(Boolean).join(" · ");
   company.append(details);
   const site=cell(""),link=document.createElement("a");link.href=safeUrl(item.website)||safeUrl(item.sourceUrl);link.target="_blank";link.rel="noopener noreferrer";link.textContent=item.website||item.sourceUrl||"Open";site.append(link);
   const src=document.createElement("span");src.className="peachlead-muted";src.textContent=item.source||"Public business website";site.append(src);
   const contacts=cell("");
   if(item.publicEmail){const a=document.createElement("a");a.href="mailto:"+item.publicEmail;a.textContent=item.publicEmail;contacts.append(a);}
   if(item.businessPhone){const p=document.createElement("span");p.className="peachlead-muted";p.textContent=item.businessPhone;contacts.append(p);}
   if(item.contactPage){const a=document.createElement("a");a.href=safeUrl(item.contactPage);a.target="_blank";a.rel="noopener noreferrer";a.className="peachlead-muted";a.textContent="Contact page";contacts.append(a);}
   if(!item.publicEmail&&!item.businessPhone&&!item.contactPage)contacts.textContent="No public business contact found";
   const score=cell(""),badge=document.createElement("span");badge.className="peachlead-score"+(Number(item.fitScore)>=80?" peachlead-score-high":"");badge.textContent=item.fitScore!=null?item.fitScore+"/100 fit":item.searchRelevance!=null?"Search match only":"Not scored";score.append(badge);
   if(item.whyRelevant){const reason=document.createElement("span");reason.className="peachlead-muted";reason.textContent=item.whyRelevant;score.append(reason);}
   const action=cell(""),open=document.createElement("button");open.type="button";open.className="peachlead-row-action";open.textContent="Open";open.addEventListener("click",()=>{const url=safeUrl(item.website)||safeUrl(item.sourceUrl);if(url)window.open(url,"_blank","noopener");});action.append(open);
   tbody.append(row);
  }
 }
 async function csrf(){if(token)return token;const r=await fetch("/api/csrf",{credentials:"same-origin",cache:"no-store"}),d=await r.json().catch(()=>({}));if(!r.ok||!d.token)throw new Error(d.message||"Could not prepare a secure request.");token=d.token;return token;}
 async function post(url,payload,id){const csrfToken=await csrf(),r=await fetch(url,{method:"POST",credentials:"same-origin",cache:"no-store",headers:{"Content-Type":"application/json","X-CSRF-Token":csrfToken,...(id?{"X-Idempotency-Key":id}:{})},body:JSON.stringify(payload)}),d=await r.json().catch(()=>({}));if(!r.ok){const e=new Error(d.message||"PeachLead could not complete the request.");e.status=r.status;e.balance=d.balance;throw e;}return d;}
 function merge(items){const map=new Map();for(const item of [...items,...leads]){const url=safeUrl(item.website)||safeUrl(item.sourceUrl);if(!url)continue;const host=new URL(url).hostname.replace(/^www\./,"").toLowerCase();map.set(host,{...(map.get(host)||{}),...item});}leads=[...map.values()].slice(0,400);save();render();}
 function links(groups){
  const panel=$("#peachlead-search-links"),container=$("#peachlead-ad-link-groups");
  container.replaceChildren();
  if(!Array.isArray(groups)||!groups.length){panel.hidden=true;return;}
  for(const group of groups){
   const box=document.createElement("div"),heading=document.createElement("strong"),list=document.createElement("div");
   box.className="peachlead-ad-link-group";heading.textContent=group.offerName||"Customer segment";list.className="peachlead-ad-link-items";
   for(const [label,url] of [["Meta Ad Library",group.meta],["Google Ads Transparency",group.googleAds],["Google search",group.google],["Bing search",group.bing]]){
    if(!safeUrl(url))continue;const a=document.createElement("a");a.href=url;a.target="_blank";a.rel="noopener noreferrer";a.textContent=label+" ↗";list.append(a);
   }
   box.append(heading,list);container.append(box);
  }
  panel.hidden=!container.childElementCount;
 }
 function toggle(mode){document.querySelectorAll("[data-peachlead-mode]").forEach(b=>b.classList.toggle("active",b.dataset.peachleadMode===mode));basic.hidden=mode!=="basic";website.hidden=mode!=="website";say("");}
 document.querySelectorAll("[data-peachlead-mode]").forEach(b=>b.addEventListener("click",()=>toggle(b.dataset.peachleadMode)));
 function busyState(flag,button){busy=flag;button.disabled=flag;button.textContent=flag?"Researching…":button.dataset.label;}
 for(const button of [$("#peachlead-basic-submit"),$("#peachlead-website-submit")])button.dataset.label=button.textContent;
 basic.addEventListener("submit",async e=>{e.preventDefault();if(busy)return;const button=$("#peachlead-basic-submit"),f=new FormData(basic),payload={target:f.get("target"),industry:f.get("industry"),location:f.get("location"),keywords:f.get("keywords")};busyState(true,button);say("Searching the public web and inspecting accessible company pages. No AI credits are used.");try{const d=await post("/api/admin/peachlead/search",payload);merge(d.results||[]);links([payload.target,payload.industry,payload.location,payload.keywords].filter(Boolean).join(" "));$("#peachlead-result-summary").textContent=(d.results||[]).length+" businesses discovered; "+((d.source&&d.source.websitesEnriched)||0)+" websites expanded. Saved in this browser.";say(d.warning||d.notice||"Discovery finished.","success");}catch(err){say(err.message,"error");}finally{busyState(false,button);}});
 website.addEventListener("submit",async e=>{
  e.preventDefault();if(busy)return;
  const button=$("#peachlead-website-submit"),f=new FormData(website),id=crypto.randomUUID();
  const payload={websiteUrl:f.get("websiteUrl"),offerFocus:f.get("offerFocus"),location:f.get("location"),requestId:id};
  busyState(true,button);say("Reading your website and product pages, separating offers, discovering businesses and checking each prospect against the right buyer profile. AI credits are charged only after successful research.");
  try{
   const d=await post("/api/admin/peachlead/website-to-leads",payload,id);
   merge(d.results||[]);
   $("#peachlead-credit-balance").textContent=String(d.usage.creditsRemaining);
   const p=d.profile||{};$("#peachlead-profile-name").textContent=p.companyName||"Business profile";$("#peachlead-profile-summary").textContent=p.companySummary||"";
   const chips=$("#peachlead-icp-list");chips.replaceChildren();
   for(const offer of (d.offerings||[]).slice(0,8)){
    const span=document.createElement("span");span.className="peachlead-chip";
    span.textContent=offer.offerName+" — "+(offer.idealBuyer||"Buyer profile created");chips.append(span);
   }
   $("#peachlead-profile").hidden=false;
   links(d.researchLinks||[]);
   const resultCount=(d.results||[]).length,reviewed=Number(d.candidatesReviewed||0);
   $("#peachlead-result-summary").textContent=resultCount
    ?resultCount+" businesses passed qualification from "+reviewed+" websites reviewed. Saved in this browser."
    :"No businesses passed qualification from "+reviewed+" websites reviewed. The tool did not promote articles, directories or weak keyword matches as leads.";
   const status=[d.warning,d.notice].filter(Boolean).join(" ");
   say(status||"Website analysis and prospect qualification finished.",resultCount?"success":"warning");
  }catch(err){
   say(err.message+(err.status===402?" Use Basic Lead Finder without AI credits.":""),"error");
   if(err.balance!==undefined)$("#peachlead-credit-balance").textContent=String(err.balance);
  }finally{busyState(false,button);}
 });
 $("#peachlead-export").addEventListener("click",()=>{if(!leads.length)return;const rows=[["Business","Matching offer","Industry","Location","Website","Public email","Phone","Contact page","Fit score","Why relevant","Evidence","Buying signals","Source URL"]];for(const x of leads)rows.push([x.companyName,x.targetOffer,x.industry,x.location,x.website,x.publicEmail,x.businessPhone,x.contactPage,x.fitScore,x.whyRelevant,(x.evidence||[]).join(" | "),(x.buyingSignals||[]).join(" | "),x.sourceUrl]);const blob=new Blob(["\uFEFF"+rows.map(row=>row.map(csv).join(",")).join("\r\n")],{type:"text/csv;charset=utf-8"}),url=URL.createObjectURL(blob),a=document.createElement("a");a.href=url;a.download="peachlead-prospects.csv";a.click();URL.revokeObjectURL(url);});
 $("#peachlead-clear").addEventListener("click",()=>{if(!leads.length||!window.confirm("Clear all PeachLead results saved in this browser? This cannot be undone."))return;leads=[];try{localStorage.removeItem(storeKey);}catch(_){}render();say("Saved leads cleared from this browser.","success");});
 async function status(){try{const r=await fetch("/api/admin/peachlead/status",{credentials:"same-origin",cache:"no-store"}),d=await r.json().catch(()=>({}));if(!r.ok)throw new Error(d.message||"Could not load AI credit balance.");$("#peachlead-credit-balance").textContent=Number(d.credits||0).toLocaleString();const searchStatus=$("#peachlead-search-status");if(searchStatus)searchStatus.textContent=d.searchConfigured?"Private key":"Shared allowance";if(!d.aiConfigured){$("#peachlead-website-submit").disabled=true;$("#peachlead-website-submit").title="AI research is not configured; Basic Lead Finder remains available.";}if(!d.searchConfigured)say("PeachLead is using a shared no-account search allowance, which can be exhausted by other users. Your TeamPeach AI credits are separate. For reliable searches, add a private Tavily API key to the Render environment; Tavily’s free plan includes 1,000 API credits per month with no credit card.","warning");}catch(e){$("#peachlead-credit-balance").textContent="Unavailable";say(e.message,"error");}}
 try{const saved=JSON.parse(localStorage.getItem(storeKey)||"[]");leads=Array.isArray(saved)?saved.slice(0,400):[];}catch(_){leads=[];}render();status();
})();