"use strict";
(() => {
 const FEED_BASE="https://raw.githubusercontent.com/AgentCalmz/TeamPeach/peachinvestor-data/public/data/peachinvestor";
 const $=id=>document.getElementById(id);
 const state={index:null,tab:"investors",query:"",sort:"recent",watchOnly:false,watch:new Set(),investor:null,portfolio:null,previousPortfolio:null,holdings:[],securityCache:{},returnTab:"investors"};
 const savedWatch=()=>{try{const value=JSON.parse(localStorage.getItem("tp_peachinvestor_watchlist")||"[]");return Array.isArray(value)?value.map(String):[];}catch(_){return[];}};
 state.watch=new Set(savedWatch());
 function el(tag,className,text){const item=document.createElement(tag);if(className)item.className=className;if(text!==undefined&&text!==null)item.textContent=String(text);return item;}
 function number(value){const n=Number(value);return Number.isFinite(n)?n:0;}
 function formatNumber(value){return new Intl.NumberFormat("en-US",{maximumFractionDigits:0}).format(number(value));}
 function formatMoney(value){const n=number(value);if(n>=1e12)return "$"+(n/1e12).toFixed(2)+"T";if(n>=1e9)return "$"+(n/1e9).toFixed(2)+"B";if(n>=1e6)return "$"+(n/1e6).toFixed(2)+"M";if(n>=1e3)return "$"+(n/1e3).toFixed(1)+"K";return new Intl.NumberFormat("en-US",{style:"currency",currency:"USD",maximumFractionDigits:0}).format(n);}
 function formatDate(value){if(!value)return"Date not provided";const date=new Date(value);return Number.isNaN(date.getTime())?String(value):new Intl.DateTimeFormat("en-US",{month:"short",day:"numeric",year:"numeric",timeZone:"UTC"}).format(date);}
 function fullDate(value){if(!value)return"Not stated in the indexed record";const date=new Date(value);return Number.isNaN(date.getTime())?String(value):new Intl.DateTimeFormat("en-US",{dateStyle:"medium",timeZone:"UTC"}).format(date);}
 function normal(value){return String(value||"").toLowerCase().trim();}
 function persistWatch(){try{localStorage.setItem("tp_peachinvestor_watchlist",JSON.stringify(Array.from(state.watch)));}catch(_){}$("pi-watch-count").textContent=String(state.watch.size);}
 function setNotice(message,type){const notice=$("pi-notice");notice.textContent=message;notice.classList.toggle("is-success",type==="success");notice.classList.toggle("is-error",type==="error");}
 function setTab(tab){
  state.tab=tab;state.investor=null;
  document.querySelectorAll(".pi-tab").forEach(button=>{const active=button.dataset.tab===tab;button.classList.toggle("is-active",active);button.setAttribute("aria-selected",active?"true":"false");});
  const activity=tab==="insiders"||tab==="ownership";
  $("pi-investor-detail").hidden=true;$("pi-investor-results").hidden=tab!=="investors";$("pi-activity-results").hidden=!activity;$("pi-security-results").hidden=tab!=="securities";
  $("pi-watch-filter").hidden=tab!=="investors";$("pi-sort").parentElement.hidden=tab!=="investors";
  $("pi-search-label").textContent=tab==="investors"?"SEARCH INVESTMENT MANAGERS":tab==="insiders"?"SEARCH INSIDER DISCLOSURES":tab==="ownership"?"SEARCH OWNERSHIP FILINGS":"SEARCH INSTITUTIONAL STOCK HOLDINGS";
  $("pi-search-input").placeholder=tab==="investors"?"Search an investor or fund name…":tab==="insiders"?"Search a company, ticker or insider…":tab==="ownership"?"Search a company, filer or CIK…":"Search a company name, ticker or CUSIP…";
  $("pi-results-title").textContent=tab==="investors"?"Institutional managers":tab==="insiders"?"Insider transaction disclosures":tab==="ownership"?"Major ownership disclosures":"Companies held by institutions";
  $("pi-back-to-investors").textContent=tab==="securities"?"← Back to stock search":"← Back to institutional portfolios";
  render();
 }
 function makeLink(url,label){const a=el("a","pi-sec-filing-link",label||"View SEC filing ↗");a.href=url||"https://www.sec.gov/search-filings";a.target="_blank";a.rel="noopener noreferrer";return a;}
 function setStats(){
  const index=state.index||{},activity=Array.isArray(index.activities)?index.activities:[];
  $("pi-stat-investors").textContent=formatNumber((index.investors||[]).length);
  $("pi-stat-insiders").textContent=formatNumber(activity.filter(item=>item.kind==="insider").length);
  $("pi-stat-ownership").textContent=formatNumber(activity.filter(item=>item.kind==="ownership").length);
  $("pi-updated-at").textContent=index.updatedAt?fullDate(index.updatedAt):"No update yet";
  $("pi-feed-status").textContent=index.updatedAt?"SEC filing data loaded. Latest indexed update: "+fullDate(index.updatedAt)+".":"The first SEC filing collection has not run yet.";
  $("pi-status-dot").classList.toggle("is-live",Boolean(index.updatedAt));
  $("pi-watch-count").textContent=String(state.watch.size);
 }
 function noResults(parent,message){
  parent.replaceChildren();
  const box=el("div","pi-empty-state",message);
  parent.append(box);
 }
 function matchesQuery(values,query){if(!query)return true;const haystack=values.map(value=>String(value||"")).join(" ").toLowerCase();return haystack.includes(query);}
 function renderInvestorCard(investor){
  const card=el("article","pi-investor-card");
  const head=el("div","pi-investor-card-head"),identity=el("div","");
  identity.append(el("h3","pi-investor-name",investor.name||"Institutional investment manager"));
  identity.append(el("p","pi-investor-cik","CIK "+(investor.cik||"Not provided")));
  const watch=el("button","pi-watch-button",state.watch.has(String(investor.cik))?"★":"☆");
  watch.type="button";watch.setAttribute("aria-label",(state.watch.has(String(investor.cik))?"Remove ":"Add ")+(investor.name||"investor")+" from watchlist");watch.setAttribute("aria-pressed",state.watch.has(String(investor.cik))?"true":"false");watch.dataset.watchCik=String(investor.cik||"");
  head.append(identity,watch);card.append(head);
  const facts=el("div","pi-investor-facts");
  [[formatMoney(investor.portfolioValueUsd),"REPORTED VALUE"],[formatNumber(investor.holdingsCount)+" holdings","POSITIONS"],[formatDate(investor.latestFiledAt),"LATEST FILING"]].forEach(pair=>{const cell=el("div","");cell.append(el("strong","",pair[0]),el("span","",pair[1]));facts.append(cell);});
  card.append(facts);
  const foot=el("div","pi-investor-foot");
  foot.append(el("span","pi-filing-date",(investor.latestForm||"13F-HR")+" · "+(investor.latestReportPeriod?"Period ended "+formatDate(investor.latestReportPeriod):"Report period not extracted")));
  const open=el("button","pi-open-portfolio","View reported portfolio →");open.type="button";open.dataset.openCik=String(investor.cik||"");
  foot.append(open);card.append(foot);return card;
 }
 function renderInvestors(){
  const results=$("pi-investor-results"),query=normal(state.query),investors=(state.index&&Array.isArray(state.index.investors)?state.index.investors:[]).filter(item=>matchesQuery([item.name,item.cik,item.latestForm],query)).filter(item=>!state.watchOnly||state.watch.has(String(item.cik)));
  if(state.sort==="name")investors.sort((a,b)=>String(a.name||"").localeCompare(String(b.name||"")));
  else if(state.sort==="value")investors.sort((a,b)=>number(b.portfolioValueUsd)-number(a.portfolioValueUsd));
  else investors.sort((a,b)=>String(b.latestFiledAt||"").localeCompare(String(a.latestFiledAt||"")));
  $("pi-results-count").textContent=investors.length+" managers in the current index";
  if(!investors.length){
   let message;
   if(!state.index.updatedAt)message="The SEC filing collector has not published its first update yet. The first collection is pending; use Refresh data to check again.";
   else if(state.watchOnly&&!state.watch.size)message="Your watchlist is empty. Select the star on an investor to save it on this device.";
   else if(state.watchOnly)message="No saved investors match this view. Turn off the Watchlist filter or add an investor to your list.";
   else if(query)message="No indexed managers match “"+state.query+"”. Try another name or CIK, or check again after the next SEC collection.";
   else message="No institutional portfolios are available in the current index yet. Refresh the SEC data feed to check for new filings.";
   noResults(results,message);return;
  }
  results.replaceChildren();investors.slice(0,300).forEach(item=>results.append(renderInvestorCard(item)));
 }
 function activityMatches(item,query){return matchesQuery([item.company,item.issuerName,item.symbol,item.ownerName,item.filerName,item.cik,item.form,item.title],query);}
 function renderActivityCard(item){
  const card=el("article","pi-activity-card"),head=el("div","pi-activity-head"),copy=el("div","");
  const title=item.symbol?(item.issuerName||item.company||"Company")+" ("+item.symbol+")":(item.company||item.filerName||"SEC disclosure");
  copy.append(el("h3","",title));
  const meta=el("div","pi-activity-meta");
  [item.form||"SEC filing",item.ownerName||item.filerName||"Reporting person not parsed","Filed "+formatDate(item.filedAt),item.transactionDate?"Transaction "+formatDate(item.transactionDate):""].filter(Boolean).forEach(value=>meta.append(el("span","",value)));
  copy.append(meta);
  const badge=el("span","pi-activity-badge",item.kind==="insider"?"INSIDER DISCLOSURE":"OWNERSHIP DISCLOSURE");
  if(item.kind==="insider"&&Array.isArray(item.transactions)&&item.transactions.some(tx=>tx.code==="P"))badge.classList.add("is-buy");
  if(item.kind==="insider"&&Array.isArray(item.transactions)&&item.transactions.some(tx=>tx.code==="S"))badge.classList.add("is-sell");
  head.append(copy,badge);card.append(head);
  if(item.kind==="insider"&&Array.isArray(item.transactions)&&item.transactions.length){
   const table=el("table","pi-transaction-table"),thead=el("thead",""),trh=el("tr","");
   ["Transaction","Date","Shares","Price","Reported value"].forEach(text=>trh.append(el("th","",text)));
   thead.append(trh);table.append(thead);const tbody=el("tbody","");
   item.transactions.slice(0,8).forEach(tx=>{const tr=el("tr","");[tx.action||tx.code||"Transaction",formatDate(tx.date),formatNumber(tx.shares),tx.price?formatMoney(tx.price):"—",tx.valueUsd?formatMoney(tx.valueUsd):"—"].forEach(text=>tr.append(el("td","",text)));tbody.append(tr);});
   table.append(tbody);card.append(table);
  }else{
   card.append(el("p","pi-panel-note",item.kind==="ownership"?"A Schedule 13D or 13G disclosure was filed. Review the original document for the reported ownership percentage, source of funds and stated purpose.":"Transaction details are not available in the indexed record. Open the original filing for the full disclosure."));
  }
  const footer=el("div","pi-investor-foot");footer.style.marginTop="12px";footer.append(el("span","pi-filing-date","Accession "+(item.accession||"not supplied")));footer.append(makeLink(item.filingUrl));card.append(footer);return card;
 }
 function renderActivity(){
  const results=$("pi-activity-results"),query=normal(state.query),all=state.index&&Array.isArray(state.index.activities)?state.index.activities:[];
  const kind=state.tab==="insiders"?"insider":"ownership";
  const items=all.filter(item=>item.kind===kind&&activityMatches(item,query)).sort((a,b)=>String(b.filedAt||"").localeCompare(String(a.filedAt||"")));
  $("pi-results-count").textContent=items.length+" disclosures in the current index";
  if(!items.length){
   let message;
   if(!state.index.updatedAt)message="The SEC filing collector has not published its first update yet. The first collection is pending; use Refresh data to check again.";
   else if(query)message="No indexed disclosures match “"+state.query+"”. Try a company name, ticker, filer or reporting person.";
   else message=kind==="insider"?"No Form 4 filings are available in the current index yet. Check again after the next SEC collection.":"No Schedule 13D or 13G filings are available in the current index yet. Check again after the next SEC collection.";
   noResults(results,message);return;
  }
  results.replaceChildren();items.slice(0,250).forEach(item=>results.append(renderActivityCard(item)));
 }
 function securityBucket(query){
  const first=(String(query||"").match(/[a-z0-9]/i)||[])[0];
  if(!first)return"other";
  return/[a-z]/i.test(first)?first.toLowerCase():"0-9";
 }
 function securityMatches(item,query){
  return matchesQuery([item.issuer,...(item.issuerAliases||[]),...(item.tickers||[]),item.cusip,item.securityClass,...(item.securityClasses||[]),item.putCall],query);
 }
 function investorLookup(cik){
  return (state.index.investors||[]).find(item=>String(item.cik)===String(cik))||{cik};
 }
 function renderSecurityCard(security){
  const card=el("article","pi-security-card");
  const head=el("div","pi-security-card-head"),identity=el("div","");
  identity.append(el("h3","",security.issuer||"Issuer not stated"));
  const labels=[];
  if(Array.isArray(security.tickers)&&security.tickers.length)labels.push("Issuer ticker match "+security.tickers.join(", "));
  if(security.cusip)labels.push("CUSIP "+security.cusip);
  if(security.securityClass)labels.push(security.securityClass);
  if(security.putCall)labels.push(security.putCall+" option");
  identity.append(el("p","pi-security-meta",labels.join(" · ")));
  head.append(identity,el("span","pi-security-count",formatNumber(security.managerCount)+" managers"));
  card.append(head);
  const note=el("p","pi-security-note","Latest indexed position per tracked manager. Ticker matches are at issuer level; compare the CUSIP and security class for different share classes or options. Each institution's filing date is shown separately.");
  card.append(note);
  const wrap=el("div","pi-security-table-wrap"),table=el("table","pi-security-table"),thead=el("thead",""),header=el("tr","");
  ["Institution","Reported shares","Reported value","Filing period","Portfolio"].forEach(label=>header.append(el("th","",label)));
  thead.append(header);table.append(thead);
  const tbody=el("tbody",""),positions=Array.isArray(security.positions)?security.positions:[];
  let visibleCount=0;
  const appendPositions=()=>{
   const nextCount=Math.min(visibleCount+12,positions.length);
   positions.slice(visibleCount,nextCount).forEach(position=>{
    const cik=String(position[0]),investor=investorLookup(cik),shares=position[1],value=position[2];
    const tr=el("tr",""),manager=el("td",""),name=el("strong","",investor.name||("Institution CIK "+cik));
    const period=investor.latestReportPeriod? "Period ended "+formatDate(investor.latestReportPeriod):"Filed "+formatDate(investor.latestFiledAt);
    manager.append(name,el("small","",period));
    tr.append(manager,el("td","",shares===null?"—":formatNumber(shares)),el("td","",value===null?"—":formatMoney(value)),el("td","",period));
    const action=el("td",""),open=el("button","pi-open-portfolio","View →");
    open.type="button";open.dataset.openCik=cik;action.append(open);tr.append(action);tbody.append(tr);
   });
   visibleCount=nextCount;
   if(moreButton){
    const remaining=positions.length-visibleCount;
    moreButton.hidden=remaining<=0;
    moreButton.textContent=remaining>0?"Show next 12 institutions ("+formatNumber(remaining)+" remaining)":"All institutions shown";
   }
  };
  table.append(tbody);wrap.append(table);card.append(wrap);
  const moreButton=positions.length>12?el("button","pi-security-more","Show next 12 institutions ("+formatNumber(positions.length-12)+" remaining)"):null;
  appendPositions();
  if(moreButton){moreButton.type="button";moreButton.addEventListener("click",appendPositions);card.append(moreButton);}
  return card;
 }
 async function renderSecurities(){
  const results=$("pi-security-results"),query=normal(state.query);
  if(!query){$("pi-results-count").textContent="Search the latest reported institutional holdings";noResults(results,"Search a company name, ticker or CUSIP to see which tracked institutions reported holding it.");return;}
  if(query.length<2){$("pi-results-count").textContent="Enter at least two characters";noResults(results,"Enter at least two characters to search company and security records.");return;}
  if(!state.index||Number(state.index.securityIndexVersion||0)<1){$("pi-results-count").textContent="Institutional holdings index is not ready";noResults(results,"The cross-institution holdings index has not been published yet. Refresh the SEC data feed and try again.");return;}
  const bucket=securityBucket(query);
  let data=state.securityCache[bucket];
  if(!data){
   results.replaceChildren(el("div","pi-loading-card","Searching the institutional holdings index…"));
   try{
    data=await fetchJson(FEED_BASE+"/securities/"+bucket+".json?v="+encodeURIComponent(state.index.securityIndexBuiltAt||"1"));
    if(!data||data.schemaVersion!==Number(state.index.securityIndexVersion||1))throw new Error("The stock index format is not recognised.");
    state.securityCache[bucket]=data;
   }catch(error){
    if(query!==normal(state.query)||state.tab!=="securities")return;
    $("pi-results-count").textContent="Stock search unavailable";
    noResults(results,"The company holdings shard could not be loaded. Please refresh the data feed and try again.");
    return;
   }
  }
  if(query!==normal(state.query)||state.tab!=="securities")return;
  const items=(data.securities||[]).filter(item=>securityMatches(item,query));
  $("pi-results-count").textContent=items.length+" matching securities in the tracked portfolios";
  if(!items.length){noResults(results,"No indexed institutional positions match “"+state.query+"”. Try the full company name, ticker where available, or CUSIP.");return;}
  results.replaceChildren();items.slice(0,100).forEach(item=>results.append(renderSecurityCard(item)));
 }
 function render(){
  if(!state.index){return;}
  if(state.tab==="investors")renderInvestors();else if(state.tab==="securities")renderSecurities();else renderActivity();
  $("pi-clear-search").hidden=!state.query;
  $("pi-watch-filter").setAttribute("aria-pressed",state.watchOnly?"true":"false");
 }
 async function fetchJson(url){
  const response=await fetch(url,{headers:{Accept:"application/json"},cache:"no-store"});
  if(!response.ok)throw new Error("HTTP "+response.status);
  return response.json();
 }
 async function loadIndex(){
  const refreshButton=$("pi-refresh-feed");
  if(refreshButton){refreshButton.disabled=true;refreshButton.textContent="Refreshing…";}
  try{
   const index=await fetchJson(FEED_BASE+"/index.json?ts="+Date.now());
   if(!index||index.schemaVersion!==1)throw new Error("The feed format is not recognised.");
   state.index=index;setStats();
   const warnings=Array.isArray(index.warnings)?index.warnings:[];
   if(!index.updatedAt)setNotice("The SEC filing collector has not published its first update yet. The initial data collection is pending.", "error");
   else if(warnings.length)setNotice("The latest SEC collection completed with a source warning. Some filing categories may be less current than others.", "error");
   else setNotice("Showing public disclosures indexed by TeamPeach. Open any SEC source link to verify the original filing.", "success");
   render();
  }catch(error){
   $("pi-status-dot").classList.add("is-error");
   $("pi-feed-status").textContent="The public filing index could not be reached.";
   $("pi-updated-at").textContent="Unavailable";
   setNotice("The SEC disclosure feed is not available yet. The page is ready; check again after the first scheduled GitHub collection completes.", "error");
   noResults($("pi-investor-results"),"The public SEC index has not been published yet. Please check again after the first scheduled collection.");
   $("pi-stat-investors").textContent="—";$("pi-stat-insiders").textContent="—";$("pi-stat-ownership").textContent="—";
  }finally{
   if(refreshButton){refreshButton.disabled=false;refreshButton.textContent="↻ Refresh data";}
  }
 }
 function safePortfolioPath(path){
  return typeof path==="string"&&/^portfolios\/[A-Za-z0-9_-]+\.json$/.test(path)?path:null;
 }
 async function loadPortfolio(path){
  const safe=safePortfolioPath(path);if(!safe)throw new Error("No portfolio file is available for this filing.");
  return fetchJson(FEED_BASE+"/"+safe.split("/").map(encodeURIComponent).join("/")+"?ts="+Date.now());
 }
 function portfolioKey(item){return item.cusip||[item.issuer,item.titleOfClass].join("|").toLowerCase();}
 function comparePortfolios(current,previous){
  const before=new Map((previous.holdings||[]).map(item=>[portfolioKey(item),item]));
  const after=new Map((current.holdings||[]).map(item=>[portfolioKey(item),item]));
  let added=0,increased=0,reduced=0,exited=0;
  after.forEach((item,key)=>{const old=before.get(key);if(!old){added++;return;}const currentShares=number(item.shares),oldShares=number(old.shares);if(currentShares>oldShares)increased++;else if(currentShares<oldShares)reduced++;});
  before.forEach((_item,key)=>{if(!after.has(key))exited++;});
  return{added,increased,reduced,exited};
 }
 function metric(value,label){const box=el("div","pi-detail-metric");box.append(el("strong","",value),el("span","",label));return box;}
 function renderCompare(current,previous){
  const panel=$("pi-compare-panel");panel.hidden=false;panel.replaceChildren();
  panel.append(el("h4","","Reported position comparison"));
  if(!previous){panel.append(el("p","pi-panel-note","A previous portfolio disclosure is not yet available in this index, so a position comparison cannot be calculated."));return;}
  const changes=comparePortfolios(current,previous),list=el("div","pi-change-list");
  [[changes.added,"Newly reported"],[changes.increased,"Higher reported shares"],[changes.reduced,"Lower reported shares"],[changes.exited,"No longer reported"]].forEach((pair,index)=>{const pill=el("span","pi-change-pill"+(index===0||index===1?" is-new":index===2?" is-down":""),pair[0]+" "+pair[1]);list.append(pill);});
  panel.append(el("p","pi-panel-note","Comparison between the two indexed filings. These are changes in reported holdings, not confirmed purchases or sales."),list);
 }
 function renderHoldingRows(){
  const table=$("pi-holdings-table"),query=normal($("pi-holdings-search").value),sort=$("pi-holdings-sort").value;
  let holdings=state.holdings.filter(item=>matchesQuery([item.issuer,item.titleOfClass,item.cusip,item.putCall],query));
  if(sort==="name")holdings.sort((a,b)=>String(a.issuer||"").localeCompare(String(b.issuer||"")));
  else if(sort==="shares")holdings.sort((a,b)=>number(b.shares)-number(a.shares));
  else holdings.sort((a,b)=>number(b.valueUsd)-number(a.valueUsd));
  if(!holdings.length){noResults(table,"No reported positions match that filter.");return;}
  const htmlTable=el("table",""),thead=el("thead",""),head=el("tr","");
  ["Issuer / security","CUSIP","Reported shares","Reported value","Option"].forEach(label=>head.append(el("th","",label)));
  thead.append(head);htmlTable.append(thead);const tbody=el("tbody","");
  holdings.forEach(item=>{
   const tr=el("tr",""),name=el("td",""),strong=el("strong","",item.issuer||"Issuer not stated"),small=el("small","",item.titleOfClass||"Security class not stated");name.append(strong,small);
   [name,el("td","",item.cusip||"—"),el("td","",formatNumber(item.shares)),el("td","",formatMoney(item.valueUsd)),el("td","",item.putCall||"—")].forEach(cell=>tr.append(cell));
   tbody.append(tr);
  });
  htmlTable.append(tbody);table.replaceChildren(htmlTable);
 }
 async function openInvestor(cik){
  const investor=(state.index.investors||[]).find(item=>String(item.cik)===String(cik));if(!investor)return;
  state.returnTab=state.tab;
  $("pi-back-to-investors").textContent=state.returnTab==="securities"?"← Back to stock search":"← Back to institutional portfolios";
  const portfolios=Array.isArray(investor.portfolios)?investor.portfolios:[];if(!portfolios.length){setNotice("No downloadable portfolio has been published for this manager yet.","error");return;}
  $("pi-investor-results").hidden=true;$("pi-investor-detail").hidden=false;$("pi-activity-results").hidden=true;$("pi-security-results").hidden=true;
  $("pi-detail-head").replaceChildren(el("div","","Loading portfolio for "+(investor.name||"this investor")+"…"));
  $("pi-detail-metrics").replaceChildren();$("pi-holdings-table").replaceChildren(el("div","pi-loading-card","Loading the SEC information table…"));
  $("pi-compare-panel").hidden=true;$("pi-export-csv").disabled=true;state.investor=investor;state.portfolio=null;state.previousPortfolio=null;state.holdings=[];
  try{
   const current=await loadPortfolio(portfolios[0].portfolioPath);
   let previous=null;
   if(portfolios[1]&&portfolios[1].portfolioPath){try{previous=await loadPortfolio(portfolios[1].portfolioPath);}catch(_){}}
   state.portfolio=current;state.previousPortfolio=previous;state.holdings=Array.isArray(current.holdings)?current.holdings:[];
   const head=$("pi-detail-head");head.replaceChildren();
   const identity=el("div","");identity.append(el("h3","",investor.name||current.investorName||"Institutional manager"),el("p","","CIK "+investor.cik+" · "+(current.form||"Form 13F-HR")+" · Filed "+formatDate(current.filedAt)));
   const source=makeLink(current.filingUrl,"Open latest SEC filing ↗");head.append(identity,source);
   $("pi-detail-metrics").replaceChildren(metric(formatMoney(current.portfolioValueUsd),"Reported portfolio value"),metric(formatNumber(state.holdings.length),"Reported positions"),metric(current.reportPeriod?formatDate(current.reportPeriod):"Not extracted","Quarter-end report date"));
   renderCompare(current,previous);
   $("pi-holdings-search").value="";$("pi-holdings-sort").value="value";$("pi-export-csv").disabled=!state.holdings.length;renderHoldingRows();
   $("pi-detail-footnote").textContent="Portfolio and holding values are shown in US dollars as reported in the current SEC filing dataset. Filing period: "+(current.reportPeriod?formatDate(current.reportPeriod):"not extracted from the filing")+". Holdings may be truncated in this display when a filing is unusually large; check the original SEC document for the complete, authoritative filing.";
   setNotice("Loaded "+state.holdings.length+" reported positions for "+(investor.name||"this manager")+".","success");
  }catch(error){
   $("pi-detail-head").replaceChildren(el("h3","","Portfolio unavailable"));
   $("pi-detail-metrics").replaceChildren();noResults($("pi-holdings-table"),"The portfolio file could not be loaded. Open the manager's SEC filing to review the original disclosure.");
   $("pi-detail-footnote").textContent=error.message||"Portfolio data could not be loaded.";
   setNotice("The portfolio could not be loaded. The SEC filing link may still be available from the manager record.","error");
  }
 }
 function exportCsv(){
  if(!state.portfolio||!state.holdings.length)return;
  const fields=["Issuer","Title of class","CUSIP","Shares or principal amount","Share type","Reported value (USD)","Put / Call"];
  const rows=[fields,...state.holdings.map(item=>[item.issuer,item.titleOfClass,item.cusip,item.shares,item.shareType,item.valueUsd,item.putCall])];
  const csv=rows.map(row=>row.map(value=>'"'+String(value===undefined||value===null?"":value).replace(/"/g,'""')+'"').join(",")).join("\r\n");
  const blob=new Blob([csv],{type:"text/csv;charset=utf-8"}),url=URL.createObjectURL(blob),a=el("a","");a.href=url;a.download="peachinvestor-"+(state.investor&&state.investor.cik||"portfolio")+".csv";document.body.append(a);a.click();a.remove();URL.revokeObjectURL(url);
 }
 document.querySelectorAll(".pi-tab").forEach(button=>button.addEventListener("click",()=>setTab(button.dataset.tab)));
 $("pi-search-input").addEventListener("input",event=>{state.query=event.target.value;render();});
 $("pi-clear-search").addEventListener("click",()=>{$("pi-search-input").value="";state.query="";render();$("pi-search-input").focus();});
 $("pi-sort").addEventListener("change",event=>{state.sort=event.target.value;render();});
 $("pi-watch-filter").addEventListener("click",()=>{state.watchOnly=!state.watchOnly;render();});
 $("pi-back-to-investors").addEventListener("click",()=>{setTab(state.returnTab||"investors");});
 $("pi-holdings-search").addEventListener("input",renderHoldingRows);
 $("pi-holdings-sort").addEventListener("change",renderHoldingRows);
 $("pi-export-csv").addEventListener("click",exportCsv);
 $("pi-refresh-feed").addEventListener("click",loadIndex);
 document.addEventListener("click",event=>{
  const watch=event.target.closest("[data-watch-cik]");if(watch){const cik=watch.dataset.watchCik;if(state.watch.has(cik))state.watch.delete(cik);else state.watch.add(cik);persistWatch();render();return;}
  const open=event.target.closest("[data-open-cik]");if(open)openInvestor(open.dataset.openCik);
 });
 persistWatch();loadIndex();
})();