// offline-ai-box command line. Run with --help.

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { totalmem } from "node:os";
import { relative, sep } from "node:path";
import { MANUAL_MODELS, MODELS } from "./catalog.js";
import { hashPaths, verifyHashList, writeHashList } from "./hashes.js";
import { collectListeners, FORMATS, isContainerProxy, judgeListeners, parseListeners } from "./listeners.js";
import { attachContainers, detectDocker, judgeDocker, listContainers } from "./docker.js";
import { defaultModelsDir, listInstalledModels, readServerJson } from "./ollama-store.js";
import { auditSettings, knownEnv, parseSettings, readSettingsFile, recommendedEnv, RULES, SettingsError } from "./settings.js";
import { ASSUMPTIONS, recommend, sizingTable } from "./sizing.js";
import { normalizeIp } from "./address.js";
import { VERSION } from "./version.js";

export const EXIT = { ok: 0, problems: 1, usage: 2, unchecked: 3 };
const TOOLS = ["ollama", "open-webui", "llama.cpp"];

export const HELP = `offline-ai-box ${VERSION}
Plan and check a small office or family AI box that runs local models with no internet.

Usage:
  offline-ai-box size [--ram GB] [--vram GB] [--use office|home] [--ui open-webui|builtin]
                      [--context N] [--parallel N]
  offline-ai-box size --table [--ui open-webui|builtin]
  offline-ai-box models
  offline-ai-box config [--tools ollama,open-webui,llama.cpp] [--out FILE] [--force]
  offline-ai-box check [--interface IP]... [--only-ai] [--udp] [--ignore-port N]...
                       [--tools LIST] [--settings-file FILE|-] [--container]
                       [--models-dir DIR] [--listeners-from FILE [--format F]]
                       [--no-listeners] [--no-settings] [--no-docker] [--strict]
  offline-ai-box hash PATH... [--out FILE] [--force]
  offline-ai-box verify FILE

Options:
  --json        Print JSON instead of text.
  --help, -h    Show this help.
  --version     Show the version.

--format: netstat (Windows), netstat-unix (Linux or macOS netstat), ss, lsof.
--settings-file -: read settings from standard input (for example from "env").
--container: the settings come from inside a container, where 0.0.0.0 is normal.

Exit codes: 0 all good, 1 problems found, 2 usage error, 3 could not check.
Nothing is sent over the network by any command.`;

class UsageError extends Error {}

const VALUE = new Set(["--ram", "--vram", "--use", "--context", "--parallel", "--ui", "--tools", "--out", "--interface", "--ignore-port", "--settings-file", "--models-dir", "--listeners-from", "--format"]);
const FLAGS = new Set(["--json", "--help", "-h", "--version", "--table", "--force", "--only-ai", "--udp", "--no-listeners", "--strict", "--no-settings", "--no-docker", "--container"]);
const REPEAT = new Set(["--interface", "--ignore-port"]);

export function parseArgs(argv) {
  const opts = { _: [], interface: [], "ignore-port": [] };
  for (let i = 0; i < argv.length; i++) {
    let a = argv[i];
    let v;
    if (a.startsWith("--") && a.includes("=")) [a, v] = [a.slice(0, a.indexOf("=")), a.slice(a.indexOf("=") + 1)];
    if (FLAGS.has(a)) {
      if (v !== undefined) throw new UsageError(`${a} does not take a value`);
      opts[a.replace(/^-+/, "")] = true;
    } else if (VALUE.has(a)) {
      if (v === undefined) {
        v = argv[++i];
        if (v === undefined || (v.startsWith("--") && (VALUE.has(v) || FLAGS.has(v)))) throw new UsageError(`Missing value for ${a}`);
      }
      const k = a.slice(2);
      if (REPEAT.has(a)) opts[k].push(v);
      else opts[k] = v;
    } else if (a.startsWith("-") && a !== "-") throw new UsageError(`Unknown option: ${a}`);
    else opts._.push(a);
  }
  if (opts.h) opts.help = true;
  return opts;
}

function num(v, name, { min = 0, int = false } = {}) {
  if (v === undefined) return undefined;
  const n = Number(v);
  if (!Number.isFinite(n) || n < min || (int && !Number.isInteger(n))) throw new UsageError(`${name} must be ${int ? "a whole number" : "a number"} of at least ${min}`);
  return n;
}

function tools(v) {
  if (v === undefined) return null;
  const list = v.split(",").map((s) => s.trim()).filter(Boolean);
  for (const t of list) if (!TOOLS.includes(t)) throw new UsageError(`Unknown tool "${t}". Use: ${TOOLS.join(", ")}`);
  if (!list.length) throw new UsageError("--tools needs at least one tool");
  return list;
}

const pad = (s, n) => String(s).padEnd(n);
const LEVEL = { fail: "FAIL", warn: "WARN", ok: "OK  " };

// ---------- size ----------
function chatPage(o) {
  if (o.ui === undefined || o.ui === "open-webui") return true;
  if (o.ui === "builtin") return false;
  throw new UsageError('--ui must be "open-webui" or "builtin"');
}

function cmdSize(o, out) {
  const page = chatPage(o);
  if (o.table) {
    const t = sizingTable({ use: o.use ?? "office", context: num(o.context, "--context", { min: 512, int: true }) ?? 4096, chatPage: page });
    if (o.json) return out(JSON.stringify(t, null, 2)), EXIT.ok;
    out(`${pad("RAM", 8)}${pad("For models", 12)}${pad("Pick", 18)}${pad("Needs", 10)}Also fits`);
    for (const r of t) out(`${pad(r.ramGb + " GB", 8)}${pad(r.budgetGb + " GB", 12)}${pad(r.pick ?? "none", 18)}${pad(r.needGb ? r.needGb + " GB" : "-", 10)}${r.alternatives.join(", ") || "-"}`);
    out(`\nCPU only, ${o.use ?? "office"} use, ${page ? "Open WebUI" : "built-in chat page"}, ${o.context ?? 4096}-token context, one chat at a time. Estimates: see the guide.`);
    return EXIT.ok;
  }
  const detected = o.ram === undefined;
  const ramGb = num(o.ram, "--ram", { min: 1 }) ?? Math.round((totalmem() / 1024 ** 3) * 10) / 10;
  const r = recommend({
    ramGb,
    vramGb: num(o.vram, "--vram") ?? 0,
    use: o.use ?? "office",
    context: num(o.context, "--context", { min: 512, int: true }) ?? 4096,
    parallel: num(o.parallel, "--parallel", { min: 1, int: true }) ?? 1,
    chatPage: page,
  });
  if (o.json) {
    out(JSON.stringify({ ramGb, ramDetected: detected, ...r, rows: r.rows.map((x) => ({ tag: x.model.tag, needGb: x.needGb, fits: x.fits, where: x.where, allowed: x.allowed })), pick: r.pick && { tag: r.pick.model.tag, needGb: r.pick.needGb, where: r.pick.where }, alternatives: r.alternatives.map((a) => ({ tag: a.model.tag, needGb: a.needGb, where: a.where })) }, null, 2));
    return r.pick ? EXIT.ok : EXIT.problems;
  }
  out(`RAM ${ramGb} GB${detected ? " (this machine)" : ""}${r.budget.vram ? `, GPU memory ${r.budget.vram} GB` : ""}. For models: ${r.budget.ram} GB of RAM${r.budget.vram ? ` or ${r.budget.vram} GB on the GPU` : ""}.`);
  out(`Use: ${r.use}. Chat page: ${page ? "Open WebUI" : "built-in (llama-server)"}. Context ${r.context} tokens, ${r.parallel} chat(s) at once.`);
  if (!r.pick) {
    out(`\nNo model in the list fits. The smallest, ${MODELS[0].tag}, needs about ${r.rows[0].needGb} GB, ${Math.round(r.rows[0].needGb * ASSUMPTIONS.headroom * 10) / 10} GB with the 10% margin; ${r.budget.best} GB is left for models.`);
    return EXIT.problems;
  }
  const line = (x) => `${x.model.tag} (${x.model.name}, ${x.model.licence}): needs about ${x.needGb} GB, runs on the ${x.where === "gpu" ? "GPU" : "CPU"}`;
  out(`\nPick:  ${line(r.pick)}`);
  for (const a of r.alternatives) out(`Also:  ${line(a)}`);
  const notes = [r.pick, ...r.alternatives].flatMap((x) => x.model.notes.map((n) => `${x.model.tag}: ${n}`));
  if (notes.length) out(`\nNotes:\n${notes.map((n) => `  - ${n}`).join("\n")}`);
  out(`\nThese are estimates. After loading a model, "ollama ps" shows the real memory use.`);
  return EXIT.ok;
}

// ---------- models ----------
function cmdModels(o, out) {
  if (o.json) return out(JSON.stringify({ models: MODELS, manual: MANUAL_MODELS }, null, 2)), EXIT.ok;
  const ar = { official: "on the card", blog: "publisher blog", "not-named": "not named", "not-supported": "not supported" };
  const com = { yes: "yes", conditional: "with conditions", no: "NO (non-commercial)" };
  const commercial = (m) => (m.commercial === "yes" && m.restrictions ? "yes, use restrictions" : com[m.commercial]);
  out(`${pad("Ollama tag", 20)}${pad("Size", 8)}${pad("Licence", 14)}${pad("Commercial use", 23)}Arabic`);
  for (const m of MODELS) out(`${pad(m.tag, 20)}${pad(m.sizeGb + " GB", 8)}${pad(m.licence, 14)}${pad(commercial(m), 23)}${ar[m.arabic]}`);
  out(`\nArabic-first models with no official Ollama tag (import a GGUF file, see the guide):`);
  for (const m of MANUAL_MODELS) out(`  ${m.name}: ${m.hf}, licence ${m.licence}, context ${m.context}. ${m.note}`);
  out(`\nLicence facts were checked on 2026-12-11. They are not legal advice; read the licence before office use.`);
  return EXIT.ok;
}

// ---------- config ----------
function cmdConfig(o, out) {
  const text = recommendedEnv({ tools: tools(o.tools) ?? TOOLS });
  if (!o.out) return out(text.trimEnd()), EXIT.ok;
  if (existsSync(o.out) && !o.force) throw new UsageError(`${o.out} exists. Use --force to replace it.`);
  writeFileSync(o.out, text);
  out(`Wrote ${o.out}.`);
  return EXIT.ok;
}

// ---------- check ----------
const MAX_STDIN = 1024 * 1024;

async function readStdin(deps) {
  if (deps.stdin !== undefined) return String(deps.stdin);
  const chunks = [];
  let size = 0;
  for await (const c of process.stdin) {
    size += c.length;
    if (size > MAX_STDIN) throw new UsageError("Settings from standard input are larger than 1 MB.");
    chunks.push(c);
  }
  return Buffer.concat(chunks).toString("utf8");
}

const levelOf = (f) => f.level;

async function cmdCheck(o, out, deps) {
  const allow = o.interface.map((ip) => {
    const n = normalizeIp(ip);
    if (!n || n === "*" || n === "0.0.0.0" || n === "::") throw new UsageError(`--interface needs one IP address of this machine, not "${ip}"`);
    return n;
  });
  const ignorePorts = o["ignore-port"].map((p) => num(p, "--ignore-port", { min: 1, int: true }));
  if (o.format !== undefined && !FORMATS.includes(o.format)) throw new UsageError(`Unknown --format "${o.format}". Use: ${FORMATS.join(", ")}`);
  if (o.format !== undefined && !o["listeners-from"]) throw new UsageError("--format only applies to --listeners-from");
  const report = { listeners: null, docker: null, settings: null, models: null, unchecked: [] };

  // Docker first: published container ports are matched to their container and image.
  const askDocker = !o["no-docker"] && !o["listeners-from"];
  const dock = askDocker ? await (deps.detectDocker ?? detectDocker)() : { running: false, version: null };
  let seen = null;
  if (!o["no-listeners"]) {
    try {
      let r;
      if (o["listeners-from"]) {
        if (!existsSync(o["listeners-from"])) throw new UsageError(`No such file: ${o["listeners-from"]}`);
        const p = parseListeners(readFileSync(o["listeners-from"], "utf8"), { format: o.format ?? null, udp: true });
        r = { tool: p.format, listeners: o.udp ? p.listeners : p.listeners.filter((l) => l.proto === "tcp"), unparsed: p.unparsed };
      } else r = await (deps.collectListeners ?? collectListeners)({ udp: Boolean(o.udp) });
      let list = r.listeners;
      if (askDocker && list.some(isContainerProxy)) list = attachContainers(list, await (deps.listContainers ?? listContainers)());
      seen = list;
      if (r.unparsed.length) report.unchecked.push(`${r.unparsed.length} socket row(s) from ${r.tool} were not understood (line ${r.unparsed.slice(0, 5).join(", ")}${r.unparsed.length > 5 ? ", ..." : ""}), so a listener could be missing from this report.`);
      report.listeners = { tool: r.tool, allow, udp: Boolean(o.udp), findings: judgeListeners(list, { allow, onlyAi: Boolean(o["only-ai"]), ignorePorts }) };
    } catch (e) {
      if (e instanceof UsageError || e instanceof TypeError) throw new UsageError(e.message);
      report.unchecked.push(e.message);
    }
  }

  if (dock.running) report.docker = { ...dock, findings: judgeDocker(dock, seen) };

  if (!o["no-settings"]) {
    const toolList = tools(o.tools) ?? ["ollama"];
    let env;
    let envSource;
    try {
      if (o["settings-file"] === "-") {
        env = parseSettings(await readStdin(deps));
        envSource = "standard input";
      } else if (o["settings-file"]) {
        if (!existsSync(o["settings-file"])) throw new UsageError(`No such file: ${o["settings-file"]}`);
        env = readSettingsFile(o["settings-file"]);
        envSource = o["settings-file"];
      } else {
        env = knownEnv(deps.env ?? process.env);
        envSource = "the environment of this command";
      }
      const serverJson = o["settings-file"] ? null : (deps.readServerJson ?? readServerJson)();
      report.settings = { source: envSource, tools: toolList, container: Boolean(o.container), findings: auditSettings(env, { allow, tools: toolList, serverJson, container: Boolean(o.container) }) };
    } catch (e) {
      if (e instanceof SettingsError || e.code === "ENOENT") throw new UsageError(e.message);
      throw e;
    }
  }

  const modelsDir = o["models-dir"] ?? defaultModelsDir({ env: deps.env ?? process.env });
  if (existsSync(modelsDir)) {
    const models = listInstalledModels(modelsDir);
    report.models = {
      dir: modelsDir,
      findings: models.map((m) => (m.cloud ? { level: "fail", name: m.name, message: `${m.name}: a cloud model; it runs on Ollama's servers, so chats would leave the box. Remove it with "ollama rm ${m.name}" and set OLLAMA_NO_CLOUD=1.` } : { level: "ok", name: m.name, message: `${m.name}: local` })),
    };
  } else if (o["models-dir"]) throw new UsageError(`No such folder: ${modelsDir}`);

  const all = [...(report.listeners?.findings ?? []), ...(report.docker?.findings ?? []), ...(report.settings?.findings ?? []), ...(report.models?.findings ?? [])];
  const fails = all.filter((f) => levelOf(f) === "fail").length;
  const warns = all.filter((f) => levelOf(f) === "warn").length;
  // A problem found (1) wins over a part that could not be checked (3), as in model-license-checker.
  const code = fails || (o.strict && warns) ? EXIT.problems : report.unchecked.length ? EXIT.unchecked : EXIT.ok;
  report.summary = { fails, warns, exitCode: code };

  if (o.json) {
    out(JSON.stringify(report, null, 2));
    return code;
  }
  const blocks = [];
  if (report.listeners || (!o["no-listeners"] && report.unchecked.length)) {
    const lines = [`Listening ${report.listeners?.udp ? "TCP and UDP" : "TCP"} sockets${report.listeners ? ` from ${report.listeners.tool}` : ""} (allowed: 127.0.0.1, ::1${allow.length ? ", " + allow.join(", ") : ""})`];
    if (report.listeners) {
      const shown = report.listeners.findings.filter((f) => f.level !== "ok" || f.ai);
      for (const f of shown) lines.push(`  ${LEVEL[f.level]}  ${f.message}`);
      const hidden = report.listeners.findings.length - shown.length;
      if (hidden) lines.push(`  OK    ${hidden} other socket(s) on this machine only`);
      if (!report.listeners.findings.length) lines.push(`  (none${o["only-ai"] ? " from AI tools, container ports or unknown programs" : ""})`);
    }
    for (const u of report.unchecked) lines.push(`  ????  ${u}`);
    blocks.push(lines);
  }
  if (report.docker) blocks.push(["Docker", ...report.docker.findings.map((f) => `  ${LEVEL[f.level]}  ${f.message}`)]);
  if (report.settings) {
    const lines = [`Settings (${report.settings.tools.join(", ")}; read from ${report.settings.source})`, ...report.settings.findings.map((f) => `  ${LEVEL[f.level]}  ${f.message}`)];
    if (!o["settings-file"]) lines.push("  Note: a service has its own settings. Pipe them in, for example:", "    docker compose exec -T open-webui env | offline-ai-box check --settings-file - --container --tools open-webui", "    systemctl show ollama -p Environment | offline-ai-box check --settings-file -");
    blocks.push(lines);
  }
  if (report.models) blocks.push([`Installed Ollama models (${report.models.dir})`, ...(report.models.findings.length ? report.models.findings.map((f) => `  ${LEVEL[f.level]}  ${f.message}`) : ["  (none)"])]);
  out(blocks.map((b) => b.join("\n")).join("\n\n"));
  out(`\nResult: ${fails} problem(s), ${warns} warning(s)${report.unchecked.length ? ", some checks could not run" : ""}.`);
  return code;
}

// ---------- hash / verify ----------
const shown = (p) => relative(process.cwd(), p).split(sep).join("/");

async function cmdHash(o, out, err) {
  if (!o._.length) throw new UsageError("hash needs at least one file or folder");
  for (const p of o._) if (!existsSync(p)) throw new UsageError(`No such file or folder: ${p}`);
  let r;
  if (o.out) {
    try {
      r = await writeHashList(o._, o.out, { force: Boolean(o.force) });
    } catch (e) {
      if (/exists|Put the list/.test(e.message)) throw new UsageError(e.message);
      if (/No files to hash/.test(e.message)) return err(`Error: ${e.message}`), EXIT.problems;
      throw e;
    }
  } else r = await hashPaths(o._);
  const mism = r.entries.filter((e) => e.blobMismatch);
  if (o.json) {
    out(JSON.stringify({ files: r.entries.map(({ rel, size, sha256, blobMismatch }) => ({ path: rel, size, sha256, blobMismatch })), skipped: r.skipped.map((s) => ({ path: shown(s.path), reason: s.reason })) }, null, 2));
  } else {
    if (o.out) out(`Wrote ${r.entries.length} hash(es) to ${o.out}.`);
    else if (r.entries.length) out(r.text.trimEnd());
    for (const s of r.skipped) out(`Skipped ${shown(s.path)}: ${s.reason}`);
    for (const m of mism) out(`FAIL  ${m.rel}: the file name says one SHA-256 but the content has another. The file is damaged or was replaced.`);
    if (!r.entries.length) err("Error: No files to hash.");
  }
  return mism.length || !r.entries.length ? EXIT.problems : EXIT.ok;
}

async function cmdVerify(o, out) {
  if (o._.length !== 1) throw new UsageError("verify needs exactly one hash list file");
  if (!existsSync(o._[0])) throw new UsageError(`No such file: ${o._[0]}`);
  const { results, bad } = await verifyHashList(o._[0]);
  const problems = results.filter((r) => r.status !== "ok").length + bad.length;
  const tag = { ok: "OK     ", changed: "CHANGED", missing: "MISSING", refused: "REFUSED" };
  if (o.json) out(JSON.stringify({ results, badLines: bad }, null, 2));
  else {
    for (const r of results) out(`${tag[r.status]}  ${r.rel}${r.reason ? ` (${r.reason})` : ""}`);
    for (const n of bad) out(`BAD LINE ${n}: not "<sha256>  <path>"`);
    out(`\n${results.length} file(s), ${problems} problem(s).`);
  }
  if (!results.length && !bad.length) return out("The list is empty."), EXIT.problems;
  return problems ? EXIT.problems : EXIT.ok;
}

/** Run the CLI. Returns the exit code. `deps` replaces system access in tests. */
export async function main(argv, { out = (s) => process.stdout.write(s + "\n"), err = (s) => process.stderr.write(s + "\n"), deps = {} } = {}) {
  try {
    const o = parseArgs(argv);
    if (o.version) return out(VERSION), EXIT.ok;
    const [cmd, ...rest] = o._;
    o._ = rest;
    if (o.help || !cmd) return (o.help ? out : err)(HELP), o.help ? EXIT.ok : EXIT.usage;
    if (o.use !== undefined && !["office", "home"].includes(o.use)) throw new UsageError('--use must be "office" or "home"');
    switch (cmd) {
      case "size":
        return cmdSize(o, out);
      case "models":
        return cmdModels(o, out);
      case "config":
        return cmdConfig(o, out);
      case "check":
        return await cmdCheck(o, out, deps);
      case "hash":
        return await cmdHash(o, out, err);
      case "verify":
        return await cmdVerify(o, out);
      default:
        throw new UsageError(`Unknown command: ${cmd}. Run offline-ai-box --help.`);
    }
  } catch (e) {
    if (e instanceof UsageError || e instanceof RangeError) {
      err(`Error: ${e.message}`);
      return EXIT.usage;
    }
    err(`Error: ${e.message}`);
    return EXIT.unchecked;
  }
}

export { RULES };
