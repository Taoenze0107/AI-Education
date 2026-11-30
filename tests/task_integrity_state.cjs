"use strict";
// Exercise the production analysis/replacement functions with inert fields only.
// Requests are recorded locally; no browser, server, database or model is used.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const app = fs.readFileSync(path.join(__dirname, "../app/static/app.js"), "utf8");
const catalog = fs.readFileSync(path.join(__dirname, "../app/static/catalog.js"), "utf8");
const plain = value => JSON.parse(JSON.stringify(value));
function section(source, first, next) {
  const start = source.indexOf(first), end = source.indexOf(next, start);
  assert.ok(start >= 0 && end > start, `production section ${first} exists`);
  return source.slice(start, end);
}
function create() {
  const fields = new Map(), prompts = [], listeners = new Map(), announcements = [], requests = [];
  function element(tagName = "INPUT", text = "", className = "") {
    let value = "";
    const handlers = new Map();
    const el = {tagName, textContent: text, className, children: [], checked: false, hidden: false, removed: false,
      append(...children) { this.children.push(...children); },
      replaceChildren(...children) { this.children = children; },
      setAttribute() {}, scrollIntoView() {},
      addEventListener(name, callback) { handlers.set(name, callback); },
      trigger(name) { return handlers.get(name)?.(); },
      remove() { this.removed = true; }};
    Object.defineProperty(el, "value", {get() { return value; }, set(next) { value = String(next); }});
    return el;
  }
  function $(id) {
    if (!fields.has(id)) { const el = element(); el.id = id; fields.set(id, el); }
    return fields.get(id);
  }
  const heading = {after(prompt) { prompts.push(prompt); }};
  const view = {querySelector(selector) { assert.equal(selector, ".page-heading"); return heading; }};
  const env = {$, state: {mode: "guided", busy: false, epoch: 1, session: null},
    currentPage: "data", importedMaterialFile: {filename: "readings.csv", content_base64: "local-fixture"},
    rawReadings: {}, catalogTopics: [{experiment_id: "spring", columns: [{key: "force_N"}, {key: "extension_m"}], parameters: []}],
    document: {
      querySelector(selector) { assert.equal(selector, '[data-view="data"]'); return view; },
      querySelectorAll(selector) { assert.equal(selector, ".catalog-replace-prompt"); return prompts.filter(prompt => !prompt.removed); },
      addEventListener(name, callback) { listeners.set(name, callback); }},
    window: {}, pretty: value => JSON.stringify(value, null, 2),
    node(tag, text, className) { return element(tag.toUpperCase(), text, className); },
    rawLearningValues() { return env.rawReadings; },
    sourceVisibility() {},
    addCheck(check) { $("checkRows").children.push(plain(check)); },
    addVariable(name, value) { $("variableRows").children.push({name, value}); },
    invalid(errors) { const error = new Error(JSON.stringify(errors)); error.fields = errors; throw error; },
    announce(message) { announcements.push(message); },
    renderMaterialCharts(charts) { env.lastCharts = charts; },
    async request(url, options) {
      assert.equal(url, "/api/v1/materials/analyze");
      assert.equal(options.method, "POST");
      requests.push(JSON.parse(options.body));
      return plain(env.analysis);
    }};
  vm.createContext(env);
  for (const code of [
    section(app, "function applyAnomalyResult(", "function svgChart("),
    section(app, "async function runFullMaterialAnalysis(", "function parsePayload("),
    section(app, "function parsePayload(", "function validateGuidedShape("),
    section(app, "function cancelDraftReplacementPrompts(", "function resetSession("),
    section(catalog, "function catalogButton(", "function catalogAnchor("),
    section(catalog, "function catalogTopic(", "// Filtering only changes"),
    section(catalog, "function inputId(", "function setCatalogReadings("),
    section(catalog, "function catalogReplacementOwner(", "function clearCatalogMaterial("),
  ]) vm.runInContext(code, env);
  $("experimentId").value = "ohms_law"; $("studentId").value = "student-A"; $("courseId").value = "course-A";
  $("tolerance").value = "5"; $("payload").value = "{}";
  env.analysis = {run_id: "file-run", anomaly: {anomaly: {
    status: "normal", confidence: .9, predicted_issue: null, observed_features: ["线性读数"], summary: "检查完成", model_version: "fixture",
  }, details: {locations: []}}, consistency: {checks: [{name: "数据完整性", passed: true}]}, mathematics: {
    formula: "R = U / I", variables: {U: 3, I: .012}, reference_result: 250,
    unit: "Ω", student_result: 999, student_steps: ["服务器生成的示例步骤"], tolerance_percent: 5,
  }, charts: {scatter: [{x: 1, y: 4}]}};
  return {env, $, prompts, listeners, announcements, requests};
}
function ownGuided(env, $) {
  $("studentResult").value = ".245"; $("studentSteps").value = "保留我的单位换算\n保留我的代入过程";
  $("mathUnit").value = "kΩ"; $("formula").value = "R = measured / current"; $("tolerance").value = "0";
  $("variableRows").children.push({name: "measured", value: 2.94}, {name: "current", value: .012});
  return {result: $("studentResult").value, steps: $("studentSteps").value, unit: $("mathUnit").value,
    formula: $("formula").value, tolerance: $("tolerance").value, variables: plain($("variableRows").children)};
}
function assertOwnGuided($, before) {
  assert.equal($("studentResult").value, before.result);
  assert.equal($("studentSteps").value, before.steps);
  assert.equal($("mathUnit").value, before.unit);
  assert.equal($("formula").value, before.formula);
  assert.equal($("tolerance").value, before.tolerance);
  assert.deepEqual(plain($("variableRows").children), before.variables);
}

(async () => {
  // Reference conversion must not change the units or contents of student work.
  {
    const {env, $} = create(), before = ownGuided(env, $);
    const notice = env.applyPcEvidence(env.analysis);
    assertOwnGuided($, before);
    assert.equal($("referenceResult").value, "0.25");
    assert.match(notice, /换算为 kΩ/);
    assert.equal($("includeAnomaly").checked, true);
    assert.deepEqual(plain($("checkRows").children), env.analysis.consistency.checks);
  }
  {
    const {env, $} = create();
    $("studentResult").value = "17"; $("studentSteps").value = "我还在核对模型"; $("mathUnit").value = "V";
    const notice = env.applyPcEvidence(env.analysis);
    assert.equal($("studentResult").value, "17"); assert.equal($("studentSteps").value, "我还在核对模型");
    assert.equal($("mathUnit").value, "V"); assert.equal($("referenceResult").value, "");
    assert.equal($("formula").value, ""); assert.deepEqual($("variableRows").children, []);
    assert.match(notice, /单位.*不同/);
  }
  {
    const {env, $} = create(); env.applyPcEvidence(env.analysis);
    assert.equal($("studentResult").value, "", "analysis cannot invent a guided answer");
    assert.equal($("studentSteps").value, "", "generated steps remain outside the student's working");
    assert.equal($("mathUnit").value, "Ω"); assert.equal($("referenceResult").value, "250");
    assert.equal($("formula").value, "R = U / I");
    assert.deepEqual(plain($("variableRows").children), [{name: "U", value: 3}, {name: "I", value: .012}]);
  }
  // The JSON path preserves student fields and unrelated payload content too.
  {
    const {env, $} = create(); env.state.mode = "json";
    const own = {mathematics: {student_result: .245, student_steps: ["我的换算", "我的代入"], unit: "kΩ",
      formula: "R = mine / I", variables: {mine: 2.94, I: .012}, tolerance_percent: 0},
    raw_measurements: {voltage_V: [1, 2], current_mA: [4, 8]}, student_explanation: "我的原始解释"};
    $("payload").value = JSON.stringify(own);
    env.applyPcEvidence(env.analysis);
    const after = JSON.parse($("payload").value);
    for (const key of ["student_result", "student_steps", "unit", "formula", "variables", "tolerance_percent"])
      assert.deepEqual(after.mathematics[key], own.mathematics[key], `JSON ${key} remains the student's work`);
    assert.equal(after.mathematics.reference_result, .25);
    assert.deepEqual(after.raw_measurements, own.raw_measurements);
    assert.equal(after.student_explanation, own.student_explanation);
  }
  {
    const {env, $} = create(); env.state.mode = "json";
    $("payload").value = JSON.stringify({raw_measurements: {voltage_V: [1, 2]}});
    env.applyPcEvidence(env.analysis);
    const math = JSON.parse($("payload").value).mathematics;
    assert.equal(math.student_result, null); assert.deepEqual(math.student_steps, []);
    assert.equal(math.reference_result, 250); assert.equal(math.unit, "Ω");
  }
  // Run the full request/apply path: stale hidden guided fields are deliberately invalid.
  for (const studentResult of [275, 0, null]) {
    const {env, $, requests} = create(); env.state.mode = "json";
    $("studentResult").value = "not a number"; $("tolerance").value = "99";
    const ownMath = {student_result: studentResult, student_steps: ["JSON 中的原始步骤"], unit: "Ω", tolerance_percent: 0};
    $("payload").value = JSON.stringify({mathematics: ownMath});
    await env.runFullMaterialAnalysis();
    assert.equal(requests.length, 1);
    assert.equal(requests[0].student_result, studentResult);
    assert.equal(requests[0].tolerance_percent, 0);
    const after = JSON.parse($("payload").value).mathematics;
    assert.equal(after.student_result, studentResult); assert.deepEqual(after.student_steps, ownMath.student_steps);
    assert.equal(after.unit, ownMath.unit); assert.deepEqual(plain(env.lastCharts), env.analysis.charts);
  }
  {
    const {env, $, requests} = create(); env.state.mode = "json";
    $("studentResult").value = "999"; $("tolerance").value = "99"; $("payload").value = "{}";
    await env.runFullMaterialAnalysis();
    assert.equal(requests[0].student_result, null); assert.equal(requests[0].tolerance_percent, 5);
  }
  // Blank drafts proceed immediately; unwritten catalog and JSON input require a prompt.
  {
    const {env, $} = create(); $("payload").value = "";
    assert.equal(env.catalogHasDraftWork(), false);
    let calls = 0; env.catalogReplaceDraft(() => calls++); assert.equal(calls, 1);
    $("experimentId").value = "spring"; $("catalog-spring-extension_m").value = "0.01, 0.02";
    assert.deepEqual(env.rawReadings, {}, "catalog input has not been committed");
    assert.equal(env.catalogHasDraftWork(), true);
    $("catalog-spring-extension_m").value = ""; env.state.mode = "json";
    $("payload").value = '{"mathematics":{"student_steps":["未提交"]}}';
    assert.equal(env.catalogHasDraftWork(), true);
    $("payload").value = "{ unfinished JSON draft";
    assert.equal(env.catalogHasDraftWork(), true, "even temporarily invalid JSON is student work");
  }
  // A delayed destructive action belongs to its original identity/session/context.
  for (const [label, change] of [
    ["experiment", ({$}) => { $("experimentId").value = "rc_time_constant"; }],
    ["student", ({$}) => { $("studentId").value = "student-B"; }],
    ["course", ({$}) => { $("courseId").value = "course-B"; }],
    ["session", ({env}) => { env.state.session = {session_id: "session-B"}; }],
    ["reset epoch", ({env}) => { env.state.epoch++; }],
  ]) {
    const fixture = create(), {env, $, prompts, announcements} = fixture;
    $("studentSteps").value = "保留我的计算"; env.state.session = {session_id: "session-A"};
    let replacements = 0; env.catalogReplaceDraft(() => replacements++);
    const prompt = prompts.at(-1); assert.ok(prompt && !prompt.removed);
    change(fixture); prompt.children[1].trigger("click");
    assert.equal(replacements, 0, `${label} change invalidates the old callback`);
    assert.equal($("studentSteps").value, "保留我的计算");
    assert.match(announcements.at(-1), /替换已取消/); assert.equal(prompt.removed, true);
  }
  {
    const {env, $, prompts, listeners} = create(); $("studentResult").value = "250";
    let replacements = 0; env.catalogReplaceDraft(() => replacements++);
    prompts.at(-1).children[1].trigger("click"); assert.equal(replacements, 1, "unchanged owner can confirm");
    env.catalogReplaceDraft(() => replacements++);
    const prompt = prompts.at(-1); listeners.get("input")();
    assert.equal(prompt.removed, true, "editing input removes the obsolete confirmation");
    assert.equal(replacements, 1);
  }
  console.log("Task integrity passed: guided/JSON own answers, steps and units; converted references; JSON request values; staged catalog/JSON protection; and stale experiment/student/course/session/reset confirmation rejection.");
})().catch(error => { console.error(error); process.exitCode = 1; });
