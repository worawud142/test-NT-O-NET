"use strict";

const { blueprints, formats } = window.examData;
const authoredQuestions = new Map(window.authoredExamQuestions.map(q => [q.id, q]));
const byId = id => document.getElementById(id);
const storageKey = "thai-exam-blueprint-2569-v1";
const validStates = ["pending", "chosen", "rejected"];
const stateLabels = { pending: "รอตรวจ", chosen: "เลือกใช้", rejected: "ไม่ใช้" };
const formatHelp = {
  mc4: "ใส่หมายเลขตัวเลือกที่ถูกต้อง 1–4",
  mc5: "ใส่หมายเลขตัวเลือกที่ถูกต้อง 2 ตัว เช่น 2, 4",
  order: "ใส่ลำดับหมายเลขที่ถูกต้อง เช่น 2, 1, 3",
  numeric: "ใส่คำตอบเป็นตัวเลข เช่น 12.5",
  complex: "ระบุคำตอบของแต่ละข้อความหรือแต่ละข้อย่อย",
  match: "ระบุคู่ที่ถูกต้องและวิธีให้คะแนน",
  mixed: "ระบุเฉลยของส่วนปรนัยและเกณฑ์ตรวจส่วนอัตนัย",
};
const linkedStandards = {
  "ต 2.1 ม.3/1": ["ต 1.2"],
  "ต 2.1 ม.3/2": ["ต 1.1 ม.3/4"],
  "ต 2.2 ม.3/1": ["ต 1.2", "ต 1.3"],
  "ต 2.2 ม.3/2": ["ต 1.1 ม.3/4"],
};

function linkedIndicators(b, slot, indicator) {
  const allowed = b.id === "m3-eng" ? linkedStandards[slot.standard + " " + indicator] ?? [] : [];
  const codes = b.slots.flatMap(s => s.indicators.map(i => s.standard + " " + i[0]));
  return [...new Set(codes)].filter(code => allowed.some(prefix => code === prefix || code.startsWith(prefix + " ")));
}

const withOptions = new Set(["mc4", "mc5", "order", "complex", "match", "mixed"]);
let activeId = "nt-math";
let filter = "all";
let editing = null;
let replacement = null;
let toastTimer;
let exporting = false;
let state = { items: [] };
try {
  const saved = JSON.parse(localStorage.getItem(storageKey) ?? "null");
  if (Array.isArray(saved?.items)) state.items = saved.items.filter(q => !issue(q, blueprints.find(b => b.id === q?.blueprint)));
  if (blueprints.some(b => b.id === saved?.activeId)) activeId = saved.activeId;
} catch {
  showMessage("เปิดข้อมูลเดิมไม่ได้ สามารถนำเข้าไฟล์งานที่สำรองไว้ได้");
}
const savedIds = new Set(state.items.map(q => q.id));
state.items.unshift(...[...authoredQuestions.values()].filter(q => !savedIds.has(q.id)).map(q => ({ ...q })));

function el(tag, options = {}, ...children) {
  const element = document.createElement(tag);
  for (const [name, value] of Object.entries(options)) {
    if (name === "text") element.textContent = value;
    else if (name === "click") element.addEventListener("click", value);
    else element.setAttribute(name, value);
  }
  element.append(...children);
  return element;
}

function current() {
  return blueprints.find(b => b.id === activeId);
}

function items() {
  return state.items.filter(q => q.blueprint === activeId);
}

function newId() {
  return globalThis.crypto?.randomUUID?.() ?? "q-" + Date.now() + "-" + Math.random().toString(36).slice(2);
}

function showMessage(message) {
  byId("toast").textContent = message;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { byId("toast").textContent = ""; }, 4500);
}

function save(message) {
  try {
    localStorage.setItem(storageKey, JSON.stringify({ ...state, activeId }));
    if (message) showMessage(message);
  } catch {
    showMessage("บันทึกในเบราว์เซอร์ไม่ได้ กรุณาดาวน์โหลดไฟล์งานเพื่อเก็บข้อมูล");
  }
  render();
}

function issue(q, b) {
  if (!q || !b || q.blueprint !== b.id || typeof q.id !== "string" || !q.id || q.id.length > 120) return "รหัสข้อสอบหรือผังข้อสอบไม่ถูกต้อง";
  const slot = b.slots.find(s => s.id === q.slot);
  if (!slot || !slot.indicators.some(i => i[0] === q.indicator)) return "ตัวชี้วัดไม่อยู่ในมาตรฐานและรูปแบบที่เลือก";
  const linked = linkedIndicators(b, slot, q.indicator);
  if (linked.length ? !linked.includes(q.linked) : Boolean(q.linked)) return "กรุณาระบุตัวชี้วัดร่วมตามผัง";
  if (!validStates.includes(q.status) || !Number.isFinite(q.updatedAt) || q.updatedAt < 0 || q.updatedAt > Date.now() + 86400000 * 7) return "สถานะการตรวจหรือวันที่ไม่ถูกต้อง";
  for (const text of [q.prompt, q.answer]) {
    if (typeof text !== "string" || !text.trim() || text.length > 12000) return "กรอกโจทย์และเฉลยหรือแนวการให้คะแนนให้ครบ";
  }
  if (!Array.isArray(q.options) || q.options.length > 40 || q.options.some(t => typeof t !== "string" || !t.trim() || t.length > 2000)) return "รายการตัวเลือกไม่ถูกต้อง";
  if ([q.rationale, q.script].some(text => text !== undefined && (typeof text !== "string" || text.length > 12000))) return "คำอธิบายหรือบทอ่านไม่ถูกต้อง";
  if (q.alternate !== undefined && typeof q.alternate !== "boolean") return "ประเภทข้อสอบสำรองไม่ถูกต้อง";
  if (typeof q.note !== "string" || q.note.length > 2000 || typeof q.sample !== "boolean") return "ข้อมูลการตรวจไม่ถูกต้อง";
  const uniqueOptions = new Set(q.options.map(t => t.trim()));
  if (uniqueOptions.size !== q.options.length) return "กรุณาใส่ตัวเลือกหรือรายการที่ไม่ซ้ำกัน";
  const form = slot.format;
  const key = q.answer.trim().split(/[\s,;]+/);
  if (form === "mc4" && (q.options.length !== 4 || !/^[1-4]$/.test(q.answer.trim()))) return "ข้อปรนัย 4 ตัวเลือกต้องมี 4 ตัวเลือก และเฉลยเป็นหมายเลข 1–4";
  if (form === "mc5" && (q.options.length !== 5 || key.length !== 2 || new Set(key).size !== 2 || key.some(n => !/^[1-5]$/.test(n)))) return "ข้อปรนัย 5 ตัวเลือกต้องมี 5 ตัวเลือก และเฉลย 2 หมายเลขที่ต่างกัน";
  if (form === "order" && (q.options.length < 2 || key.length !== q.options.length || new Set(key).size !== key.length || key.some(n => !/^\d+$/.test(n) || String(Number(n)) !== n || Number(n) < 1 || Number(n) > key.length))) return "ข้อเรียงลำดับต้องมีอย่างน้อย 2 รายการ และเฉลยระบุหมายเลขครบทุกตัวครั้งเดียว";
  if (["complex", "match", "mixed"].includes(form) && q.options.length < 2) return "ข้อรูปแบบนี้ต้องมีอย่างน้อย 2 รายการหรือข้อย่อย";
  if (form === "numeric" && !/^[+-]?\d+(?:\.\d+)?$/.test(q.answer.trim())) return "คำตอบแบบระบายตัวเลขต้องเป็นตัวเลข";
  if (!withOptions.has(form) && q.options.length) return "รูปแบบนี้ไม่ใช้รายการตัวเลือก";
  return "";
}

function normalizePrompt(text) {
  return text.normalize("NFKC").toLowerCase().replace(/\s+/g, " ").trim();
}

function check(b, questions) {
  const chosen = questions.filter(q => q.status === "chosen" && !q.sample);
  const counts = new Map();
  const bySlot = new Map(b.slots.map(s => [s.id, s]));
  const prompts = new Set();
  let points = 0;
  let duplicate = false;
  let invalid = false;
  for (const q of chosen) {
    if (issue(q, b)) {
      invalid = true;
      continue;
    }
    const normalized = normalizePrompt(q.prompt);
    if (prompts.has(normalized)) duplicate = true;
    prompts.add(normalized);
    counts.set(q.slot, (counts.get(q.slot) ?? 0) + 1);
    points += formats[bySlot.get(q.slot).format].points[b.id];
  }
  const missing = b.slots.reduce((sum, s) => sum + Math.max(0, s.count - (counts.get(s.id) ?? 0)), 0);
  const over = b.slots.reduce((sum, s) => sum + Math.max(0, (counts.get(s.id) ?? 0) - s.count), 0);
  const ready = missing === 0 && over === 0 && !duplicate && !invalid && Math.abs(points - 100) < 0.000001;
  return { counts, chosen, points, missing, over, ready, duplicate, invalid };
}

function selectSubject(id) {
  if (activeId === id) return;
  activeId = id;
  filter = "all";
  byId("search").value = "";
  byId("standard-filter").value = "";
  openGroups.clear();
  save();
  byId("hero-title").focus();
}

function render() {
  const b = current();
  const questions = items();
  const status = check(b, questions);
  const nav = ["NT ป.3", "O-NET ป.6", "O-NET ม.3"].map(group =>
    el("section", { class: "nav-group" }, el("h3", { text: group }),
      el("div", {}, ...blueprints.filter(candidate => candidate.level === group).map(candidate =>
        el("button", {
          class: "nav-item", type: "button", ...(candidate.id === activeId && { "aria-current": "page" }),
          text: candidate.subject, click: () => selectSubject(candidate.id),
        })))));
  byId("subjects").replaceChildren(...nav);
  byId("subject-picker").value = b.id;
  const standardSelect = byId("standard-filter");
  if (standardSelect.dataset.blueprint !== b.id) {
    const standards = new Map(b.slots.map(slot => [slot.standard, slot.topic]));
    standardSelect.replaceChildren(el("option", { value: "", text: "ทุกมาตรฐาน" }),
      ...[...standards].map(([code, topic]) => el("option", { value: code, text: code + " " + (topic ?? "") })));
    standardSelect.dataset.blueprint = b.id;
  }
  byId("crumb").textContent = b.level + " · " + b.subject;
  byId("hero-tag").textContent = b.level + " · ปีการศึกษา 2569";
  byId("hero-title").textContent = b.subject;
  byId("hero-title").tabIndex = -1;
  byId("hero-description").textContent = (b.sourceTotal ? "ชุดฝึกสอบ " : "ชุดสอบ ") + b.total + " ข้อ · 100 คะแนน" + (b.time ? " · " + b.time + " นาที" : "");
  const pending = questions.filter(q => q.status === "pending").length;
  const rejected = questions.filter(q => q.status === "rejected").length;
  const metrics = [
    ["ข้อสอบในคลัง", questions.length],
    ["รอตรวจ", pending],
    ["ในชุดข้อสอบ", status.chosen.length + " / " + b.total],
    ["คะแนนที่เลือก", Number(status.points.toFixed(3)) + " / 100"],
  ];
  byId("metrics").replaceChildren(...metrics.map(([label, value]) => el("article", { class: "metric" },
    el("span", { class: "metric-label", text: label }), el("strong", { text: value }))));
  const tabs = [["all", "ทั้งหมด", questions.length], ["pending", "รอตรวจ", pending],
    ["chosen", "ชุดที่เลือก", status.chosen.length], ["rejected", "ไม่ใช้", rejected]];
  byId("tabs").replaceChildren(...tabs.map(([key, label, count]) =>
    el("button", { type: "button", "aria-pressed": filter === key, click: () => { filter = key; renderQuestions(); } },
      label, el("span", { class: "tab-count", text: count }))));
  renderQuestions();
  renderChecks(b, status);
  byId("source").textContent = "อ้างอิง " + b.source + (b.sourceTotal ?
    " · ผังต้นฉบับ " + b.sourceTotal + " ข้อ เว็บไซต์ปรับโควตาและคะแนนเป็นชุดฝึกสอบ " + b.total + " ข้อ" : "") +
    (b.note ? " · " + b.note : "");
  byId("backup").disabled = !questions.length;
}

const openGroups = new Set();
const openAnswers = new Set();

function renderQuestions() {
  for (const [i, button] of [...byId("tabs").children].entries()) button.setAttribute("aria-pressed", ["all", ...validStates][i] === filter);
  const b = current();
  const questions = items();
  const search = byId("search").value.trim().toLowerCase();
  const standard = byId("standard-filter").value;
  const inSet = filter === "chosen";
  byId("bank-title").textContent = inSet ? "ชุดข้อสอบที่เลือก" : "คลังข้อสอบ";
  const drafted = questions.filter(q => q.id.startsWith("bp69-")).length;
  const needed = b.total;
  byId("bank-description").textContent = inSet ? "ข้อที่เลือกใช้จะเรียงตามผังในไฟล์ PDF" :
    drafted ? "เตรียมไว้ " + drafted + " ข้อ สำหรับจัดชุด " + needed + " ข้อ ให้กรรมการตรวจแล้วกดเลือกใช้" :
    "ตรวจโจทย์ เฉลย และเลือกข้อที่จะใช้ในชุดสอบ";
  const selected = sortQuestions(b, check(b, questions).chosen);
  const numbering = new Map(selected.map((q, index) => [q.id, index + 1]));
  const shown = (inSet ? selected : questions).filter(q => {
    const slot = b.slots.find(s => s.id === q.slot);
    return (filter === "all" || q.status === filter) && (!standard || slot.standard === standard) &&
      [q.prompt, q.indicator, slot.standard, formats[slot.format].label].join(" ").toLowerCase().includes(search);
  });
  const filtered = Boolean(search || standard);
  byId("result-count").textContent = "แสดง " + shown.length + " ข้อ";
  byId("clear-filters").hidden = !filtered;
  if (!shown.length) {
    const empty = el("div", { class: "empty" },
      el("strong", { text: inSet && !filtered ? "ยังไม่มีข้อจริงในชุดข้อสอบ" : questions.length ? "ไม่พบข้อสอบในมุมมองนี้" : "ยังไม่มีข้อสอบสำหรับวิชานี้" }),
      el("p", { text: inSet && !filtered ? "กลับไปที่คลังข้อสอบแล้วกดเลือกใช้" : questions.length ? "ลองเปลี่ยนสถานะหรือล้างตัวกรอง" : "เพิ่มโจทย์ใหม่ หรือนำเข้าไฟล์งาน" }));
    if (inSet) empty.append(el("button", { type: "button", class: "button", text: "กลับไปคลังข้อสอบ", click: () => {
      filter = "all";
      clearQuestionFilters();
      byId("bank-title").focus({ preventScroll: true });
    } }));
    if (!inSet && !questions.length && b.id === "nt-math") empty.append(el("button", { type: "button", class: "button", text: "ดูข้อสอบตัวอย่าง", click: loadSamples }));
    byId("questions").replaceChildren(empty);
    return;
  }
  byId("questions").replaceChildren(...shown.map(q => {
    const slot = b.slots.find(s => s.id === q.slot);
    const details = answerDetails(q, slot, b, "ดูเฉลยและบันทึกการตรวจ");
    details.open = openAnswers.has(q.id);
    details.addEventListener("toggle", () => details.open ? openAnswers.add(q.id) : openAnswers.delete(q.id));
    const note = el("input", { type: "text", maxlength: "2000", placeholder: "เหตุผลหรือข้อเสนอแนะ", "aria-label": "บันทึกการตรวจ" });
    note.value = q.note;
    const saveNote = el("button", { class: "button", type: "button", text: "บันทึกความเห็น", click: () => {
      q.note = note.value.trim();
      q.updatedAt = Date.now();
      save("บันทึกความเห็นแล้ว");
    } });
    details.append(el("div", { class: "review-note" }, note, saveNote));

    const controls = el("div", { class: "question-actions" });
    for (const choice of ["chosen", "rejected"]) {
      controls.append(el("button", {
        class: "button " + (choice === "chosen" ? "take-action" : "reject-action") + (q.status === choice ? " selected-action" : ""),
        type: "button", text: stateLabels[choice], "data-choice": choice,
        "aria-pressed": q.status === choice, click: () => {
          choose(q, choice, note.value);
          if (choice === "rejected" && !q.sample) openReplacement(q);
        },
      }));
    }
    if (q.status === "rejected" && !q.sample) controls.append(el("button", {
      class: "button replacement-link", type: "button", text: "สุ่มข้อทดแทน", click: () => openReplacement(q),
    }));
    if (q.status !== "pending") controls.append(el("button", { class: "button undo", type: "button", "data-choice": "pending", text: "คืนเป็นรอตรวจ", click: () => choose(q, "pending", note.value) }));
    controls.append(el("button", { class: "button subtle", type: "button", text: "แก้ไข", click: () => edit(q) }));
    if (q.sample) controls.append(el("button", { class: "button", type: "button", text: "นำออกจากคลัง", click: () => {
      state.items = state.items.filter(entry => entry.id !== q.id);
      save("นำตัวอย่างออกจากคลังแล้ว");
    } }));

    const tags = el("div", { class: "tags" }, el("span", { class: "tag status-tag " + q.status, text: stateLabels[q.status] }),
      el("span", { class: "tag", text: slot.standard + " " + q.indicator }), el("span", { class: "tag", text: formats[slot.format].label }),
      el("span", { class: "tag", text: formats[slot.format].points[b.id] + " คะแนน" }));
    if (numbering.has(q.id)) tags.prepend(el("span", { class: "tag test-number", text: "ข้อที่ " + numbering.get(q.id) }));
    if (q.linked) tags.append(el("span", { class: "tag", text: "ร่วม " + q.linked }));
    const authored = authoredQuestions.get(q.id);
    const alternate = authored?.slot === q.slot ? authored.alternate : q.alternate;
    if (alternate) tags.append(el("span", { class: "tag", text: "ข้อสำรอง" }));
    if (q.sample) tags.append(el("span", { class: "tag", text: "ตัวอย่าง · ไม่นับในชุดสอบ" }));
    const article = el("article", { class: "question", "data-question": q.id }, tags, el("h3", { text: q.prompt }));
    if (q.options.length) article.append(questionOptions(q, slot));
    article.append(details, controls);
    return article;
  }));
}

function questionOptions(q, slot) {
  const compact = ["mc4", "mc5"].includes(slot.format) && q.options.every(t => t.length <= 44);
  return el("ol", { class: compact ? "compact-options" : "" }, ...q.options.map(t => el("li", { text: t })));
}

function markingRationale(q, slot, b) {
  const originalPoints = b.sourceRubricPoints?.[slot.format];
  const authored = authoredQuestions.get(q.id);
  if (!q.rationale || !originalPoints || authored?.slot !== slot.id || authored.rationale !== q.rationale) return q.rationale;
  // Keep authored source rubrics compatible with saved reviews. Scale their explicit point values for display.
  const points = formats[slot.format].points[b.id];
  return q.rationale.replace(/(?<![\d.])\d+(?:\.\d+)?(?= คะแนน)/g, score =>
    String(Number((Number(score) * points / originalPoints).toFixed(3))));
}

function answerDetails(q, slot, b, label) {
  const details = el("details", {}, el("summary", { text: label }), el("p", { text: displayAnswer(q, slot) }));
  const rationale = markingRationale(q, slot, b);
  if (rationale) details.append(el("p", { text: rationale }));
  if (q.script) details.append(el("p", {}, el("strong", { text: "บทอ่านสำหรับผู้คุมสอบ" }), "\n" + q.script));
  return details;
}

function replacementPool(b, questions, original) {
  const slot = b.slots.find(s => s.id === original.slot);
  if (!slot || original.blueprint !== b.id || original.sample) return { pool: [], full: false };
  const { counts, chosen } = check(b, questions);
  const full = (counts.get(slot.id) ?? 0) >= slot.count;
  if (full) return { pool: [], full };
  const rejected = questions.filter(q => q.status === "rejected");
  const excluded = new Set([original, ...chosen, ...rejected].map(q => normalizePrompt(q.prompt)));
  const pool = questions.filter(q => q.id !== original.id && q.slot === slot.id && q.status === "pending" &&
    !q.sample && !issue(q, b) && !excluded.has(normalizePrompt(q.prompt)));
  return { pool, full };
}

function canGenerateMathReplacement(b, slot, original) {
  return b.id === "nt-math" && slot?.standard === "ค 1.1" && slot.format === "show" && original.indicator === "ป.3/9";
}

function makeMathReplacement(b, original, questions, seen) {
  const slot = b.slots.find(s => s.id === original.slot);
  if (!canGenerateMathReplacement(b, slot, original)) return null;

  const themes = [
    ["ห้องสมุด", "หนังสือ", "เล่ม", "ชั้น"],
    ["ห้องศิลปะ", "กระดาษสี", "แผ่น", "กลุ่ม"],
    ["ครูประจำชั้น", "สมุด", "เล่ม", "กลุ่ม"],
    ["ชมรมอาสา", "ดินสอ", "แท่ง", "กล่อง"],
  ];
  const used = new Set([...seen, ...questions.map(q => normalizePrompt(q.prompt))]);
  const capacity = themes.length * 3 * 7 * 30 * 20;
  const start = Math.floor(Math.random() * capacity);
  // Walk the finite space from a random start, even when many variants have already been used.
  for (let offset = 0; offset < capacity; offset++) {
    const index = (start + offset) % capacity;
    const [who, item, unit, group] = themes[index % themes.length];
    const type = Math.floor(index / themes.length) % 3;
    const groups = 4 + Math.floor(index / (themes.length * 3)) % 7;
    const each = 24 + Math.floor(index / (themes.length * 3 * 7)) % 30;
    const changed = 14 + Math.floor(index / (themes.length * 3 * 7 * 30));
    const total = groups * each;
    let prompt, work, first, second;
    if (type === 0) {
      prompt = who + "ได้รับ" + item + " " + groups + " ห่อ ห่อละ " + each + " " + unit + " นำไปใช้ " + changed + " " + unit +
        " เหลือ" + item + "กี่" + unit;
      work = groups + " × " + each + " = " + total + " แล้ว " + total + " − " + changed + " = " + (total - changed) + " " + unit;
      first = "คูณ";
      second = "ลบ";
    } else if (type === 1) {
      prompt = who + "มี" + item + " " + (total - changed) + " " + unit + " ได้รับเพิ่ม " + changed + " " + unit +
        " แล้วแบ่งทั้งหมดให้เท่ากัน " + groups + " " + group + " แต่ละ" + group + "ได้" + item + "กี่" + unit;
      work = (total - changed) + " + " + changed + " = " + total + " แล้ว " + total + " ÷ " + groups + " = " + each + " " + unit + "ต่อ" + group;
      first = "บวก";
      second = "หาร";
    } else {
      prompt = who + "มี" + item + " " + (total + changed) + " " + unit + " ส่งให้ห้องอื่น " + changed + " " + unit +
        " แล้วแบ่งที่เหลือให้เท่ากัน " + groups + " " + group + " แต่ละ" + group + "ได้" + item + "กี่" + unit;
      work = (total + changed) + " − " + changed + " = " + total + " แล้ว " + total + " ÷ " + groups + " = " + each + " " + unit + "ต่อ" + group;
      first = "ลบ";
      second = "หาร";
    }
    prompt += " จงแสดงวิธีทำ";
    if (used.has(normalizePrompt(prompt))) continue;
    return {
      id: newId(), blueprint: b.id, slot: slot.id, indicator: original.indicator,
      prompt, options: [], answer: work,
      rationale: "10 คะแนน ตั้งการ" + first + " 2 คำนวณผลขั้นแรก 2 ตั้งการ" + second +
        " 2 คำนวณผลขั้นที่สอง 2 สรุปคำตอบพร้อมหน่วย 2 ยอมรับวิธีที่ถูกต้องเทียบเท่า",
      status: "pending", note: "", updatedAt: 0, sample: false, alternate: true,
    };
  }
  return null;
}

const replacementBatchSize = 3;

function matchesIndicator(q, original) {
  return q.indicator === original.indicator && q.linked === original.linked;
}

function nextReplacementBatch(b, questions, original, seen) {
  const { pool, full } = replacementPool(b, questions, original);
  const fresh = pool.filter(q => !seen.has(normalizePrompt(q.prompt)));
  const exact = fresh.filter(q => matchesIndicator(q, original));
  const related = fresh.filter(q => !matchesIndicator(q, original));
  const batch = [];
  while (!full && batch.length < replacementBatchSize) {
    const remaining = exact.length ? exact : related;
    let q = remaining.length ? remaining.splice(Math.floor(Math.random() * remaining.length), 1)[0] : undefined;
    const generated = !q;
    if (generated) q = makeMathReplacement(b, original, questions, seen);
    if (!q) break;
    const text = normalizePrompt(q.prompt);
    if (seen.has(text)) continue;
    seen.add(text);
    batch.push({ q, generated });
  }
  return { batch, full, moreInBank: fresh.some(q => !seen.has(normalizePrompt(q.prompt))) };
}

function openReplacement(original) {
  const dialog = byId("replacement-dialog");
  replacement = { original, seen: new Set(), count: 0 };
  byId("replacement-content").replaceChildren();
  appendReplacements();
  if (!dialog.open) dialog.showModal();
  byId("replacement-title").focus();
}

function appendReplacements(moveFocus = false) {
  if (!replacement) return;
  const b = current();
  const { original, seen } = replacement;
  const slot = b.slots.find(s => s.id === original.slot);
  const questions = items();
  const { batch, full, moreInBank } = nextReplacementBatch(b, questions, original, seen);
  const panel = byId("replacement-content");
  const cards = batch.map(({ q, generated }, index) => {
    const indicator = "ตัวชี้วัด " + q.indicator + (q.linked ? " · ร่วม " + q.linked : "");
    const caption = matchesIndicator(q, original) ? "ตัวชี้วัดตรงกับข้อเดิม" : "ตัวชี้วัดต่างจากข้อเดิมในโควตาเดียวกัน";
    const heading = el("h3", { tabindex: "-1", text: q.prompt });
    const number = replacement.count + index + 1;
    const article = el("article", { class: "question replacement-option" },
      el("div", { class: "replacement-meta" }, el("strong", { text: "ตัวเลือกที่ " + number }),
        el("span", { text: indicator }), el("span", { text: generated ? "โจทย์ที่สร้างใหม่" : caption })),
      heading);
    if (q.options.length) article.append(questionOptions(q, slot));
    article.append(answerDetails(q, slot, b, "ดูเฉลยและเกณฑ์ให้คะแนน"));
    article.append(el("div", { class: "question-actions" }, el("button", {
      class: "button primary", type: "button", text: "เลือกใช้ข้อนี้",
      "aria-label": "เลือกใช้ตัวเลือกที่ " + number,
      click: () => acceptReplacement(q, generated),
    })));
    return article;
  });
  replacement.count += cards.length;
  byId("replacement-context").textContent = slot.standard + " · " + formats[slot.format].label + " · " +
    formats[slot.format].points[b.id] + " คะแนน";
  byId("replacement-count").textContent = replacement.count ? "มี " + replacement.count + " ตัวเลือก เลือกใช้ได้ 1 ข้อ" : "";
  byId("replacement-count").hidden = !replacement.count;
  panel.append(...cards);
  if (!replacement.count) {
    panel.append(el("p", { class: "replacement-message", text: full ? "โควตานี้ครบแล้ว หากต้องการสลับข้อ ให้กดไม่ใช้ข้อที่อยู่ในชุดก่อน" :
      "ใช้ข้อสำรองในโควตานี้ครบแล้ว กดเพิ่มข้อเพื่อเปิดแบบฟอร์มที่ตั้งมาตรฐานและรูปแบบไว้ให้" }));
  }
  const more = moreInBank || (!full && batch.length === replacementBatchSize &&
    canGenerateMathReplacement(b, slot, original));
  byId("replacement-add").hidden = full || more;
  byId("replacement-reroll").hidden = !more;
  byId("replacement-actions").hidden = full;
  if (moveFocus) cards[0]?.querySelector("h3").focus();
}

function acceptReplacement(candidate, generated) {
  if (!replacement) return;
  const b = current();
  const questions = items();
  const { pool } = replacementPool(b, generated ? [...questions, candidate] : questions, replacement.original);
  const q = pool.find(item => item.id === candidate.id);
  if (!q) {
    openReplacement(replacement.original);
    return;
  }
  if (generated) state.items.push(q);
  byId("replacement-dialog").close();
  choose(q, "chosen", q.note);
}

function choose(q, status, note) {
  q.status = status;
  q.note = note.trim();
  q.updatedAt = Date.now();
  if (status === "chosen") {
    save(q.sample ? "ทดลองเลือกข้อสอบตัวอย่างแล้ว ตัวอย่างไม่นับในชุดจริง" : "เพิ่มในชุดข้อสอบแล้ว ดูได้ที่ “ชุดข้อสอบที่เลือก”");
  } else {
    save("บันทึกผลเป็น “" + stateLabels[status] + "” แล้ว");
  }
  const card = [...byId("questions").querySelectorAll("[data-question]")].find(row => row.dataset.question === q.id);
  const focus = card?.querySelector('[data-choice="' + status + '"]') ?? card?.querySelector("[data-choice]") ??
    byId("tabs").querySelector('[aria-pressed="true"]');
  focus?.focus({ preventScroll: true });
}

function renderChecks(b, status) {
  const { counts, missing, over, duplicate, invalid, ready } = status;
  const matched = b.total - missing;
  byId("progress").max = b.total;
  byId("progress").value = matched;
  byId("hero-matched").textContent = matched;
  byId("hero-target").textContent = "/ " + b.total + " ข้อ";
  byId("mobile-check").textContent = "ตรวจผัง · " + matched + "/" + b.total;
  byId("progress-label").textContent = ready ? "ครบทุกโควตาและคะแนนตามผัง" : "ตรงโควตา " + matched + " จาก " + b.total + " ข้อ";
  const grouped = new Map();
  for (const slot of b.slots) {
    if (!grouped.has(slot.standard)) grouped.set(slot.standard, []);
    grouped.get(slot.standard).push(slot);
  }
  byId("checks").replaceChildren(...[...grouped.entries()].map(([standard, slots], i) => {
    const subtotal = slots.reduce((sum, slot) => sum + (counts.get(slot.id) ?? 0), 0);
    const target = slots.reduce((sum, slot) => sum + slot.count, 0);
    const short = slots.reduce((sum, slot) => sum + Math.max(0, slot.count - (counts.get(slot.id) ?? 0)), 0);
    const extra = slots.reduce((sum, slot) => sum + Math.max(0, (counts.get(slot.id) ?? 0) - slot.count), 0);
    const groupStatus = [short ? "ขาด " + short : "", extra ? "เกิน " + extra : ""].filter(Boolean).join(" · ") || "ครบ";
    const title = el("span", { class: "check-name" }, el("span", { class: "check-code", text: standard }), " " + (slots[0].topic ?? ""));
    const detail = el("details", { class: "check-group" }, el("summary", {}, title,
      el("span", { class: "group-status " + (extra ? "over" : short ? "pending" : "good"), text: groupStatus }),
      el("span", { class: "check-tally", text: subtotal + " / " + target })));
    const key = b.id + ":" + standard;
    detail.open = openGroups.has(key) || (i === 0 && !openGroups.has(key + ":closed"));
    detail.addEventListener("toggle", () => {
      if (detail.open) { openGroups.add(key); openGroups.delete(key + ":closed"); }
      else { openGroups.delete(key); openGroups.add(key + ":closed"); }
    });
    for (const slot of slots) {
      const selected = counts.get(slot.id) ?? 0;
      const label = slot.indicators.length === 1 ? slot.indicators[0][0] + " · " : "";
      detail.append(el("div", { class: "check-row" },
        el("span", { text: label + formats[slot.format].label }, el("small", { text: "หน้า " + slot.pages })),
        el("b", { class: selected > slot.count ? "over" : selected === slot.count ? "good" : "pending", text: selected + " / " + slot.count })));
    }
    detail.append(el("button", { type: "button", class: "text-button check-link", text: "ดูข้อสอบในมาตรฐานนี้", click: () => {
      filter = "all";
      byId("search").value = "";
      byId("standard-filter").value = standard;
      renderQuestions();
      byId("bank-title").focus();
    } }));
    return detail;
  }));
  byId("export").disabled = byId("print-key").disabled = !ready || exporting;
  byId("view-selected").textContent = "ดูชุดข้อสอบที่เลือก (" + status.chosen.length + " ข้อ)";
  const blockers = [];
  if (missing) blockers.push("ขาด " + missing + " ข้อ");
  if (over) blockers.push("เกิน " + over + " ข้อ");
  if (duplicate) blockers.push("มีโจทย์ซ้ำ");
  if (invalid) blockers.push("มีข้อมูลข้อสอบไม่ถูกต้อง");
  if (Math.abs(status.points - 100) >= 0.000001) blockers.push("คะแนน " + Number(status.points.toFixed(3)) + "/100");
  byId("export-note").classList.toggle("is-ready", ready && !exporting);
  byId("export-note").textContent = exporting ? "กำลังสร้างไฟล์ PDF…" : ready ? "ครบตามผัง พร้อมดาวน์โหลด PDF ขนาด A4" :
    "ยังส่งออก PDF ไม่ได้" + (blockers.length ? " · " + blockers.join(" · ") : "");
}

function slotSelection(indicator = "") {
  const b = current();
  const slot = b.slots.find(s => s.id === byId("slot").value);
  byId("indicator").replaceChildren(...slot.indicators.map(([code, detail]) =>
    el("option", { value: code, text: code + (detail ? " · " + detail.slice(0, 95) + (detail.length > 95 ? "…" : "") : "") })));
  if (slot.indicators.some(i => i[0] === indicator)) byId("indicator").value = indicator;
  byId("options-label").hidden = !withOptions.has(slot.format);
  byId("answer-help").textContent = formatHelp[slot.format] ?? "ระบุคำตอบที่ยอมรับหรือเกณฑ์การให้คะแนน";
  indicate();
}

function indicate(selected = "") {
  const slot = current().slots.find(s => s.id === byId("slot").value);
  const detail = slot.indicators.find(i => i[0] === byId("indicator").value)?.[1];
  const linked = linkedIndicators(current(), slot, byId("indicator").value);
  byId("linked-label").hidden = !linked.length;
  byId("linked").required = Boolean(linked.length);
  byId("linked").replaceChildren(...linked.map(code => el("option", { value: code, text: code })));
  if (linked.includes(selected)) byId("linked").value = selected;
  byId("indicator-detail").textContent = [detail, "อ้างอิงผังหน้า " + slot.pages].filter(Boolean).join(" · ");
}

function edit(q = null, preset = q) {
  editing = q;
  const b = current();
  const form = byId("form");
  form.reset();
  byId("editor-title").textContent = q ? "แก้ไขข้อสอบ" : "เพิ่มข้อสอบ";
  byId("editor-context").textContent = b.level + " · " + b.subject + (q?.status === "chosen" ? " · เมื่อแก้ไขจะกลับเป็นรอตรวจ" : "");
  const counts = check(b, items()).counts;
  byId("slot").replaceChildren(...b.slots.map(s => el("option", { value: s.id,
    text: s.standard + (s.indicators.length === 1 ? " " + s.indicators[0][0] : "") + " · " + formats[s.format].label + " · " + (counts.get(s.id) ?? 0) + "/" + s.count })));
  if (preset) byId("slot").value = preset.slot;
  slotSelection(preset?.indicator);
  indicate(preset?.linked);
  byId("prompt").value = q?.prompt ?? "";
  byId("options").value = q?.options.join("\n") ?? "";
  byId("answer").value = q?.answer ?? "";
  byId("rationale").value = q ? markingRationale(q, b.slots.find(s => s.id === q.slot), b) ?? "" : "";
  byId("script").value = q?.script ?? "";
  byId("form-error").textContent = "";
  byId("editor").showModal();
}

function displayAnswer(q, slot) {
  if (["mc4", "mc5", "order"].includes(slot.format)) {
    return q.answer.trim().split(/[\s,;]+/).map(n => n + ". " + q.options[Number(n) - 1]).join("\n");
  }
  return q.answer;
}

function download() {
  const b = current();
  const packet = { version: 1, blueprint: b.id, year: 2569, items: items() };
  saveFile(new Blob([JSON.stringify(packet, null, 2)], { type: "application/json" }), "exam-review-" + b.id + ".json");
  showMessage("ส่งไฟล์นี้ให้กรรมการนำเข้า แล้วให้ส่งไฟล์กลับหลังตรวจ");
}

function saveFile(file, filename) {
  const url = URL.createObjectURL(file);
  const anchor = el("a", { href: url, download: filename });
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

async function importFile(event) {
  const file = event.target.files[0];
  event.target.value = "";
  if (!file) return;
  try {
    if (file.size > 10 * 1024 * 1024) throw new Error("ไฟล์มีขนาดเกิน 10 MB");
    const packet = JSON.parse(await file.text());
    const b = blueprints.find(p => p.id === packet?.blueprint);
    if (packet?.version !== 1 || packet.year !== 2569 || !b || !Array.isArray(packet.items) || !packet.items.length) throw new Error("กรุณาเลือกไฟล์งานที่ส่งออกจากระบบ");
    const incoming = new Set();
    for (const q of packet.items) {
      const error = issue(q, b);
      if (error) throw new Error(error);
      if (incoming.has(q.id)) throw new Error("พบรหัสข้อสอบซ้ำในไฟล์");
      incoming.add(q.id);
    }
    const merged = new Map(state.items.map(q => [q.id, q]));
    let updated = 0;
    for (const q of packet.items) {
      const old = merged.get(q.id);
      if (old && old.blueprint !== q.blueprint) throw new Error("รหัสข้อสอบชนกับอีกวิชา");
      if (!old || q.updatedAt > old.updatedAt) {
        const contentChanged = old && ["prompt", "answer", "indicator", "slot", "sample", "linked", "rationale", "script"].some(key => old[key] !== q[key]);
        const optionsChanged = old && JSON.stringify(old.options) !== JSON.stringify(q.options);
        if ((contentChanged || optionsChanged) && q.status === "chosen") q.status = "pending";
        merged.set(q.id, q);
        updated++;
      }
    }
    state.items = [...merged.values()];
    activeId = b.id;
    filter = "all";
    byId("search").value = "";
    byId("standard-filter").value = "";
    save("นำเข้าและอัปเดต " + updated + " ข้อ จาก " + packet.items.length + " ข้อ");
  } catch (error) {
    showMessage(error instanceof SyntaxError ? "อ่านไฟล์ JSON ไม่ได้" : error.message);
  }
}

function sortQuestions(b, questions) {
  const order = new Map(b.slots.map((s, index) => [s.id, index]));
  return [...questions].sort((a, z) => order.get(a.slot) - order.get(z.slot));
}

async function exportPdf(keyOnly = false) {
  if (exporting) return;
  const b = current();
  const result = check(b, items());
  if (!result.ready) {
    showMessage("ยังส่งออก PDF ไม่ได้ กรุณาตรวจรายการที่ขาดหรือเกินตามผัง");
    return;
  }
  const selectedAtStart = JSON.stringify(sortQuestions(b, result.chosen));
  exporting = true;
  renderChecks(b, result);
  try {
    const title = (keyOnly ? "เฉลย " : "ข้อสอบ ") + b.level + " " + b.subject;
    const subtitle = (b.sourceTotal ? "ชุดฝึกสอบ · " : "") + "ปีการศึกษา 2569 · " + b.total + " ข้อ · 100 คะแนน" +
      (b.time ? " · " + b.time + " นาที" : "");
    const content = sortQuestions(b, result.chosen).map((q, index) => {
      const slot = b.slots.find(s => s.id === q.slot);
      const heading = (index + 1) + ". " + (keyOnly ? displayAnswer(q, slot) : q.prompt) +
        " (" + formats[slot.format].points[b.id] + " คะแนน)";
      const detail = slot.standard + " " + q.indicator + (q.linked ? " ร่วม " + q.linked : "") + " · " + formats[slot.format].label;
      const keyLines = [detail, markingRationale(q, slot, b), q.script && "บทอ่านสำหรับผู้คุมสอบ\n" + q.script].filter(Boolean);
      const lines = keyOnly ? keyLines : q.options.map((option, pos) => (pos + 1) + ") " + option);
      const answerLines = keyOnly || ["mc4", "mc5"].includes(slot.format) ? 0 : ["essay", "show", "mixed", "open"].includes(slot.format) ? 4 : 1;
      return { heading, lines, answerLines };
    });
    const pdf = await window.createExamPdf({ title, subtitle, content, keyOnly });
    if (current() !== b || !check(b, items()).ready || JSON.stringify(sortQuestions(b, items().filter(q => q.status === "chosen" && !q.sample))) !== selectedAtStart) {
      showMessage("ชุดข้อสอบเปลี่ยนระหว่างสร้างไฟล์ กรุณาดาวน์โหลดอีกครั้ง");
      return;
    }
    saveFile(pdf, (keyOnly ? "เฉลย-" : "ข้อสอบ-") + b.id + "-2569.pdf");
    showMessage("ดาวน์โหลดแล้ว เปิดไฟล์ PDF เพื่อสั่งพิมพ์ได้");
  } catch {
    showMessage("สร้างไฟล์ PDF ไม่สำเร็จ กรุณาลองอีกครั้ง");
  } finally {
    exporting = false;
    renderChecks(current(), check(current(), items()));
  }
}

function loadSamples() {
  const b = current();
  const samples = [
    ["ค 1.1", "ป.3/2", "mc4", "บัตรจำนวนใบใดมีค่ามากที่สุด", ["38,745", "37,854", "38,754", "37,845"], "3"],
    ["ค 1.1", "ป.3/4", "mc4", "เศษส่วนใดมีค่ามากกว่า 2/7 แต่มีตัวเศษเท่ากัน", ["2/5", "2/9", "2/10", "2/12"], "1"],
    ["ค 1.2", "ป.3/1", "mc4", "เติมจำนวนที่หายไปในแบบรูป 145, 160, 175, __, 205", ["180", "185", "190", "195"], "3"],
    ["ค 2.1", "ป.3/1", "fill", "มีเงิน 100 บาท ซื้อสมุด 28 บาท และดินสอ 17 บาท จะได้เงินทอนกี่บาท", [], "55 บาท (100 − 28 − 17 = 55)"],
  ];
  for (const [standard, indicator, format, prompt, options, answer] of samples) {
    const slot = b.slots.find(s => s.standard === standard && s.format === format && s.indicators.some(i => i[0] === indicator));
    if (!slot) continue;
    const q = { id: newId(), blueprint: b.id, slot: slot.id, indicator, prompt, options, answer, note: "", status: "pending", updatedAt: Date.now(), sample: true };
    if (!issue(q, b)) state.items.push(q);
  }
  save("เพิ่มข้อสอบตัวอย่างแล้ว ลองเลือกใช้หรือบันทึกความเห็นได้");
}

function clearQuestionFilters() {
  byId("search").value = "";
  byId("standard-filter").value = "";
  renderQuestions();
}

if (location.protocol === "file:") byId("portable").hidden = true;
byId("subject-picker").replaceChildren(...["NT ป.3", "O-NET ป.6", "O-NET ม.3"].map(level => {
  const group = el("optgroup", { label: level });
  group.append(...blueprints.filter(b => b.level === level).map(b => el("option", { value: b.id, text: b.level + " · " + b.subject })));
  return group;
}));
byId("subject-picker").addEventListener("change", event => selectSubject(event.target.value));
byId("search").addEventListener("input", renderQuestions);
byId("standard-filter").addEventListener("change", renderQuestions);
byId("clear-filters").addEventListener("click", () => {
  clearQuestionFilters();
  byId("search").focus();
});
const fileMenu = byId("file-menu");
document.addEventListener("click", event => {
  if (fileMenu.open && !fileMenu.contains(event.target)) fileMenu.open = false;
});
fileMenu.addEventListener("keydown", event => {
  if (event.key === "Escape") {
    fileMenu.open = false;
    fileMenu.querySelector("summary").focus();
  }
});
byId("replacement-close").addEventListener("click", () => byId("replacement-dialog").close());
byId("replacement-dialog").addEventListener("close", () => { replacement = null; });
byId("replacement-reroll").addEventListener("click", () => appendReplacements(true));
byId("replacement-add").addEventListener("click", () => {
  const original = replacement?.original;
  if (!original) return;
  byId("replacement-dialog").close();
  edit(null, original);
  byId("prompt").focus();
});
byId("add").addEventListener("click", () => edit());
byId("close").addEventListener("click", () => byId("editor").close());
byId("slot").addEventListener("change", () => slotSelection());
byId("indicator").addEventListener("change", indicate);
byId("form").addEventListener("submit", event => {
  event.preventDefault();
  const b = current();
  const slot = b.slots.find(s => s.id === byId("slot").value);
  const q = {
    id: editing?.id ?? newId(), blueprint: b.id, slot: slot.id, indicator: byId("indicator").value,
    linked: byId("linked").value || undefined, prompt: byId("prompt").value.trim(), answer: byId("answer").value.trim(),
    options: withOptions.has(slot.format) ? byId("options").value.split(/\r?\n/).map(t => t.trim()).filter(Boolean) : [],
    rationale: byId("rationale").value.trim() || undefined, script: byId("script").value.trim() || undefined,
    note: editing?.note ?? "", status: "pending", updatedAt: Date.now(), sample: editing?.sample ?? false,
    ...(editing?.alternate && { alternate: true }),
  };
  const error = issue(q, b);
  byId("form-error").textContent = error;
  if (error) return;
  state.items = [...state.items.filter(item => item.id !== q.id), q];
  byId("editor").close();
  filter = "all";
  byId("search").value = "";
  byId("standard-filter").value = "";
  save("บันทึกข้อสอบแล้ว พร้อมให้กรรมการตรวจ");
});
byId("backup").addEventListener("click", () => {
  fileMenu.open = false;
  fileMenu.querySelector("summary").focus();
  download();
});
byId("import").addEventListener("click", () => {
  fileMenu.open = false;
  fileMenu.querySelector("summary").focus();
  byId("file").click();
});
byId("file").addEventListener("change", importFile);
byId("view-selected").addEventListener("click", () => {
  filter = "chosen";
  clearQuestionFilters();
  byId("bank-title").focus();
});
byId("export").addEventListener("click", () => exportPdf());
byId("print-key").addEventListener("click", () => exportPdf(true));
render();
