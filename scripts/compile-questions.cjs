"use strict";

const { createHash } = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const root = path.resolve(__dirname, "..");
const target = path.join(root, "dist", "authored-questions.js");
const scope = { window: {} };
vm.runInNewContext(fs.readFileSync(path.join(root, "dist", "blueprints.js"), "utf8"), scope);
const { blueprints } = scope.window.examData;
const bank = [];
const unpack = field => field.trim().replaceAll("\\n", "\n");
const digest = value => createHash("sha256").update(value).digest("hex");
const normalize = text => text.normalize("NFKC").toLowerCase().replace(/\s+/g, " ").trim();

for (const b of blueprints) {
  const sources = [b.id + ".txt", path.join("replacements", b.id + ".txt"), path.join("choices", b.id + ".txt")];
  const slots = new Map(b.slots.map(slot => [slot.id, slot]));
  const counts = new Map();
  const prompts = new Set();
  let slot;
  const rows = sources.flatMap(file => fs.readFileSync(path.join(root, "questions", file), "utf8")
    .split(/\r?\n/).map((raw, i) => ({ file, raw, line: i + 1 })));
  for (const { file, raw, line } of rows) {
    const row = raw.trim();
    if (!row) continue;
    const require = (valid, message) => {
      if (!valid) throw new Error(file + ":" + line + " " + message);
    };
    if (row.startsWith("@")) {
      slot = slots.get(row.slice(1));
      require(slot, "Unknown slot " + row);
      continue;
    }
    require(slot, "A slot must precede the question");
    const fields = row.split("|").map(unpack);
    require(fields.length >= 5 && fields.length <= 7, "Expected 5–7 fields");
    const [code, prompt, key, optionText, rationale, script = "", linked = ""] = fields;
    const indicator = code === "-" && slot.indicators.length === 1 ? slot.indicators[0][0] : code;
    require(slot.indicators.some(i => i[0] === indicator), "Indicator not in " + slot.id + ": " + indicator);
    require(prompt && key && rationale && !prompts.has(normalize(prompt)), "Missing or duplicated content");
    prompts.add(normalize(prompt));
    const index = (counts.get(slot.id) ?? 0) + 1;
    counts.set(slot.id, index);
    const id = "bp69-" + b.id + "-" + slot.id + "-" + index;
    let options = optionText ? optionText.split("~").map(value => value.trim()) : [];
    let answer = key;
    if (["mc4", "mc5"].includes(slot.format)) {
      const correct = key.split("~").map(value => value.trim());
      require(correct.length === (slot.format === "mc4" ? 1 : 2) && options.length === 3, "Wrong number of choices");
      options = [...correct, ...options].sort((a, z) => digest(id + "\0" + a).localeCompare(digest(id + "\0" + z)));
      answer = options.flatMap((option, position) => correct.includes(option) ? [position + 1] : []).join(", ");
    }
    if (["order", "complex", "match", "mixed"].includes(slot.format)) {
      require(options.length >= 2, "Expected at least two subitems");
    }
    if (script) require(/^(Read twice:|อ่านให้ฟัง 2 รอบ)/.test(script), "Unexpected examiner script or extra field delimiter");
    require(new Set(options).size === options.length && options.every(Boolean), "Empty or duplicate choice");
    bank.push({ id, blueprint: b.id, slot: slot.id, indicator, prompt, options, answer, rationale,
      ...(linked && { linked }), ...(script && { script }), ...(index > slot.count && { alternate: true }),
      status: "pending", note: "", sample: false, updatedAt: 0 });
  }
  const missing = b.slots.filter(s => (counts.get(s.id) ?? 0) < s.count + 2);
  if (missing.length) throw new Error(b.id + " needs at least two reserve questions in " + missing.map(s => s.id).join(", "));
  console.log(b.id, b.total + " required", prompts.size + " authored");
}

const data = '"use strict";\nwindow.authoredExamQuestions = ' + JSON.stringify(bank, null, 2) + ";\n";
if (process.argv.includes("--check")) {
  if (!fs.existsSync(target) || fs.readFileSync(target, "utf8") !== data) throw new Error("The browser question bank is out of date");
} else {
  fs.writeFileSync(target, data);
}
