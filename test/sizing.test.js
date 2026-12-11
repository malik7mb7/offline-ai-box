import { test } from "node:test";
import assert from "node:assert/strict";
import { MANUAL_MODELS, MODELS, findModel } from "../src/catalog.js";
import { budgetGb, modelMemoryGb, recommend, sizingTable } from "../src/sizing.js";

test("catalog entries are complete and sourced", () => {
  const tags = new Set();
  for (const m of MODELS) {
    assert.ok(!tags.has(m.tag), `duplicate ${m.tag}`);
    tags.add(m.tag);
    assert.ok(m.sizeGb > 0 && m.params > 0 && m.context > 0, m.tag);
    assert.ok(["yes", "conditional", "no"].includes(m.commercial), m.tag);
    assert.ok(["official", "blog", "not-named", "not-supported"].includes(m.arabic), m.tag);
    assert.ok(m.sources.length && m.sources.every((s) => s.startsWith("https://")), m.tag);
    if (m.commercial !== "yes") assert.ok(m.notes.length, `${m.tag} needs a licence note`);
  }
  for (const m of MANUAL_MODELS) assert.ok(m.hf && m.licence, m.name);
  assert.equal(findModel("phi4-mini").licence, "mit");
  assert.equal(findModel("nope"), null);
});

test("memory estimate grows with context and parallel chats", () => {
  const m = findModel("qwen3:8b");
  const base = modelMemoryGb(m);
  assert.ok(base > m.sizeGb);
  assert.ok(modelMemoryGb(m, { context: 32768 }) > base);
  assert.ok(modelMemoryGb(m, { parallel: 4 }) > base);
});

test("budget keeps a reserve for the system and the chat page", () => {
  assert.deepEqual(budgetGb({ ramGb: 16 }), { ram: 10.5, vram: 0, best: 10.5 });
  assert.equal(budgetGb({ ramGb: 16, chatPage: false }).ram, 12);
  assert.equal(budgetGb({ ramGb: 4 }).ram, 0);
});

test("office use never picks a non-commercial model", () => {
  for (const ramGb of [8, 12, 16, 24, 32, 64, 128]) {
    const r = recommend({ ramGb, use: "office" });
    for (const x of [r.pick, ...r.alternatives].filter(Boolean)) assert.notEqual(x.model.commercial, "no", `${ramGb} GB -> ${x.model.tag}`);
  }
});

test("default picks need Arabic named by the publisher", () => {
  for (const ramGb of [8, 16, 32]) {
    const r = recommend({ ramGb, use: "home" });
    for (const x of [r.pick, ...r.alternatives].filter(Boolean)) assert.ok(["official", "blog"].includes(x.model.arabic), x.model.tag);
  }
});

test("bigger machines get bigger models, and a tiny machine gets none", () => {
  assert.equal(recommend({ ramGb: 4 }).pick, null);
  const p8 = recommend({ ramGb: 8, chatPage: false }).pick.model.params;
  const p16 = recommend({ ramGb: 16 }).pick.model.params;
  const p32 = recommend({ ramGb: 32 }).pick.model.params;
  assert.ok(p8 < p16 && p16 < p32);
});

test("a GPU with enough memory runs the model on the GPU", () => {
  const r = recommend({ ramGb: 8, vramGb: 12 });
  assert.equal(r.pick.where, "gpu");
  assert.ok(r.pick.model.params >= 8);
});

test("inside a size class, Arabic named on the card wins", () => {
  assert.equal(recommend({ ramGb: 16 }).pick.model.tag, "ministral-3:8b");
});

test("recommend rejects bad input", () => {
  assert.throws(() => recommend({ ramGb: 0 }), RangeError);
  assert.throws(() => recommend({ ramGb: 8, use: "school" }), RangeError);
});

test("sizingTable has one row per size", () => {
  const t = sizingTable();
  assert.deepEqual(t.map((r) => r.ramGb), [8, 16, 32, 64]);
  assert.equal(t[1].pick, "ministral-3:8b");
});

test("the KV cache comes from each model's own layers and heads, at Ollama's 4096-token default", async () => {
  const { kvCacheGb, ASSUMPTIONS: A } = await import("../src/sizing.js");
  const { findModel, MODELS } = await import("../src/catalog.js");
  assert.equal(A.defaultContext, 4096);
  for (const m of MODELS) assert.ok(m.arch.layers > 0 && m.arch.kvHeads > 0 && m.arch.headDim > 0, m.tag);
  const q8 = findModel("qwen3:8b");
  assert.equal(kvCacheGb(q8, { context: 8192 }), (2 * 36 * 8 * 128 * 2 * 8192) / 1e9);
  assert.equal(kvCacheGb(q8, { context: 8192, parallel: 2 }), 2 * kvCacheGb(q8, { context: 8192 }));
});

test("qwen3:1.7b does not fit 8 GB next to Open WebUI by the tool's own rules", async () => {
  const { recommend } = await import("../src/sizing.js");
  const r = recommend({ ramGb: 8 });
  assert.equal(r.pick, null);
  assert.equal(r.rows.find((x) => x.model.tag === "qwen3:1.7b").fits, false);
  assert.equal(recommend({ ramGb: 8, chatPage: false }).pick.model.tag, "phi4-mini");
});

test("Gemma: commercial use yes, with use restrictions, as model-license-checker says", async () => {
  const gemma = MODELS.find((m) => m.tag === "gemma3:12b");
  assert.equal(gemma.commercial, "yes");
  assert.equal(gemma.restrictions, true);
  const { run } = await import("./helpers.js");
  const r = await run(["models"]);
  assert.match(r.stdout, /^gemma3:12b +8\.2 GB +gemma +yes, use restrictions +not named$/m);
});
