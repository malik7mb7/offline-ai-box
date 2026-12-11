import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { auditSettings, BOOLEANS, knownEnv, parseSettings, readSettingsFile, recommendedEnv, RULES, SettingsError } from "../src/settings.js";
import { FIXTURES, removeDir, tempDir, writeFiles } from "./helpers.js";

const level = (findings, key) => findings.find((f) => f.key === key)?.level;

test("parseSettings keeps only known names and understands export, quotes and comments", () => {
  const env = parseSettings(readFileSync(join(FIXTURES, "webui-bad.env"), "utf8"));
  assert.equal(env.HF_HUB_OFFLINE, "1");
  assert.equal(env.ENABLE_COMMUNITY_SHARING, "true");
  assert.equal(env.WEBUI_SECRET_KEY, undefined, "unknown names are dropped");
  assert.ok(!JSON.stringify(env).includes("made-up-value"));
});

test("knownEnv drops every name the tool does not check", () => {
  assert.deepEqual(knownEnv({ PATH: "/bin", OLLAMA_NO_CLOUD: "1", GITHUB_TOKEN: "x" }), { OLLAMA_NO_CLOUD: "1" });
});

test("auditSettings flags open hosts, star origins, telemetry and proxies, and never prints secrets", () => {
  const env = readSettingsFile(join(FIXTURES, "webui-bad.env"));
  const f = auditSettings(env, { tools: ["ollama", "open-webui"] });
  assert.equal(level(f, "OLLAMA_HOST"), "fail");
  assert.equal(level(f, "OLLAMA_ORIGINS"), "fail");
  assert.equal(level(f, "OLLAMA_NO_CLOUD"), "fail");
  assert.equal(level(f, "OFFLINE_MODE"), "fail");
  assert.equal(level(f, "HF_HUB_OFFLINE"), "ok");
  assert.equal(level(f, "ENABLE_COMMUNITY_SHARING"), "fail");
  assert.equal(level(f, "ENABLE_SIGNUP"), "warn");
  assert.equal(level(f, "ENABLE_PERSISTENT_CONFIG"), "warn");
  const proxy = f.find((x) => x.tool === "system");
  assert.equal(proxy.level, "warn");
  const text = JSON.stringify(f);
  assert.ok(!text.includes("proxy.example.test"), "proxy values are not shown");
  assert.ok(!text.includes("made-up-value"));
});

test("auditSettings accepts loopback, localhost and the chosen interface (with a warning)", () => {
  assert.equal(level(auditSettings({ OLLAMA_HOST: "localhost:11434" }, { tools: ["ollama"] }), "OLLAMA_HOST"), "ok");
  assert.equal(level(auditSettings({ OLLAMA_HOST: "http://127.0.0.1:11434" }, { tools: ["ollama"] }), "OLLAMA_HOST"), "ok");
  assert.equal(level(auditSettings({ OLLAMA_HOST: "[::1]:11434" }, { tools: ["ollama"] }), "OLLAMA_HOST"), "ok");
  assert.equal(level(auditSettings({ OLLAMA_HOST: "192.168.1.20" }, { tools: ["ollama"], allow: ["192.168.1.20"] }), "OLLAMA_HOST"), "warn");
  assert.equal(level(auditSettings({ OLLAMA_HOST: "192.168.1.21" }, { tools: ["ollama"], allow: ["192.168.1.20"] }), "OLLAMA_HOST"), "fail");
  assert.equal(level(auditSettings({ LLAMA_ARG_HOST: "0.0.0.0" }, { tools: ["llama.cpp"] }), "LLAMA_ARG_HOST"), "fail");
  assert.equal(level(auditSettings({}, { tools: ["ollama"] }), "OLLAMA_HOST"), "ok", "unset means the 127.0.0.1 default");
});

test("auditSettings accepts disable_ollama_cloud in server.json instead of OLLAMA_NO_CLOUD", () => {
  assert.equal(level(auditSettings({}, { tools: ["ollama"], serverJson: { disable_ollama_cloud: true } }), "OLLAMA_NO_CLOUD"), "ok");
  assert.equal(level(auditSettings({ OLLAMA_NO_CLOUD: "0" }, { tools: ["ollama"], serverJson: { disable_ollama_cloud: true } }), "OLLAMA_NO_CLOUD"), "fail");
});

test("OLLAMA_ORIGINS with exact origins is fine", () => {
  assert.equal(level(auditSettings({ OLLAMA_ORIGINS: "http://192.168.1.20:3000" }, { tools: ["ollama"] }), "OLLAMA_ORIGINS"), "ok");
  assert.equal(level(auditSettings({ OLLAMA_ORIGINS: "http://a.test, *" }, { tools: ["ollama"] }), "OLLAMA_ORIGINS"), "fail");
});

test("the recommended settings pass their own audit", () => {
  const env = parseSettings(recommendedEnv());
  const f = auditSettings(env);
  assert.deepEqual(f.filter((x) => x.level === "fail"), []);
  assert.equal(env.ENABLE_SIGNUP, undefined, "signup is only a comment until the admin account exists");
});

test("templates/offline-ai-box.env is the same as `config` output", () => {
  const file = readFileSync(join(FIXTURES, "..", "..", "templates", "offline-ai-box.env"), "utf8");
  assert.equal(file, recommendedEnv());
});

test("every rule has an official https source", () => {
  for (const r of RULES) assert.match(r.source, /^https:\/\/(docs\.ollama\.com|github\.com\/(ggml-org|open-webui)|docs\.openwebui\.com)\//, r.key);
});

test("readSettingsFile refuses key-like names, folders and huge files", () => {
  const dir = tempDir();
  try {
    writeFiles(dir, { "secrets.env": "X=1", "big.env": "A".repeat(1024 * 1024 + 1), "sub/x": "" });
    assert.throws(() => readSettingsFile(join(dir, "secrets.env")), SettingsError);
    assert.throws(() => readSettingsFile(join(dir, "big.env")), SettingsError);
    assert.throws(() => readSettingsFile(join(dir, "sub")), SettingsError);
  } finally {
    removeDir(dir);
  }
});

test("booleans follow each program's own rules", () => {
  const owui = (v) => level(auditSettings({ OFFLINE_MODE: v }, { tools: ["open-webui"] }), "OFFLINE_MODE");
  assert.equal(owui("true"), "ok");
  assert.equal(owui("TRUE"), "ok");
  for (const v of ["1", "yes", "on"]) assert.equal(owui(v), "fail", `Open WebUI reads "${v}" as false`);
  const llama = (v) => level(auditSettings({ LLAMA_ARG_OFFLINE: v }, { tools: ["llama.cpp"] }), "LLAMA_ARG_OFFLINE");
  for (const v of ["1", "true", "on", "enabled"]) assert.equal(llama(v), "ok", v);
  for (const v of ["yes", "0", "disabled"]) assert.equal(llama(v), "fail", v);
  const ollama = (v) => level(auditSettings({ OLLAMA_NO_CLOUD: v }, { tools: ["ollama"] }), "OLLAMA_NO_CLOUD");
  assert.equal(ollama("1"), "ok");
  assert.equal(ollama("t"), "ok");
  assert.equal(ollama("yes"), "fail", "Go ParseBool does not accept yes");
  assert.deepEqual(BOOLEANS["open-webui"], { yes: ["true"], no: ["false"] });
});

test("OLLAMA_ORIGINS fails any wildcard except browser-extension schemes", () => {
  const o = (v) => level(auditSettings({ OLLAMA_ORIGINS: v }, { tools: ["ollama"] }), "OLLAMA_ORIGINS");
  for (const v of ["*", " * ", "http://*", "https://*", "*://*", "http://*,https://*", "http://192.168.1.*"]) assert.equal(o(v), "fail", v);
  for (const v of ["chrome-extension://*", "moz-extension://*,safari-web-extension://*", "http://192.168.1.20:3000"]) assert.equal(o(v), "ok", v);
});

test("WEBUI_AUTH=false and an explicit ENABLE_SIGNUP=true fail", () => {
  const tools = ["open-webui"];
  assert.equal(level(auditSettings({ WEBUI_AUTH: "False" }, { tools }), "WEBUI_AUTH"), "fail");
  assert.equal(level(auditSettings({ WEBUI_AUTH: "true" }, { tools }), "WEBUI_AUTH"), "ok");
  assert.equal(level(auditSettings({}, { tools }), "WEBUI_AUTH"), "ok", "sign-in is on by default");
  assert.equal(level(auditSettings({ ENABLE_SIGNUP: "true" }, { tools }), "ENABLE_SIGNUP"), "fail");
  assert.equal(level(auditSettings({}, { tools }), "ENABLE_SIGNUP"), "warn");
  assert.equal(level(auditSettings({ ENABLE_SIGNUP: "false" }, { tools }), "ENABLE_SIGNUP"), "ok");
});

test("ENABLE_OPENAI_API must be off for the offline profile", () => {
  assert.equal(level(auditSettings({}, { tools: ["open-webui"] }), "ENABLE_OPENAI_API"), "fail");
  assert.equal(level(auditSettings({ ENABLE_OPENAI_API: "false" }, { tools: ["open-webui"] }), "ENABLE_OPENAI_API"), "ok");
});

test("container mode accepts 0.0.0.0 inside the container, not another address", () => {
  const c = (v) => level(auditSettings({ OLLAMA_HOST: v }, { tools: ["ollama"], container: true }), "OLLAMA_HOST");
  assert.equal(c("0.0.0.0"), "ok");
  assert.equal(c("0.0.0.0:11434"), "ok");
  assert.equal(c("192.168.1.21"), "fail");
});

test("parseSettings reads `env` output and `systemctl show -p Environment`", () => {
  assert.deepEqual(parseSettings("PATH=/bin\nOLLAMA_HOST=127.0.0.1\n"), { OLLAMA_HOST: "127.0.0.1" });
  assert.deepEqual(parseSettings('Environment=OLLAMA_HOST=0.0.0.0 "OLLAMA_ORIGINS=http://a.test,http://b.test" SECRET=x\n'), { OLLAMA_HOST: "0.0.0.0", OLLAMA_ORIGINS: "http://a.test,http://b.test" });
});

test("a comment after a quoted value is not part of the value", () => {
  assert.deepEqual(parseSettings('OLLAMA_NO_CLOUD="1" # keep\nOFFLINE_MODE=\'true\'   # also\nHF_HUB_OFFLINE="a # b"'), { OLLAMA_NO_CLOUD: "1", OFFLINE_MODE: "true", HF_HUB_OFFLINE: "a # b" });
  const f = auditSettings(parseSettings('OLLAMA_NO_CLOUD="1" # keep'), { tools: ["ollama"] });
  assert.equal(f.find((x) => x.key === "OLLAMA_NO_CLOUD").level, "ok");
});

test("LLAMA_ARG_HOST may list several addresses; the worst one decides", () => {
  const level = (v, allow = []) => auditSettings({ LLAMA_ARG_HOST: v, LLAMA_ARG_OFFLINE: "1" }, { tools: ["llama.cpp"], allow }).find((x) => x.key === "LLAMA_ARG_HOST").level;
  assert.equal(level("127.0.0.1,::1"), "ok");
  assert.equal(level("127.0.0.1, ::1"), "ok");
  assert.equal(level("127.0.0.1,192.168.1.20", ["192.168.1.20"]), "warn");
  assert.equal(level("127.0.0.1,0.0.0.0"), "fail");
  assert.equal(level("::1,not an address"), "fail");
  // Ollama reads one address only, so a list there is not understood.
  assert.equal(auditSettings({ OLLAMA_HOST: "127.0.0.1,::1" }, { tools: ["ollama"] }).find((x) => x.key === "OLLAMA_HOST").level, "fail");
});
