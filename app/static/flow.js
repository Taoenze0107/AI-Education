"use strict";
// Three tasks share the same mounted form. Legacy links reveal the relevant disclosure.
const PAGE_ROUTES={"/":"home","/data":"data","/calculation":"calculation","/diagnosis":"diagnosis","/history":"history","/library":"library","/help":"help"};
function resolveFlowRoute(pathname,hash=""){
 const aliases={
  "/experiment":["/data",""],
  "/review":["/calculation","#evidenceReview"],
  "/observations":["/calculation","#observationDetails"],
  "/checks":["/calculation","#conditionDetails"],
  "/revision":["/diagnosis","#revisionDetails"]
 };
 const target=aliases[pathname];
 return {pathname:target?.[0]||pathname,hash:hash||target?.[1]||""};
}
function pageForPath(path){
 path=resolveFlowRoute(path).pathname;
 if(PAGE_ROUTES[path])return PAGE_ROUTES[path];
 if(/^\/experiments\/[a-z0-9_]+$/.test(path))return "topic";
 if(/^\/practice\/[a-z0-9_-]+$/.test(path))return "practice";
 return null;
}
PAGE_ROUTES["/experiments"]="catalog";
const FLOW_PAGES=new Set(["data","calculation","diagnosis"]);
const DRAFT_KEY="at-lab-tutor-draft-v3";
const DYNAMIC_ROWS=["variableRows","checkRows","measurementRows","metadataRows"];
let flowReady=false;
const initialRoute=resolveFlowRoute(location.pathname,location.hash);
if(initialRoute.pathname!==location.pathname||initialRoute.hash!==location.hash)history.replaceState({},"",initialRoute.pathname+location.search+initialRoute.hash);
let currentPage=pageForPath(location.pathname)||"home";
let lastCharts=null;
let lastPanelTarget="";
let rememberedRecord=false;
try{rememberedRecord=!!JSON.parse(localStorage.getItem(STORAGE_KEY))?.experiment_id;}catch(_){}
function ensureRecordIdentity(){
 if($("studentId").value.trim())return $("studentId").value.trim();
 const suffix=window.crypto?.randomUUID?.().slice(0,8)||Math.random().toString(36).slice(2,10);
 $("studentId").value=`lab-${suffix}`;
 return $("studentId").value;
}
window.ensureRecordIdentity=ensureRecordIdentity;
// An experiment and record identity own their draft, even while the select already
// points at the next experiment. Cached sessions are rechecked before reuse.
const EXPERIMENT_DRAFT_PREFIX="at-lab-tutor-experiment-draft-v1:";
const experimentDrafts=new Map(), unsavedExperimentDrafts=new Set(), verifiedDraftSessions=new Map();
let activeDraftContext=null, changingExperimentDraft=false, draftsSuspended=false;
let pendingSessionDraft=null, draftVerification=0, deferredDraftFields={};
let draftReadyPromise=Promise.resolve(), resolveDraftReady=null;
function settleExperimentDraftReady(){resolveDraftReady?.();resolveDraftReady=null;}
window.whenExperimentDraftReady=()=>draftReadyPromise;
let startupExperimentDraft=null;
try{startupExperimentDraft=JSON.parse(sessionStorage.getItem(DRAFT_KEY));}catch(_){}
function draftAccount(){try{return localStorage.getItem("at-account-change")||"local";}catch(_){return "local";}}
function draftContext(){return {account:draftAccount(),studentId:$("studentId").value.trim(),courseId:$("courseId").value.trim(),experimentId:$("experimentId").value};}
function draftContextKey(owner){return JSON.stringify([owner.account,owner.studentId,owner.courseId,owner.experimentId]);}
function draftOwner(draft){
 if(draft?.owner)return draft.owner;
 const fields=draft?.fields;
 if(!fields?.experimentId||!fields?.studentId)return null;
 return {account:draftAccount(),experimentId:fields.experimentId.value,studentId:String(fields.studentId.value||"").trim(),courseId:String(fields.courseId?.value||"").trim()};
}
function draftOwnedBy(draft,owner){const source=draftOwner(draft);return !!source&&draftContextKey(source)===draftContextKey(owner);}
function draftSessionMatches(session,owner){return !!session&&session.experiment_id===owner.experimentId&&session.student_id===owner.studentId&&(session.course_id||"")===owner.courseId;}
function captureDraft(){
 const fields=typeof deferredDraftFields!=="undefined"?{...deferredDraftFields}:{};
 for(const el of document.querySelectorAll("input[id],select[id],textarea[id]")){
  if(el.closest("#labTutor,.tutor-feedback,#academyRoot,.learning-review,[data-view='history'],[data-view='library'],[data-view='catalog'],[data-view='topic'],[data-view='practice'],[data-view='help']"))continue;
  if(el.type==="file"||el.dataset?.uiOnly!==undefined||el.id.startsWith("row-")||DYNAMIC_ROWS.some(id=>$(id).contains(el)))continue;
  fields[el.id]={value:el.value,checked:el.checked};
 }
 const rows={};
 for(const id of DYNAMIC_ROWS) rows[id]=[...$(id).children].map(row=>Object.fromEntries([...row.querySelectorAll("[data-role]")].map(el=>[el.dataset.role,el.value])));
 const owner=typeof activeDraftContext!=="undefined"&&activeDraftContext?{...activeDraftContext}:null;
 if(owner)for(const [id,key] of [["experimentId","experimentId"],["studentId","studentId"],["courseId","courseId"]])fields[id]={value:owner[key],checked:false};
 const runtime={session:state.session,attempt:state.attempt,attemptPayload:state.attemptPayload,history:state.history,savedOutcomes:[...(state.savedOutcomes||[])],uncertainSave:!!state.uncertainSave};
 return {version:4,owner,sessionId:state.session?.session_id||null,fields,rows,mode:state.mode,file:importedMaterialFile,runs:[...importedCsvRuns.entries()],charts:lastCharts,status:$("materialAnalysisStatus").textContent,uploadStatus:$("csvImportStatus").textContent,readings:window.LabReadings?.capture?.(),runtime};
}
function updateDraftStatus(){
 const status=document.querySelector(".draft-status");if(!status)return;
 const retry=status.querySelector?.("button");retry?.remove();
 status.textContent=unsavedExperimentDrafts.size?"部分草稿仅保留在当前页面；刷新前请复制读数。":"各实验草稿保存在当前标签页，切换后可恢复。";
 status.setAttribute("role","status");
 if(pendingSessionDraft?.failed){
  status.textContent="草稿已恢复，历史记录尚未核对；请重试后提交。";
  const button=node("button","重新核对历史记录","plain");button.type="button";
  button.addEventListener("click",()=>verifyDraftSession(pendingSessionDraft.draft));status.append(button);
 }
}
function readExperimentDraft(owner){
 const key=draftContextKey(owner);if(experimentDrafts.has(key))return experimentDrafts.get(key);
 try{const draft=JSON.parse(sessionStorage.getItem(EXPERIMENT_DRAFT_PREFIX+encodeURIComponent(key)));if(draftOwnedBy(draft,owner)){experimentDrafts.set(key,draft);return draft;}}catch(_){}
 return null;
}
function saveDraft(){
 if(!flowReady||draftsSuspended||changingExperimentDraft)return;
 activeDraftContext ||= draftContext();
 let draft=captureDraft();
 if(pendingSessionDraft&&draftOwnedBy(pendingSessionDraft.draft,activeDraftContext)){
  draft.runtime=pendingSessionDraft.draft.runtime;draft.sessionId=pendingSessionDraft.draft.sessionId;
 }
 // Copy both form and session state: subsequent resets must not mutate the source.
 draft=clone(draft);
 const key=draftContextKey(activeDraftContext);experimentDrafts.set(key,draft);
 let saved=true;
 for(const name of [DRAFT_KEY,EXPERIMENT_DRAFT_PREFIX+encodeURIComponent(key)]){
  try{sessionStorage.setItem(name,JSON.stringify(draft));}catch(_){saved=false;try{sessionStorage.removeItem(name);}catch(_){} }
 }
 if(saved)unsavedExperimentDrafts.delete(key);else unsavedExperimentDrafts.add(key);
 updateDraftStatus();
 return saved;
}
function restoreExperimentDraftFields(){
 for(const [id,values] of Object.entries(deferredDraftFields)){
  const el=$(id);if(!el||!['INPUT','SELECT','TEXTAREA'].includes(el.tagName)||el.type==="file")continue;
  if(id==="experimentId")addExperiment(values.value);
  el.value=values.value??"";if(el.type==="checkbox")el.checked=!!values.checked;
  delete deferredDraftFields[id];
 }
}
window.restoreExperimentDraftFields=restoreExperimentDraftFields;
function applyDraftFields(draft){
 deferredDraftFields={...(draft.fields||{})};restoreExperimentDraftFields();
 for(const id of DYNAMIC_ROWS){
  if(!Array.isArray(draft.rows?.[id]))continue;
  $(id).replaceChildren();
  for(const values of draft.rows[id]){
   const row=id==="variableRows"?addVariable():id==="checkRows"?addCheck():addKeyValue(id);
   for(const el of row.querySelectorAll("[data-role]"))if(Object.hasOwn(values,el.dataset.role))el.value=values[el.dataset.role];
  }
 }
 importedMaterialFile=draft.file||null;
 importedCsvRuns=new Map(Array.isArray(draft.runs)?draft.runs:[]);
 $("csvRunSelect").replaceChildren(...[...importedCsvRuns.keys()].map(value=>{const option=node("option",value);option.value=value;return option;}));
 if(draft.fields?.csvRunSelect)$("csvRunSelect").value=draft.fields.csvRunSelect.value;
 $("csvRunFields").hidden=importedCsvRuns.size<=1;
 $("csvImportStatus").textContent=draft.uploadStatus||"";
 $("materialAnalysisStatus").textContent=draft.status||"";
 lastCharts=draft.charts||null;$("materialCharts").replaceChildren();$("materialCharts").hidden=!lastCharts;
 if(lastCharts)renderMaterialCharts(lastCharts);
 state.mode=draft.mode==="json"?"json":"guided";
 document.querySelector(`input[name="entryMode"][value="${state.mode}"]`).checked=true;
 $("jsonFields").hidden=state.mode!=="json";
 document.querySelector('[data-view="calculation"] .evidence-group').hidden=state.mode==="json";
 $("studentExplanation").parentElement.hidden=state.mode==="json";
 $("evidenceReview").hidden=state.mode==="json";
 if(state.mode==="json")document.querySelector(".advanced-mode").open=true;
 if(draft.readings)window.LabReadings?.restore?.(draft.readings);
 else window.LabReadings?.hydrate?.($("quickVoltage").value,$("quickCurrent").value);
 sourceVisibility();window.LabReadings?.refreshReference?.();
}
function applyDraftRuntime(draft,serverHistory=null){
 const runtime=draft.runtime||{},session=serverHistory?.session||runtime.session;
 if(!draftSessionMatches(session,activeDraftContext))return false;
 setSession(clone(session));
 state.savedOutcomes=new Set(serverHistory?[]:runtime.savedOutcomes||[]);
 const history=serverHistory||runtime.history;
 if(history?.session?.session_id===session.session_id)renderHistory(clone(history));
 const selected=history?.attempts?.find(item=>item.attempt_id===runtime.attempt?.attempt_id)||(serverHistory?history?.attempts?.at(-1):null);
 const attempt=selected?.response||(!serverHistory?runtime.attempt:null);
 if(attempt){
  const outcome=selected?.outcome||null;
  selectAttempt(clone(attempt),outcome,false,clone(selected?.request||runtime.attemptPayload||null));
  if(!outcome&&state.savedOutcomes.has(attempt.attempt_id)){
   $("outcomeForm").hidden=true;$("outcomeSaved").hidden=false;$("outcomeSaved").textContent="本轮修改已保存，可在历史记录查看。";
  }
 }
 state.uncertainSave=serverHistory?false:!!runtime.uncertainSave;
 verifiedDraftSessions.set(session.session_id,draftContextKey(activeDraftContext));
 return true;
}
function verifyDraftSession(draft){
 if(state.busy||draftsSuspended||!draftOwnedBy(draft,activeDraftContext))return;
 const ticket=++draftVerification,ownerKey=draftContextKey(activeDraftContext);
 settleExperimentDraftReady();draftReadyPromise=new Promise(resolve=>{resolveDraftReady=resolve;});
 pendingSessionDraft={draft,failed:false};state.uncertainSave=true;updateDraftStatus();
 const verificationAction=action("正在核对这次实验的历史记录…",async()=>{
  try{
   const history=await request(`/api/v1/sessions/${encodeURIComponent(draft.sessionId)}/history`);
   if(ticket!==draftVerification||draftsSuspended||ownerKey!==draftContextKey(activeDraftContext))return;
   if(history.session?.session_id!==draft.sessionId||!draftSessionMatches(history.session,activeDraftContext)){
    const error=new Error("这条历史记录与当前实验信息不一致。");error.httpStatus=403;throw error;
   }
   const current=captureDraft();pendingSessionDraft=null;
   changingExperimentDraft=true;
   try{applyDraftRuntime(draft,history);applyDraftFields(current);}finally{changingExperimentDraft=false;}
   persist();saveDraft();renderPage();announce("已恢复本实验草稿和历史记录，可以继续修改或提交。");
  }catch(error){
   if(ticket!==draftVerification||draftsSuspended)return;
   if([401,403,404].includes(error.httpStatus)){
    pendingSessionDraft=null;state.uncertainSave=false;
    draft.runtime=null;draft.sessionId=null;
    persist();saveDraft();
    announce("原记录无法在当前账号打开；已保留读数，提交后会建立新记录。请在历史记录中核对原记录。");
   }else{
    pendingSessionDraft={draft,failed:true};state.uncertainSave=true;updateDraftStatus();
    announce("草稿已恢复，但暂时无法核对历史记录。请点击“重新核对历史记录”后再提交。");
   }
  }
 });
 // The action must release its busy lock before a caller opens a replacement prompt.
 const settled=()=>{if(ticket===draftVerification)settleExperimentDraftReady();};
 Promise.resolve(verificationAction).then(settled,settled);
}
window.canRestoreExperimentDraft=function(draft){
 const owner=activeDraftContext||draftContext();
 if(!draftOwnedBy(draft,owner))return false;
 const sessionId=pendingSessionDraft?.draft.sessionId||state.session?.session_id||null;
 return (draft.sessionId||null)===sessionId;
};
function restoreDraft(){
 activeDraftContext=draftContext();
 if(state.session&&draftSessionMatches(state.session,activeDraftContext))verifiedDraftSessions.set(state.session.session_id,draftContextKey(activeDraftContext));
 const stored=readExperimentDraft(activeDraftContext);
 const draft=draftOwnedBy(startupExperimentDraft,activeDraftContext)?startupExperimentDraft:stored;
 if(!draft)return false;
 // An explicit assignment or a different verified session owns the mounted form.
 if(state.session&&(draft.sessionId||null)!==state.session.session_id)return false;
 if(!draft.version&&(draft.sessionId||null)!==(state.session?.session_id||null))return false;
 applyDraftFields(draft);
 if(draft.runtime?.session){
  if(verifiedDraftSessions.get(draft.sessionId)===draftContextKey(activeDraftContext)){
   const verifiedHistory=state.history?.session?.session_id===draft.sessionId?state.history:null;
   changingExperimentDraft=true;try{applyDraftRuntime(draft,verifiedHistory);applyDraftFields(draft);}finally{changingExperimentDraft=false;}
  }else pendingSessionDraft={draft,failed:false};
 }
 return true;
}
window.switchExperimentDraft=function(nextId,{title}={}){
 if(!flowReady||draftsSuspended)return false;
 if(state.busy){if(activeDraftContext)$("experimentId").value=activeDraftContext.experimentId;announce("正在处理，请稍候再切换实验。");return true;}
 activeDraftContext ||= draftContext();
 const next={...draftContext(),experimentId:nextId};
 if(draftContextKey(next)===draftContextKey(activeDraftContext))return true;
 saveDraft();
 const draft=readExperimentDraft(next);draftVerification++;settleExperimentDraftReady();pendingSessionDraft=null;
 changingExperimentDraft=true;
 try{
  clearErrors();resetSession();state.savedOutcomes=new Set();activeDraftContext=next;deferredDraftFields={};
  addExperiment(nextId,title);$("experimentId").value=nextId;$("studentId").value=next.studentId;$("courseId").value=next.courseId;
  fillPayload(emptyPayload());
  if(draft){
   if(draft.runtime?.session&&verifiedDraftSessions.get(draft.sessionId)===draftContextKey(next))applyDraftRuntime(draft);
   else if(draft.runtime?.session)pendingSessionDraft={draft,failed:false};
   applyDraftFields(draft);
  }
 }finally{changingExperimentDraft=false;}
 ensureRecordIdentity();activeDraftContext=draftContext();persist();refreshLocks();renderPage();saveDraft();
 announce(draft?"已恢复本实验的草稿，其他实验的草稿也已保留。":"已为本实验准备空白草稿，其他实验的草稿已保留。");
 if(pendingSessionDraft)verifyDraftSession(pendingSessionDraft.draft);
 return true;
};
// History navigation changes the mounted session outside the experiment chooser.
const draftOriginalReset=resetSession,draftOriginalSetSession=setSession;
resetSession=function(...args){
 if(flowReady&&!changingExperimentDraft)saveDraft();
 const result=draftOriginalReset(...args);
 if(flowReady&&!changingExperimentDraft){activeDraftContext=draftContext();draftVerification++;settleExperimentDraftReady();pendingSessionDraft=null;deferredDraftFields={};}
 return result;
};
setSession=function(session){
 if(flowReady&&!changingExperimentDraft){
  if(state.session&&(activeDraftContext?.experimentId!==session.experiment_id||activeDraftContext?.studentId!==session.student_id||(activeDraftContext?.courseId||"")!==(session.course_id||"")))saveDraft();
  activeDraftContext={account:draftAccount(),experimentId:session.experiment_id,studentId:session.student_id,courseId:session.course_id||""};
  draftVerification++;settleExperimentDraftReady();pendingSessionDraft=null;deferredDraftFields={};
 }
 const result=draftOriginalSetSession(session);
 if(activeDraftContext&&draftSessionMatches(session,activeDraftContext))verifiedDraftSessions.set(session.session_id,draftContextKey(activeDraftContext));
 return result;
};
window.addEventListener("lab-account-changed",()=>{
 draftsSuspended=true;draftVerification++;settleExperimentDraftReady();pendingSessionDraft=null;activeDraftContext=null;
 experimentDrafts.clear();unsavedExperimentDrafts.clear();verifiedDraftSessions.clear();deferredDraftFields={};startupExperimentDraft=null;
 try{for(const name of Object.keys(sessionStorage))if(name.startsWith("at-lab-tutor-"))sessionStorage.removeItem(name);}catch(_){}
});
function renderOverview(){
 const checks=[...$("checkRows").children].filter(row=>fieldValue(row,"name").value.trim());
 const confirmed=checks.filter(row=>["true","false"].includes(fieldValue(row,"passed").value)).length;
 const definitions=[
  ["观察记录",$("includeAnomaly").checked&&$("observedFeatures").value.trim(),$("anomalySummary").value||"还没有观察描述。展开下方观察记录补充。"],
  ["条件核查",$("includeConsistency").checked&&confirmed,`${checks.length} 项检查，${confirmed} 项已有结论；未核实的条件保留“待确认”。`]
 ];
 $("evidenceOverview").replaceChildren(...definitions.map(([title,ready,description])=>{
  const row=node("div",null,"evidence-item");row.append(node("strong",title),node("p",description),node("span",ready?"已填写":"待补充",`evidence-state ${ready?"":"pending"}`));return row;
 }));
 const observationReady=!!definitions[0][1];
 $("evidenceReviewStatus").textContent=`${observationReady?"观察已填写":"观察待补充"} · ${confirmed}/${checks.length} 项有结论`;
}
function configureExperiment(){
 const ohms=$("experimentId").value==="ohms_law";
 $("quickInputHeading").closest("section").hidden=!ohms;
 $("csvImportHeading").closest("section").hidden=!ohms;
 $("autoAnomalyButton").hidden=!ohms;
 $("autoAnomalyHint").hidden=!ohms;
 $("observationDescription").textContent=ohms
  ?"可以使用自动分析，也可以补充自己的观察。"
  :"根据实验记录补充观察到的特征与异常判断。";
 document.querySelector('[data-view="data"] .page-description').textContent=ohms
  ?"上传实验表，或直接填写读数。伏安法数据可自动分析。"
  :"填写本次实验的测量记录，再核对观察与计算证据。";
 const raw=document.querySelector(".advanced-data");
 if(!ohms&&!["rc_time_constant","simple_pendulum"].includes($("experimentId").value)&&!window.catalogHasInput?.($("experimentId").value))raw.open=true;
 $("flowExperimentLabel").textContent=EXPERIMENTS[$("experimentId").value]||$("experimentId").value;
 $("recordExperimentLabel").textContent=$("flowExperimentLabel").textContent;
}
function revealRoutePanel({focus=false}={}){
 const key=location.pathname+location.hash;
 if(!location.hash){lastPanelTarget="";return;}
 if(key===lastPanelTarget&&!focus)return;
 const allowed=new Set(["recordSettings","measurementCard","evidenceReview","observationDetails","conditionDetails","revisionDetails"]);
 let id;try{id=decodeURIComponent(location.hash.slice(1));}catch(_){return;}
 if(!allowed.has(id))return;
 const target=$(id);if(!target||target.closest("[data-view]")?.dataset.view!==currentPage)return;
 for(let parent=target;parent;parent=parent.parentElement)if(parent.tagName==="DETAILS")parent.open=true;
 lastPanelTarget=key;
 target.scrollIntoView({block:"start",behavior:"auto"});
 if(focus)target.querySelector(":scope > summary")?.focus({preventScroll:true});
}
function renderPage({focus=false}={}){
 document.querySelectorAll("[data-view]").forEach(el=>el.hidden=el.dataset.view!==currentPage);
 document.body.dataset.page=currentPage;
 window.clearTransientStatus?.(currentPage);
 window.reconcileValidationErrors?.(currentPage);
 document.querySelector(".flow-frame").hidden=!FLOW_PAGES.has(currentPage);
 const step=currentPage;
 for(const link of document.querySelectorAll(".step-nav a")){
  if(PAGE_ROUTES[link.pathname]===step)link.setAttribute("aria-current","step");else link.removeAttribute("aria-current");
 }
 for(const link of document.querySelectorAll(".masthead nav a")){
  const active=["/data","/experiment"].includes(link.pathname)?FLOW_PAGES.has(currentPage):link.pathname==="/experiments"?["catalog","topic","practice"].includes(currentPage):PAGE_ROUTES[link.pathname]===currentPage;
  if(active)link.setAttribute("aria-current","page");else link.removeAttribute("aria-current");
 }
 window.renderCatalogPage?.(currentPage,location.pathname);
 configureExperiment();renderOverview();refreshCalculationReference();
 window.refreshCatalog?.();
 window.refreshLearning?.();
  window.refreshAcademy?.();
  window.refreshLearningReview?.();
 restoreExperimentDraftFields();
 window.LabReadings?.refreshReference?.();
 $("revisionEmpty").hidden=!!state.attempt;
 const heading=document.querySelector(`[data-view="${currentPage}"] h1`);
 document.title=`${heading?.textContent||"实验学习助手"} | 实验学习助手`;
 if(focus){window.scrollTo(0,0);heading?.focus({preventScroll:true});}
 if(flowReady)revealRoutePanel({focus});
}
function goPage(path,{replace=false,focus=true,save=true}={}){
 const url=new URL(path,location.origin),resolved=resolveFlowRoute(url.pathname,url.hash);
 url.pathname=resolved.pathname;url.hash=resolved.hash;
 const target=url.pathname+url.search+url.hash;
 if(url.origin!==location.origin||!pageForPath(url.pathname))return;
 if(FLOW_PAGES.has(pageForPath(url.pathname))&&flowReady){ensureRecordIdentity();persist();}
 if(save)saveDraft();
 if(location.pathname+location.search+location.hash!==target)history[replace?"replaceState":"pushState"]({},"",target);
 currentPage=pageForPath(url.pathname);renderPage({focus});
}
window.flowReveal=function(element){
 if(!flowReady)return;
 if(!element)return;
 const view=element.closest("[data-view]");
 if(view&&view.dataset.view!==currentPage){
  const route=Object.keys(PAGE_ROUTES).find(path=>PAGE_ROUTES[path]===view.dataset.view);
  goPage(route,{focus:false});
 }
 for(let parent=element.parentElement;parent;parent=parent.parentElement)if(parent.tagName==="DETAILS")parent.open=true;
};
document.addEventListener("click",event=>{
 const link=event.target.closest("a[data-route]");
 if(!link||event.defaultPrevented||event.button!==0||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;
 event.preventDefault();
 if(state.busy){announce("正在处理，请稍候再跳转。");return;}
 const target=link.pathname+link.search+link.hash;
 goPage(target);
});
window.addEventListener("popstate",()=>{saveDraft();currentPage=pageForPath(location.pathname)||"home";renderPage({focus:true});});
function refreshCalculationReference(){
 const reference=$("referenceResult").value.trim(),unit=$("mathUnit").value.trim();
 $("referencePreview").textContent=reference
  ?`当前参考：${reference}${unit?` ${unit}`:""}。与自己的结果比较，并检查差异的原因。`
  :"尚未设置参考值。你仍可提交公式、变量和自己的结果，由系统独立复算。";
}
window.refreshCalculationReference=refreshCalculationReference;
document.addEventListener("input",event=>{if(event.target?.id)delete deferredDraftFields[event.target.id];refreshCalculationReference();renderOverview();if(flowReady)saveDraft();});
document.addEventListener("change",event=>{if(event.target?.id)delete deferredDraftFields[event.target.id];if(flowReady){configureExperiment();renderOverview();window.refreshAcademy?.();saveDraft();}});
window.addEventListener("pagehide",saveDraft);
window.addEventListener("tutor-ready",()=>{
 const restored=restoreDraft();flowReady=true;window.tutorReady=true;
 ensureRecordIdentity();activeDraftContext=draftContext();persist();
 $("recordSettings").open=!restored&&!rememberedRecord&&!state.session;
 renderPage();saveDraft();
 if(pendingSessionDraft)verifyDraftSession(pendingSessionDraft.draft);
});
renderPage();
