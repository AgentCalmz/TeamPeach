"use strict";
(function(){
 const draftKey="teampeach.registerDraft",pendingKey="teampeach.pendingEmail";let csrfToken="";
 const $=s=>document.querySelector(s);
 function say(el,msg,state){if(el){el.textContent=msg||"";el.dataset.state=state||"";}}
 async function ensureCsrf(){const r=await fetch("/api/csrf",{credentials:"same-origin"});if(!r.ok)throw new Error("Secure request setup failed. Refresh and retry.");csrfToken=(await r.json()).token;return csrfToken;}
 async function api(url,method,data){if(!csrfToken)await ensureCsrf();const r=await fetch(url,{method:method||"POST",credentials:"same-origin",headers:{"Content-Type":"application/json","X-CSRF-Token":csrfToken},body:data===undefined?undefined:JSON.stringify(data)});const d=await r.json().catch(()=>({}));if(!r.ok){const e=new Error(d.message||"Something went wrong. Please try again.");e.code=d.error||"";throw e;}return d;}
 function getDraft(){try{return JSON.parse(localStorage.getItem(draftKey)||"{}");}catch(_){return{};}}
 function saveDraft(d){try{localStorage.setItem(draftKey,JSON.stringify({name:d.name||"",email:d.email||""}));}catch(_){}}
 function busy(form,on,label){const b=form&&form.querySelector('button[type="submit"]');if(!b)return;if(!b.dataset.idleLabel)b.dataset.idleLabel=b.textContent.trim();b.disabled=on;b.textContent=on?label:b.dataset.idleLabel;}
 function safeStore(k,v){try{localStorage.setItem(k,v);}catch(_){}}
 function safeRemove(k){try{localStorage.removeItem(k);}catch(_){}}
 function nextAfterLogin(fallback){try{const next=new URLSearchParams(location.search).get("next");return next&&next.startsWith("/")&&!next.startsWith("//")?next:fallback;}catch(_){return fallback;}}
 const register=$("#register-form");
 if(register){
  const d=getDraft();register.elements.fullName.value=register.elements.fullName.value||d.name||"";register.elements.email.value=register.elements.email.value||d.email||"";
  ["fullName","email"].forEach(k=>register.elements[k].addEventListener("input",()=>saveDraft({name:register.elements.fullName.value.trim(),email:register.elements.email.value.trim()})));
  register.addEventListener("submit",async e=>{e.preventDefault();const name=register.elements.fullName.value.trim(),email=register.elements.email.value.trim().toLowerCase(),password=register.elements.password.value;saveDraft({name,email});say($("#register-feedback"),"Preparing secure registration…","");busy(register,true,"Sending code…");try{await api("/api/auth/register/start","POST",{fullName:name,email,password,marketingOptIn:!!register.elements.marketingOptIn.checked});safeStore(pendingKey,email);location.href="/verify-email/";}catch(err){say($("#register-feedback"),err.message,"error");busy(register,false);}});
  const resume=$("#resume-registration");if(resume&&d.email){resume.hidden=false;resume.href="/verify-email/";}
 }
 const verify=$("#verify-form");
 if(verify){
  let email=(()=>{try{return localStorage.getItem(pendingKey)||"";}catch(_){return"";}})();verify.elements.email.value=email;if(email)safeStore(pendingKey,email);
  verify.addEventListener("submit",async e=>{e.preventDefault();email=verify.elements.email.value.trim().toLowerCase();say($("#verify-feedback"),"Checking your code…","");busy(verify,true,"Verifying…");try{const r=await api("/api/auth/register/verify","POST",{email,code:verify.elements.code.value.trim()});safeRemove(draftKey);safeRemove(pendingKey);say($("#verify-feedback"),r.message,"success");if(r.authenticated)location.href="/dashboard/";else setTimeout(()=>location.href="/login/?next=%2Fdashboard%2F",1200);}catch(err){say($("#verify-feedback"),err.message,"error");busy(verify,false);}});
  $("#resend-code")?.addEventListener("click",async()=>{const b=$("#resend-code");b.disabled=true;try{const r=await api("/api/auth/register/resend","POST",{email:verify.elements.email.value.trim().toLowerCase()});say($("#verify-feedback"),r.message,"success");}catch(err){say($("#verify-feedback"),err.message,"error");if(err.message.toLowerCase().includes("wait")){setTimeout(()=>{b.disabled=false;},60000);return;}}b.disabled=false;});
 }
 const login=$("#login-form");
 if(login&&new URLSearchParams(location.search).get("passwordChanged")==="1")say($("#login-feedback"),"Your password was changed. Sign in using your new password.","success");if(login)login.addEventListener("submit",async e=>{e.preventDefault();busy(login,true,"Signing in…");try{await api("/api/auth/login","POST",{email:login.elements.email.value.trim().toLowerCase(),password:login.elements.password.value});location.href=nextAfterLogin("/dashboard/");}catch(err){say($("#login-feedback"),err.message,"error");busy(login,false);}});
 const reset=$("#reset-form");
 if(reset){let stage=0;const stageBox=$("#reset-stage-complete");stageBox.hidden=true;reset.addEventListener("submit",async e=>{e.preventDefault();const email=reset.elements.email.value.trim().toLowerCase(),b=reset.querySelector('button[type="submit"]');busy(reset,true,stage?"Changing password…":"Sending code…");try{if(!stage){const r=await api("/api/auth/password-reset/start","POST",{email});stage=1;stageBox.hidden=false;reset.querySelectorAll("[data-complete-only]").forEach(el=>{el.hidden=false;el.required=true;});b.dataset.idleLabel="Change password";say($("#reset-feedback"),r.message+" Check your inbox if an account exists.","success");busy(reset,false);return;}const r=await api("/api/auth/password-reset/complete","POST",{email,code:reset.elements.code.value.trim(),password:reset.elements.password.value});say($("#reset-feedback"),r.message,"success");reset.reset();setTimeout(()=>location.href="/login/",1200);}catch(err){say($("#reset-feedback"),err.message,"error");busy(reset,false);}});}
 async function loadAccount(){const panel=$("#account-panel"),loading=$("#account-loading");if(!panel)return;try{const r=await fetch("/api/auth/me",{credentials:"same-origin",cache:"no-store"}),d=await r.json().catch(()=>({}));if(!r.ok){location.href="/login/?next=%2Faccount%2F";return;}const fullName=String(d.user.fullName||"Your account"),email=String(d.user.email||"");$("#account-name").textContent=fullName;$("#account-email").textContent=email;$("#marketing-opt-in").checked=!!d.user.marketingOptIn;const first=(fullName.trim().split(/[ ]+/)[0]||"T").charAt(0).toUpperCase();if($("#sidebar-name"))$("#sidebar-name").textContent=fullName;if($("#sidebar-email"))$("#sidebar-email").textContent=email;if($("#sidebar-avatar"))$("#sidebar-avatar").textContent=first;if($("#topbar-avatar"))$("#topbar-avatar").textContent=first;const adminLink=$("#workspace-admin-link");if(adminLink)adminLink.hidden=!Boolean(d.isAdmin);const journalLink=$("#workspace-journal-link");if(journalLink)journalLink.hidden=!Boolean(d.isAdmin);panel.hidden=false;if(loading)loading.hidden=true;}catch(_){if(loading)loading.hidden=true;panel.hidden=false;say($("#account-feedback"),"We could not load your account. Refresh and retry.","error");}}


 const passwordForm=$("#password-form");
 passwordForm?.addEventListener("submit",async event=>{
  event.preventDefault();
  const currentPassword=passwordForm.elements.currentPassword.value;
  const newPassword=passwordForm.elements.newPassword.value;
  if(newPassword!==passwordForm.elements.confirmPassword.value){say($("#account-feedback"),"The new password entries do not match.","error");return;}
  busy(passwordForm,true,"Changing password…");
  try{
   const result=await api("/api/account/password","PATCH",{currentPassword,newPassword});
   passwordForm.reset();
   busy(passwordForm,false);
   say($("#account-feedback"),result.message||"Your password has changed. Please sign in again.","success");
   setTimeout(()=>location.href="/login/?passwordChanged=1",result.sessionsRevoked===false?4500:1400);
  }catch(error){say($("#account-feedback"),error.message,"error");busy(passwordForm,false);}
 });
 const accountShell=$("#account-workspace"),mobileToggle=$("#mobile-sidebar-toggle");
 if(accountShell&&mobileToggle){
  const closeMenu=()=>{accountShell.classList.remove("mobile-nav-open");mobileToggle.setAttribute("aria-expanded","false");mobileToggle.setAttribute("aria-label","Open navigation");};
  mobileToggle.addEventListener("click",()=>{const open=accountShell.classList.toggle("mobile-nav-open");mobileToggle.setAttribute("aria-expanded",String(open));mobileToggle.setAttribute("aria-label",open?"Close navigation":"Open navigation");});
  document.querySelectorAll("#workspace-sidebar .workspace-nav-link").forEach(link=>link.addEventListener("click",closeMenu));
  accountShell.addEventListener("click",event=>{if(event.target===accountShell&&accountShell.classList.contains("mobile-nav-open"))closeMenu();});
  document.addEventListener("keydown",event=>{if(event.key==="Escape")closeMenu();});
 }
 loadAccount();
 $("#preferences-form")?.addEventListener("submit",async e=>{e.preventDefault();const b=e.currentTarget.querySelector('button[type="submit"]');b.disabled=true;try{const d=await api("/api/account/preferences","PATCH",{marketingOptIn:$("#marketing-opt-in").checked});say($("#account-feedback"),d.marketingOptIn?"Email preference saved.":"You have opted out of product/news email.","success");}catch(err){say($("#account-feedback"),err.message,"error");}finally{b.disabled=false;}});
 $("#logout-button")?.addEventListener("click",async()=>{const b=$("#logout-button");b.disabled=true;try{await api("/api/auth/logout","POST",{});location.href="/login/";}catch(err){say($("#account-feedback"),err.message,"error");b.disabled=false;}});
 async function refreshAdmin(){const jobs=$("#admin-jobs"),projects=$("#admin-projects");const [jr,pr]=await Promise.all([fetch("/api/admin/email/jobs",{credentials:"same-origin"}),fetch("/api/admin/projects",{credentials:"same-origin"})]);const jd=await jr.json().catch(()=>({})),pd=await pr.json().catch(()=>({}));if(jobs){jobs.replaceChildren();(jd.jobs||[]).forEach(j=>{const el=document.createElement("div");el.className="admin-job";const h=document.createElement("strong");h.textContent=j.subject;const m=document.createElement("span");m.textContent=j.status+" · "+j.success_count+"/"+j.total_count+" sent · "+new Date(j.created_at).toLocaleString();const p=document.createElement("p");p.textContent=j.mode+(j.fail_count?" · "+j.fail_count+" failed":"");el.append(h,m,p);jobs.append(el);});if(!(jd.jobs||[]).length)jobs.textContent="No email jobs yet.";}if(projects){projects.replaceChildren();(pd.projects||[]).forEach(p=>{const el=document.createElement("div");el.className="admin-project";const h=document.createElement("strong");h.textContent=p.full_name+" · "+p.project_type;const email=document.createElement("p");email.textContent=p.email+" · "+new Date(p.created_at).toLocaleString();const details=document.createElement("p");details.textContent=p.details;el.append(h,email,details);projects.append(el);});if(!Array.isArray(pd.projects))projects.textContent="Project inquiries unavailable.";else if(!pd.projects.length)projects.textContent="No inquiries yet.";}}
 const adminForm=$("#admin-email-form");
 if(adminForm){(async()=>{try{const r=await fetch("/api/admin/email/stats",{credentials:"same-origin"}),d=await r.json().catch(()=>({}));if(r.status===401){location.href="/login/";return;}if(r.status===403){say($("#admin-page-feedback"),"This account is not on the administrator allowlist.","error");return;}if(!r.ok)throw new Error(d.message||"Admin data is unavailable.");$("#stat-opted-in").textContent=d.optedInRecipients;$("#stat-sent-today").textContent=d.sentToday;$("#stat-limit").textContent=d.dailySoftLimit;$("#admin-panel").hidden=false;await refreshAdmin();}catch(err){say($("#admin-feedback"),err.message,"error");}})();adminForm.elements.mode.addEventListener("change",()=>{const one=adminForm.elements.mode.value==="single";$("#single-recipient-fields").hidden=!one;$("#broadcast-confirm-wrap").hidden=one;});adminForm.addEventListener("submit",async e=>{e.preventDefault();const mode=adminForm.elements.mode.value;if(mode==="broadcast"&&!adminForm.elements.confirmBroadcast.checked){say($("#admin-feedback"),"Confirm this is appropriate for users who opted in.","error");return;}const b=adminForm.querySelector('button[type="submit"]');b.disabled=true;try{const d=await api("/api/admin/email","POST",{mode,email:adminForm.elements.email.value.trim().toLowerCase(),name:adminForm.elements.recipientName.value.trim(),subject:adminForm.elements.subject.value.trim(),bodyText:adminForm.elements.bodyText.value.trim(),confirmBroadcast:!!adminForm.elements.confirmBroadcast.checked});say($("#admin-feedback"),d.message+" Job ID: "+d.jobId,"success");adminForm.reset();$("#single-recipient-fields").hidden=false;$("#broadcast-confirm-wrap").hidden=true;await refreshAdmin();}catch(err){say($("#admin-feedback"),err.message,"error");}finally{b.disabled=false;}});$("#refresh-admin")?.addEventListener("click",refreshAdmin);}
 const unsub=$("#unsubscribe-form");if(unsub){const p=new URLSearchParams(location.search);unsub.elements.email.value=p.get("email")||"";unsub.elements.sig.value=p.get("sig")||"";unsub.addEventListener("submit",async e=>{e.preventDefault();const b=unsub.querySelector('button[type="submit"]');b.disabled=true;try{const r=await api("/api/unsubscribe","POST",{email:unsub.elements.email.value,sig:unsub.elements.sig.value});say($("#unsubscribe-feedback"),r.message,"success");b.hidden=true;}catch(err){say($("#unsubscribe-feedback"),err.message,"error");b.disabled=false;}});}

 // Keep the public support address available from every TeamPeach footer.
 const contactFooter=document.querySelector(".site-footer .footer-bottom, .workspace-footer");
 if(contactFooter&&!contactFooter.querySelector("[data-teampeach-contact]")){
  const contactLink=document.createElement("a");
  contactLink.href="mailto:contact@teampeach.org";
  contactLink.textContent="contact@teampeach.org";
  contactLink.dataset.teampeachContact="true";
  contactFooter.append(contactLink);
 }

})();
