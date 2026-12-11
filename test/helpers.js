// Test helpers: temporary folders and made-up files. No test uses the network or a real model.

import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { main } from "../src/cli.js";

const HERE = dirname(fileURLToPath(import.meta.url));
export const FIXTURES = join(HERE, "fixtures");
const TMP_ROOT = join(HERE, ".tmp");

export function fixture(name) {
  return readFileSync(join(FIXTURES, name), "utf8");
}

export function tempDir() {
  mkdirSync(TMP_ROOT, { recursive: true });
  return mkdtempSync(join(TMP_ROOT, "t-"));
}

export function removeDir(dir) {
  rmSync(dir, { recursive: true, force: true });
}

/** Write files { "a/b.txt": "text" | Buffer } under dir. */
export function writeFiles(dir, files) {
  for (const [name, content] of Object.entries(files)) {
    const full = join(dir, name);
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, content);
  }
}

/** Run the CLI in-process. Returns { code, stdout, stderr }. */
export async function run(args, deps = {}) {
  const out = [];
  const err = [];
  const code = await main(args, { out: (s) => out.push(s), err: (s) => err.push(s), deps: { env: {}, readServerJson: () => null, detectDocker: async () => ({ running: false, version: null }), listContainers: async () => null, ...deps } });
  return { code, stdout: out.join("\n"), stderr: err.join("\n") };
}

/** A made-up Ollama models folder with manifests for the given names ("model:tag"). */
export function fakeOllamaStore(dir, names) {
  for (const n of names) {
    const [model, tag] = n.split(":");
    const parts = model.includes("/") ? model.split("/") : ["library", model];
    writeFiles(dir, {
      [`manifests/registry.ollama.ai/${parts[0]}/${parts[1]}/${tag}`]: JSON.stringify({ schemaVersion: 2, config: { digest: "sha256:" + "a".repeat(64) }, layers: [{ digest: "sha256:" + "b".repeat(64) }] }),
    });
  }
  return dir;
}
