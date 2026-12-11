// Listening sockets: read them with the operating system's own tool, parse the output, and
// judge every socket against the interfaces the box is allowed to listen on.
//
// Windows: %SystemRoot%\System32\netstat.exe -ano (+ tasklist.exe for names).
// Linux: ss -ltnp from /usr/sbin or /usr/bin. macOS: /usr/sbin/netstat -an (all users' sockets;
// lsof adds names where it can). Programs run by full path, with fixed arguments and no shell,
// so a program with the same name in the current folder or on PATH is never run.
//
// Output that cannot be read is never taken as "nothing listens": the caller gets an error.

import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { classifyAddress, normalizeIp, sameIp } from "./address.js";

/** Ports that local AI tools use by default or in their official examples. */
export const AI_PORTS = new Map([
  [11434, "Ollama API, no authentication"],
  [9931, "llama.cpp llama-server, default port"],
  [8080, "llama-server in Docker examples, or Open WebUI inside its container"],
  [3000, "Open WebUI, as published in its Docker examples"],
  [1234, "LM Studio server, common port"],
  [8000, "vLLM and other OpenAI-compatible servers, common port"],
]);

/** Container images of local AI servers. Their APIs have no password unless one is set. */
export const AI_IMAGE = /(^|\/)(ollama|open-webui|llama\.cpp|llama-cpp|llamacpp|llama-cpp-python|vllm-openai|vllm|localai|local-ai|lmstudio|lm-studio|text-generation-inference|tgi|anythingllm|jan|koboldcpp|tabbyapi|sglang)([:@/-]|$)/i;
/** AI images that are a chat page with its own accounts, not an open API. */
const CHAT_PAGE_IMAGE = /(^|\/)(open-webui|anythingllm)([:@/-]|$)/i;

const AI_PROCESS = /(^|[\\/])(ollama|ollama app|llama-server|llama_server|lms|lm studio|lm-studio|open-webui|open_webui|jan|anythingllm)(\.exe)?$/i;
// Programs that forward published container ports. What they forward could be the chat page.
const CONTAINER_PROXY = /(^|[\\/])(docker-proxy|com\.docke|com\.docker\.backend|com\.docker\.vpnkit|vpnkit|wslrelay|rootlesskit|rootlessport|slirp4netns|pasta|gvproxy|conmon)(\.exe)?$/i;

/** Which local AI tool has no password of its own when reachable from the network. */
function noPasswordTool(l) {
  const p = l.process ?? "";
  const img = l.container?.image ?? "";
  if (img) {
    if (CHAT_PAGE_IMAGE.test(img)) return null;
    if (/(^|\/)ollama([:@/-]|$)/i.test(img)) return `container ${l.container.name} runs the Ollama API (image ${img}), which has no password`;
    if (/llama[.-]?cpp/i.test(img)) return `container ${l.container.name} runs llama-server (image ${img}), which has no password unless it was started with --api-key or LLAMA_API_KEY`;
    if (AI_IMAGE.test(img)) return `container ${l.container.name} runs a local AI server (image ${img}) that has no password unless one was set`;
    return null;
  }
  if (l.port === 11434 || /ollama/i.test(p)) return "the Ollama API has no password";
  if (l.port === 9931 || /llama[-_]server/i.test(p)) return "llama-server has no password unless it was started with --api-key or LLAMA_API_KEY";
  if (l.port === 1234 || /(^|[\\/])(lms|lm studio|lm-studio)/i.test(p)) return 'LM Studio has no password unless "Require Authentication" is on in its server settings';
  if (l.port === 8000) return "port 8000 is where vLLM and other OpenAI-compatible servers listen, and they have no password unless an API key was set";
  return null;
}

/** Split "host:port", "[v6]:port", "[v6]%zone:port", "host%zone:port" or "*:port". Returns { address, port } or null. */
export function splitHostPort(text) {
  const s = String(text ?? "").trim();
  const m = s.match(/^\[([^\]]+)\](?:%[^:\s]+)?:(\d+|\*)$/) ?? s.match(/^(.*):(\d+|\*)$/);
  if (!m) return null;
  const port = m[2] === "*" ? 0 : Number(m[2]);
  const zone = (s.match(/\]%([^:\s]+):/) ?? m[1].match(/%(.+)$/))?.[1];
  const host = m[1].replace(/%.*$/, "");
  const address = host === "*" ? "*" : normalizeIp(host);
  if (!address || port > 65535) return null;
  return zone ? { address, port, zone } : { address, port };
}

/** A link-local address on the loopback interface (fe80::1%lo0) is reachable only from this machine. */
const LOOPBACK_ZONE = /^lo\d*$/i;

/** BSD/macOS netstat writes "address.port" (127.0.0.1.11434, *.3000, ::1.11434). */
export function splitDotPort(text) {
  const m = String(text ?? "").trim().match(/^(.+)\.(\d+|\*)$/);
  if (!m) return null;
  const zone = m[1].match(/%(.+)$/)?.[1];
  const host = m[1].replace(/%.*$/, "");
  const address = host === "*" ? "*" : normalizeIp(host);
  const port = m[2] === "*" ? 0 : Number(m[2]);
  if (!address || port > 65535) return null;
  return zone ? { address, port, zone } : { address, port };
}

function newStats() {
  return { rows: 0, unparsed: [] };
}

/**
 * Parse `netstat -ano` from Windows. A TCP row whose foreign address is 0.0.0.0:0 or [::]:0
 * is listening; this works whatever language Windows shows the state column in.
 */
export function parseNetstat(text, { udp = false, stats = newStats() } = {}) {
  const out = [];
  String(text).split(/\r?\n/).forEach((line, i) => {
    const t = line.trim().split(/\s+/);
    if (t[0] !== "TCP" && t[0] !== "UDP") return;
    stats.rows++;
    const local = splitHostPort(t[1]);
    const pid = Number(t[t.length - 1]);
    if (t[0] === "TCP") {
      const foreign = splitHostPort(t[2]);
      if (!local || !foreign || t.length < 5 || !Number.isInteger(pid)) return stats.unparsed.push(i + 1);
      if (foreign.port !== 0 || (foreign.address !== "*" && !/^(0\.0\.0\.0|::)$/.test(foreign.address))) return;
      out.push({ proto: "tcp", address: local.address, port: local.port, pid: pid || null, process: null });
    } else {
      if (!local || t.length < 4 || !Number.isInteger(pid)) return stats.unparsed.push(i + 1);
      if (udp) out.push({ proto: "udp", address: local.address, port: local.port, pid: pid || null, process: null });
    }
  });
  return out;
}

/**
 * Parse netstat from Linux (`netstat -tlnp`, "host:port", PID/Program column) or macOS/BSD
 * (`netstat -an -p tcp`, "host.port"). Protocol names are lower case: tcp, tcp4, tcp6, tcp46, udp...
 */
export function parseNetstatUnix(text, { udp = false, stats = newStats() } = {}) {
  const out = [];
  String(text).split(/\r?\n/).forEach((line, i) => {
    const t = line.trim().split(/\s+/);
    const proto = t[0]?.match(/^(tcp|udp)(4|6|46)?$/);
    if (!proto) return;
    stats.rows++;
    const local = splitHostPort(t[3]) ?? splitDotPort(t[3]);
    if (!local || t.length < 5) return stats.unparsed.push(i + 1);
    if (proto[1] === "tcp" && t[5] !== "LISTEN") return;
    if (proto[1] === "udp" && !udp) return;
    const pp = t.find((x, k) => k >= 5 && /^\d+\/\S+$/.test(x));
    out.push({ proto: proto[1], address: local.address, port: local.port, ...(local.zone && { zone: local.zone }), pid: pp ? Number(pp.split("/")[0]) : null, process: pp ? pp.slice(pp.indexOf("/") + 1) : null });
  });
  return out;
}

/** Parse `tasklist /FO CSV /NH` into a Map of pid -> image name. */
export function parseTasklist(text) {
  const map = new Map();
  for (const line of String(text).split(/\r?\n/)) {
    const m = line.match(/^"([^"]*)","(\d+)"/);
    if (m) map.set(Number(m[2]), m[1]);
  }
  return map;
}

const SS_NETIDS = /^(tcp|udp|raw|u_str|u_dgr|u_seq|nl|p_raw|p_dgr|mptcp|sctp|dccp|tipc|xdp|v_str|v_dgr)$/i;

/** Parse `ss -ltnp` (or `ss -ltunp`) from Linux. The process column needs root for other users' sockets. */
export function parseSs(text, { udp = false, stats = newStats() } = {}) {
  const out = [];
  String(text).split(/\r?\n/).forEach((line, i) => {
    let t = line.trim().split(/\s+/);
    if (!t[0] || /^(State|Netid)$/i.test(t[0])) return;
    let proto = "tcp";
    if (SS_NETIDS.test(t[0])) {
      proto = t[0].toLowerCase();
      t = t.slice(1);
    }
    if (!/^[A-Z][A-Z0-9-]+$/.test(t[0] ?? "")) return; // not a socket row
    stats.rows++;
    const local = splitHostPort(t[3]);
    if (!local || t.length < 5) return stats.unparsed.push(i + 1);
    if (proto !== "tcp" && proto !== "udp") return;
    if (proto === "udp" && !udp) return;
    if (proto === "tcp" && t[0] !== "LISTEN") return;
    const rest = t.slice(5).join(" ");
    const proc = rest.match(/\("([^"]+)",pid=(\d+)/);
    out.push({ proto, address: local.address, port: local.port, ...(local.zone && { zone: local.zone }), pid: proc ? Number(proc[2]) : null, process: proc ? proc[1] : null });
  });
  return out;
}

/** Parse `lsof -nP -iTCP -sTCP:LISTEN` (and `lsof -nP -iUDP`). Without root lsof shows only your own sockets. */
export function parseLsof(text, { udp = false, stats = newStats() } = {}) {
  const out = [];
  String(text).split(/\r?\n/).forEach((line, i) => {
    const t = line.trim().split(/\s+/);
    if (t.length < 9 || t[0] === "COMMAND") return;
    const node = t[7];
    if (node !== "TCP" && node !== "UDP") return;
    stats.rows++;
    const name = t[8];
    if (name.includes("->")) return; // a connection, not a listener
    const local = splitHostPort(name);
    if (!local) return stats.unparsed.push(i + 1);
    if (node === "UDP" && !udp) return;
    if (node === "TCP" && !/\(LISTEN\)/.test(t.slice(9).join(" "))) return;
    out.push({ proto: node.toLowerCase(), address: local.address, port: local.port, pid: Number(t[1]) || null, process: t[0].replace(/\\x20/g, " ") });
  });
  return out;
}

const PARSERS = { netstat: parseNetstat, "netstat-unix": parseNetstatUnix, ss: parseSs, lsof: parseLsof };
export const FORMATS = Object.keys(PARSERS);

/** Guess which tool wrote the text. Returns a key of FORMATS or null. */
export function detectFormat(text) {
  const s = String(text);
  if (/^COMMAND\s+PID\s/m.test(s)) return "lsof";
  if (/^\s*(TCP|UDP)\s+\S/m.test(s)) return "netstat";
  if (/^(Netid|State)\s+Recv-Q/m.test(s) || /^(?:(?:tcp|udp)\s+)?(LISTEN|UNCONN|ESTAB)\s+\d/m.test(s)) return "ss";
  if (/^(tcp|udp)(4|6|46)?\s+\d+\s+\d+\s/m.test(s)) return "netstat-unix";
  return null;
}

export class UnreadableError extends Error {
  constructor(message) {
    super(message);
    this.name = "UnreadableError";
    this.code = "EUNREADABLE";
  }
}

/**
 * Parse saved or live output. Returns { format, listeners, rows, unparsed }.
 * Throws UnreadableError when the text has no socket rows at all: empty or unknown output is
 * never the same as "nothing listens".
 */
export function parseListeners(text, { format = null, udp = false } = {}) {
  const f = format ?? detectFormat(text);
  if (f !== null && !PARSERS[f]) throw new TypeError(`Unknown format "${format}". Use: ${FORMATS.join(", ")}`);
  if (!f) throw new UnreadableError("The socket list was not understood: it is not netstat, ss or lsof output.");
  const stats = newStats();
  const listeners = PARSERS[f](text, { udp, stats });
  if (stats.rows === 0) throw new UnreadableError(`The ${f} output has no socket rows, so it cannot show what listens.`);
  return { format: f, listeners, rows: stats.rows, unparsed: stats.unparsed };
}

/** Remove exact duplicates (lsof lists a socket once per process that shares it). */
export function dedupe(list) {
  const seen = new Set();
  return list.filter((l) => {
    const key = `${l.proto}|${l.address}|${l.port}|${l.pid}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** Full paths of the system tools, never looked up in the current folder or on PATH. */
export function systemTools({ platform = process.platform, env = process.env, exists = existsSync } = {}) {
  const first = (list) => list.find((p) => exists(p)) ?? null;
  if (platform === "win32") {
    const sys = join(env.SystemRoot || env.windir || "C:\\Windows", "System32");
    return { netstat: first([join(sys, "netstat.exe")]), tasklist: first([join(sys, "tasklist.exe")]) };
  }
  if (platform === "darwin") return { netstat: first(["/usr/sbin/netstat"]), lsof: first(["/usr/sbin/lsof"]) };
  return { ss: first(["/usr/sbin/ss", "/usr/bin/ss", "/sbin/ss", "/bin/ss"]) };
}

export function runTool(cmd, args, { timeout = 30_000 } = {}) {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, { windowsHide: true, maxBuffer: 16 * 1024 * 1024, timeout }, (err, stdout) => {
      // lsof exits 1 when it finds nothing; its output is still valid.
      if (err && !(/lsof$/.test(cmd) && err.code === 1)) return reject(err);
      resolve(String(stdout ?? ""));
    });
  });
}

function notool(name, why) {
  const err = new Error(`Could not read the listening sockets with ${name}: ${why}`);
  err.code = "ENOTOOL";
  return err;
}

/**
 * Read the listening sockets of this machine. Returns { tool, listeners, unparsed }.
 * `runner(cmd, args)` and `exists(path)` can be replaced in tests.
 * Throws ENOTOOL when the system tool is missing or fails, EUNREADABLE when its output is not understood.
 */
export async function collectListeners({ platform = process.platform, udp = false, runner = runTool, exists = existsSync, env = process.env } = {}) {
  const tools = systemTools({ platform, env, exists });
  const read = async (name, path, args) => {
    if (!path) throw notool(name, "not found in the system folders (it is never taken from PATH or the current folder)");
    try {
      return await runner(path, args);
    } catch (e) {
      throw notool(name, e.message);
    }
  };
  if (platform === "win32") {
    const r = parseListeners(await read("netstat", tools.netstat, ["-ano"]), { format: "netstat", udp });
    let names = new Map();
    if (tools.tasklist) {
      try {
        names = parseTasklist(await runner(tools.tasklist, ["/FO", "CSV", "/NH"]));
      } catch {
        /* names are optional */
      }
    }
    return { tool: "netstat", listeners: dedupe(r.listeners.map((l) => ({ ...l, process: names.get(l.pid) ?? null }))), unparsed: r.unparsed };
  }
  if (platform === "darwin") {
    const r = parseListeners(await read("netstat", tools.netstat, ["-an", "-p", "tcp"]), { format: "netstat-unix" });
    let list = r.listeners;
    const unparsed = [...r.unparsed];
    if (udp) {
      const u = parseListeners(await read("netstat", tools.netstat, ["-an", "-p", "udp"]), { format: "netstat-unix", udp: true });
      list = list.concat(u.listeners);
      unparsed.push(...u.unparsed);
    }
    // Names from lsof: without root only your own programs are named; the sockets come from netstat.
    if (tools.lsof) {
      try {
        const named = parseLsof(await runner(tools.lsof, ["-nP", "-iTCP", "-sTCP:LISTEN"]));
        list = list.map((l) => {
          const n = named.find((x) => x.port === l.port && (x.address === l.address || sameIp(x.address, l.address)));
          return n ? { ...l, pid: n.pid, process: n.process } : l;
        });
      } catch {
        /* names are optional */
      }
    }
    return { tool: "netstat", listeners: dedupe(list), unparsed };
  }
  const r = parseListeners(await read("ss", tools.ss, [udp ? "-ltunp" : "-ltnp"]), { format: "ss", udp });
  return { tool: "ss", listeners: dedupe(r.listeners), unparsed: r.unparsed };
}

/** True when a socket belongs to a known local AI tool: by port, program name or container image. */
export function isAiListener(l) {
  return AI_PORTS.has(l.port) || (l.process ? AI_PROCESS.test(l.process) : false) || (l.container ? AI_IMAGE.test(l.container.image) : false);
}

/** True for programs that forward container ports (Docker, Podman, WSL). */
export function isContainerProxy(l) {
  return l.process ? CONTAINER_PROXY.test(l.process) : false;
}

/**
 * Judge listeners. `allow` lists the extra addresses the box may listen on (its LAN address);
 * loopback is always allowed. `onlyAi` keeps AI tools, container port forwarders (the chat page
 * may be behind one, on any port) and sockets whose program is unknown.
 * Returns findings, each { level: "fail"|"warn"|"ok", listener, ai, message }.
 */
export function judgeListeners(list, { allow = [], onlyAi = false, ignorePorts = [] } = {}) {
  const findings = [];
  for (const l of list) {
    if (ignorePorts.includes(l.port)) continue;
    const ai = isAiListener(l);
    if (onlyAi && !ai && !(isContainerProxy(l) && !l.container) && l.process) continue;
    const where = `${l.proto.toUpperCase()} ${l.address.includes(":") ? `[${l.address}]` : l.address}:${l.port}`;
    const prog = l.process ? `${l.process}${l.pid ? ` (PID ${l.pid})` : ""}` : l.pid ? `PID ${l.pid}` : "unknown program";
    const who = l.container ? `${prog} for container ${l.container.name} (${l.container.image})` : prog;
    const what = AI_PORTS.get(l.port);
    const label = what ? `; port ${l.port} is the ${what}` : "";
    let kind;
    try {
      kind = classifyAddress(l.address);
    } catch {
      findings.push({ level: "warn", listener: l, ai, message: `${where} ${who}: address not understood` });
      continue;
    }
    if (kind === "loopback" || (kind === "lan" && l.zone && LOOPBACK_ZONE.test(l.zone) && l.address.startsWith("fe80:"))) {
      findings.push({ level: "ok", listener: l, ai, message: `${where} ${who}: this machine only` });
    } else if (allow.some((a) => sameIp(a, l.address))) {
      const nopw = noPasswordTool(l);
      if (nopw) findings.push({ level: "warn", listener: l, ai, message: `${where} ${who}: ${nopw}, so everyone on this network can use it. Keep it on 127.0.0.1 and share only the chat page.` });
      else if (isContainerProxy(l) && !l.container) findings.push({ level: "warn", listener: l, ai: true, message: `${where} ${who}: a container port whose container could not be identified (Docker could not be asked). Check it with "docker ps": an AI server's API there would have no password.` });
      else findings.push({ level: "ok", listener: l, ai, message: `${where} ${who}: the chosen network address` });
    } else if (kind === "all") {
      findings.push({ level: "fail", listener: l, ai, message: `${where} ${who}: listens on every network card${label}. Bind it to 127.0.0.1${allow.length ? ` or ${allow.join(", ")}` : ""}.` });
    } else {
      findings.push({ level: "fail", listener: l, ai, message: `${where} ${who}: listens on an address that was not chosen (${kind})${label}.` });
    }
  }
  const order = { fail: 0, warn: 1, ok: 2 };
  return findings.sort((a, b) => order[a.level] - order[b.level] || Number(b.ai) - Number(a.ai) || a.listener.port - b.listener.port);
}
