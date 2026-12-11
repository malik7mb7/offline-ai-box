import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { auditSettings } from "../src/settings.js";
import { FIXTURES } from "./helpers.js";

const ROOT = join(FIXTURES, "..", "..");
const read = (p) => readFileSync(join(ROOT, p), "utf8");

test("compose.yaml publishes Ollama on 127.0.0.1 and the chat page on BIND_IP only", () => {
  const y = read("templates/compose.yaml");
  assert.match(y, /- "127\.0\.0\.1:11434:11434"/);
  assert.match(y, /- "\$\{BIND_IP:-127\.0\.0\.1\}:3000:8080"/);
  assert.doesNotMatch(y.replace(/^\s*#.*$/gm, ""), /0\.0\.0\.0/, "no every-interface binding outside comments");
  assert.match(y, /image: ollama\/ollama:\d+\.\d+\.\d+@sha256:[0-9a-f]{64}\r?\n/, "exact Ollama version and digest");
  assert.match(y, /image: ghcr\.io\/open-webui\/open-webui:v\d+\.\d+\.\d+@sha256:[0-9a-f]{64}\r?\n/, "exact Open WebUI version and digest");
  assert.match(y, /28\.0\.0/, "states the minimum Docker version");
  assert.doesNotMatch(y, /--settings-file templates\//, "checks read what runs, not the template");
});

test("compose.yaml environment passes the settings audit", () => {
  const env = {};
  for (const m of read("templates/compose.yaml").matchAll(/^\s+([A-Z_]+): (.*)$/gm)) {
    env[m[1]] = m[2].replace(/\s+#.*$/, "").replace(/^"(.*)"$/, "$1").replace(/^\$\{[A-Z_]+:-([^}]*)\}$/, "$1");
  }
  const f = auditSettings(env, { tools: ["ollama", "open-webui"], container: true }).filter((x) => x.level === "fail");
  assert.deepEqual(f.map((x) => x.key), ["ENABLE_SIGNUP"], "only sign-up stays open, until the administrator exists");
  const after = auditSettings({ ...env, ENABLE_SIGNUP: "false" }, { tools: ["ollama", "open-webui"], container: true }).filter((x) => x.level === "fail");
  assert.deepEqual(after, []);
});

test("the family Modelfile has a base model, a system prompt in both languages and an honest note", () => {
  const m = read("templates/Modelfile.family");
  assert.match(m, /^FROM ministral-3:8b$/m);
  assert.match(m, /SYSTEM """[\s\S]*أنت مساعد عائلي[\s\S]*You are a family assistant[\s\S]*"""/);
  assert.match(m, /not a content filter/);
});
