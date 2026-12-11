// Memory sizing. A model needs about its file size, plus the KV cache for the conversation, plus a
// little runtime overhead (Hugging Face GGUF docs; Ollama context-length docs). The KV cache is
// computed from each model's own layers and key/value heads, in f16 (Ollama's default cache type):
//   bytes = 2 (keys and values) x layers x kvHeads x headDim x 2 bytes x tokens x parallel chats.
// Ollama's default context is 4096 tokens below 24 GiB of VRAM, so that is the default here too.
// The system and chat-page reserves are our own estimates. `ollama ps` shows the real use.

import { MODELS } from "./catalog.js";

export const ASSUMPTIONS = {
  systemReserveGb: 4, // operating system and normal programs (estimate)
  chatPageGb: 1.5, // the chat web page (Open WebUI) and its database (estimate)
  runtimeOverheadGb: 0.5, // runtime buffers (estimate)
  defaultContext: 4096, // Ollama's default below 24 GiB of VRAM
  kvBytesPerValue: 2, // f16 cache, Ollama's default (OLLAMA_KV_CACHE_TYPE)
  headroom: 1.1, // keep 10% free
};

const ARABIC_RANK = { official: 3, blog: 2, "not-named": 1, "not-supported": 0 };

function round1(x) {
  return Math.round(x * 10) / 10;
}

/** KV cache in GB for one model, `context` tokens and `parallel` chats. */
export function kvCacheGb(model, { context = ASSUMPTIONS.defaultContext, parallel = 1 } = {}) {
  const { layers, kvHeads, headDim } = model.arch;
  return (2 * layers * kvHeads * headDim * ASSUMPTIONS.kvBytesPerValue * context * parallel) / 1e9;
}

/** Estimated memory (GB) to run one model with `context` tokens and `parallel` chats at once. */
export function modelMemoryGb(model, opts = {}) {
  return round1(model.sizeGb + kvCacheGb(model, opts) + ASSUMPTIONS.runtimeOverheadGb);
}

/** Memory left for models: on the GPU when there is one, else RAM minus the system reserve. */
export function budgetGb({ ramGb, vramGb = 0, chatPage = true }) {
  const ram = Math.max(0, ramGb - ASSUMPTIONS.systemReserveGb - (chatPage ? ASSUMPTIONS.chatPageGb : 0));
  return { ram: round1(ram), vram: round1(vramGb), best: round1(Math.max(ram, vramGb)) };
}

/**
 * Which catalog models fit this machine, and the recommended one.
 * `use`: "office" keeps only licences that allow commercial use without a non-commercial clause;
 * "home" also allows non-commercial models (they are listed with a note).
 */
export function recommend({ ramGb, vramGb = 0, use = "office", context = ASSUMPTIONS.defaultContext, parallel = 1, chatPage = true } = {}) {
  if (!(ramGb > 0)) throw new RangeError("RAM must be a positive number of GB.");
  if (!["office", "home"].includes(use)) throw new RangeError('use must be "office" or "home".');
  const budget = budgetGb({ ramGb, vramGb, chatPage });
  const rows = MODELS.map((m) => {
    const need = modelMemoryGb(m, { context, parallel });
    const onGpu = vramGb > 0 && need * ASSUMPTIONS.headroom <= vramGb;
    const inRam = need * ASSUMPTIONS.headroom <= budget.ram;
    const allowed = use === "home" || m.commercial !== "no";
    return { model: m, needGb: need, fits: onGpu || inRam, where: onGpu ? "gpu" : inRam ? "cpu" : null, allowed };
  });
  const candidates = rows.filter((r) => r.fits && r.allowed && arabicNamed(r.model));
  // With a GPU, models that fit on it come first (much faster). Then the biggest size class; inside a
  // class, Arabic named on the card wins, then the licence, then size.
  candidates.sort((a, b) => Number(b.where === "gpu") - Number(a.where === "gpu") || sizeClass(b.model) - sizeClass(a.model) || ARABIC_RANK[b.model.arabic] - ARABIC_RANK[a.model.arabic] || licenceRank(b.model) - licenceRank(a.model) || b.model.params - a.model.params);
  return { budget, assumptions: ASSUMPTIONS, context, parallel, use, pick: candidates[0] ?? null, alternatives: candidates.slice(1, 3), rows };
}

// Default picks need Arabic named by the publisher.
function arabicNamed(m) {
  return ARABIC_RANK[m.arabic] >= 2;
}

function sizeClass(m) {
  return m.params <= 2 ? 1 : m.params <= 5 ? 2 : m.params <= 9 ? 3 : 4;
}

function licenceRank(m) {
  // Commercial use with a use policy to pass on ranks with "conditional", below plain "yes".
  return m.commercial === "yes" && !m.restrictions ? 2 : m.commercial === "yes" || m.commercial === "conditional" ? 1 : 0;
}

/** The hardware sizing table: one row per common RAM size, CPU only. */
export function sizingTable({ sizes = [8, 16, 32, 64], use = "office", context = ASSUMPTIONS.defaultContext, chatPage = true } = {}) {
  return sizes.map((ramGb) => {
    const r = recommend({ ramGb, use, context, chatPage });
    return { ramGb, budgetGb: r.budget.ram, pick: r.pick?.model.tag ?? null, needGb: r.pick?.needGb ?? null, alternatives: r.alternatives.map((a) => a.model.tag) };
  });
}
