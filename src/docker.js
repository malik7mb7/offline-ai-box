// Docker can publish ports in ways a socket list does not show, and before Docker Engine 28.0.0
// other machines on the same network could reach ports published on 127.0.0.1
// (https://docs.docker.com/engine/release-notes/28/, "Port publishing in bridge networks").
// This module finds out whether Docker runs here and which version, without the network.

import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { classifyAddress, normalizeIp, sameIp } from "./address.js";
import { isContainerProxy, runTool } from "./listeners.js";

export const MIN_DOCKER = "28.0.0";
const SOURCE = "https://docs.docker.com/engine/release-notes/28/";

function dockerBinary({ platform, env, exists }) {
  const list =
    platform === "win32"
      ? [join(env.ProgramFiles || "C:\\Program Files", "Docker", "Docker", "resources", "bin", "docker.exe")]
      : platform === "darwin"
        ? ["/usr/local/bin/docker", "/opt/homebrew/bin/docker", "/Applications/Docker.app/Contents/Resources/bin/docker"]
        : ["/usr/bin/docker", "/usr/local/bin/docker", "/snap/bin/docker"]; // Podman is not looked for.
  return list.find((p) => exists(p)) ?? null;
}

/** { running, version } — running from the Docker socket or pipe, version from `docker version`. */
export async function detectDocker({ platform = process.platform, env = process.env, exists = existsSync, runner = runTool, home = homedir() } = {}) {
  const sockets = platform === "win32" ? ["\\\\.\\pipe\\docker_engine", "\\\\.\\pipe\\dockerDesktopLinuxEngine"] : ["/var/run/docker.sock", join(home, ".docker", "run", "docker.sock")];
  const running = sockets.some((s) => {
    try {
      return exists(s);
    } catch {
      return false;
    }
  });
  if (!running) return { running: false, version: null };
  const bin = dockerBinary({ platform, env, exists });
  if (!bin) return { running, version: null };
  try {
    const out = (await runner(bin, ["version", "--format", "{{.Server.Version}}"])).trim();
    return { running, version: /^\d+\.\d+/.test(out) ? out : null };
  } catch {
    return { running, version: null };
  }
}

/**
 * Ask Docker which containers publish which ports: `docker ps --format "{{json .}}"`, by full path,
 * with a short timeout. Returns [{ name, image, ports: [{ hostIp, from, to, proto }] }], or null when
 * Docker cannot be asked (not installed, no permission, timeout).
 */
export async function listContainers({ platform = process.platform, env = process.env, exists = existsSync, runner = runTool } = {}) {
  const bin = dockerBinary({ platform, env, exists });
  if (!bin) return null;
  let out;
  try {
    out = await runner(bin, ["ps", "--no-trunc", "--format", "{{json .}}"], { timeout: 10_000 });
  } catch {
    return null;
  }
  return parseDockerPs(out);
}

/** Parse `docker ps --format "{{json .}}"` lines. Returns null when no line is understood but there is output. */
export function parseDockerPs(text) {
  const list = [];
  let bad = 0;
  for (const line of String(text).split(/\r?\n/)) {
    if (!line.trim()) continue;
    let j;
    try {
      j = JSON.parse(line);
    } catch {
      bad++;
      continue;
    }
    list.push({ name: String(j.Names ?? j.ID ?? "?").split(",")[0], image: String(j.Image ?? ""), ports: parsePorts(j.Ports ?? "") });
  }
  return bad && !list.length ? null : list;
}

/** "0.0.0.0:3000->8080/tcp, [::]:3000->8080/tcp, 10.1.1.149:8000-8001->8000-8001/tcp" -> mappings. */
export function parsePorts(text) {
  const out = [];
  for (const part of String(text).split(",")) {
    const m = part.trim().match(/^(?:(.*):)?(\d+)(?:-(\d+))?->\d+(?:-\d+)?\/(tcp|udp|sctp)$/);
    if (!m) continue; // exposed but not published, like "11434/tcp"
    const hostIp = m[1] === undefined || m[1] === "" ? "0.0.0.0" : normalizeIp(m[1]) || m[1].replace(/^\[|\]$/g, "");
    out.push({ hostIp, from: Number(m[2]), to: Number(m[3] ?? m[2]), proto: m[4] });
  }
  return out;
}

function sameHost(a, b) {
  const kind = (x) => {
    try {
      return classifyAddress(x);
    } catch {
      return null;
    }
  };
  return sameIp(a, b) || (kind(a) === "all" && kind(b) === "all");
}

/** Add { container: { name, image } } to listeners that a container publishes. */
export function attachContainers(listeners, containers) {
  if (!containers) return listeners;
  return listeners.map((l) => {
    for (const c of containers) {
      if (c.ports.some((p) => p.proto === l.proto && l.port >= p.from && l.port <= p.to && sameHost(p.hostIp, l.address))) return { ...l, container: { name: c.name, image: c.image } };
    }
    return l;
  });
}

/** Compare "28.0.1" style versions. Returns -1, 0 or 1. */
export function compareVersions(a, b) {
  const pa = String(a).split(/[.-]/).map((x) => parseInt(x, 10) || 0);
  const pb = String(b).split(/[.-]/).map((x) => parseInt(x, 10) || 0);
  for (let i = 0; i < 3; i++) if ((pa[i] ?? 0) !== (pb[i] ?? 0)) return (pa[i] ?? 0) < (pb[i] ?? 0) ? -1 : 1;
  return 0;
}

/** Findings about Docker: old version, and published ports the socket list may not show. */
export function judgeDocker({ running, version }, listeners = null) {
  if (!running) return [];
  const f = [];
  if (!version) f.push({ level: "warn", key: "docker", message: `Docker is running, but its version could not be read. Docker Engine before ${MIN_DOCKER} let other machines on the network reach ports published on 127.0.0.1.`, source: SOURCE });
  else if (compareVersions(version, MIN_DOCKER) < 0) f.push({ level: "fail", key: "docker", message: `Docker Engine ${version} is older than ${MIN_DOCKER}: other machines on the same network can reach ports it publishes on 127.0.0.1. Update Docker.`, source: SOURCE });
  else f.push({ level: "ok", key: "docker", message: `Docker Engine ${version}.`, source: SOURCE });
  if (listeners && !listeners.some(isContainerProxy)) {
    f.push({ level: "warn", key: "docker-proxy", message: "Docker is running, but no docker-proxy socket was seen (or program names could not be read). Ports Docker publishes with firewall rules only do not show as sockets, and this check reads sockets, not firewall rules. Read the PORTS column of `docker ps`.", source: "https://docs.docker.com/engine/network/packet-filtering-firewalls/" });
  }
  return f;
}
