"use strict";
// Run the production draft controller against inert fields and a controlled server.
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const vm=require("node:vm");
const source=fs.readFileSync(path.join(__dirname,"../app/static/flow.js"),"utf8");
const controller=source.slice(source.indexOf("// An experiment and record identity"),source.indexOf("function renderOverview(){"));
assert.ok(controller.includes("window.switchExperimentDraft="));
const plain=value=>JSON.parse(JSON.stringify(value));
function storage(initial={}){
 const values=new Map(Object.entries(initial));
 return {values,fail:false,getItem(key){return values.get(key)??null;},setItem(key,value){if(this.fail)throw new Error("quota exceeded");values.set(key,String(value));},removeItem(key){values.delete(key);}};
}
function create({sessionStorage=storage(),localStorage=storage(),student="student-A",course="course-A",experiment="ohms_law",session=null}={}){
 const fields=new Map(),listeners=new Map(),messages=[],tasks=[];
 function element(id,tagName="INPUT"){
  const el={id,tagName,type:"text",value:"",checked:false,hidden:false,textContent:"",dataset:{},children:[],parentElement:{hidden:false},
   contains(child){return this.children.some(row=>row===child||Object.values(row.fields||{}).includes(child));},
   closest(){return null;},querySelector(){return null;},querySelectorAll(){return [];},setAttribute(){},
   append(...children){this.children.push(...children);},replaceChildren(...children){this.children=children;},addEventListener(name,fn){this[name]=fn;}};
  fields.set(id,el);return el;
 }
 function $(id){return fields.get(id)||null;}
 for(const id of ["experimentId","studentId","courseId","studentResult","studentExplanation","quickVoltage","quickCurrent","csvImportStatus","materialAnalysisStatus","materialCharts","csvRunFields","jsonFields","evidenceReview","outcomeForm","outcomeSaved","sessionStudentId","catalogDataOrigin","catalogAnalysisCache","revision"]){element(id);}
 element("csvRunSelect","SELECT");
 const rows=["variableRows","checkRows","measurementRows","metadataRows"];rows.forEach(id=>element(id,"DIV"));
 $("studentId").value=student;$("courseId").value=course;$("experimentId").value=experiment;
 const special={};
 const status=element("draft-status","SPAN");
 const context={$,state:{busy:false,epoch:0,session,attempt:null,attemptPayload:null,history:null,mode:"guided",savedOutcomes:new Set(),uncertainSave:false},
  flowReady:true,DYNAMIC_ROWS:rows,DRAFT_KEY:"at-lab-tutor-draft-v3",importedCsvRuns:new Map(),importedMaterialFile:null,lastCharts:null,
  sessionStorage,localStorage,clone:plain,document:{querySelectorAll(selector){return selector==="input[id],select[id],textarea[id]"?[...fields.values()].filter(el=>["INPUT","SELECT","TEXTAREA"].includes(el.tagName)):[];},querySelector(selector){if(selector===".draft-status")return status;return special[selector]||(special[selector]=element("special-"+Object.keys(special).length,"DIV"));}},
  window:{addEventListener(name,fn){listeners.set(name,fn);},LabReadings:{value:null,capture(){return this.value;},restore(value){this.value=value;},hydrate(voltage,current){this.value={voltage,current};},refreshReference(){}}},
  node(tag,text){const result=element("node-"+fields.size,tag.toUpperCase());result.textContent=text??"";return result;},
  addExperiment(){},announce(message){messages.push(message);},sourceVisibility(){},refreshLocks(){},clearErrors(){},renderPage(){},renderMaterialCharts(value){$("materialCharts").append({chart:value});},
  persist(){localStorage.setItem("at-lab-tutor-session-v2",JSON.stringify({student_id:$("studentId").value,course_id:$("courseId").value,experiment_id:$("experimentId").value,session_id:context.state.session?.session_id||null}));},
  resetSession(){context.state.session=null;context.state.attempt=null;context.state.history=null;context.state.attemptPayload=null;context.state.uncertainSave=false;context.state.epoch++;$("revision").value="";},
  setSession(value){context.state.session=value;$("studentId").value=value.student_id;$("courseId").value=value.course_id||"";$("experimentId").value=value.experiment_id;},
  selectAttempt(value,outcome,focus,payload){context.state.attempt=value;context.state.attemptPayload=payload;$("revision").value="";if(outcome)context.state.savedOutcomes.add(value.attempt_id);},
  renderHistory(history){context.state.history=history;for(const item of history.attempts||[])if(item.outcome)context.state.savedOutcomes.add(item.attempt_id);},
  ensureRecordIdentity(){if(!$("studentId").value)$("studentId").value="lab-generated";},
  emptyPayload(){return {};},fillPayload(){context.importedMaterialFile=null;context.importedCsvRuns=new Map();context.lastCharts=null;for(const id of ["quickVoltage","quickCurrent","studentResult","studentExplanation","catalogDataOrigin","catalogAnalysisCache"])$(id).value="";for(const id of rows)$(id).replaceChildren();$("csvImportStatus").textContent="";$("materialAnalysisStatus").textContent="";$("materialCharts").replaceChildren();$("materialCharts").hidden=true;context.window.LabReadings.hydrate("","");},
  request:async()=>{throw new Error("No server response configured");},
  action(message,fn){context.state.busy=true;const task=Promise.resolve().then(fn).finally(()=>{context.state.busy=false;});tasks.push(task);return task;}
 };
 function row(container,values={}){const result={fields:Object.fromEntries(Object.entries(values).map(([key,value])=>[key,{dataset:{role:key},value:String(value)}])),querySelectorAll(){return Object.values(this.fields);}};$(container).children.push(result);return result;}
 context.addVariable=()=>row("variableRows",{key:"",value:""});context.addCheck=()=>row("checkRows",{name:"",passed:""});context.addKeyValue=id=>row(id,{key:"",kind:"",value:""});
 vm.createContext(context);vm.runInContext(controller,context);
 vm.runInContext("activeDraftContext=draftContext(); if(state.session)verifiedDraftSessions.set(state.session.session_id,draftContextKey(activeDraftContext));",context);
 return {context,$,fields,listeners,messages,status,rows,row,sessionStorage,localStorage,async settle(){while(tasks.length)await tasks.shift();},run:code=>vm.runInContext(code,context)};
}
function session(id,experiment="ohms_law",student="student-A",course="course-A"){return {session_id:id,experiment_id:experiment,student_id:student,course_id:course};}
function record(env,label){const {$,context:c,row}=env;$("studentResult").value=label;$("quickVoltage").value=label+" V";$("quickCurrent").value=label+" mA";$("revision").value=label+" revision";c.importedMaterialFile={filename:label+".xlsx",content_base64:label+" bytes"};c.importedCsvRuns=new Map([[label,{voltage_V:[1,2],current_mA:[3,4]}]]);$("csvRunSelect").value=label;c.lastCharts={label};$("csvImportStatus").textContent=label+" imported";row("measurementRows",{key:"label",kind:"string",value:label});c.window.LabReadings.value={rows:[[label,"current"]],invalid:"kept"};}
(async()=>{
 const A=session("session-A"),env=create({session:A}),{$,context:c}=env;
 c.state.attempt={attempt_id:"attempt-A",attempt_number:1};c.state.attemptPayload={mathematics:{student_result:12}};
 c.state.history={session:A,attempts:[{attempt_id:"attempt-A",request:c.state.attemptPayload,response:c.state.attempt,outcome:null}]};c.state.savedOutcomes=new Set(["saved-A"]);
 record(env,"A");
 // Native selects have changed before their change handler runs.
 $("experimentId").value="rc_time_constant";
 assert.equal(c.window.switchExperimentDraft("rc_time_constant"),true);
 assert.equal($("studentResult").value,"");assert.equal(c.importedMaterialFile,null);assert.equal(c.state.session,null);assert.equal(c.state.attempt,null);assert.equal(c.state.savedOutcomes.size,0);
 record(env,"B");c.window.switchExperimentDraft("ohms_law");
 assert.equal($("studentResult").value,"A");assert.equal(c.importedMaterialFile.filename,"A.xlsx");assert.equal(c.importedMaterialFile.content_base64,"A bytes");assert.equal(c.importedCsvRuns.has("A"),true);assert.equal(c.importedCsvRuns.has("B"),false);assert.equal(c.lastCharts.label,"A");assert.equal($("revision").value,"A revision");
 assert.equal(c.state.session.session_id,"session-A");assert.equal(c.state.attempt.attempt_id,"attempt-A");assert.equal(c.state.attemptPayload.mathematics.student_result,12);assert.equal(c.state.history.session.session_id,"session-A");assert.equal(c.state.savedOutcomes.has("saved-A"),true);assert.equal(c.window.LabReadings.value.rows[0][0],"A");
 const active=JSON.parse(env.sessionStorage.getItem("at-lab-tutor-draft-v3"));assert.equal(active.fields.experimentId.value,"ohms_law");assert.equal(active.owner.experimentId,"ohms_law");assert.equal(active.sessionId,"session-A");
 c.window.switchExperimentDraft("rc_time_constant");assert.equal($("studentResult").value,"B");assert.equal(c.importedMaterialFile.filename,"B.xlsx");
 // Identity changes cannot silently reassign A's or B's evidence/session.
 $("studentId").value="student-other";c.window.switchExperimentDraft("rc_time_constant");assert.equal($("studentResult").value,"");assert.equal(c.importedMaterialFile,null);assert.equal(c.state.session,null);
 record(env,"other");$("studentId").value="student-A";c.window.switchExperimentDraft("rc_time_constant");assert.equal($("studentResult").value,"B");
 $("courseId").value="course-other";c.window.switchExperimentDraft("rc_time_constant");assert.equal($("studentResult").value,"");$("courseId").value="course-A";c.window.switchExperimentDraft("rc_time_constant");assert.equal($("studentResult").value,"B");
 // Refresh restores the active form only against the same verified session.
 c.window.switchExperimentDraft("ohms_law");const refreshed=create({sessionStorage:storage(Object.fromEntries(env.sessionStorage.values)),localStorage:storage(Object.fromEntries(env.localStorage.values)),session:A});assert.equal(refreshed.context.restoreDraft(),true);assert.equal(refreshed.$("studentResult").value,"A");assert.equal(refreshed.context.state.session.session_id,"session-A");assert.equal(refreshed.context.state.attempt.attempt_id,"attempt-A");
 const wrongSession=create({sessionStorage:storage(Object.fromEntries(env.sessionStorage.values)),localStorage:storage(Object.fromEntries(env.localStorage.values)),session:session("session-new")});assert.equal(wrongSession.context.restoreDraft(),false);assert.equal(wrongSession.context.state.session.session_id,"session-new");assert.equal(wrongSession.$("studentResult").value,"");
 const wrongStudent=create({sessionStorage:storage(Object.fromEntries(env.sessionStorage.values)),localStorage:storage(Object.fromEntries(env.localStorage.values)),student:"another"});assert.equal(wrongStudent.context.restoreDraft(),false);
 // Persisted inactive sessions must pass backend ownership validation before submit.
 const reloaded=create({sessionStorage:storage(Object.fromEntries(env.sessionStorage.values)),localStorage:storage(Object.fromEntries(env.localStorage.values)),experiment:"rc_time_constant"});reloaded.context.request=async()=>({session:A,attempts:[{attempt_id:"attempt-A",request:{mathematics:{student_result:12}},response:{attempt_id:"attempt-A"},outcome:null}]});
 reloaded.context.window.switchExperimentDraft("ohms_law");assert.equal(reloaded.context.state.session,null);assert.equal(reloaded.context.state.uncertainSave,true);await reloaded.settle();assert.equal(reloaded.context.state.session.session_id,"session-A");assert.equal(reloaded.$("studentResult").value,"A");
 // A rejected owner/session retains readings and never attaches cached private history.
 const denied=create({sessionStorage:storage(Object.fromEntries(env.sessionStorage.values)),localStorage:storage(Object.fromEntries(env.localStorage.values)),experiment:"rc_time_constant"});denied.context.request=async()=>{const error=new Error("not owned");error.httpStatus=404;throw error;};denied.context.window.switchExperimentDraft("ohms_law");await denied.settle();assert.equal(denied.context.state.session,null);assert.equal(denied.context.state.attempt,null);assert.equal(denied.$("studentResult").value,"A");assert.equal(denied.context.state.uncertainSave,false);
 // Network uncertainty blocks duplicate submissions and offers an explicit retry.
 const offline=create({sessionStorage:storage(Object.fromEntries(env.sessionStorage.values)),localStorage:storage(Object.fromEntries(env.localStorage.values)),experiment:"rc_time_constant"});
 offline.context.window.switchExperimentDraft("ohms_law");await offline.settle();
 assert.equal(offline.context.state.session,null);assert.equal(offline.context.state.uncertainSave,true);assert.match(offline.status.textContent,/尚未核对/);
 offline.context.request=async()=>({session:A,attempts:[]});offline.context.verifyDraftSession(offline.run("pendingSessionDraft.draft"));await offline.settle();
 assert.equal(offline.context.state.session.session_id,"session-A");assert.equal(offline.context.state.uncertainSave,false);
 // Startup uses newly authorized server outcomes rather than a stale cached history.
 const currentHistory=create({sessionStorage:storage(Object.fromEntries(env.sessionStorage.values)),localStorage:storage(Object.fromEntries(env.localStorage.values)),session:A});
 currentHistory.context.state.history={session:A,attempts:[{attempt_id:"attempt-A",request:{fresh:true},response:{attempt_id:"attempt-A"},outcome:{result:"corrected"}}]};
 currentHistory.context.restoreDraft();assert.equal(currentHistory.context.state.savedOutcomes.has("attempt-A"),true);assert.deepEqual(plain(currentHistory.context.state.attemptPayload),{fresh:true});
 // Deferred catalog projections survive autosave before the catalog has loaded.
 const late=plain(active);late.fields["catalog-ohms_law-late"]={value:"late reading"};
 const delayed=create({session:A,sessionStorage:storage({"at-lab-tutor-draft-v3":JSON.stringify(late)})});delayed.context.restoreDraft();delayed.context.saveDraft();
 assert.equal(JSON.parse(delayed.sessionStorage.getItem("at-lab-tutor-draft-v3")).fields["catalog-ohms_law-late"].value,"late reading");
 const lateInput={id:"catalog-ohms_law-late",tagName:"INPUT",type:"text",value:"",dataset:{},closest(){return null;}};delayed.fields.set(lateInput.id,lateInput);delayed.context.restoreExperimentDraftFields();assert.equal(lateInput.value,"late reading");
 // History navigation saves the source before its session and fields are replaced.
 const navigated=create({session:A});record(navigated,"before-history");navigated.context.resetSession();navigated.context.setSession(session("session-C","simple_pendulum"));navigated.context.fillPayload({});
 navigated.context.window.switchExperimentDraft("ohms_law");assert.equal(navigated.$("studentResult").value,"before-history");assert.equal(navigated.context.state.session.session_id,"session-A");
 // Callers can wait for verification and its busy lock before opening a prompt.
 const waiting=create({sessionStorage:storage(Object.fromEntries(env.sessionStorage.values)),experiment:"rc_time_constant"});
 await waiting.context.window.whenExperimentDraftReady();
 let finishRequest,ready=false;waiting.context.request=()=>new Promise(resolve=>{finishRequest=resolve;});
 waiting.context.window.switchExperimentDraft("ohms_law");
 const readyAfterAction=waiting.context.window.whenExperimentDraftReady().then(()=>{ready=true;assert.equal(waiting.context.state.busy,false);});
 await Promise.resolve();assert.equal(ready,false);assert.equal(waiting.context.state.busy,true);
 finishRequest({session:A,attempts:[]});await readyAfterAction;assert.equal(ready,true);await waiting.settle();
 // Denials and account invalidation also settle the public readiness promise.
 await denied.context.window.whenExperimentDraftReady();assert.equal(denied.context.state.busy,false);
 const invalidated=create({sessionStorage:storage(Object.fromEntries(env.sessionStorage.values)),experiment:"rc_time_constant"});
 let finishObsolete;invalidated.context.request=()=>new Promise(resolve=>{finishObsolete=resolve;});invalidated.context.window.switchExperimentDraft("ohms_law");
 const invalidatedReady=invalidated.context.window.whenExperimentDraftReady();await Promise.resolve();invalidated.listeners.get("lab-account-changed")();await invalidatedReady;
 finishObsolete({session:A,attempts:[]});await invalidated.settle();assert.equal(invalidated.context.state.session,null);
 // Storage failures preserve both experiments in memory and state the refresh limit.
 const limited=create();limited.sessionStorage.fail=true;record(limited,"quota-A");limited.context.window.switchExperimentDraft("rc_time_constant");record(limited,"quota-B");limited.context.window.switchExperimentDraft("ohms_law");assert.equal(limited.$("studentResult").value,"quota-A");assert.match(limited.status.textContent,/刷新前请复制/);limited.context.window.switchExperimentDraft("rc_time_constant");assert.equal(limited.$("studentResult").value,"quota-B");
 // Legacy v3 envelopes migrate only for their existing owner/session.
 const legacy={sessionId:null,fields:{experimentId:{value:"ohms_law"},studentId:{value:"student-A"},courseId:{value:"course-A"},studentResult:{value:"legacy"}},rows:{},mode:"guided",runs:[]};const migrated=create({sessionStorage:storage({"at-lab-tutor-draft-v3":JSON.stringify(legacy)})});assert.equal(migrated.context.restoreDraft(),true);assert.equal(migrated.$("studentResult").value,"legacy");migrated.context.saveDraft();assert.equal(JSON.parse(migrated.sessionStorage.getItem("at-lab-tutor-draft-v3")).version,4);
 const legacyWrong=create({student:"wrong",sessionStorage:storage({"at-lab-tutor-draft-v3":JSON.stringify(legacy)})});assert.equal(legacyWrong.context.restoreDraft(),false);
 // Account changes clear memory and disable pagehide persistence of the old form.
 const before=c.captureDraft();assert.equal(c.window.canRestoreExperimentDraft(before),true);env.listeners.get("lab-account-changed")();env.sessionStorage.values.clear();c.saveDraft();assert.equal(env.sessionStorage.values.size,0);assert.equal(c.window.switchExperimentDraft("rc_time_constant"),false);
 console.log("Experiment drafts passed: A→B→A, owner/session isolation, refresh, backend revalidation, original upload bytes, paired readings, quota fallback, legacy migration and account clearing.");
})().catch(error=>{console.error(error);process.exitCode=1;});
