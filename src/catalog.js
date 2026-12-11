// Small open-weight models for an Arabic-speaking office or family, with licence notes.
// Facts were read from the publishers' model cards, licence texts and ollama.com on 2026-12-11.
// Sizes are the Ollama download for the tag (Q4_K_M unless noted). They change when publishers
// update a tag: check `ollama show <tag>` before you plan on them.

/**
 * arch: the numbers that size the KV cache (layers, key/value heads, head size). source "config" means read
 * from the publisher's config.json on 2026-12-11; "unverified" means the config is behind a sign-in and the
 * values are the commonly published ones for that model.
 * commercial: "yes" (permissive), "conditional" (allowed with conditions to read), "no" (non-commercial).
 * restrictions: true when commercial use is allowed but a use policy applies and must be passed on
 * (the same answer model-license-checker gives for that licence).
 * arabic: "official" (Arabic named as supported on the card), "blog" (named by the publisher outside
 * the card), "not-named" (multilingual claim, Arabic not named), "not-supported" (not in the official list).
 */
export const MODELS = [
  {
    tag: "qwen3:1.7b", name: "Qwen3 1.7B", hf: "Qwen/Qwen3-1.7B", params: 1.7, sizeGb: 1.4, context: 40960,
    arch: { layers: 28, kvHeads: 8, headDim: 128, source: "config" },
    licence: "apache-2.0", commercial: "yes", arabic: "blog",
    notes: ["Very small: short answers and simple tasks only."],
    sources: ["https://huggingface.co/Qwen/Qwen3-1.7B", "https://qwenlm.github.io/blog/qwen3/", "https://ollama.com/library/qwen3/tags"],
  },
  {
    tag: "phi4-mini", name: "Phi-4-mini 3.8B", hf: "microsoft/Phi-4-mini-instruct", params: 3.8, sizeGb: 2.5, context: 131072,
    arch: { layers: 32, kvHeads: 8, headDim: 128, source: "config" },
    licence: "mit", commercial: "yes", arabic: "official",
    notes: [],
    sources: ["https://huggingface.co/microsoft/Phi-4-mini-instruct", "https://ollama.com/library/phi4-mini/tags"],
  },
  {
    tag: "qwen3:4b", name: "Qwen3 4B", hf: "Qwen/Qwen3-4B", params: 4, sizeGb: 2.5, context: 262144,
    arch: { layers: 36, kvHeads: 8, headDim: 128, source: "config" },
    licence: "apache-2.0", commercial: "yes", arabic: "blog",
    notes: ["The Qwen3 blog names Arabic, including Najdi, Levantine and Egyptian, among 119 languages."],
    sources: ["https://huggingface.co/Qwen/Qwen3-4B", "https://qwenlm.github.io/blog/qwen3/", "https://ollama.com/library/qwen3/tags"],
  },
  {
    tag: "ministral-3:3b", name: "Ministral 3 3B", hf: "mistralai/Ministral-3-3B-Instruct-2512", params: 3, sizeGb: 3.0, context: 262144,
    arch: { layers: 26, kvHeads: 8, headDim: 128, source: "config" },
    licence: "apache-2.0", commercial: "yes", arabic: "official",
    notes: [],
    sources: ["https://huggingface.co/mistralai/Ministral-3-3B-Instruct-2512", "https://ollama.com/library/ministral-3/tags"],
  },
  {
    tag: "qwen3:8b", name: "Qwen3 8B", hf: "Qwen/Qwen3-8B", params: 8, sizeGb: 5.2, context: 40960,
    arch: { layers: 36, kvHeads: 8, headDim: 128, source: "config" },
    licence: "apache-2.0", commercial: "yes", arabic: "blog",
    notes: [],
    sources: ["https://huggingface.co/Qwen/Qwen3-8B", "https://qwenlm.github.io/blog/qwen3/", "https://ollama.com/library/qwen3/tags"],
  },
  {
    tag: "ministral-3:8b", name: "Ministral 3 8B", hf: "mistralai/Ministral-3-8B-Instruct-2512", params: 8, sizeGb: 6.0, context: 262144,
    arch: { layers: 34, kvHeads: 8, headDim: 128, source: "config" },
    licence: "apache-2.0", commercial: "yes", arabic: "official",
    notes: [],
    sources: ["https://huggingface.co/mistralai/Ministral-3-8B-Instruct-2512", "https://ollama.com/library/ministral-3/tags"],
  },
  {
    tag: "gemma3:12b", name: "Gemma 3 12B", hf: "google/gemma-3-12b-it", params: 12, sizeGb: 8.2, context: 131072,
    arch: { layers: 48, kvHeads: 8, headDim: 256, source: "unverified" },
    licence: "gemma", commercial: "yes", restrictions: true, arabic: "not-named",
    notes: ["Gemma Terms of Use: you must pass the use restrictions on to anyone you give the model or its output service to.", "Download on Hugging Face needs a sign-in and accepting the terms.", "Its memory figure assumes a full cache on every layer; Gemma 3 uses a smaller cache on most layers, so real use is lower."],
    sources: ["https://huggingface.co/google/gemma-3-12b-it", "https://ai.google.dev/gemma/terms", "https://ollama.com/library/gemma3/tags"],
  },
  {
    tag: "qwen3:14b", name: "Qwen3 14B", hf: "Qwen/Qwen3-14B", params: 14, sizeGb: 9.3, context: 40960,
    arch: { layers: 40, kvHeads: 8, headDim: 128, source: "config" },
    licence: "apache-2.0", commercial: "yes", arabic: "blog",
    notes: [],
    sources: ["https://huggingface.co/Qwen/Qwen3-14B", "https://qwenlm.github.io/blog/qwen3/", "https://ollama.com/library/qwen3/tags"],
  },
  {
    tag: "ministral-3:14b", name: "Ministral 3 14B", hf: "mistralai/Ministral-3-14B-Instruct-2512", params: 14, sizeGb: 9.1, context: 262144,
    arch: { layers: 40, kvHeads: 8, headDim: 128, source: "config" },
    licence: "apache-2.0", commercial: "yes", arabic: "official",
    notes: [],
    sources: ["https://huggingface.co/mistralai/Ministral-3-14B-Instruct-2512", "https://ollama.com/library/ministral-3/tags"],
  },
  // Listed so people see why they are not picked by default.
  {
    tag: "llama3.2:3b", name: "Llama 3.2 3B", hf: "meta-llama/Llama-3.2-3B-Instruct", params: 3, sizeGb: 2.0, context: 131072,
    arch: { layers: 28, kvHeads: 8, headDim: 128, source: "unverified" },
    licence: "llama3.2", commercial: "conditional", arabic: "not-supported",
    notes: ["Arabic is not in the official language list.", "Show \"Built with Llama\"; above 700 million monthly users you must ask Meta for a licence."],
    sources: ["https://huggingface.co/meta-llama/Llama-3.2-3B-Instruct", "https://ollama.com/library/llama3.2/tags"],
  },
  {
    tag: "command-r7b-arabic", name: "Command R7B Arabic", hf: "CohereLabs/c4ai-command-r7b-arabic-02-2025", params: 7, sizeGb: 5.1, context: 16384,
    arch: { layers: 32, kvHeads: 8, headDim: 128, source: "unverified" },
    licence: "cc-by-nc-4.0", commercial: "no", arabic: "official",
    notes: ["Non-commercial only (CC-BY-NC 4.0). Fine for a family at home; not for an office."],
    sources: ["https://huggingface.co/CohereLabs/c4ai-command-r7b-arabic-02-2025", "https://cohere.com/cohere-labs-cc-by-nc-license", "https://ollama.com/library/command-r7b-arabic/tags"],
  },
  {
    tag: "aya-expanse:8b", name: "Aya Expanse 8B", hf: "CohereLabs/aya-expanse-8b", params: 8, sizeGb: 5.1, context: 8192,
    arch: { layers: 32, kvHeads: 8, headDim: 128, source: "unverified" },
    licence: "cc-by-nc-4.0", commercial: "no", arabic: "official",
    notes: ["Non-commercial only (CC-BY-NC 4.0)."],
    sources: ["https://huggingface.co/CohereLabs/aya-expanse-8b", "https://ollama.com/library/aya-expanse/tags"],
  },
];

/** Arabic-first models with no official Ollama tag: import a GGUF by hand (see the guide). */
export const MANUAL_MODELS = [
  { name: "Fanar-1-9B-Instruct (QCRI)", hf: "QCRI/Fanar-1-9B-Instruct", licence: "apache-2.0 + Gemma Terms", context: 4096, note: "Arabic and English. Built on Gemma 2 9B, so the Gemma Terms of Use also apply to it: pass their use restrictions on." },
  { name: "Jais 2 8B Chat (Inception)", hf: "inceptionai/Jais-2-8B-Chat", licence: "apache-2.0", context: 8192, note: "Download asks for your contact details on Hugging Face." },
  { name: "ALLaM-7B-Instruct-preview (SDAIA)", hf: "humain-ai/ALLaM-7B-Instruct-preview", licence: "unverified", context: 4096, note: "The card tag says apache-2.0 but its LICENSE file could not be read on 2026-12-11. Check it before office use." },
];

export function findModel(tag) {
  return MODELS.find((m) => m.tag === tag) ?? null;
}
