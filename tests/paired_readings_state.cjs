"use strict";
// Parser/state tests use no browser, runtime dependency, network, or model service.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const context = { window: {} };
vm.createContext(context);
vm.runInContext(fs.readFileSync(path.join(__dirname, "../app/static/readings.js"), "utf8"), context);
const readings = context.window.LabReadings;
const plain = value => JSON.parse(JSON.stringify(value));
const parse = (text, options) => plain(readings.parseClipboard(text, options));
const validate = (rows, options) => plain(readings.validateRows(rows.map((row, index) => ({ id: `r${index + 1}`, ...row })), options));

const chinese = parse("电压（V）\t电流（mA）\r\n0\t0\r\n1.230000001\t4.920000004\r\n");
assert.equal(chinese.errors.length, 0);
assert.equal(chinese.hasHeader, true);
assert.deepEqual(chinese.rows, [{ voltage: "0", current: "0" }, { voltage: "1.230000001", current: "4.920000004" }]);
assert.deepEqual(validate(chinese.rows).voltage, [0, 1.230000001]);

const reordered = parse('\uFEFF序号,"电流 / mA","电压 / V",备注\n1,4,1,"校验,正常"\n2,8,2,\n');
assert.deepEqual(reordered.rows, [{ voltage: "1", current: "4" }, { voltage: "2", current: "8" }]);
assert.equal(reordered.errors.length, 0);
assert.deepEqual(parse("V,mA\n1,4\n2,8").rows, reordered.rows);
assert.equal(parse("电压（伏特）\t电流（毫安）\n1\t4\n2\t8").errors.length, 0);
assert.deepEqual(parse("voltageV;currentmA\n1;4\n2;8").rows, reordered.rows);

const holes = parse("voltage_V,current_mA\n1,4\n,8\n,\n3,\n4,16\n");
assert.equal(holes.rows.length, 5);
assert.deepEqual(holes.rows[1], { voltage: "", current: "8" });
assert.deepEqual(holes.rows[2], { voltage: "", current: "" });
const aligned = validate(holes.rows);
assert.deepEqual(aligned.voltage, [1, null, 3, 4]);
assert.deepEqual(aligned.current, [4, 8, null, 16]);
assert.deepEqual(aligned.errors.map(error => error.field), ["reading-r2-voltage", "reading-r4-current"]);
assert.match(aligned.errors[0].message, /第 2 行/);
assert.match(aligned.errors[1].message, /第 4 行/);

for (const text of ["电压（mV）,电流（mA）\n1000,4", "voltage_kV,current_mA\n1,4", "电压（V）,电流（μA）\n1,4000", "电压（V）,电流（kA）\n1,0.001"]) {
  const result = parse(text);
  assert.equal(result.rows.length, 0, text);
  assert.match(result.errors[0].message, /单位/);
}
const ampereHeaders = ["电流（A）", "电流(A)", "电流 / A", "current_A", "i_a", "电流_A", "A"];
for (const header of ampereHeaders) {
  const converted = parse(`电压（V）,${header}\n1,0.004\n2,\n3,0.012\n`);
  assert.equal(converted.errors.length, 0, header);
  assert.equal(converted.currentScale, 1000, header);
  assert.deepEqual(converted.rows, [{ voltage: "1", current: "4" }, { voltage: "2", current: "" }, { voltage: "3", current: "12" }], header);
}
assert.deepEqual(parse("voltage_V,current_A\n1,.004\n2,1.230000001").rows, [{ voltage: "1", current: "4" }, { voltage: "2", current: "1230.000001" }]);
assert.deepEqual(parse("V,A\n1,1e-3\n2,-0.008").rows, [{ voltage: "1", current: "1" }, { voltage: "2", current: "-8" }]);
assert.deepEqual(parse("电压（V）,电流（A）\n1,abc").rows, [{ voltage: "1", current: "abc" }]);
assert.deepEqual(parse("电压,电流\n1,4").rows, [{ voltage: "1", current: "4" }]);
assert.equal(parse("电压,电流\n1,4").currentScale, 1);
assert.match(parse("电压（V）,备注\n1,正常").errors[0].message, /表头/);
assert.match(parse("电压（V）,电流（mA）,current_mA\n1,4,4").errors[0].message, /表头/);
assert.match(parse("1,4,extra\n2,8,extra").errors[0].message, /两列/);
assert.match(parse('voltage_V,current_mA\n"1,4').errors[0].message, /引号/);
assert.match(parse('voltage_V,current_mA\n"1"oops,4').errors[0].message, /引号/);

const invalid = validate([
  { voltage: "0", current: "0" },
  { voltage: "NaN", current: "Infinity" },
  { voltage: "1e309", current: "0x10" },
  { voltage: "", current: "" },
  { voltage: ".25", current: "-1.2e-10" },
]);
assert.deepEqual(invalid.voltage, [0, null, null, .25]);
assert.deepEqual(invalid.current, [0, null, null, -1.2e-10]);
assert.equal(invalid.errors.length, 4);
assert.equal(validate([{ voltage: "", current: "" }], { minimum: 0 }).errors.length, 0);
assert.match(validate([{ voltage: "", current: "" }]).errors[0].message, /至少填写 2 对/);
assert.match(validate([{ voltage: "1", current: "4" }]).errors[0].message, /至少填写 2 对/);
assert.equal(validate([{ voltage: "1", current: "4" }, { voltage: "2", current: "8" }, { voltage: "", current: "" }]).errors.length, 0);

const singleColumn = parse("4\n\n8\n", { singleColumn: "current" });
assert.deepEqual(singleColumn.rows, [{ current: "4" }, { current: "" }, { current: "8" }]);
assert.equal(singleColumn.singleColumn, "current");
assert.match(parse(" \n\t").errors[0].message, /没有读数/);
assert.match(parse("voltage_V,current_mA\n").errors[0].message, /没有读数/);

const fiveHundred = Array.from({ length: 500 }, (_, index) => `${index},${index * 4}`).join("\n");
assert.equal(parse(`voltage_V,current_mA\n${fiveHundred}\n`).rows.length, 500);
assert.match(parse(`voltage_V,current_mA\n${fiveHundred}\n501,2004\n`).errors[0].message, /500/);
const headers64 = ["voltage_V", "current_mA", ...Array(62).fill("备注")];
assert.equal(parse(`${headers64.join(",")}\n${Array(64).fill("1").join(",")}`).errors.length, 0);
assert.match(parse(`${headers64.join(",")},extra\n${Array(65).fill("1").join(",")}`).errors[0].message, /64/);
assert.match(parse("1".repeat(2 * 1024 * 1024 + 1)).errors[0].message, /2 MB/);

// Hydration preserves null as missing and does not mark imported evidence as an edit.
readings.hydrate([0, 1, 2], [0, null, 8]);
assert.equal(readings.isDirty(), false);
const imported = plain(readings.capture());
assert.equal(imported.rows[1].current, "");
assert.equal(imported.dirty, false);
assert.equal(readings.read({ showErrors: false }).errors[0].field, `reading-${imported.rows[1].id}-current`);

const staged = {
  version: 1, dirty: true,
  rows: [{ id: "r70", voltage: "0", current: "0" }, { id: "r71", voltage: "1e", current: "" }, { id: "r72", voltage: "", current: "" }],
  replacementBackup: { dirty: false, rows: [{ id: "r60", voltage: "1", current: "4" }, { id: "r61", voltage: "2", current: "8" }] }
};
assert.equal(readings.restore(staged), true);
assert.equal(readings.isDirty(), true);
assert.deepEqual(plain(readings.capture()), staged);
const stagedErrors = plain(readings.read({ showErrors: false }).errors);
assert.deepEqual(stagedErrors.map(error => error.field), ["reading-r71-voltage", "reading-r71-current"]);
assert.equal(readings.restore({ version: 2, rows: [] }), false);
assert.equal(readings.restore({ version: 1, rows: Array(501).fill({}) }), false);
assert.deepEqual(plain(readings.capture()), staged);
readings.hydrate([1, 2], [4, 8]);
assert.equal(readings.isDirty(), false);
assert.equal(readings.capture().replacementBackup, null);
assert.equal(readings.read({ showErrors: false }).errors.length, 0);
readings.hydrate("0, 1, 2", "0, , 8");
assert.equal(readings.capture().rows[1].current, "");
assert.equal(readings.isDirty(), false);
assert.deepEqual(plain(readings.read({ showErrors: false }).current), [0, null, 8]);

// The read-only panel uses committed raw data for comparison, even when a learning
// summary already overlays staged cells. It must preserve zero and exact input text.
const fields = new Map();
function domNode(tag, id) {
  const node = { tagName: tag.toUpperCase(), id: id || "", children: [], dataset: {}, attributes: {}, value: "", _text: "",
    append(...children) { this.children.push(...children); },
    replaceChildren(...children) { this.children = children; this._text = ""; },
    setAttribute(name, value) { this.attributes[name] = String(value); },
    removeAttribute(name) { delete this.attributes[name]; },
  };
  Object.defineProperty(node, "textContent", { get() { return this._text + this.children.map(child => child.textContent).join(""); }, set(value) { this._text = String(value); this.children = []; } });
  if (id) fields.set(id, node);
  return node;
}
domNode("div", "calculationReadingsBody");
domNode("div", "measurementRows");
domNode("select", "experimentId").value = "ohms_law";
const body = fields.get("calculationReadingsBody");
let committed = { voltage_V: [0, 1], current_mA: [0, null] };
const referenceContext = {
  window: {},
  state: { mode: "guided" },
  document: { readyState: "loading", addEventListener() {}, getElementById(id) { return fields.get(id); }, createElement(tag) { return domNode(tag); }, querySelector() { return null; } },
  readKeyValues() { return committed; },
  rawLearningValues() { return { voltage_V: [999], current_mA: [999] }; },
};
vm.createContext(referenceContext);
vm.runInContext(fs.readFileSync(path.join(__dirname, "../app/static/readings.js"), "utf8"), referenceContext);
const reference = referenceContext.window.LabReadings;
reference.hydrate([0, 1], [0, null]);
assert.match(body.textContent, /已写入的原始读数/);
assert.match(body.textContent, /未记录/);
assert.match(body.textContent, /电压 \/ V/);
assert.match(body.textContent, /电流 \/ mA/);
assert.doesNotMatch(body.textContent, /999/);
reference.restore({ version: 1, dirty: true, rows: [{ id: "r1", voltage: "0", current: "0" }, { id: "r2", voltage: "1.2345678901234567", current: "" }] });
assert.match(body.textContent, /与已写入记录不同/);
assert.match(body.textContent, /1\.2345678901234567/);
assert.equal(fields.has("studentResult"), false);
assert.equal(fields.has("studentSteps"), false);

fields.get("experimentId").value = "custom_reading";
committed = { distance_cm: [0, .000000000123456789], instrument_note: "<script>仅作为文字</script>" };
reference.refreshReference();
assert.match(body.textContent, /distance_cm/);
assert.match(body.textContent, /1\.23456789e-10/);
assert.match(body.textContent, /<script>仅作为文字<\/script>/);
assert.equal(body.children.some(child => child.tagName === "SCRIPT"), false);

fields.get("experimentId").value = "rc_time_constant";
committed = { time_ms: [0, 5], capacitor_voltage_V: [0, 1.967], resistance_ohm: 10000, capacitance_F: .000001, final_voltage_V: 5 };
for (const [id, value] of Object.entries({ rcTimes: "0, 5", rcVoltage: "0, 1.967", rcResistance: "10", rcCapacitance: "1", rcFinalVoltage: "5" })) domNode("input", id).value = value;
reference.refreshReference();
assert.match(body.textContent, /已写入的原始读数/);
assert.match(body.textContent, /电阻 \/ kΩ10/);
assert.match(body.textContent, /电容 \/ μF1/);

// JSON mode is its own source. Guided controls and incomplete JSON must never
// silently supply an older dataset, and merely reading it must not mutate it.
referenceContext.state.mode = "json";
const payloadField = domNode("textarea", "payload");
const jsonPayload = JSON.stringify({ raw_measurements: { voltage_V: [7.654321098765432, 0], current_A: [.0123456789012345, null], resistance_ohm: 620.5 } });
payloadField.value = jsonPayload;
const beforeJson = plain(reference.capture());
reference.refreshReference();
assert.match(body.textContent, /当前 JSON/);
assert.match(body.textContent, /7\.654321098765432/);
assert.match(body.textContent, /电流 \/ A/);
assert.doesNotMatch(body.textContent, /电流 \/ mA/);
assert.match(body.textContent, /0\.0123456789012345/);
assert.match(body.textContent, /未记录/);
assert.match(body.textContent, /电阻 \/ Ω620\.5/);
assert.doesNotMatch(body.textContent, /1\.967/);
assert.equal(payloadField.value, jsonPayload);
assert.deepEqual(plain(reference.capture()), beforeJson);
payloadField.value = '{"raw_measurements":';
reference.refreshReference();
assert.match(body.textContent, /JSON 尚未完整或格式有误/);
assert.doesNotMatch(body.textContent, /7\.654321098765432|1\.967|1\.2345678901234567/);
payloadField.value = JSON.stringify({ raw_measurements: [7, 8] });
reference.refreshReference();
assert.match(body.textContent, /raw_measurements 应为对象/);
payloadField.value = JSON.stringify({ raw_measurements: {} });
reference.refreshReference();
assert.match(body.textContent, /当前 JSON 中还没有原始读数/);

referenceContext.catalogTopic = () => ({ columns: [{ key: "position", label: "位置", unit: "mm" }], parameters: [{ key: "focal_length", label: "焦距", unit: "cm" }] });
payloadField.value = JSON.stringify({ raw_measurements: { position: [0, 123.4567890123456], focal_length: 20 } });
reference.refreshReference();
assert.match(body.textContent, /位置 \/ mm/);
assert.match(body.textContent, /123\.4567890123456/);
assert.match(body.textContent, /焦距 \/ cm20/);
assert.deepEqual(plain(reference.capture()), beforeJson);
payloadField.value = '{"raw_measurements":{"__proto__":[0,1],"toString":2}}';
reference.refreshReference();
assert.match(body.textContent, /__proto__/);
assert.match(body.textContent, /toString2/);
referenceContext.state.mode = "guided";
reference.refreshReference();
assert.match(body.textContent, /电容 \/ μF1/);
assert.doesNotMatch(body.textContent, /123\.4567890123456/);

console.log("Paired readings: units, headers, alignment, limits, and staged restoration passed.");
