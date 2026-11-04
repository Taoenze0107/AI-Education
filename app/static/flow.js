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
function captureDraft(){
 const fields={};
 for(const el of document.querySelectorAll("input[id],select[id],textarea[id]")){
  if(el.closest("#labTutor,.tutor-feedback,#academyRoot,.learning-review"))continue;
  if(el.type==="file"||el.dataset?.uiOnly!==undefined||el.id.startsWith("row-")||DYNAMIC_ROWS.some(id=>$(id).contains(el)))continue;
  fields[el.id]={value:el.value,checked:el.checked};
 }
 const rows={};
 for(const id of DYNAMIC_ROWS) rows[id]=[...$(id).children].map(row=>Object.fromEntries([...row.querySelectorAll("[data-role]")].map(el=>[el.dataset.role,el.value])));
 return {sessionId:state.session?.session_id||null,fields,rows,mode:state.mode,file:importedMaterialFile,runs:[...importedCsvRuns.entries()],charts:lastCharts,status:$("materialAnalysisStatus").textContent,uploadStatus:$("csvImportStatus").textContent};
}
function saveDraft(){
 if(!flowReady)return;
 try{sessionStorage.setItem(DRAFT_KEY,JSON.stringify(captureDraft()));}catch(_){ /* A large file may exceed storage. The running form is unaffected. */ }
}
function restoreDraft(){
 let draft;
 try{draft=JSON.parse(sessionStorage.getItem(DRAFT_KEY));}catch(_){return;}
 if(!draft||draft.sessionId!==(state.session?.session_id||null))return;
 for(const [id,values] of Object.entries(draft.fields||{})){
  const el=$(id);if(!el||!["INPUT","SELECT","TEXTAREA"].includes(el.tagName))continue;
  if(id==="experimentId")addExperiment(values.value);
  el.value=values.value??"";
  if(el.type==="checkbox")el.checked=!!values.checked;
 }
 for(const id of DYNAMIC_ROWS){
  if(!Array.isArray(draft.rows?.[id]))continue;
  $(id).replaceChildren();
  for(const values of draft.rows[id]){
   const row=id==="variableRows"?addVariable():id==="checkRows"?addCheck():addKeyValue(id);
   for(const el of row.querySelectorAll("[data-role]"))if(Object.hasOwn(values,el.dataset.role))el.value=values[el.dataset.role];
  }
 }
 importedMaterialFile=draft.file||null;
 importedCsvRuns=new Map(draft.runs||[]);
 $("csvRunSelect").replaceChildren(...[...importedCsvRuns.keys()].map(value=>{const option=node("option",value);option.value=value;return option;}));
 if(draft.fields?.csvRunSelect)$("csvRunSelect").value=draft.fields.csvRunSelect.value;
 $("csvRunFields").hidden=importedCsvRuns.size<=1;
 $("csvImportStatus").textContent=draft.uploadStatus||"";
 $("materialAnalysisStatus").textContent=draft.status||"";
 if(draft.charts){lastCharts=draft.charts;renderMaterialCharts(lastCharts);}
 state.mode=draft.mode==="json"?"json":"guided";
 document.querySelector(`input[name="entryMode"][value="${state.mode}"]`).checked=true;
 $("jsonFields").hidden=state.mode!=="json";
 document.querySelector('[data-view="calculation"] .evidence-group').hidden=state.mode==="json";
 $("studentExplanation").parentElement.hidden=state.mode==="json";
 $("evidenceReview").hidden=state.mode==="json";
 if(state.mode==="json")document.querySelector(".advanced-mode").open=true;
 sourceVisibility();
 return true;
}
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
document.addEventListener("input",()=>{refreshCalculationReference();renderOverview();if(flowReady)saveDraft();});
document.addEventListener("change",()=>{if(flowReady){configureExperiment();renderOverview();window.refreshAcademy?.();saveDraft();}});
window.addEventListener("pagehide",saveDraft);
window.addEventListener("tutor-ready",()=>{
 const restored=restoreDraft();flowReady=true;window.tutorReady=true;
 ensureRecordIdentity();persist();
 $("recordSettings").open=!restored&&!rememberedRecord&&!state.session;
 renderPage();saveDraft();
});
renderPage();
