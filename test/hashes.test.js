import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { blobNameHash, hashPaths, listFiles, parseHashList, sha256File, unsafeListPath, verifyHashList, writeHashList } from "../src/hashes.js";
import { removeDir, tempDir, writeFiles } from "./helpers.js";

const sha = (s) => createHash("sha256").update(s).digest("hex");

test("sha256File matches the known hash of a tiny file", async () => {
  const dir = tempDir();
  try {
    writeFiles(dir, { "tiny.gguf": "GGUF made-up bytes" });
    assert.equal(await sha256File(join(dir, "tiny.gguf")), sha("GGUF made-up bytes"));
  } finally {
    removeDir(dir);
  }
});

test("hash list uses sha256sum format, relative paths, and verifies", async () => {
  const dir = tempDir();
  try {
    writeFiles(dir, { "models/a.gguf": "aaa", "models/sub/b.gguf": "bbb" });
    const list = join(dir, "models.sha256");
    const r = await writeHashList([join(dir, "models")], list);
    assert.equal(r.entries.length, 2);
    assert.equal(readFileSync(list, "utf8"), `${sha("aaa")}  models/a.gguf\n${sha("bbb")}  models/sub/b.gguf\n`);
    let v = await verifyHashList(list);
    assert.deepEqual(v.results.map((x) => x.status), ["ok", "ok"]);
    writeFileSync(join(dir, "models/a.gguf"), "changed");
    removeDir(join(dir, "models/sub"));
    v = await verifyHashList(list);
    assert.deepEqual(v.results.map((x) => `${x.rel}:${x.status}`), ["models/a.gguf:changed", "models/sub/b.gguf:missing"]);
  } finally {
    removeDir(dir);
  }
});

test("writeHashList refuses to overwrite without force", async () => {
  const dir = tempDir();
  try {
    writeFiles(dir, { "m/a.gguf": "a", "list.sha256": "old" });
    await assert.rejects(writeHashList([join(dir, "m")], join(dir, "list.sha256")), /exists/);
    await writeHashList([join(dir, "m")], join(dir, "list.sha256"), { force: true });
    assert.match(readFileSync(join(dir, "list.sha256"), "utf8"), /m\/a\.gguf/);
  } finally {
    removeDir(dir);
  }
});

test("Ollama blob names are checked against their content", async () => {
  const dir = tempDir();
  try {
    writeFiles(dir, { [`blobs/sha256-${sha("good")}`]: "good", [`blobs/sha256-${sha("x")}`]: "not x" });
    const r = await hashPaths([dir], { base: dir });
    assert.deepEqual(r.entries.map((e) => e.blobMismatch).sort(), [false, true]);
    assert.equal(blobNameHash(`sha256-${"c".repeat(64)}`), "c".repeat(64));
    assert.equal(blobNameHash("model.gguf"), null);
  } finally {
    removeDir(dir);
  }
});

test("secret-looking files are skipped, not read", async () => {
  const dir = tempDir();
  try {
    writeFiles(dir, { "a.gguf": "a", ".env": "X=1", "server.key": "k", "api-token.txt": "t" });
    const r = await hashPaths([dir], { base: dir });
    assert.deepEqual(r.entries.map((e) => e.rel), ["a.gguf"]);
    assert.equal(r.skipped.length, 3);
  } finally {
    removeDir(dir);
  }
});

test("symbolic links are skipped", { skip: process.platform === "win32" && "symlinks need extra rights on Windows" }, async () => {
  const dir = tempDir();
  try {
    writeFiles(dir, { "a.gguf": "a" });
    symlinkSync(join(dir, "a.gguf"), join(dir, "link.gguf"));
    const r = await hashPaths([dir], { base: dir });
    assert.deepEqual(r.entries.map((e) => e.rel), ["a.gguf"]);
    assert.equal(r.skipped[0].reason, "symbolic link");
  } finally {
    removeDir(dir);
  }
});

test("parseHashList reports bad lines and accepts binary-mode markers", () => {
  const r = parseHashList(`${"d".repeat(64)} *bin.gguf\nnot a line\n# comment\n\n${"e".repeat(64)}  ok.gguf\n`);
  assert.deepEqual(r.entries.map((e) => e.rel), ["bin.gguf", "ok.gguf"]);
  assert.deepEqual(r.bad, [2]);
  assert.ok(!existsSync("bin.gguf"));
});

test("one secret-name rule for settings files and hashing", async () => {
  const { looksSecret } = await import("../src/secretish.js");
  for (const n of [".env", ".env.local", "id_ed25519", "id_ed25519.pub", "id_rsa", "server.key", "api-token.txt", "tokens.json", "token", ".token", "hf_token", "access_token.txt", "db_passwd", "my-secrets.env", "cert.pem"]) assert.ok(looksSecret(n), n);
  for (const n of ["model.gguf", "box.env", "settings.env", "Modelfile", "sha256-" + "a".repeat(64), "identity.txt", "special_tokens_map.json", "added_tokens.json", "tokenizer_config.json", "tokenizer.json", "tokens_map.json"]) assert.ok(!looksSecret(n), n);
});

// A directory link: a junction on Windows (no extra rights needed), a symbolic link elsewhere.
const linkDir = (target, path) => symlinkSync(target, path, process.platform === "win32" ? "junction" : "dir");

test("tokenizer files in a model folder are hashed", async () => {
  const dir = tempDir();
  try {
    writeFiles(dir, { "hf/model.safetensors": "m", "hf/special_tokens_map.json": "{}", "hf/added_tokens.json": "{}", "hf/tokenizer_config.json": "{}" });
    const r = await hashPaths([join(dir, "hf")], { base: dir });
    assert.deepEqual(r.entries.map((e) => e.rel), ["hf/added_tokens.json", "hf/model.safetensors", "hf/special_tokens_map.json", "hf/tokenizer_config.json"]);
  } finally {
    removeDir(dir);
  }
});

test("a folder link given on the command line is followed; links inside it are not", async () => {
  const dir = tempDir();
  try {
    writeFiles(dir, { "usb/a.gguf": "a", "other/b.gguf": "b" });
    linkDir(join(dir, "usb"), join(dir, "models-link"));
    linkDir(join(dir, "other"), join(dir, "usb", "inner-link"));
    const { files, skipped } = listFiles([join(dir, "models-link")]);
    assert.deepEqual(files.map((f) => f.path.endsWith("a.gguf")), [true]);
    assert.equal(skipped[0].reason, "symbolic link");
  } finally {
    removeDir(dir);
  }
});

test("writeHashList refuses a list with zero files", async () => {
  const dir = tempDir();
  try {
    mkdirSync(join(dir, "empty"), { recursive: true });
    await assert.rejects(writeHashList([join(dir, "empty")], join(dir, "e.sha256")), /No files to hash/);
    assert.ok(!existsSync(join(dir, "e.sha256")));
  } finally {
    removeDir(dir);
  }
});

test("verify refuses absolute paths, '..', secret names and links on the way", async () => {
  const dir = tempDir();
  try {
    writeFiles(dir, { "outside/id_rsa": "k", "outside/x.gguf": "x", "lists/m/ok.gguf": "ok" });
    linkDir(join(dir, "outside"), join(dir, "lists", "sub"));
    const h = "a".repeat(64);
    const list = [
      `${h}  ../outside/x.gguf`,
      `${h}  C:/Windows/win.ini`,
      `${h}  /etc/passwd`,
      `${h}  m\\ok.gguf`,
      `${h}  m/.env`,
      `${h}  sub/x.gguf`,
      `${sha("ok")}  m/ok.gguf`,
    ].join("\n");
    writeFiles(dir, { "lists/evil.sha256": list });
    const v = await verifyHashList(join(dir, "lists", "evil.sha256"));
    assert.deepEqual(v.results.map((r) => r.status), ["refused", "refused", "refused", "refused", "refused", "refused", "ok"]);
    assert.match(v.results[5].reason, /link or junction/);
    assert.equal(unsafeListPath(dir, "a/b.gguf"), null);
  } finally {
    removeDir(dir);
  }
});

test("hash lists with upper-case hex and Windows line ends verify", async () => {
  const dir = tempDir();
  try {
    writeFiles(dir, { "a.gguf": "a", "upper.sha256": `${sha("a").toUpperCase()}  a.gguf\r\n` });
    const v = await verifyHashList(join(dir, "upper.sha256"));
    assert.deepEqual(v.results.map((r) => r.status), ["ok"]);
    assert.deepEqual(v.bad, []);
  } finally {
    removeDir(dir);
  }
});
