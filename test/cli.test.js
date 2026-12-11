import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parseDockerPs } from "../src/docker.js";
import { defaultModelsDir, isCloudModel, listInstalledModels } from "../src/ollama-store.js";
import { VERSION } from "../src/version.js";
import { fakeOllamaStore, fixture, FIXTURES, removeDir, run, tempDir, writeFiles } from "./helpers.js";

const ROOT = join(FIXTURES, "..", "..");
const fakeListeners = (name) => async () => {
  const { parseListeners } = await import("../src/listeners.js");
  const r = parseListeners(fixture(name));
  return { tool: r.format, listeners: r.listeners, unparsed: r.unparsed };
};
const listeners = (list) => async () => ({ tool: "test", listeners: list, unparsed: [] });

test("isCloudModel spots Ollama cloud tags", () => {
  assert.ok(isCloudModel("gpt-oss:120b-cloud"));
  assert.ok(isCloudModel("deepseek-v3.1:671b-cloud"));
  assert.ok(isCloudModel("qwen3-coder:cloud"));
  assert.ok(!isCloudModel("qwen3:8b"));
  assert.ok(!isCloudModel("cloudy-model:7b"));
});

test("listInstalledModels reads manifests and names other namespaces", () => {
  const dir = tempDir();
  try {
    fakeOllamaStore(dir, ["qwen3:8b", "gpt-oss:120b-cloud", "someone/arabic-model:q4"]);
    const models = listInstalledModels(dir);
    assert.deepEqual(models.map((m) => `${m.name}:${m.cloud}`), ["gpt-oss:120b-cloud:true", "qwen3:8b:false", "someone/arabic-model:q4:false"]);
    assert.equal(models[1].layers.length, 2);
    assert.deepEqual(listInstalledModels(join(dir, "missing")), []);
  } finally {
    removeDir(dir);
  }
});

test("defaultModelsDir follows OLLAMA_MODELS, else the home folder", () => {
  assert.equal(defaultModelsDir({ env: { OLLAMA_MODELS: "/data/models" } }), "/data/models");
  assert.equal(defaultModelsDir({ env: {}, platform: "win32", home: "C:\\Users\\maya" }), join("C:\\Users\\maya", ".ollama", "models"));
});

test("--help, --version and no command", async () => {
  assert.equal((await run(["--version"])).stdout, VERSION);
  const h = await run(["--help"]);
  assert.equal(h.code, 0);
  assert.match(h.stdout, /offline-ai-box check/);
  const none = await run([]);
  assert.equal(none.code, 2);
});

test("usage errors exit 2", async () => {
  for (const args of [["nope"], ["size", "--ram"], ["size", "--ram", "-3"], ["size", "--use", "school"], ["size", "--ui", "fancy"], ["check", "--interface", "0.0.0.0"], ["check", "--tools", "vim"], ["hash"], ["verify"], ["size", "--bogus"], ["size", "--table=yes"]]) {
    const r = await run(args);
    assert.equal(r.code, 2, args.join(" "));
    assert.match(r.stderr, /^Error: /);
  }
});

test("size prints a pick for the given RAM, and JSON", async () => {
  const r = await run(["size", "--ram", "16"]);
  assert.equal(r.code, 0);
  assert.match(r.stdout, /Pick:  ministral-3:8b/);
  const j = JSON.parse((await run(["size", "--ram", "16", "--vram", "8", "--json"])).stdout);
  assert.equal(j.ramDetected, false);
  assert.equal(j.pick.where, "gpu");
  const none = await run(["size", "--ram", "4"]);
  assert.equal(none.code, 1);
  assert.match(none.stdout, /No model in the list fits/);
  assert.match(none.stdout, /with the 10% margin; \d+(\.\d)? GB is left for models/);
});

test("size --table matches the table in both guides", async () => {
  const t = JSON.parse((await run(["size", "--table", "--json"])).stdout);
  const tb = JSON.parse((await run(["size", "--table", "--ui", "builtin", "--json"])).stdout);
  for (const guide of ["docs/guide.md", "docs/guide.ar.md"]) {
    const text = readFileSync(join(ROOT, guide), "utf8");
    for (let i = 0; i < t.length; i++) {
      const row = text.split("\n").find((l) => l.startsWith(`| ${t[i].ramGb} `));
      assert.ok(row, `${guide}: row for ${t[i].ramGb} GB`);
      assert.ok(row.includes(`\`${t[i].pick ?? "none"}\``) || (t[i].pick === null && /—/.test(row)), `${guide}: ${row}`);
      assert.ok(row.includes(`\`${tb[i].pick}\``), `${guide}: built-in pick in ${row}`);
    }
  }
});

test("models lists licences and flags non-commercial ones", async () => {
  const r = await run(["models"]);
  assert.match(r.stdout, /command-r7b-arabic\s+5\.1 GB\s+cc-by-nc-4\.0\s+NO \(non-commercial\)/);
  assert.match(r.stdout, /Fanar-1-9B-Instruct/);
  assert.equal(JSON.parse((await run(["models", "--json"])).stdout).models.length > 5, true);
});

test("config prints settings and writes a file without overwriting", async () => {
  const dir = tempDir();
  try {
    const p = await run(["config", "--tools", "ollama"]);
    assert.match(p.stdout, /OLLAMA_NO_CLOUD=1/);
    assert.doesNotMatch(p.stdout, /OFFLINE_MODE/);
    const file = join(dir, "box.env");
    assert.equal((await run(["config", "--out", file])).code, 0);
    assert.equal((await run(["config", "--out", file])).code, 2);
    assert.equal((await run(["config", "--out", file, "--force"])).code, 0);
  } finally {
    removeDir(dir);
  }
});

test("check: everything fine exits 0", async () => {
  const dir = tempDir();
  try {
    fakeOllamaStore(dir, ["qwen3:8b"]);
    const r = await run(["check", "--interface", "192.168.1.20", "--only-ai", "--models-dir", dir], {
      env: { OLLAMA_NO_CLOUD: "1" },
      collectListeners: listeners([
        { proto: "tcp", address: "127.0.0.1", port: 11434, pid: 1, process: "ollama" },
        { proto: "tcp", address: "192.168.1.20", port: 3000, pid: 2, process: "docker-proxy" },
      ]),
      detectDocker: async () => ({ running: true, version: "28.3.0" }),
      listContainers: async () => parseDockerPs(fixture("docker-ps.jsonl")),
    });
    assert.equal(r.code, 0, r.stdout);
    assert.match(r.stdout, /OK    TCP 192\.168\.1\.20:3000 docker-proxy \(PID 2\) for container offline-ai-box-open-webui-1 .*the chosen network address/);
    assert.match(r.stdout, /OK    qwen3:8b: local/);
    assert.match(r.stdout, /Result: 0 problem\(s\), 0 warning\(s\)\./);
  } finally {
    removeDir(dir);
  }
});

test("check: open ports, a cloud model and bad settings exit 1, with JSON", async () => {
  const dir = tempDir();
  try {
    fakeOllamaStore(dir, ["gpt-oss:120b-cloud"]);
    const r = await run(["check", "--models-dir", dir, "--json"], { env: { OLLAMA_HOST: "0.0.0.0" }, collectListeners: fakeListeners("netstat-windows.txt") });
    assert.equal(r.code, 1);
    const j = JSON.parse(r.stdout);
    assert.ok(j.listeners.findings.some((f) => f.level === "fail" && f.listener.port === 3000));
    assert.ok(j.models.findings.some((f) => f.level === "fail" && f.name === "gpt-oss:120b-cloud"));
    assert.ok(j.settings.findings.some((f) => f.level === "fail" && f.key === "OLLAMA_HOST"));
    assert.equal(j.summary.exitCode, 1);
  } finally {
    removeDir(dir);
  }
});

test("check: warnings fail only with --strict", async () => {
  const deps = { env: { OLLAMA_NO_CLOUD: "1" }, collectListeners: listeners([{ proto: "tcp", address: "192.168.1.20", port: 11434, pid: 1, process: "ollama" }]) };
  const args = ["check", "--interface", "192.168.1.20", "--models-dir", FIXTURES];
  assert.equal((await run(args, deps)).code, 0);
  assert.equal((await run([...args, "--strict"], deps)).code, 1);
});

test("check: a missing system tool exits 3", async () => {
  const r = await run(["check", "--models-dir", FIXTURES], {
    env: { OLLAMA_NO_CLOUD: "1" },
    collectListeners: async () => {
      throw Object.assign(new Error("Could not read the listening sockets with ss: spawn ss ENOENT"), { code: "ENOTOOL" });
    },
  });
  assert.equal(r.code, 3);
  assert.match(r.stdout, /\?\?\?\?  Could not read/);
});

test("check: listeners from a saved file, any format", async () => {
  for (const [name, port] of [["ss-linux.txt", 22], ["lsof-macos.txt", 3000], ["netstat-windows-de.txt", 135], ["netstat-linux.txt", 11434], ["netstat-macos.txt", 11434]]) {
    const r = await run(["check", "--no-listeners", "--models-dir", FIXTURES, "--settings-file", join(FIXTURES, "webui-bad.env"), "--tools", "open-webui"]);
    assert.equal(r.code, 1, "bad settings fail");
    const s = await run(["check", "--listeners-from", join(FIXTURES, name), "--models-dir", FIXTURES, "--json"], { env: { OLLAMA_NO_CLOUD: "1" } });
    const j = JSON.parse(s.stdout);
    assert.ok(j.listeners.findings.some((f) => f.listener.port === port && f.level === "fail"), name);
    assert.ok(j.listeners.findings.every((f) => f.listener.proto === "tcp"), `${name}: UDP only with --udp`);
  }
});

test("check: unreadable socket output exits 3, never 0", async () => {
  const dir = tempDir();
  try {
    writeFiles(dir, { "empty.txt": "", "header.txt": "Active Connections\n\n  Proto  Local Address  Foreign Address  State  PID\n" });
    for (const f of [join(FIXTURES, "garbage.txt"), join(dir, "empty.txt"), join(dir, "header.txt")]) {
      const r = await run(["check", "--listeners-from", f, "--models-dir", FIXTURES], { env: { OLLAMA_NO_CLOUD: "1" } });
      assert.equal(r.code, 3, f);
      assert.match(r.stdout, /\?\?\?\?/);
    }
    const scoped = await run(["check", "--listeners-from", join(FIXTURES, "ss-scoped.txt"), "--models-dir", FIXTURES, "--json"], { env: { OLLAMA_NO_CLOUD: "1" } });
    assert.equal(scoped.code, 1, "an unread row makes the check incomplete, but the FAIL found wins (1 over 3)");
    const j = JSON.parse(scoped.stdout);
    assert.ok(j.listeners.findings.some((f) => f.listener.port === 11434 && f.level === "fail"), "the scoped IPv6 socket is judged");
    assert.match(j.unchecked[0], /1 socket row\(s\) from ss were not understood \(line 6\)/);
    assert.equal((await run(["check", "--listeners-from", join(FIXTURES, "ss-linux.txt"), "--format", "bogus"])).code, 2);
  } finally {
    removeDir(dir);
  }
});

test("check: Docker older than 28.0.0 fails, and no docker-proxy socket is a warning", async () => {
  const base = ["check", "--models-dir", FIXTURES, "--json"];
  const env = { OLLAMA_NO_CLOUD: "1" };
  const old = JSON.parse((await run(base, { env, collectListeners: listeners([]), detectDocker: async () => ({ running: true, version: "27.5.1" }) })).stdout);
  assert.equal(old.summary.exitCode, 1);
  assert.ok(old.docker.findings.some((f) => f.level === "fail" && /older than 28\.0\.0/.test(f.message)));
  assert.ok(old.docker.findings.some((f) => f.key === "docker-proxy" && f.level === "warn"));
  const ok = JSON.parse((await run(base, { env, collectListeners: listeners([{ proto: "tcp", address: "127.0.0.1", port: 3000, pid: 9, process: "docker-proxy" }]), detectDocker: async () => ({ running: true, version: "28.3.0" }) })).stdout);
  assert.equal(ok.summary.exitCode, 0);
  assert.deepEqual(ok.docker.findings.map((f) => f.level), ["ok"]);
  const unknown = JSON.parse((await run(base, { env, collectListeners: listeners([]), detectDocker: async () => ({ running: true, version: null }) })).stdout);
  assert.ok(unknown.docker.findings.some((f) => f.level === "warn" && /version could not be read/.test(f.message)));
});

test("check: a Docker-published Ollama on the chosen LAN address warns: no password (CI run 48721110702)", async () => {
  const lan = [{ proto: "tcp", address: "10.1.1.149", port: 11437, pid: 2822, process: "docker-proxy" }];
  const base = { env: { OLLAMA_NO_CLOUD: "1" }, collectListeners: listeners(lan), detectDocker: async () => ({ running: true, version: "28.3.0" }) };
  const known = JSON.parse((await run(["check", "--interface", "10.1.1.149", "--no-settings", "--models-dir", FIXTURES, "--json"], { ...base, listContainers: async () => parseDockerPs(fixture("docker-ps.jsonl")) })).stdout);
  const f = known.listeners.findings.find((x) => x.listener.port === 11437);
  assert.equal(f.level, "warn");
  assert.ok(f.ai);
  assert.match(f.message, /container lan runs the Ollama API .*no password/);
  const blind = await run(["check", "--interface", "10.1.1.149", "--no-settings", "--only-ai", "--models-dir", FIXTURES, "--json"], { ...base, listContainers: async () => null });
  const g = JSON.parse(blind.stdout).listeners.findings.find((x) => x.listener.port === 11437);
  assert.equal(g.level, "warn", "never a silent ok when Docker cannot be asked");
  assert.match(g.message, /container could not be identified/);
  const notChosen = JSON.parse((await run(["check", "--no-settings", "--only-ai", "--models-dir", FIXTURES, "--json"], { ...base, listContainers: async () => parseDockerPs(fixture("docker-ps.jsonl")) })).stdout);
  assert.equal(notChosen.listeners.findings.find((x) => x.listener.port === 11437).level, "fail");
  assert.equal(notChosen.summary.exitCode, 1);
});

test("check: --listeners-from never asks Docker; a docker-proxy there stays 'check it'", async () => {
  let asked = false;
  const dir = tempDir();
  try {
    writeFiles(dir, { "ss.txt": 'State Recv-Q Send-Q Local Address:Port Peer Address:Port Process\nLISTEN 0 4096 192.168.1.20:5005 0.0.0.0:* users:(("docker-proxy",pid=9,fd=4))\n' });
    const r = await run(["check", "--listeners-from", join(dir, "ss.txt"), "--interface", "192.168.1.20", "--only-ai", "--no-settings", "--models-dir", FIXTURES, "--json"], { listContainers: async () => ((asked = true), []) });
    assert.equal(asked, false);
    assert.equal(JSON.parse(r.stdout).listeners.findings[0].level, "warn");
  } finally {
    removeDir(dir);
  }
});

test("check: settings from standard input, as from `docker compose exec ... env`", async () => {
  const live = "PATH=/usr/bin\nHOSTNAME=abc\nOLLAMA_HOST=0.0.0.0:11434\nOLLAMA_NO_CLOUD=1\nWEBUI_SECRET_KEY=made-up-value\n";
  const r = await run(["check", "--no-listeners", "--settings-file", "-", "--container", "--tools", "ollama", "--models-dir", FIXTURES], { stdin: live });
  assert.equal(r.code, 0, r.stdout);
  assert.match(r.stdout, /read from standard input/);
  assert.doesNotMatch(r.stdout, /made-up-value/);
  const host = await run(["check", "--no-listeners", "--settings-file", "-", "--tools", "ollama", "--models-dir", FIXTURES], { stdin: live });
  assert.equal(host.code, 1, "0.0.0.0 outside a container fails");
  const systemd = await run(["check", "--no-listeners", "--settings-file", "-", "--tools", "ollama", "--models-dir", FIXTURES], { stdin: 'Environment=OLLAMA_HOST=127.0.0.1 "OLLAMA_NO_CLOUD=1"\n' });
  assert.equal(systemd.code, 0, systemd.stdout);
});

test("check: env file values outside the known names never reach the output", async () => {
  const r = await run(["check", "--no-listeners", "--tools", "ollama,open-webui", "--settings-file", join(FIXTURES, "webui-bad.env"), "--models-dir", FIXTURES]);
  assert.doesNotMatch(r.stdout + r.stderr, /made-up-value|proxy\.example\.test/);
  assert.match(r.stdout, /HTTPS_PROXY set/);
});

test("check: missing env file or models folder is a usage error", async () => {
  assert.equal((await run(["check", "--no-listeners", "--settings-file", join(FIXTURES, "nope.env")])).code, 2);
  assert.equal((await run(["check", "--no-listeners", "--models-dir", join(FIXTURES, "nope")])).code, 2);
});

test("hash and verify from the command line", async () => {
  const dir = tempDir();
  try {
    writeFiles(dir, { "m/tiny.gguf": "tiny" });
    const list = join(dir, "models.sha256");
    const h = await run(["hash", join(dir, "m"), "--out", list]);
    assert.equal(h.code, 0);
    assert.match(h.stdout, /Wrote 1 hash/);
    assert.equal((await run(["hash", join(dir, "m"), "--out", list])).code, 2);
    const v = await run(["verify", list]);
    assert.equal(v.code, 0);
    assert.match(v.stdout, /OK       m\/tiny\.gguf/);
    writeFiles(dir, { "m/tiny.gguf": "changed" });
    const bad = await run(["verify", list, "--json"]);
    assert.equal(bad.code, 1);
    assert.equal(JSON.parse(bad.stdout).results[0].status, "changed");
    writeFiles(dir, { "empty.sha256": "" });
    assert.equal((await run(["verify", join(dir, "empty.sha256")])).code, 1);
    assert.equal((await run(["hash", join(dir, "missing")])).code, 2);
    writeFiles(dir, { "nothing/.env": "X=1" });
    const empty = await run(["hash", join(dir, "nothing"), "--out", join(dir, "nothing.sha256")]);
    assert.equal(empty.code, 1, "zero files is an error");
    assert.match(empty.stderr, /^Error: No files to hash/);
    assert.equal((await run(["hash", join(dir, "nothing")])).code, 1);
    assert.equal((await run(["hash", join(dir, "m"), "--out", join(dir, "m", "sub", "x.sha256")])).code, 2, "a list below the files would point outside its folder");
  } finally {
    removeDir(dir);
  }
});

test("hash flags a damaged Ollama blob", async () => {
  const dir = tempDir();
  try {
    writeFiles(dir, { [`blobs/sha256-${"0".repeat(64)}`]: "not zeros" });
    const r = await run(["hash", dir]);
    assert.equal(r.code, 1);
    assert.match(r.stdout, /damaged or was replaced/);
  } finally {
    removeDir(dir);
  }
});

test("the bin script runs as a separate process", () => {
  const out = execFileSync(process.execPath, [join(ROOT, "bin", "offline-ai-box.js"), "--version"], { encoding: "utf8" });
  assert.equal(out.trim(), VERSION);
});

test("check: problems found (1) win over could not check (3)", async () => {
  const deps = { env: { OLLAMA_NO_CLOUD: "1" } };
  const failing = await run(["check", "--listeners-from", join(FIXTURES, "ss-scoped.txt"), "--models-dir", FIXTURES, "--json"], deps);
  const j = JSON.parse(failing.stdout);
  assert.ok(j.unchecked.length > 0 && j.summary.fails > 0);
  assert.equal(failing.code, 1);
  assert.equal(j.summary.exitCode, 1);
  const strict = await run(["check", "--listeners-from", join(FIXTURES, "garbage.txt"), "--models-dir", FIXTURES, "--strict"], { env: { OLLAMA_NO_CLOUD: "1", HTTP_PROXY: "http://proxy.example:3128" } });
  assert.equal(strict.code, 1, "a WARN with --strict is a problem found, too");
  assert.equal((await run(["check", "--listeners-from", join(FIXTURES, "garbage.txt"), "--models-dir", FIXTURES], deps)).code, 3);
});

test("the version is written only in package.json", () => {
  const { version } = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8"));
  assert.equal(VERSION, version);
  for (const name of ["src/version.js", "src/cli.js", "src/index.js", "bin/offline-ai-box.js"]) {
    assert.ok(!readFileSync(join(ROOT, name), "utf8").includes(`"${version}"`), `${name} repeats the version`);
  }
});
