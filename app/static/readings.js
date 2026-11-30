"use strict";

// Paired raw readings stay separate from the student's own calculation fields.
(function (global) {
  const MAX_ROWS = 500, MAX_COLUMNS = 64, MAX_TEXT = 2 * 1024 * 1024;
  const doc = typeof document === "undefined" ? null : document;
  const byId = id => doc?.getElementById(id);
  const own = (object, key) => Object.prototype.hasOwnProperty.call(object, key);
  const string = value => value == null ? "" : String(value);
  const numeric = value => {
    const text = string(value).trim();
    return text && /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(text) && Number.isFinite(Number(text)) ? Number(text) : null;
  };
  let rows = [], nextId = 1, mounted = false, initialized = false, notifying = false, dirty = false, replacementBackup = null, referenceSignature = "";

  function element(tag, text, className) {
    const node = doc.createElement(tag);
    if (text != null) node.textContent = text;
    if (className) node.className = className;
    return node;
  }
  function makeRow(voltage = "", current = "", id = "") {
    const stableId = /^r\d+$/.test(id) ? id : `r${nextId++}`;
    nextId = Math.max(nextId, Number(stableId.slice(1)) + 1);
    return { id: stableId, voltage: string(voltage), current: string(current) };
  }
  function fieldId(row, column) { return `reading-${row.id}-${column}`; }

  // The parser preserves empty cells and rows. It never pairs two separately filtered lists.
  function splitDelimited(text, delimiter) {
    const result = [];
    let record = [], value = "", quoted = false, closedQuote = false;
    for (let index = 0; index < text.length; index += 1) {
      const char = text[index];
      if (quoted) {
        if (char === '"' && text[index + 1] === '"') { value += '"'; index += 1; }
        else if (char === '"') { quoted = false; closedQuote = true; }
        else value += char;
      } else if (char === '"' && !value.trim() && !closedQuote) {
        quoted = true; value = "";
      } else if (char === delimiter || char === "\r" || char === "\n") {
        record.push(value.trim()); value = ""; closedQuote = false;
        if (char !== delimiter) {
          result.push(record); record = [];
          if (char === "\r" && text[index + 1] === "\n") index += 1;
        }
      } else {
        if (closedQuote && char.trim()) return { error: "引号后的内容无法识别，请检查表格格式后重新粘贴。" };
        value += char;
      }
      if (record.length > MAX_COLUMNS || result.length > MAX_ROWS + 1) return { error: "一次最多粘贴 500 行、64 列；请拆分表格后重试。" };
    }
    if (quoted) return { error: "表格中的引号没有闭合，请检查后重新粘贴。" };
    if (value || record.length || !/[\r\n]$/.test(text)) { record.push(value.trim()); result.push(record); }
    if (result.some(record => record.length > MAX_COLUMNS)) return { error: "一次最多粘贴 64 列；请只复制需要的读数列。" };
    return { records: result };
  }
  // Shift a plain decimal three places so 0.004 A becomes 4 mA without binary noise.
  function scaleAmperesToMilliamperes(value) {
    const text = string(value).trim();
    if (!/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(text)) return string(value);
    const numericValue = Number(text);
    if (!Number.isFinite(numericValue)) return string(value);
    if (/e/i.test(text)) {
      const scaled = numericValue * 1000;
      return Number.isFinite(scaled) ? String(Number(scaled.toPrecision(12))) : string(value);
    }
    const negative = text.startsWith("-") && numericValue !== 0;
    const unsigned = text.replace(/^[+-]/, "");
    const pieces = unsigned.split(".");
    const whole = pieces[0] === "" ? "0" : pieces[0];
    const fraction = pieces[1] || "";
    const digits = `${whole}${fraction.padEnd(3, "0")}`;
    const wholeEnd = whole.length + 3;
    const nextWhole = digits.slice(0, wholeEnd).replace(/^0+(?=\d)/, "") || "0";
    const nextFraction = digits.slice(wholeEnd).replace(/0+$/, "");
    return `${negative ? "-" : ""}${nextWhole}${nextFraction ? `.${nextFraction}` : ""}`;
  }
  function headerRole(value) {
    const label = string(value).normalize("NFKC").toLowerCase().replace(/\s/g, "");
    const voltage = /电压|voltage/.test(label) || /^(u|v)(?:[(/_]|$)/.test(label) || /^(mv|kv)$/.test(label);
    const current = /电流|current/.test(label) || /^i(?:[(/_]|$)/.test(label) || /^(ma|a|μa|ua)$/.test(label);
    if (!voltage && !current) return null;
    const role = voltage ? "voltage" : "current";
    const unit = label.replace(/voltage|current|电压|电流|数据|读数/g, "").replace(/^[uvi](?=[(/_]|$)/, "").replace(/[()\[\]{}_/:·]/g, "").replace(/伏特|伏/g, "v").replace(/毫安培|毫安/g, "ma").replace(/安培|安/g, "a");
    // File import accepts A and stores mA. Paste follows that, and still rejects other units.
    const ampere = role === "current" && unit === "a";
    const expected = role === "voltage" ? "v" : (ampere ? "a" : "ma");
    return { role, wrongUnit: unit !== "" && unit !== expected, scale: ampere ? 1000 : 1 };
  }
  function parseClipboard(input, options = {}) {
    const text = string(input).replace(/^\uFEFF/, "");
    const fail = message => ({ rows: [], errors: [{ message }], hasHeader: false });
    if (!text.trim()) return fail("剪贴板中没有读数，请复制电压和电流两列后重试。");
    if (text.length > MAX_TEXT) return fail("粘贴内容超过 2 MB，请拆分表格后重试。");
    const firstLine = text.split(/[\r\n]/, 1)[0];
    const delimiter = ["\t", ",", "，", ";", "；"].find(candidate => firstLine.includes(candidate)) || "\t";
    const parsed = splitDelimited(text, delimiter);
    if (parsed.error) return fail(parsed.error);
    const records = parsed.records;
    const roles = records[0].map(headerRole);
    const hasHeader = roles.some(Boolean);
    let voltageColumn = 0, currentColumn = 1, data = records;
    if (hasHeader) {
      const voltageHeaders = roles.map((role, index) => role?.role === "voltage" ? index : -1).filter(index => index >= 0);
      const currentHeaders = roles.map((role, index) => role?.role === "current" ? index : -1).filter(index => index >= 0);
      if (voltageHeaders.length !== 1 || currentHeaders.length !== 1) return fail("表头应各有一列电压和电流；请检查后重新粘贴。");
      voltageColumn = voltageHeaders[0]; currentColumn = currentHeaders[0];
      if (roles[voltageColumn].wrongUnit || roles[currentColumn].wrongUnit) return fail("本表使用电压 V、电流 mA。电流若以 A 为单位会自动换算为 mA；其他单位请先换算后再粘贴。");
      data = records.slice(1);
    } else if (options.singleColumn && records.every(record => record.length === 1)) {
      if (records.length > MAX_ROWS) return fail("一次最多粘贴 500 行；请拆分表格后重试。");
      return { rows: records.map(record => ({ [options.singleColumn]: record[0] })), errors: [], hasHeader: false, singleColumn: options.singleColumn };
    } else if (records.some(record => record.length > 2)) {
      return fail("没有表头时请只复制电压、电流两列；有其他列时请一同复制表头。");
    }
    if (!data.length || !data.some(record => record.some(value => value !== ""))) return fail("表头下还没有读数，请连同数据一起复制。");
    if (data.length > MAX_ROWS) return fail("一次最多粘贴 500 行；请拆分表格后重试。");
    const currentScale = hasHeader && roles[currentColumn]?.scale === 1000 ? 1000 : 1;
    return {
      rows: data.map(record => ({
        voltage: record[voltageColumn] ?? "",
        current: currentScale === 1000 ? scaleAmperesToMilliamperes(record[currentColumn] ?? "") : (record[currentColumn] ?? ""),
      })),
      errors: [], hasHeader, currentScale,
    };
  }
  function validateRows(input, { minimum = 2 } = {}) {
    const voltage = [], current = [], errors = [];
    let complete = 0;
    input.forEach((row, index) => {
      const v = string(row.voltage).trim(), c = string(row.current).trim();
      if (!v && !c) return;
      const values = { voltage: numeric(v), current: numeric(c) };
      for (const [column, text] of [["voltage", v], ["current", c]]) {
        if (values[column] === null) errors.push({ field: fieldId(row, column), row: index, column,
          message: !text ? `第 ${index + 1} 行缺少${column === "voltage" ? "电压" : "电流"}，请补全这一对读数或移除此行。`
            : `第 ${index + 1} 行的${column === "voltage" ? "电压" : "电流"}应为有限数值；单位已标在表头。` });
      }
      voltage.push(values.voltage); current.push(values.current);
      if (values.voltage !== null && values.current !== null) complete += 1;
    });
    if (!errors.length && complete < minimum) errors.push({ field: input.length ? fieldId(input[0], "voltage") : "addReadingRow", row: 0, column: "voltage", message: `请至少填写 ${minimum} 对电压、电流读数；空白行可以保留。` });
    return { voltage, current, errors };
  }
  function project() {
    const occupied = rows.filter(row => row.voltage.trim() || row.current.trim());
    if (byId("quickVoltage")) byId("quickVoltage").value = occupied.map(row => row.voltage).join(", ");
    if (byId("quickCurrent")) byId("quickCurrent").value = occupied.map(row => row.current).join(", ");
  }
  function sync() { project(); return read({ showErrors: false }); }
  function rowMessages(errors) {
    if (!mounted) return;
    for (const row of rows) {
      const messages = errors.filter(error => error.field === fieldId(row, "voltage") || error.field === fieldId(row, "current"));
      const message = byId(`reading-${row.id}-message`);
      message.textContent = messages.map(error => error.message).join(" ");
      message.hidden = !messages.length;
      for (const column of ["voltage", "current"]) {
        const input = byId(fieldId(row, column));
        const invalid = messages.some(error => error.field === input.id);
        input.setAttribute("aria-invalid", String(invalid));
        if (invalid) input.setAttribute("aria-describedby", message.id);
        else input.removeAttribute("aria-describedby");
      }
    }
  }
  function read({ showErrors = true } = {}) {
    if (!initialized) initializeFromProjection();
    const result = validateRows(rows);
    if (showErrors) rowMessages(result.errors);
    return result;
  }
  function capture() {
    if (!initialized) initializeFromProjection();
    return { version: 1, dirty, rows: rows.map(row => ({ ...row })), replacementBackup: replacementBackup ? { dirty: replacementBackup.dirty, rows: replacementBackup.rows.map(row => ({ ...row })) } : null };
  }
  function restore(snapshot) {
    if (!snapshot || snapshot.version !== 1 || !Array.isArray(snapshot.rows) || snapshot.rows.length > MAX_ROWS) return false;
    const seen = new Set();
    rows = snapshot.rows.map(row => {
      const restored = makeRow(row?.voltage, row?.current, seen.has(row?.id) ? "" : row?.id);
      seen.add(restored.id); return restored;
    });
    if (!rows.length) rows.push(makeRow());
    dirty = snapshot.dirty === true;
    replacementBackup = snapshot.replacementBackup && Array.isArray(snapshot.replacementBackup.rows) && snapshot.replacementBackup.rows.length <= MAX_ROWS
      ? { dirty: snapshot.replacementBackup.dirty === true, rows: snapshot.replacementBackup.rows.map(row => ({ id: string(row?.id), voltage: string(row?.voltage), current: string(row?.current) })) } : null;
    initialized = true; project(); renderRows(); refreshReference(); return true;
  }
  function hydrate(voltage, current) {
    // Legacy browser drafts contain the comma-separated compatibility projections.
    const list = value => Array.isArray(value) ? value : typeof value === "string" && value.trim() ? value.split(/[,，;；\n]/).map(value => value.trim()) : [];
    const v = list(voltage), c = list(current);
    const length = Math.min(MAX_ROWS, Math.max(v.length, c.length, 3));
    rows = Array.from({ length }, (_, index) => makeRow(v[index], c[index]));
    initialized = true; dirty = false; replacementBackup = null; project(); renderRows(); refreshReference();
  }
  function initializeFromProjection() {
    const list = id => {
      const text = byId(id)?.value || "";
      return text.trim() ? text.split(/[,，;；\n]/).map(value => value.trim()) : [];
    };
    hydrate(list("quickVoltage"), list("quickCurrent"));
  }
  function setStatus(text, error = false) {
    const status = byId("pairedReadingsStatus");
    if (!status) return;
    status.textContent = text; status.classList.toggle("is-error", error);
  }
  function changed(message = "", nextDirty = true) {
    dirty = nextDirty;
    project(); rowMessages(validateRows(rows, { minimum: 0 }).errors); refreshReference();
    byId("addReadingRow").disabled = rows.length >= MAX_ROWS;
    if (message) setStatus(message);
    else setStatus("");
    if (notifying) return;
    notifying = true;
    try {
      byId("pairedReadings").dispatchEvent(new CustomEvent("labreadingschange", { bubbles: true, detail: { snapshot: capture() } }));
      // Compatibility listeners see both complete projections after one table edit.
      for (const id of ["quickVoltage", "quickCurrent"]) byId(id)?.dispatchEvent(new Event("input", { bubbles: true }));
    } finally { notifying = false; }
  }
  function renderRows() {
    const body = byId("pairedReadingsRows");
    if (!body) return;
    body.replaceChildren();
    rows.forEach((row, index) => {
      const tr = element("tr"); tr.dataset.readingRow = row.id;
      const number = element("th", String(index + 1), "paired-row-number"); number.scope = "row"; tr.append(number);
      for (const column of ["voltage", "current"]) {
        const cell = element("td"), input = element("input");
        input.id = fieldId(row, column); input.type = "text"; input.inputMode = "decimal";
        input.autocomplete = "off"; input.spellcheck = false; input.value = row[column];
        input.dataset.readingColumn = column;
        input.dataset.path = `raw_measurements.${column === "voltage" ? "voltage_V" : "current_mA"}.${index}`;
        input.setAttribute("aria-label", `第 ${index + 1} 行${column === "voltage" ? "电压，V" : "电流，mA"}`);
        cell.append(input); tr.append(cell);
      }
      const action = element("td", null, "paired-row-action"), remove = element("button", "移除", "paired-remove plain");
      remove.type = "button"; remove.dataset.removeReading = row.id;
      remove.setAttribute("aria-label", `移除第 ${index + 1} 行读数`); action.append(remove); tr.append(action); body.append(tr);
      const messageRow = element("tr", null, "paired-message-row"), messageCell = element("td"), message = element("p", "", "paired-row-message");
      messageCell.colSpan = 4; message.id = `reading-${row.id}-message`; message.hidden = true;
      messageCell.append(message); messageRow.append(messageCell); body.append(messageRow);
    });
    byId("addReadingRow").disabled = rows.length >= MAX_ROWS;
    byId("undoReadingReplacement").hidden = !replacementBackup;
    rowMessages(validateRows(rows, { minimum: 0 }).errors);
  }
  function paste(event) {
    const input = event.target.closest("input[data-reading-column]");
    if (!input) return;
    const text = event.clipboardData?.getData("text/plain") || "";
    if (!/[\t\r\n,，;；]/.test(text)) return;
    event.preventDefault();
    const parsed = parseClipboard(text, { singleColumn: input.dataset.readingColumn });
    if (parsed.errors.length) { setStatus(parsed.errors[0].message, true); return; }
    const rowIndex = rows.findIndex(row => fieldId(row, input.dataset.readingColumn) === input.id);
    if (parsed.hasHeader) {
      replacementBackup = rows.some(row => row.voltage.trim() || row.current.trim()) ? { rows: rows.map(row => ({ ...row })), dirty } : null;
      rows = parsed.rows.map(row => makeRow(row.voltage, row.current));
    }
    else {
      if (rowIndex + parsed.rows.length > MAX_ROWS) { setStatus("最多保留 500 行读数；请减少粘贴行数后重试。", true); return; }
      parsed.rows.forEach((value, offset) => {
        const index = rowIndex + offset;
        if (!rows[index]) rows[index] = makeRow();
        for (const column of ["voltage", "current"]) if (own(value, column)) rows[index][column] = value[column];
      });
    }
    renderRows(); changed(`已粘贴 ${parsed.rows.length} 行读数。${parsed.currentScale === 1000 ? "电流已从 A 换算为 mA。" : ""}${parsed.hasHeader ? `表头已识别，原表已替换。${replacementBackup ? "可撤销替换。" : ""}` : "请核对每行的电压与电流。"}`);
    byId(fieldId(rows[parsed.hasHeader ? 0 : rowIndex], input.dataset.readingColumn))?.focus();
  }
  function mount() {
    if (!doc) return false;
    if (mounted) { mountReference(); return true; }
    const heading = byId("quickInputHeading"), oldGrid = byId("quickVoltage")?.closest(".grid-2"), section = heading?.closest("section");
    if (!section || !oldGrid) return false;
    if (!initialized) initializeFromProjection();
    oldGrid.hidden = true; oldGrid.classList.add("paired-readings-projections");
    const holder = element("div", null, "paired-readings"); holder.id = "pairedReadings";
    const table = element("table", null, "paired-readings-table"), caption = element("caption", "每行是一对原始读数；保留表头中的单位。", "visually-hidden");
    table.append(caption);
    const head = element("thead"), header = element("tr");
    for (const [label, className] of [["组", "paired-row-number"], ["电压 / V", ""], ["电流 / mA", ""], ["操作", "paired-action-heading"]]) {
      const cell = element("th", label, className); cell.scope = "col"; header.append(cell);
    }
    head.append(header); table.append(head);
    const body = element("tbody"); body.id = "pairedReadingsRows"; table.append(body);
    const tools = element("div", null, "paired-readings-tools"), add = element("button", "添加一行", "secondary"); add.type = "button"; add.id = "addReadingRow";
    const undo = element("button", "撤销替换", "plain"); undo.type = "button"; undo.id = "undoReadingReplacement"; undo.hidden = true;
    const hint = element("p", "可从表格复制两列粘贴；支持含表头的 CSV 与制表符。空白行不计入。", "paired-paste-hint");
    tools.append(add, undo, hint);
    const status = element("p", "", "paired-readings-status"); status.id = "pairedReadingsStatus"; status.setAttribute("role", "status"); status.setAttribute("aria-live", "polite");
    holder.append(table, tools, status); oldGrid.before(holder); mounted = true; renderRows();
    holder.addEventListener("input", event => {
      const input = event.target.closest("input[data-reading-column]");
      if (!input) return;
      const row = rows.find(row => fieldId(row, input.dataset.readingColumn) === input.id);
      if (row) { row[input.dataset.readingColumn] = input.value; changed(); }
    });
    holder.addEventListener("click", event => {
      const button = event.target.closest("button[data-remove-reading]");
      if (!button) return;
      const index = rows.findIndex(row => row.id === button.dataset.removeReading);
      rows.splice(index, 1); if (!rows.length) rows.push(makeRow());
      renderRows(); changed("已移除此行，其余读数保持原有配对。");
      byId(fieldId(rows[Math.min(index, rows.length - 1)], "voltage"))?.focus();
    });
    add.addEventListener("click", () => {
      if (rows.length >= MAX_ROWS) return;
      rows.push(makeRow()); renderRows(); changed(); byId(fieldId(rows[rows.length - 1], "voltage"))?.focus();
    });
    undo.addEventListener("click", () => {
      if (!replacementBackup) return;
      const previous = replacementBackup;
      rows = previous.rows.map(row => makeRow(row.voltage, row.current, row.id)); replacementBackup = null;
      renderRows(); changed("已恢复粘贴替换前的读数。", previous.dirty);
      byId(fieldId(rows[0], "voltage"))?.focus();
    });
    holder.addEventListener("paste", paste); mountReference(); return true;
  }

  const RAW_LABELS = {
    voltage_V: ["电压", "V"], current_mA: ["电流", "mA"], current_A: ["电流", "A"], time_ms: ["时间", "ms"], capacitor_voltage_V: ["电容电压", "V"],
    resistance_ohm: ["电阻", "Ω"], capacitance_F: ["电容", "F"], final_voltage_V: ["充电终值", "V"],
    length_m: ["摆长", "m"], periods_per_trial: ["每次计时周期数", ""], total_time_s: ["总时间", "s"]
  };
  function rawValues() {
    // Learning summaries may overlay staged edits; this comparison needs the written record.
    try {
      if (typeof readKeyValues === "function") return readKeyValues("measurementRows", []);
      return typeof rawLearningValues === "function" ? rawLearningValues() : {};
    } catch (_) { return {}; }
  }
  function sameValue(current, saved) {
    if (current === "" || current == null) return saved === "" || saved == null;
    const number = numeric(current);
    return number !== null && typeof saved === "number" ? number === saved : string(current) === string(saved);
  }
  function sameSeries(current, saved) {
    return Array.isArray(saved) && current.length === saved.length && current.every((value, index) => sameValue(value, saved[index]));
  }
  function displayValue(value) {
    if (value == null || value === "" || typeof value === "string" && !value.trim()) return "未记录";
    if (typeof value === "object") { try { return JSON.stringify(value); } catch (_) { return string(value); } }
    return string(value);
  }
  function rawRows() {
    const result = [];
    for (const row of byId("measurementRows")?.children || []) {
      const key = row.querySelector('[data-role="key"]')?.value.trim();
      const value = row.querySelector('[data-role="value"]')?.value;
      const kind = row.querySelector('[data-role="kind"]')?.value;
      if (key) result.push({ key, value: value ?? "", kind });
    }
    return result;
  }
  function referenceTable(columns, values) {
    const wrap = element("div", null, "calculation-readings-table-wrap"), table = element("table", null, "calculation-readings-table");
    const caption = element("caption", "原始读数，单位见各列表头", "visually-hidden"); table.append(caption);
    const head = element("thead"), header = element("tr"), number = element("th", "组"); number.scope = "col"; header.append(number);
    for (const column of columns) { const th = element("th", `${column.label}${column.unit ? ` / ${column.unit}` : ""}`); th.scope = "col"; header.append(th); }
    head.append(header); table.append(head);
    const body = element("tbody"), length = Math.max(0, ...values.map(value => value.length));
    for (let index = 0; index < length; index += 1) {
      const tr = element("tr"), label = element("th", String(index + 1)); label.scope = "row"; tr.append(label);
      values.forEach(value => { const cell = element("td", displayValue(value[index])); if (value[index] == null || value[index] === "") cell.className = "reading-missing"; tr.append(cell); }); body.append(tr);
    }
    table.append(body); wrap.append(table); return wrap;
  }
  function referenceParameters(parameters) {
    const list = element("dl", null, "calculation-reading-parameters");
    for (const parameter of parameters) {
      const pair = element("div"); pair.append(element("dt", `${parameter.label}${parameter.unit ? ` / ${parameter.unit}` : ""}`), element("dd", displayValue(parameter.value))); list.append(pair);
    }
    return list;
  }
  function mountReference() {
    const card = doc?.querySelector('[data-view="calculation"] > .card');
    if (!card || byId("calculationReadings")) return;
    const details = element("details", null, "calculation-readings"); details.id = "calculationReadings";
    details.open = typeof global.matchMedia === "function" ? global.matchMedia("(min-width: 960px)").matches : true;
    const summary = element("summary", "原始测量读数");
    const body = element("div", null, "calculation-readings-body"); body.id = "calculationReadingsBody";
    details.append(summary, body); card.prepend(details); refreshReference();
  }
  function referenceEditLink(body) {
    const link = element("a", "返回记录页修改读数", "calculation-readings-edit"); link.href = "/data#measurementCard"; link.dataset.route = "";
    body.append(link);
  }
  function jsonReference(body, experiment) {
    const text = byId("payload")?.value || "";
    let raw, problem = "";
    try {
      const payload = JSON.parse(text);
      if (!payload || typeof payload !== "object" || Array.isArray(payload)) problem = "当前 JSON 应为一份实验记录对象，请回到记录页检查。";
      else if (payload.raw_measurements != null && (typeof payload.raw_measurements !== "object" || Array.isArray(payload.raw_measurements))) problem = "JSON 中的 raw_measurements 应为对象，请回到记录页检查。";
      else raw = payload.raw_measurements || {};
    } catch (_) { problem = "当前 JSON 尚未完整或格式有误，暂时无法显示读数。请回到记录页检查 JSON。"; }
    const labels = Object.create(null);
    try {
      const topic = typeof catalogTopic === "function" ? catalogTopic(experiment) : null;
      for (const field of [...(topic?.columns || []), ...(topic?.parameters || [])]) labels[field.key] = [field.label, field.unit || ""];
    } catch (_) {}
    const signature = JSON.stringify({ mode: "json", experiment, raw, problem, labels });
    if (signature === referenceSignature && body.children.length) return;
    referenceSignature = signature; body.replaceChildren();
    if (problem) body.append(element("p", problem, "calculation-readings-empty"));
    else {
      body.append(element("p", "当前 JSON 的原始测量；按字段标注单位显示，未作换算。", "calculation-readings-status"));
      const columns = [], parameters = [];
      for (const [key, value] of Object.entries(raw)) {
        const [label, unit] = own(RAW_LABELS, key) ? RAW_LABELS[key] : own(labels, key) ? labels[key] : [key, ""];
        if (Array.isArray(value)) columns.push({ label, unit, values: value });
        else parameters.push({ label, unit, value });
      }
      if (columns.some(column => column.values.length)) body.append(referenceTable(columns, columns.map(column => column.values)));
      if (parameters.length) body.append(referenceParameters(parameters));
      if (!parameters.length && !columns.some(column => column.values.length)) body.append(element("p", "当前 JSON 中还没有原始读数。请在记录页补充 raw_measurements。", "calculation-readings-empty"));
    }
    referenceEditLink(body);
  }
  function refreshReference() {
    const body = byId("calculationReadingsBody"); if (!body) return;
    const experiment = byId("experimentId")?.value;
    if (typeof state !== "undefined" && state.mode === "json") { jsonReference(body, experiment); return; }
    const raw = rawValues();
    const series = [], parameters = [], used = new Set();
    let current = false, same = true, hasData = false;
    if (experiment === "ohms_law") {
      if (!initialized) initializeFromProjection();
      const occupied = rows.filter(row => row.voltage.trim() || row.current.trim());
      series.push({ key: "voltage_V", label: "电压", unit: "V", values: occupied.map(row => row.voltage) }, { key: "current_mA", label: "电流", unit: "mA", values: occupied.map(row => row.current) });
      current = true;
    } else {
      let topic = null;
      try { if (typeof catalogTopic === "function") topic = catalogTopic(experiment); } catch (_) {}
      if (topic && !["simple_pendulum", "rc_time_constant"].includes(experiment)) {
        for (const column of topic.columns || []) {
          const input = byId(`catalog-${experiment}-${column.key}`);
          const values = input ? input.value.trim() ? input.value.split(/[,，;；\n]/).map(value => value.trim()) : [] : Array.isArray(raw[column.key]) ? raw[column.key] : [];
          series.push({ ...column, values }); current ||= !!input;
        }
        for (const parameter of topic.parameters || []) {
          const input = byId(`catalog-${experiment}-${parameter.key}`);
          parameters.push({ ...parameter, value: input ? input.value : raw[parameter.key] }); current ||= !!input;
        }
      } else if (["simple_pendulum", "rc_time_constant"].includes(experiment)) {
        const columns = experiment === "simple_pendulum" ? [["total_time_s", "pendulumTimes", "总时间", "s"]] : [["time_ms", "rcTimes", "时间", "ms"], ["capacitor_voltage_V", "rcVoltage", "电容电压", "V"]];
        const settings = experiment === "simple_pendulum" ? [["length_m", "pendulumLength", "摆长", "cm", 100], ["periods_per_trial", "pendulumCount", "每次计时周期数", "", 1]] : [["resistance_ohm", "rcResistance", "电阻", "kΩ", .001], ["capacitance_F", "rcCapacitance", "电容", "μF", 1e6], ["final_voltage_V", "rcFinalVoltage", "充电终值", "V", 1]];
        for (const [key, field, label, unit] of columns) {
          const input = byId(field); const values = input ? input.value.trim() ? input.value.split(/[,，;；\n]/).map(value => value.trim()) : [] : Array.isArray(raw[key]) ? raw[key] : [];
          series.push({ key, label, unit, values }); current ||= !!input;
        }
        for (const [key, field, label, unit, scale] of settings) {
          const input = byId(field), saved = raw[key] == null ? undefined : raw[key] * scale;
          parameters.push({ key, label, unit, value: input ? input.value : saved, saved }); current ||= !!input;
        }
      }
    }
    for (const column of series) {
      used.add(column.key); same &&= sameSeries(column.values, raw[column.key] ?? []);
      hasData ||= column.values.some(value => value !== "" && value != null);
    }
    for (const parameter of parameters) {
      used.add(parameter.key); same &&= sameValue(parameter.value, own(parameter, "saved") ? parameter.saved : raw[parameter.key]);
      hasData ||= parameter.value !== "" && parameter.value != null;
    }
    // Unknown/custom raw fields remain visible, including values that cannot be parsed yet.
    const extras = rawRows().filter(row => !used.has(row.key));
    for (const [key, value] of Object.entries(raw)) if (!used.has(key) && !extras.some(row => row.key === key)) extras.push({ key, value });
    const extraSeries = extras.filter(row => row.kind === "list" || Array.isArray(row.value) || Array.isArray(raw[row.key]));
    const extraParameters = extras.filter(row => !extraSeries.includes(row));
    const signature = JSON.stringify({ experiment, series, parameters, extras, same, current, hasData });
    if (signature === referenceSignature && body.children.length) return;
    referenceSignature = signature;
    body.replaceChildren();
    const status = element("p", current ? same ? experiment === "ohms_law" ? "已写入的原始读数；电压使用 V，导入时电流统一为 mA。" : "已写入的原始读数；单位见表头。" : "当前填写的读数 · 与已写入记录不同，请回到记录页核对并重新写入。" : "已记录的原始测量；单位见字段名称或表头。", "calculation-readings-status");
    body.append(status);
    if (hasData || extras.length) {
      if (series.some(column => column.values.length)) body.append(referenceTable(series, series.map(column => column.values)));
      if (parameters.length) body.append(referenceParameters(parameters));
      for (const row of extraSeries) {
        const values = row.kind === "list" && typeof row.value === "string" ? row.value.trim() ? row.value.split(/[,，;；\n]/).map(value => value.trim()) : [] : Array.isArray(row.value) ? row.value : raw[row.key];
        if (values.length) body.append(referenceTable([{ label: RAW_LABELS[row.key]?.[0] || row.key, unit: RAW_LABELS[row.key]?.[1] || "" }], [values]));
        else body.append(referenceParameters([{ label: RAW_LABELS[row.key]?.[0] || row.key, unit: RAW_LABELS[row.key]?.[1] || "", value: "" }]));
      }
      if (extraParameters.length) body.append(referenceParameters(extraParameters.map(({ key, value }) => ({ label: RAW_LABELS[key]?.[0] || key, unit: RAW_LABELS[key]?.[1] || "", value }))));
    } else body.append(element("p", "还没有原始读数。到记录页填写或导入数据后，可在这里对照计算。", "calculation-readings-empty"));
    referenceEditLink(body);
  }
  global.LabReadings = { mount, hydrate, read, capture, restore, sync, isDirty: () => dirty, refreshReference, parseClipboard, validateRows, limits: { rows: MAX_ROWS, columns: MAX_COLUMNS } };
  if (doc) {
    if (doc.readyState === "loading") doc.addEventListener("DOMContentLoaded", mount, { once: true });
    else mount();
  }
})(typeof window === "undefined" ? globalThis : window);
