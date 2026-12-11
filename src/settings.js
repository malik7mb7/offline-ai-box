// Settings that keep the box quiet: no cloud models, no update checks, no telemetry, no
// listening beyond the chosen address, no open sign-up. `auditSettings` checks environment
// variables (from the process, a settings file, `env` output piped in, or `systemctl show`)
// and Ollama's server.json. Only the names below are kept; any other line is dropped at once.

import { readFileSync, statSync } from "node:fs";
import { basename } from "node:path";
import { classifyAddress, normalizeIp, sameIp } from "./address.js";
import { splitHostPort } from "./listeners.js";
import { looksSecret } from "./secretish.js";

/**
 * Words each program reads as true or false (case is ignored). A value outside these is not
 * understood by that program, so it is reported, not guessed.
 * - ollama: Go strconv.ParseBool. - open-webui: Python `value.lower() == "true"`.
 * - hf: huggingface_hub. - llama.cpp: its argument parser. - generic: common conventions.
 */
export const BOOLEANS = {
  ollama: { yes: ["1", "t", "true"], no: ["0", "f", "false"] },
  "open-webui": { yes: ["true"], no: ["false"] },
  hf: { yes: ["1", "on", "yes", "true"], no: ["0", "off", "no", "false"] },
  "llama.cpp": { yes: ["1", "true", "on", "enabled"], no: ["0", "false", "off", "disabled"] },
  generic: { yes: ["1", "true", "yes", "on"], no: ["0", "false", "no", "off"] },
};

const OWUI_ENV = "https://docs.openwebui.com/reference/env-configuration/";
const OWUI_OFFLINE = "https://docs.openwebui.com/tutorials/maintenance/offline-mode/";
const LLAMA = "https://github.com/ggml-org/llama.cpp/blob/master/tools/server/README.md";

/**
 * Each rule: the variable, which tool reads it, the value we want, why, and the official source.
 * `want`: "true", "false", "local" (an address on this machine or the chosen interface), "no-star".
 * `unset`: the level when the variable is not set ("ok" when the program's default is safe).
 * `list`: the program reads a comma-separated list of addresses; the worst one decides.
 */
export const RULES = [
  { key: "OLLAMA_HOST", tool: "ollama", want: "local", value: "127.0.0.1:11434", unset: "ok", why: "Ollama's API has no password; keep it on this machine.", source: "https://docs.ollama.com/faq" },
  { key: "OLLAMA_NO_CLOUD", tool: "ollama", bool: "ollama", want: "true", value: "1", why: "Turns off Ollama cloud models and web search.", source: "https://docs.ollama.com/faq" },
  { key: "OLLAMA_ORIGINS", tool: "ollama", want: "no-star", value: null, unset: "ok", why: "A wildcard lets any web page in a browser on this machine call the API.", source: "https://docs.ollama.com/faq" },
  { key: "LLAMA_ARG_HOST", tool: "llama.cpp", want: "local", list: true, value: "127.0.0.1", unset: "ok", why: "llama-server listens on 127.0.0.1 unless told otherwise.", source: LLAMA },
  { key: "LLAMA_ARG_OFFLINE", tool: "llama.cpp", bool: "llama.cpp", want: "true", value: "1", why: "Uses only the local cache and prevents network access.", source: LLAMA },
  { key: "WEBUI_AUTH", tool: "open-webui", bool: "open-webui", want: "true", value: "true", unset: "ok", why: "With sign-in turned off, anyone who reaches the page is the administrator.", source: OWUI_ENV },
  { key: "OFFLINE_MODE", tool: "open-webui", bool: "open-webui", want: "true", value: "true", why: "Stops update checks and automatic model downloads.", source: OWUI_ENV },
  { key: "HF_HUB_OFFLINE", tool: "open-webui", bool: "hf", want: "true", value: "1", why: "Stops the Hugging Face library from contacting Hugging Face.", source: OWUI_OFFLINE },
  { key: "ENABLE_VERSION_UPDATE_CHECK", tool: "open-webui", bool: "open-webui", want: "false", value: "false", why: "No version check against the internet.", source: OWUI_ENV },
  { key: "ENABLE_OPENAI_API", tool: "open-webui", bool: "open-webui", want: "false", value: "false", why: "On by default; an offline box has no OpenAI connection to make.", source: OWUI_ENV },
  { key: "RAG_EMBEDDING_MODEL_AUTO_UPDATE", tool: "open-webui", bool: "open-webui", want: "false", value: "false", why: "No check for a newer embedding model at each start.", source: OWUI_OFFLINE },
  { key: "RAG_RERANKING_MODEL_AUTO_UPDATE", tool: "open-webui", bool: "open-webui", want: "false", value: "false", why: "No check for a newer reranking model.", source: OWUI_OFFLINE },
  { key: "WHISPER_MODEL_AUTO_UPDATE", tool: "open-webui", bool: "open-webui", want: "false", value: "false", why: "No check for a newer speech model.", source: OWUI_OFFLINE },
  { key: "ENABLE_COMMUNITY_SHARING", tool: "open-webui", bool: "open-webui", want: "false", value: "false", why: "On by default (the documentation calls it community sharing); an offline box has no use for it.", source: "https://docs.openwebui.com/getting-started/advanced-topics/hardening/" },
  { key: "ANONYMIZED_TELEMETRY", tool: "open-webui", bool: "generic", want: "false", value: "false", why: "Set in the official image; keep it when running outside Docker.", source: "https://github.com/open-webui/open-webui/blob/main/Dockerfile" },
  { key: "DO_NOT_TRACK", tool: "open-webui", bool: "generic", want: "true", value: "true", why: "Set in the official image; keep it when running outside Docker.", source: "https://github.com/open-webui/open-webui/blob/main/Dockerfile" },
  { key: "SCARF_NO_ANALYTICS", tool: "open-webui", bool: "generic", want: "true", value: "true", why: "Set in the official image; keep it when running outside Docker.", source: "https://github.com/open-webui/open-webui/blob/main/Dockerfile" },
  { key: "ENABLE_SIGNUP", tool: "open-webui", bool: "open-webui", want: "false", value: "false", unset: "warn", afterAdmin: true, why: "Create the administrator account while the page is on 127.0.0.1, then set this, then open the page to the network.", source: OWUI_ENV },
];

const PROXY_KEYS = ["HTTP_PROXY", "HTTPS_PROXY", "ALL_PROXY", "http_proxy", "https_proxy", "all_proxy"];
const READ_KEYS = new Set([...RULES.map((r) => r.key), ...PROXY_KEYS, "ENABLE_PERSISTENT_CONFIG"]);
// Browser extension origins are what OLLAMA_ORIGINS wildcards are meant for.
const EXTENSION_ORIGIN = /^(chrome-extension|moz-extension|safari-web-extension):\/\/\*$/i;
const MAX_SETTINGS_BYTES = 1024 * 1024;

export class SettingsError extends Error {
  constructor(message) {
    super(message);
    this.name = "SettingsError";
  }
}

/**
 * Read KEY=VALUE lines from a settings file, keeping only the names this tool knows.
 * Refuses files whose names look like key or password files.
 */
export function readSettingsFile(path) {
  if (looksSecret(basename(path))) throw new SettingsError(`Refusing to read ${basename(path)}: the name looks like a key or password file.`);
  const st = statSync(path);
  if (!st.isFile()) throw new SettingsError(`${path} is not a file.`);
  if (st.size > MAX_SETTINGS_BYTES) throw new SettingsError(`${path} is larger than 1 MB; this is not a settings file.`);
  return parseSettings(readFileSync(path, "utf8"));
}

function unquote(v) {
  // A quoted value may be followed by a comment: OLLAMA_NO_CLOUD="1" # keep
  const q = v.match(/^(["'])(.*?)\1\s*(?:#.*)?$/);
  return q ? q[2] : v.replace(/\s+#.*$/, "");
}

/** Split `systemctl show -p Environment` values: words separated by spaces, double quotes allowed. */
function systemdWords(text) {
  const out = [];
  for (const m of text.matchAll(/"((?:[^"\\]|\\.)*)"|(\S+)/g)) out.push(m[1] !== undefined ? m[1].replace(/\\(.)/g, "$1") : m[2]);
  return out;
}

/**
 * Parse settings text: KEY=VALUE lines (`export` and quotes allowed), `env` output, and
 * `systemctl show -p Environment` lines (Environment=A=1 B=2). Unknown names are dropped at once.
 */
export function parseSettings(text) {
  const env = {};
  const keep = (k, v) => {
    if (READ_KEYS.has(k)) env[k] = v;
  };
  for (const raw of String(text).split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    if (line.startsWith("Environment=")) {
      for (const w of systemdWords(line.slice("Environment=".length))) {
        const i = w.indexOf("=");
        if (i > 0) keep(w.slice(0, i), w.slice(i + 1));
      }
      continue;
    }
    const m = line.match(/^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
    if (m) keep(m[1], unquote(m[2].trim()));
  }
  return env;
}

/** Keep only the names this tool knows from an environment object (like process.env). */
export function knownEnv(env) {
  const out = {};
  for (const k of READ_KEYS) if (env[k] !== undefined) out[k] = String(env[k]);
  return out;
}

function hostOf(value) {
  const v = String(value).trim().replace(/^https?:\/\//i, "").replace(/\/.*$/, "");
  if (!v) return "";
  const hp = splitHostPort(v);
  if (hp) return hp.address;
  if (normalizeIp(v)) return normalizeIp(v);
  return v.replace(/:\d+$/, "").toLowerCase(); // a name, with or without a port
}

function judgeHost(value, allow) {
  const host = hostOf(value);
  if (host === "localhost") return "ok";
  let kind;
  try {
    kind = classifyAddress(host);
  } catch {
    return "unknown";
  }
  if (kind === "loopback") return "ok";
  if (allow.some((a) => sameIp(a, host))) return "chosen";
  return kind === "all" ? "all" : "other";
}

function boolOf(value, kind) {
  const v = String(value).trim().toLowerCase();
  const set = BOOLEANS[kind] ?? BOOLEANS.generic;
  if (set.yes.includes(v)) return true;
  if (set.no.includes(v)) return false;
  return null;
}

/**
 * Check settings. `env` is a plain object of variables; `serverJson` is the parsed ~/.ollama/server.json
 * (or null); `tools` limits the rules to the tools in use; `container` says the values come from inside
 * a container, where listening on 0.0.0.0 is normal and the published port decides (checked separately).
 * Returns findings { level, key, tool, message, source }. Proxy values are never shown.
 */
export function auditSettings(env, { allow = [], tools = ["ollama", "open-webui", "llama.cpp"], serverJson = null, container = false } = {}) {
  const findings = [];
  for (const rule of RULES) {
    if (!tools.includes(rule.tool)) continue;
    const has = Object.prototype.hasOwnProperty.call(env, rule.key) && String(env[rule.key]).trim() !== "";
    const v = has ? String(env[rule.key]).trim() : undefined;
    const fix = rule.value === null ? "remove it or list exact origins" : `set ${rule.key}=${rule.value}`;
    const f = (level, message) => findings.push({ level, key: rule.key, tool: rule.tool, message, source: rule.source });
    if (rule.want === "local") {
      if (!has) f("ok", `${rule.key} not set: ${rule.tool} uses its default, 127.0.0.1.`);
      else {
        const parts = rule.list ? v.split(",").map((s) => s.trim()).filter(Boolean) : [v];
        const rank = (x) => (x === "ok" || (container && x === "all") ? 0 : x === "chosen" ? 1 : 2);
        const j = parts.map((p) => judgeHost(p, allow)).reduce((worst, x) => (rank(x) > rank(worst) ? x : worst), "ok");
        if (j === "ok") f("ok", `${rule.key}=${v}: this machine only.`);
        else if (container && j === "all") f("ok", `${rule.key}=${v} inside a container: only the published port decides who can reach it (see the socket check).`);
        else if (j === "chosen") f("warn", `${rule.key}=${v}: reachable from the network on the chosen address. ${rule.why}`);
        else f("fail", `${rule.key}=${v}: ${j === "all" ? "every network card" : j === "unknown" ? "an address that is not understood" : "an address that was not chosen"}. ${rule.why} Fix: ${fix}.`);
      }
      continue;
    }
    if (rule.want === "no-star") {
      const bad = has ? v.split(",").map((s) => s.trim()).filter((o) => o.includes("*") && !EXTENSION_ORIGIN.test(o)) : [];
      if (bad.length) f("fail", `${rule.key} has a wildcard (${bad.join(", ")}). ${rule.why} Fix: ${fix}.`);
      else f("ok", `${rule.key} ${has ? "lists exact origins" : "not set (default origins only)"}.`);
      continue;
    }
    if (rule.key === "OLLAMA_NO_CLOUD" && serverJson?.disable_ollama_cloud === true && !(has && boolOf(v, rule.bool) === false)) {
      f("ok", "Ollama cloud is off in server.json (disable_ollama_cloud: true).");
      continue;
    }
    if (!has) {
      f(rule.unset ?? "fail", `${rule.key} is not set${rule.unset === "ok" ? `; the default is ${rule.value}` : ""}. ${rule.unset === "ok" ? "" : `${rule.why} Fix: ${fix}.`}`.trim());
      continue;
    }
    const b = boolOf(v, rule.bool);
    if (b === null) f("fail", `${rule.key}=${v} is not a value ${rule.tool} understands (use ${BOOLEANS[rule.bool ?? "generic"].yes[0]} or ${BOOLEANS[rule.bool ?? "generic"].no[0]}). Fix: ${fix}.`);
    else if (b === (rule.want === "true")) f("ok", `${rule.key}=${v}.`);
    else f("fail", `${rule.key}=${v}. ${rule.why} Fix: ${fix}.`);
  }
  if (tools.includes("open-webui") && env.ENABLE_PERSISTENT_CONFIG !== undefined && boolOf(env.ENABLE_PERSISTENT_CONFIG, "open-webui") !== false) {
    findings.push({ level: "warn", key: "ENABLE_PERSISTENT_CONFIG", tool: "open-webui", message: "Open WebUI keeps settings in its database, and those win over these variables after the first start. Check the same switches in Admin Settings.", source: OWUI_ENV });
  }
  const proxies = PROXY_KEYS.filter((k) => env[k]);
  if (proxies.length) {
    findings.push({ level: "warn", key: proxies.join(","), tool: "system", message: `${proxies.join(", ")} set: programs that honour a proxy could send requests through it. An offline box should not need one.`, source: "https://nodejs.org/api/cli.html#node_use_env_proxy1" });
  }
  return findings;
}

/** The recommended settings as KEY=VALUE text, for the tools chosen. */
export function recommendedEnv({ tools = ["ollama", "open-webui", "llama.cpp"] } = {}) {
  const lines = ["# offline-ai-box: recommended settings. Each line has a source in docs/guide.md."];
  for (const tool of tools) {
    const rules = RULES.filter((r) => r.tool === tool && r.value !== null);
    if (!rules.length) continue;
    lines.push("", `# ${tool}`);
    for (const r of rules) lines.push(r.afterAdmin ? `# After you create the administrator account on 127.0.0.1:\n# ${r.key}=${r.value}` : `${r.key}=${r.value}`);
  }
  return lines.join("\n") + "\n";
}
