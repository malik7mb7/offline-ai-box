// Record and verify SHA-256 hashes of model files, so a box that was set up once can prove later
// that its models are the same bytes. The list uses the `sha256sum` format ("<hash>  <path>"),
// so `sha256sum -c` on Linux can check it too. Paths are relative to the list file, so the list
// travels with the models (for example on a USB drive).
//
// `verify` reads only paths inside the list's own folder: no absolute paths, no "..", no symbolic
// links or junctions on the way, and no file whose name looks like a key or password file.

import { createHash } from "node:crypto";
import { createReadStream, lstatSync, readdirSync, readFileSync, statSync, writeFileSync, existsSync } from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { looksSecret } from "./secretish.js";

const LINE = /^([0-9a-fA-F]{64}) [ *](.+)$/;

export function sha256File(path) {
  return new Promise((res, rej) => {
    const h = createHash("sha256");
    createReadStream(path, { highWaterMark: 1024 * 1024 })
      .on("data", (c) => h.update(c))
      .on("error", rej)
      .on("end", () => res(h.digest("hex")));
  });
}

/**
 * Every regular file under the given paths, sorted. A path given on the command line is followed
 * even when it is a link (for example a models folder that points to a USB drive); links found
 * inside it are skipped, and so are files whose names look like secrets.
 */
export function listFiles(paths) {
  const out = [];
  const skipped = [];
  const walk = (p, top) => {
    const st = top ? statSync(p) : lstatSync(p);
    if (st.isSymbolicLink()) return skipped.push({ path: p, reason: "symbolic link" });
    if (st.isDirectory()) {
      for (const name of readdirSync(p).sort()) walk(join(p, name), false);
      return;
    }
    if (!st.isFile()) return;
    if (looksSecret(basename(p))) return skipped.push({ path: p, reason: "name looks like a secret" });
    out.push({ path: resolve(p), size: st.size });
  };
  for (const p of paths) walk(p, true);
  out.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  return { files: out, skipped };
}

/** Ollama stores layers as blobs/sha256-<hex>; the name must match the content. */
export function blobNameHash(path) {
  const m = basename(path).match(/^sha256[-:]([0-9a-f]{64})$/i);
  return m ? m[1].toLowerCase() : null;
}

function toPosix(p) {
  return p.split(sep).join("/");
}

/**
 * Hash files. Returns { entries: [{ path, rel, size, sha256, blobMismatch }], skipped, text }.
 * `base` is the folder paths are written relative to (the list file's folder).
 */
export async function hashPaths(paths, { base = process.cwd() } = {}) {
  const { files, skipped } = listFiles(paths);
  const entries = [];
  for (const f of files) {
    const sha256 = await sha256File(f.path);
    const named = blobNameHash(f.path);
    entries.push({ path: f.path, rel: toPosix(relative(base, f.path)), size: f.size, sha256, blobMismatch: named !== null && named !== sha256 });
  }
  const text = entries.map((e) => `${e.sha256}  ${e.rel}`).join("\n") + (entries.length ? "\n" : "");
  return { entries, skipped, text };
}

/** Write a hash list. Refuses to overwrite an existing file unless `force`, and refuses an empty list. */
export async function writeHashList(paths, outFile, { force = false } = {}) {
  if (existsSync(outFile) && !force) throw new Error(`${outFile} exists. Use --force to replace it, or choose another name.`);
  const base = dirname(resolve(outFile));
  const result = await hashPaths(paths, { base });
  result.entries = result.entries.filter((e) => e.path !== resolve(outFile)); // never list the list itself
  result.text = result.entries.map((e) => `${e.sha256}  ${e.rel}`).join("\n") + (result.entries.length ? "\n" : "");
  if (!result.entries.length) throw new Error("No files to hash: the list would be empty.");
  const outside = result.entries.find((e) => e.rel.startsWith("../") || isAbsolute(e.rel));
  if (outside) throw new Error(`Put the list in the models folder or above it: ${outside.rel} is outside the list's folder, and verify only reads inside it.`);
  writeFileSync(outFile, result.text);
  return result;
}

/** Parse a hash list. Lines that are not "<64 hex>  <path>" are reported, not ignored silently. */
export function parseHashList(text) {
  const entries = [];
  const bad = [];
  String(text).split(/\r?\n/).forEach((line, i) => {
    if (!line.trim() || line.startsWith("#")) return;
    const m = line.match(LINE);
    if (m) entries.push({ sha256: m[1].toLowerCase(), rel: m[2] });
    else bad.push(i + 1);
  });
  return { entries, bad };
}

/** Why a path from a list may not be read, or null when it is safe. Checks every folder on the way. */
export function unsafeListPath(base, rel) {
  if (isAbsolute(rel) || /^[A-Za-z]:/.test(rel) || rel.startsWith("/") || rel.startsWith("\\")) return "absolute path";
  if (rel.includes("\\")) return "backslash in path (lists use /)";
  const parts = rel.split("/");
  if (parts.some((p) => p === ".." || p === "")) return "path leaves the list's folder";
  if (parts.some((p) => looksSecret(p))) return "name looks like a secret";
  let cur = base;
  for (const p of parts) {
    cur = join(cur, p);
    let st;
    try {
      st = lstatSync(cur);
    } catch {
      return null; // missing: reported as missing
    }
    if (st.isSymbolicLink()) return "symbolic link or junction on the way";
  }
  return null;
}

/** Check every file in a hash list. Returns { results: [{ rel, status: ok|changed|missing|refused, reason? }], bad }. */
export async function verifyHashList(listFile) {
  const base = dirname(resolve(listFile));
  const { entries, bad } = parseHashList(readFileSync(listFile, "utf8"));
  const results = [];
  for (const e of entries) {
    const why = unsafeListPath(base, e.rel);
    if (why) {
      results.push({ rel: e.rel, status: "refused", reason: why });
      continue;
    }
    const full = join(base, ...e.rel.split("/"));
    let st;
    try {
      st = lstatSync(full);
    } catch {
      results.push({ rel: e.rel, status: "missing" });
      continue;
    }
    if (!st.isFile()) {
      results.push({ rel: e.rel, status: "missing" });
      continue;
    }
    const actual = await sha256File(full);
    results.push({ rel: e.rel, status: actual === e.sha256 ? "ok" : "changed" });
  }
  return { results, bad };
}
