"use strict";
(function(){
 const API="https://teampeach-domain-api.creatorletofficial.workers.dev";
 const $=id=>document.getElementById(id);
 const number=new Intl.NumberFormat();
 const JOB_CACHE_KEY="teampeach.peachjobs.saved-listings.v1";
 const JOB_CACHE_MAX=400;
 const PAGE_SIZE=20;
 let page=1,hasMore=false,searchRequest=0,activeController=null,inputTimer=null;
 let localMode=false,localResults=[];
 const esc=value=>String(value??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;","'":"&#39;"}[c]));
 function setText(id,value){const node=$(id);if(node)node.textContent=value;}
 function ago(value){
  if(!value)return "Date not supplied";
  const date=new Date(value);
  if(Number.isNaN(date.getTime()))return "Date not supplied";
  const days=Math.floor((Date.now()-date.getTime())/86400000);
  if(days<=0)return "Today";if(days===1)return "Yesterday";return days+" days ago";
 }
 function sourceName(ats){return ({ashby:"Ashby",greenhouse:"Greenhouse",lever:"Lever"})[ats]||"Employer career page";}
 function safeHttps(value){
  try{const url=new URL(String(value||""));return url.protocol==="https:"?url.href:"#";}
  catch{return "#";}
 }
 async function api(path,signal){
  let lastError;
  for(let attempt=0;attempt<2;attempt++){
   try{
    const response=await fetch(API+path,{method:"GET",mode:"cors",credentials:"omit",cache:"default",signal,headers:{Accept:"application/json"}});
    const body=await response.text();
    let data;
    try{data=JSON.parse(body);}catch{throw new Error("The job service returned an unexpected response (HTTP "+response.status+").");}
    if(!response.ok||data.ok===false){
     const reason=data.message||data.error||data.detail||"The job service returned HTTP "+response.status+".";
     const failure=new Error(reason);failure.status=response.status;failure.code=data.code||"";
     failure.retryAfter=Number(data.retry_after_seconds)||0;throw failure;
    }
    return data;
   }catch(error){
    if(error&&error.name==="AbortError")throw error;
    lastError=error;
    // D1 quota/storage responses are not transient network errors; retrying
    // only consumes additional requests while the service remains unavailable.
    if(error&&(error.status===429||error.status===507||/^D1_/.test(error.code||"")))throw error;
    if(attempt===0)await new Promise(resolve=>setTimeout(resolve,350));
   }
  }
  throw lastError||new Error("The job service is temporarily unavailable.");
 }
 function readFilters(){
  return {
   q:$("pj-q").value.trim(),
   location:$("pj-location").value.trim(),
   remote:$("pj-remote").value,
   type:$("pj-type").value,
   source:$("pj-source").value||"any",
   days:$("pj-days").value||"30"
  };
 }
 function makeParams(){
  const filters=readFilters(),params=new URLSearchParams();
  if(filters.q)params.set("q",filters.q);
  if(filters.location)params.set("location",filters.location);
  if(filters.remote&&filters.remote!=="any")params.set("remote",filters.remote);
  if(filters.type)params.set("type",filters.type);
  if(filters.source&&filters.source!=="any")params.set("source",filters.source);
  params.set("days",filters.days);
  params.set("page",String(page));
  params.set("limit","20");
  return params;
 }
 function activeFilterList(){
  const filters=readFilters(),items=[];
  if(filters.q)items.push(["q","Keywords",filters.q]);
  if(filters.location)items.push(["location","Location",filters.location]);
  if(filters.remote&&filters.remote!=="any")items.push(["remote","Work",({remote:"Remote",hybrid:"Hybrid",onsite:"On-site"})[filters.remote]||filters.remote]);
  if(filters.type)items.push(["type","Type",({full:"Full-time",part:"Part-time",contract:"Contract",intern:"Internship",temporary:"Temporary"})[filters.type]||filters.type]);
  if(filters.source&&filters.source!=="any")items.push(["source","Source",({ashby:"Ashby",greenhouse:"Greenhouse",lever:"Lever"})[filters.source]||filters.source]);
  if(filters.days!=="30")items.push(["days","Date",({1:"Last 24 hours",7:"Last 7 days",14:"Last 14 days"})[filters.days]||("Last "+filters.days+" days")]);
  return items;
 }
 function updateActiveFilters(){
  const container=$("pj-filter-chips"),items=activeFilterList();
  container.replaceChildren();
  $("pj-clear-filters").disabled=items.length===0;
  setText("pj-filter-summary",items.length?items.length+" filter"+(items.length===1?"":"s")+" selected":"Showing all recent opportunities");
  if(!items.length){
   const empty=document.createElement("span");empty.className="pj-no-filter";empty.textContent="No filters applied";container.appendChild(empty);return;
  }
  for(const [key,label,value] of items){
   const chip=document.createElement("button");chip.type="button";chip.className="pj-filter-chip";chip.dataset.filter=key;
   const name=document.createElement("span");name.textContent=label+": "+value;
   const close=document.createElement("b");close.setAttribute("aria-hidden","true");close.textContent="×";
   chip.append(name,close);container.appendChild(chip);
  }
 }
 function savedJobKey(job){
  const identity=[job.ats,job.board_key,job.external_id].filter(Boolean).join("|");
  return identity||String(job.job_url||job.apply_url||"");
 }
 function readSavedJobs(){
  try{
   const value=JSON.parse(localStorage.getItem(JOB_CACHE_KEY)||"[]");
   return Array.isArray(value)?value.filter(item=>item&&typeof item==="object"):[];
  }catch{return [];}
 }
 function saveJobs(items){
  const merged=new Map();
  for(const job of [...readSavedJobs(),...(Array.isArray(items)?items:[])]){
   const key=savedJobKey(job);if(key)merged.set(key,job);
  }
  const cutoff=Date.now()-45*86400000;
  const ordered=[...merged.values()].filter(job=>{
   const stamp=Date.parse(job.published_at||"");
   return !Number.isFinite(stamp)||stamp>=cutoff;
  }).sort((a,b)=>(Date.parse(b.published_at||"")||0)-(Date.parse(a.published_at||"")||0)).slice(0,JOB_CACHE_MAX);
  try{localStorage.setItem(JOB_CACHE_KEY,JSON.stringify(ordered));}catch{}
 }
 function filterSavedJobs(jobs,filters){
  const terms=filters.q.toLowerCase().split(/[\\s,]+/).filter(Boolean);
  const locations=filters.location.toLowerCase().split(/[\\s,]+/).filter(Boolean);
  const cutoff=Date.now()-Number(filters.days||30)*86400000;
  const typeTerms={full:["full"],part:["part"],contract:["contract"],intern:["intern"],temporary:["temporary","temp"]};
  return jobs.filter(job=>{
   const published=Date.parse(job.published_at||"");
   if(!Number.isFinite(published)||published<cutoff)return false;
   const searchable=[job.title,job.company,job.department,job.team,job.location].map(value=>String(value||"").toLowerCase());
   if(!terms.every(term=>searchable.some(value=>value.includes(term))))return false;
   const location=String(job.location||"").toLowerCase();
   if(!locations.every(term=>location.includes(term)))return false;
   if(filters.remote&&filters.remote!=="any"&&String(job.remote_status||"")!==filters.remote)return false;
   if(filters.type){
    const value=String(job.employment_type||"").toLowerCase();
    const aliases=typeTerms[filters.type]||[filters.type];
    if(!aliases.some(alias=>value.includes(alias)))return false;
   }
   if(filters.source&&filters.source!=="any"&&String(job.ats||"").toLowerCase()!==filters.source)return false;
   return true;
  }).sort((a,b)=>(Date.parse(b.published_at||"")||0)-(Date.parse(a.published_at||"")||0));
 }
 function clearSearchNotice(){
  const notice=$("pj-search-notice");if(notice){notice.hidden=true;notice.replaceChildren();}
 }
 function showSearchNotice(title,message,kind){
  const notice=$("pj-search-notice");if(!notice)return;
  notice.hidden=false;notice.dataset.state=kind||"info";notice.replaceChildren();
  const heading=document.createElement("strong");heading.textContent=title;
  const copy=document.createElement("p");copy.textContent=message;
  notice.append(heading,copy);
 }
 function showUnavailableResult(message){
  const target=$("pj-results");target.replaceChildren();
  const panel=document.createElement("div");panel.className="pj-empty pj-service-unavailable";
  const heading=document.createElement("strong");heading.textContent="Search is temporarily unavailable";
  const copy=document.createElement("p");copy.textContent=message;
  const retry=document.createElement("button");retry.type="button";retry.className="pj-retry-button";retry.textContent="Try again";
  retry.addEventListener("click",()=>search(false));
  panel.append(heading,copy,retry);target.appendChild(panel);
 }
 function renderLocalFallback(matches){
  localMode=true;localResults=matches;page=1;
  render(matches.slice(0,PAGE_SIZE),false);
  hasMore=matches.length>PAGE_SIZE;
  $("pj-load-more").hidden=!hasMore;
  const count=matches.length;
  setText("pj-result-count",number.format(count)+" saved match"+(count===1?"":"es")+" · this device");
  setText("pj-filter-summary",activeFilterList().length?activeFilterList().length+" filter"+(activeFilterList().length===1?"":"s")+" applied · "+number.format(count)+" saved matches":"Saved opportunities · "+number.format(count)+" matches");
  setText("pj-index-status","Saved results");
  showSearchNotice("Using saved opportunities","Live search is temporarily unavailable. Your filters have been applied to listings previously saved on this device. This is a limited snapshot and may not include every current opening.","saved");
 }
 function loadMoreLocal(){
  const start=page*PAGE_SIZE;
  render(localResults.slice(start,start+PAGE_SIZE),true);
  page+=1;hasMore=localResults.length>page*PAGE_SIZE;
  $("pj-load-more").hidden=!hasMore;
 }
 function render(items,append){
  const target=$("pj-results");
  if(!append)target.replaceChildren();
  if(!items.length&&!append){
   const empty=document.createElement("div");empty.className="pj-empty";
   empty.textContent="No listings match these filters. Remove one filter or widen your search to see more opportunities.";
   target.appendChild(empty);return;
  }
  for(const job of items){
   const card=document.createElement("article");card.className="pj-card";
   const company=String(job.company||"Employer not supplied");
   const mark=document.createElement("div");mark.className="pj-card-top";
   const badge=document.createElement("b");badge.className="pj-company-mark";badge.textContent=company.trim().charAt(0).toUpperCase()||"?";
   const date=document.createElement("span");date.textContent=ago(job.published_at);
   const status=document.createElement("small");status.className=job.status==="stale"?"pj-stale":"";status.textContent=job.status==="stale"?"Last seen earlier":"Recently observed";
   mark.append(badge,date,status);
   const title=document.createElement("h3");title.textContent=String(job.title||"Untitled position");
   const employer=document.createElement("strong");employer.className="pj-company";employer.textContent=company;
   const meta=document.createElement("div");meta.className="pj-meta";
   const values=[
    "⌖ "+String(job.location||"Location not supplied"),
    job.remote_status==="unspecified"?"Work arrangement not specified":String(job.remote_status||"Work arrangement not specified"),
    String(job.employment_type||"Employment type not specified")
   ];
   for(const value of values){const span=document.createElement("span");span.textContent=value;meta.appendChild(span);}
   const source=document.createElement("p");source.className="pj-card-source";source.textContent="Source: "+sourceName(job.ats);
   const bottom=document.createElement("div");bottom.className="pj-card-bottom";
   const seen=document.createElement("small");seen.textContent="Last checked "+ago(job.last_seen_at);
   const link=document.createElement("a");const apply=safeHttps(job.apply_url);link.href=apply!=="#"?apply:safeHttps(job.job_url);link.target="_blank";link.rel="noopener noreferrer";link.textContent="View original listing ↗";
   if(link.href==="#")link.removeAttribute("target");
   bottom.append(seen,link);card.append(mark,title,employer,meta,source,bottom);target.appendChild(card);
  }
 }
 function clearOneFilter(key){
  const inputs={q:"pj-q",location:"pj-location",remote:"pj-remote",type:"pj-type",source:"pj-source",days:"pj-days"};
  if(!inputs[key])return;
  const node=$(inputs[key]);
  node.value=key==="remote"||key==="source"?"any":key==="days"?"30":"";
  updateActiveFilters();search(false);
 }
 async function search(append){
  if(!append){page=1;localMode=false;localResults=[];clearSearchNotice();}
  if(activeController)activeController.abort();
  const controller=new AbortController();activeController=controller;
  const request=++searchRequest,button=$("pj-search-button"),results=$("pj-results");
  button.disabled=true;button.textContent="Searching…";
  results.classList.add("pj-loading");
  if(!append)results.innerHTML='<div class="pj-empty">Applying your filters and finding matching listings…</div>';
  setText("pj-result-count","Searching recent opportunities…");
  updateActiveFilters();
  try{
   const data=await api("/v1/jobs?"+makeParams().toString(),controller.signal);
   if(request!==searchRequest)return;
   if(!Array.isArray(data.results))throw new Error("Invalid search response");
   saveJobs(data.results);
   localMode=false;localResults=[];
   render(data.results,!!append);
   const total=Number(data.total)||data.results.length;
   const countLabel=number.format(total)+(data.total_is_estimate?"+":"");
   setText("pj-result-count",countLabel+" matching listing"+(total===1?"":"s")+" · newest first");
   setText("pj-filter-summary",activeFilterList().length?activeFilterList().length+" filter"+(activeFilterList().length===1?"":"s")+" applied · "+countLabel+" matches":"All recent opportunities · "+countLabel+" matches");
   hasMore=!!data.has_more;$("pj-load-more").hidden=!hasMore;
   setText("pj-index-status","Connected");
  }catch(error){
   if(request!==searchRequest||error&&error.name==="AbortError")return;
   console.warn("[PeachJobs] Live search is temporarily unavailable.");
   const saved=filterSavedJobs(readSavedJobs(),readFilters());
   if(saved.length){
    renderLocalFallback(saved);
   }else{
    localMode=false;localResults=[];hasMore=false;$("pj-load-more").hidden=true;
    if(!append)showUnavailableResult("We couldn't refresh job listings right now. Please try again shortly. Previously saved opportunities remain on this device.");
    showSearchNotice("Search is temporarily unavailable","We couldn't refresh the latest opportunities. Please try again in a little while.","unavailable");
    setText("pj-result-count","Search temporarily unavailable");
    setText("pj-index-status","Temporarily unavailable");
   }
  }finally{
   if(request===searchRequest){
    results.classList.remove("pj-loading");
    button.disabled=false;button.innerHTML='Search jobs <span>↗</span>';
    activeController=null;
   }
  }
 }
 async function metrics(){
  try{
   // The stats response includes database readiness, so one compact request
   // replaces the former health + stats pair during every page load.
   const stats=await api("/v1/jobs/stats");
   setText("pj-total-jobs",number.format(stats.jobs||0));setText("pj-employers",number.format(stats.employers||0));
   const date=stats.latest_collection&&stats.latest_collection.collected_at;
   setText("pj-last-run",date?new Date(date).toLocaleString(undefined,{dateStyle:"medium",timeStyle:"short"}):"Awaiting first collection");
   setText("pj-index-status",stats.database==="ready"?"Connected":"Not ready");
  }catch(error){
   console.warn("[PeachJobs] Index status is temporarily unavailable.");
   setText("pj-index-status","Search status unavailable");
   setText("pj-last-run","Latest update information is temporarily unavailable");
  }
 }
 const form=$("pj-search-form");
 form.addEventListener("submit",event=>{event.preventDefault();if(inputTimer)clearTimeout(inputTimer);search(false);});
 function applyChangedFilter(){if(inputTimer)clearTimeout(inputTimer);search(false);}
 $("pj-remote").addEventListener("change",applyChangedFilter);
 $("pj-type").addEventListener("change",applyChangedFilter);
 $("pj-source").addEventListener("change",applyChangedFilter);
 $("pj-days").addEventListener("change",applyChangedFilter);
 for(const id of ["pj-q","pj-location"]){
  $(id).addEventListener("input",()=>{
   if(inputTimer)clearTimeout(inputTimer);
   updateActiveFilters();
   inputTimer=setTimeout(()=>search(false),450);
  });
 }
 $("pj-clear-filters").addEventListener("click",()=>{
  $("pj-q").value="";$("pj-location").value="";$("pj-remote").value="any";$("pj-type").value="";$("pj-source").value="any";$("pj-days").value="30";
  updateActiveFilters();search(false);
 });
 $("pj-filter-chips").addEventListener("click",event=>{
  const chip=event.target.closest("button[data-filter]");
  if(chip)clearOneFilter(chip.dataset.filter);
 });
 $("pj-load-more").addEventListener("click",()=>{if(!hasMore)return;if(localMode){loadMoreLocal();return;}page++;search(true);});
 updateActiveFilters();metrics();search(false);
})();