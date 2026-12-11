import { test } from "node:test";
import assert from "node:assert/strict";
import { classifyAddress, normalizeIp, sameIp } from "../src/address.js";
import { join } from "node:path";
import { collectListeners, detectFormat, isAiListener, judgeListeners, parseListeners, parseLsof, parseNetstat, parseNetstatUnix, parseSs, parseTasklist, splitHostPort, systemTools, UnreadableError } from "../src/listeners.js";
import { fixture } from "./helpers.js";

test("classifyAddress sorts addresses into all, loopback, lan and public", () => {
  assert.equal(classifyAddress("0.0.0.0"), "all");
  assert.equal(classifyAddress("::"), "all");
  assert.equal(classifyAddress("*"), "all");
  assert.equal(classifyAddress("127.0.0.53"), "loopback");
  assert.equal(classifyAddress("[::1]"), "loopback");
  assert.equal(classifyAddress("::ffff:127.0.0.1"), "loopback");
  assert.equal(classifyAddress("192.168.1.20"), "lan");
  assert.equal(classifyAddress("100.101.102.103"), "lan");
  assert.equal(classifyAddress("fe80::1%eth0"), "lan");
  assert.equal(classifyAddress("8.8.8.8"), "public");
  assert.throws(() => classifyAddress("box.local"), TypeError);
});

test("normalizeIp and sameIp ignore brackets, zones and IPv4-mapped prefixes", () => {
  assert.equal(normalizeIp("[FE80::1%eth0]"), "fe80::1");
  assert.equal(normalizeIp("not-an-ip"), "");
  assert.ok(sameIp("::ffff:192.168.1.20", "192.168.1.20"));
  assert.ok(!sameIp("192.168.1.20", "192.168.1.21"));
});

test("splitHostPort reads IPv4, bracketed IPv6, star and zone forms", () => {
  assert.deepEqual(splitHostPort("0.0.0.0:135"), { address: "0.0.0.0", port: 135 });
  assert.deepEqual(splitHostPort("[::]:0"), { address: "::", port: 0 });
  assert.deepEqual(splitHostPort("*:*"), { address: "*", port: 0 });
  assert.deepEqual(splitHostPort("127.0.0.53%lo:53"), { address: "127.0.0.53", port: 53, zone: "lo" });
  assert.equal(splitHostPort("garbage"), null);
});

test("parseNetstat keeps listening TCP rows and skips connections", () => {
  const list = parseNetstat(fixture("netstat-windows.txt"));
  assert.deepEqual(list.map((l) => `${l.address}:${l.port}/${l.pid}`), ["0.0.0.0:135/1100", "0.0.0.0:3000/5200", "127.0.0.1:11434/4120", "192.168.1.20:3000/5200", ":::135/1100", "::1:9931/6000"]);
  assert.ok(list.every((l) => l.proto === "tcp"));
});

test("parseNetstat works when Windows shows the state in another language", () => {
  const en = parseNetstat(fixture("netstat-windows.txt"));
  const de = parseNetstat(fixture("netstat-windows-de.txt"));
  assert.deepEqual(de, en);
});

test("parseNetstat includes UDP only when asked", () => {
  const list = parseNetstat(fixture("netstat-windows.txt"), { udp: true });
  assert.ok(list.some((l) => l.proto === "udp" && l.port === 5353));
});

test("parseTasklist maps PIDs to program names", () => {
  const names = parseTasklist(fixture("tasklist.csv"));
  assert.equal(names.get(4120), "ollama.exe");
  assert.equal(names.get(6000), "llama-server.exe");
});

test("parseSs reads ss output with and without process columns", () => {
  const list = parseSs(fixture("ss-linux.txt"));
  assert.deepEqual(list.map((l) => `${l.address}:${l.port}/${l.process}`), ["127.0.0.1:11434/ollama", "0.0.0.0:3000/docker-proxy", "127.0.0.53:53/null", ":::22/sshd", "127.0.0.1:9931/llama-server"]);
  assert.equal(parseSs(fixture("ss-linux.txt"), { udp: true }).filter((l) => l.proto === "udp").length, 1);
});

test("parseSs also reads output without the Netid column (ss -ltnp)", () => {
  const text = "State  Recv-Q Send-Q Local Address:Port Peer Address:Port Process\nLISTEN 0 4096 127.0.0.1:11434 0.0.0.0:* users:((\"ollama\",pid=812,fd=3))\n";
  assert.deepEqual(parseSs(text), [{ proto: "tcp", address: "127.0.0.1", port: 11434, pid: 812, process: "ollama" }]);
});

test("parseLsof reads macOS lsof, decodes names and skips connections", () => {
  const tcp = parseLsof(fixture("lsof-macos.txt"));
  assert.deepEqual(tcp.map((l) => `${l.process}@${l.address}:${l.port}`), ["ollama@127.0.0.1:11434", "com.docke@*:3000", "com.docke@*:3000", "LM Stud@192.168.1.20:1234"]);
  const udp = parseLsof(fixture("lsof-macos.txt"), { udp: true }).filter((l) => l.proto === "udp");
  assert.equal(udp.length, 1);
});

const WIN = { SystemRoot: "C:\\Windows" };
const NETSTAT_EXE = join("C:\\Windows", "System32", "netstat.exe");
const TASKLIST_EXE = join("C:\\Windows", "System32", "tasklist.exe");
const always = () => true;

test("systemTools uses full system paths, never PATH or the current folder", () => {
  assert.deepEqual(systemTools({ platform: "win32", env: WIN, exists: always }), { netstat: NETSTAT_EXE, tasklist: TASKLIST_EXE });
  assert.deepEqual(systemTools({ platform: "linux", exists: always }), { ss: "/usr/sbin/ss" });
  assert.deepEqual(systemTools({ platform: "linux", exists: (p) => p === "/usr/bin/ss" }), { ss: "/usr/bin/ss" });
  assert.deepEqual(systemTools({ platform: "darwin", exists: always }), { netstat: "/usr/sbin/netstat", lsof: "/usr/sbin/lsof" });
  assert.deepEqual(systemTools({ platform: "linux", exists: () => false }), { ss: null });
  for (const t of [systemTools({ platform: "win32", env: WIN, exists: always }), systemTools({ platform: "darwin", exists: always })]) {
    for (const p of Object.values(t)) assert.ok(/^([A-Z]:\\|\/)/.test(p), `${p} is a full path`);
  }
});

test("collectListeners runs netstat.exe and tasklist.exe by full path on Windows", async () => {
  const calls = [];
  const runner = async (cmd, args) => {
    calls.push([cmd, ...args].join(" "));
    return cmd === NETSTAT_EXE ? fixture("netstat-windows.txt") : fixture("tasklist.csv");
  };
  const r = await collectListeners({ platform: "win32", runner, env: WIN, exists: always });
  assert.deepEqual(calls, [`${NETSTAT_EXE} -ano`, `${TASKLIST_EXE} /FO CSV /NH`]);
  assert.equal(r.tool, "netstat");
  assert.deepEqual(r.unparsed, []);
  assert.equal(r.listeners.find((l) => l.port === 11434).process, "ollama.exe");
});

test("collectListeners still works when tasklist fails", async () => {
  const runner = async (cmd) => {
    if (cmd === TASKLIST_EXE) throw new Error("not allowed");
    return fixture("netstat-windows.txt");
  };
  const r = await collectListeners({ platform: "win32", runner, env: WIN, exists: always });
  assert.equal(r.listeners.find((l) => l.port === 11434).process, null);
});

test("collectListeners reads every user's sockets with netstat on macOS, names from lsof", async () => {
  const seen = [];
  const runner = async (cmd, args) => {
    seen.push(`${cmd} ${args.join(" ")}`);
    return cmd === "/usr/sbin/lsof" ? fixture("lsof-macos.txt") : fixture("netstat-macos.txt");
  };
  const mac = await collectListeners({ platform: "darwin", runner, exists: always });
  assert.deepEqual(seen, ["/usr/sbin/netstat -an -p tcp", "/usr/sbin/lsof -nP -iTCP -sTCP:LISTEN"]);
  assert.equal(mac.listeners.find((l) => l.port === 11434).address, "*", "netstat shows the every-interface socket lsof could not see");
  assert.equal(mac.listeners.find((l) => l.port === 1234).process, "LM Stud");
  assert.equal(mac.listeners.length, 6);
});

test("collectListeners runs ss by full path on Linux", async () => {
  const seen = [];
  const runner = async (cmd, args) => (seen.push(`${cmd} ${args.join(" ")}`), fixture("ss-linux.txt"));
  await collectListeners({ platform: "linux", runner, exists: (p) => p === "/usr/bin/ss" });
  await collectListeners({ platform: "linux", runner, exists: (p) => p === "/usr/bin/ss", udp: true });
  assert.deepEqual(seen, ["/usr/bin/ss -ltnp", "/usr/bin/ss -ltunp"]);
});

test("collectListeners reports a missing or failing system tool with code ENOTOOL", async () => {
  const runner = async () => {
    throw Object.assign(new Error("spawn ENOENT"), { code: "ENOENT" });
  };
  await assert.rejects(collectListeners({ platform: "linux", runner, exists: always }), (e) => e.code === "ENOTOOL" && /ss/.test(e.message));
  await assert.rejects(collectListeners({ platform: "linux", runner, exists: () => false }), (e) => e.code === "ENOTOOL" && /never taken from PATH/.test(e.message));
  await assert.rejects(collectListeners({ platform: "win32", runner, env: WIN, exists: () => false }), (e) => e.code === "ENOTOOL");
});

test("output that shows no socket rows is never read as 'nothing listens'", async () => {
  assert.throws(() => parseListeners(""), UnreadableError);
  assert.throws(() => parseListeners(fixture("garbage.txt")), UnreadableError);
  assert.throws(() => parseListeners("Active Connections\n\n  Proto  Local Address\n", { format: "netstat" }), UnreadableError);
  const runner = async () => "";
  await assert.rejects(collectListeners({ platform: "linux", runner, exists: always }), (e) => e.code === "EUNREADABLE");
});

test("detectFormat tells netstat (Windows), netstat (Linux, macOS), ss and lsof apart", () => {
  assert.equal(detectFormat(fixture("netstat-windows.txt")), "netstat");
  assert.equal(detectFormat(fixture("netstat-linux.txt")), "netstat-unix");
  assert.equal(detectFormat(fixture("netstat-macos.txt")), "netstat-unix");
  assert.equal(detectFormat(fixture("ss-linux.txt")), "ss");
  assert.equal(detectFormat(fixture("ss-scoped.txt")), "ss");
  assert.equal(detectFormat(fixture("lsof-macos.txt")), "lsof");
  assert.equal(detectFormat(fixture("garbage.txt")), null);
});

test("parseNetstatUnix reads Linux netstat -tlnp with lower-case tcp and PID/Program", () => {
  const list = parseNetstatUnix(fixture("netstat-linux.txt"));
  assert.deepEqual(list.map((l) => `${l.address}:${l.port}/${l.pid}/${l.process}`), ["0.0.0.0:11434/812/ollama", "127.0.0.1:9931/900/llama-server", ":::22/null/null"]);
  const f = judgeListeners(list);
  assert.equal(f.find((x) => x.listener.port === 11434).level, "fail");
});

test("parseNetstatUnix reads macOS netstat address.port forms, IPv6 and zones", () => {
  const list = parseNetstatUnix(fixture("netstat-macos.txt"));
  assert.deepEqual(list.map((l) => `${l.address}:${l.port}`), ["*:11434", "127.0.0.1:9931", "*:3000", "::1:8080", "fe80::1:49152", "192.168.1.20:1234"]);
  const f = judgeListeners(list);
  assert.equal(f.find((x) => x.listener.port === 49152).level, "ok", "fe80::1%lo0 is on the loopback interface");
  assert.equal(judgeListeners([{ proto: "tcp", address: "fe80::1", zone: "en0", port: 5, pid: null, process: "x" }])[0].level, "fail");
  assert.equal(parseNetstatUnix(fixture("netstat-macos.txt"), { udp: true }).filter((l) => l.proto === "udp").length, 1);
});

test("parseListeners reads scoped ss addresses and counts rows it cannot read", () => {
  const r = parseListeners(fixture("ss-scoped.txt"));
  assert.deepEqual(r.listeners.map((l) => `${l.address}:${l.port}`), ["fe80::1:11434", "192.168.1.20:3000", "*:8080", ":::9000"]);
  assert.deepEqual(r.unparsed, [6]);
  assert.deepEqual(splitHostPort("[fe80::1]%eth0:11434"), { address: "fe80::1", port: 11434, zone: "eth0" });
  assert.deepEqual(splitHostPort("*%eth0:8080"), { address: "*", port: 8080, zone: "eth0" });
});

test("judgeListeners fails every-card and unchosen addresses, allows loopback and the chosen one", () => {
  const list = parseNetstat(fixture("netstat-windows.txt")).map((l) => ({ ...l, process: parseTasklist(fixture("tasklist.csv")).get(l.pid) ?? null }));
  const f = judgeListeners(list, { allow: ["192.168.1.20"] });
  const by = (port, address) => f.find((x) => x.listener.port === port && x.listener.address === address);
  assert.equal(by(3000, "0.0.0.0").level, "fail");
  assert.match(by(3000, "0.0.0.0").message, /every network card.*Open WebUI/);
  assert.equal(by(3000, "192.168.1.20").level, "ok");
  assert.equal(by(11434, "127.0.0.1").level, "ok");
  assert.equal(by(135, "0.0.0.0").level, "fail");
  assert.equal(f[0].level, "fail", "failures come first");
  assert.ok(f[0].ai, "AI failures come before other failures");
});

test("judgeListeners warns when Ollama is open on the chosen LAN address", () => {
  const f = judgeListeners([{ proto: "tcp", address: "192.168.1.20", port: 11434, pid: 1, process: "ollama" }], { allow: ["192.168.1.20"] });
  assert.equal(f[0].level, "warn");
  assert.match(f[0].message, /no password/);
});

test("judgeListeners fails a LAN address that was not chosen", () => {
  const f = judgeListeners([{ proto: "tcp", address: "10.0.0.5", port: 1234, pid: 1, process: "lms" }], { allow: ["192.168.1.20"] });
  assert.equal(f[0].level, "fail");
  assert.match(f[0].message, /not chosen \(lan\)/);
});

test("judgeListeners --only-ai and --ignore-port narrow the check", () => {
  const names = parseTasklist(fixture("tasklist.csv"));
  const list = parseNetstat(fixture("netstat-windows.txt")).map((l) => ({ ...l, process: names.get(l.pid) ?? null }));
  const onlyAi = judgeListeners(list, { onlyAi: true });
  assert.ok(onlyAi.every((x) => x.ai || x.listener.process === null), "unknown programs stay in");
  assert.ok(!onlyAi.some((x) => x.listener.port === 135));
  const ignored = judgeListeners(list, { ignorePorts: [135] });
  assert.ok(!ignored.some((x) => x.listener.port === 135));
});

test("isAiListener knows AI tools by port or by program name", () => {
  assert.ok(isAiListener({ port: 11434, process: null }));
  assert.ok(isAiListener({ port: 5555, process: "C:\\Tools\\llama-server.exe" }));
  assert.ok(isAiListener({ port: 5555, process: "LM Studio" }));
  assert.ok(!isAiListener({ port: 135, process: "svchost.exe" }));
});

test("--only-ai keeps container port forwarders and unknown programs: the chat page can be on any port", () => {
  const list = [
    { proto: "tcp", address: "0.0.0.0", port: 8443, pid: 1, process: "docker-proxy" },
    { proto: "tcp", address: "0.0.0.0", port: 4000, pid: 2, process: null },
    { proto: "tcp", address: "0.0.0.0", port: 135, pid: 3, process: "svchost.exe" },
  ];
  const ports = judgeListeners(list, { onlyAi: true }).map((x) => x.listener.port);
  assert.deepEqual(ports.sort(), [4000, 8443]);
});

test("judgeListeners warns about llama-server and LM Studio on the chosen address, not only Ollama", () => {
  const allow = ["192.168.1.20"];
  const llama = judgeListeners([{ proto: "tcp", address: "192.168.1.20", port: 9931, pid: 1, process: "llama-server" }], { allow });
  assert.equal(llama[0].level, "warn");
  assert.match(llama[0].message, /--api-key or LLAMA_API_KEY/);
  const lms = judgeListeners([{ proto: "tcp", address: "192.168.1.20", port: 1234, pid: 1, process: "LM Studio" }], { allow });
  assert.equal(lms[0].level, "warn");
  assert.match(lms[0].message, /Require Authentication/);
  const page = judgeListeners([{ proto: "tcp", address: "192.168.1.20", port: 3000, pid: 1, process: "docker-proxy", container: { name: "webui", image: "ghcr.io/open-webui/open-webui:v0.14.0" } }], { allow });
  assert.equal(page[0].level, "ok", "the chat page has its own accounts");
  const unknown = judgeListeners([{ proto: "tcp", address: "192.168.1.20", port: 3000, pid: 1, process: "docker-proxy" }], { allow });
  assert.equal(unknown[0].level, "warn", "an unidentified container port is never a silent ok");
  const vllm = judgeListeners([{ proto: "tcp", address: "192.168.1.20", port: 8000, pid: 1, process: "python3" }], { allow });
  assert.equal(vllm[0].level, "warn");
  assert.ok(vllm[0].ai, "port 8000 is an AI candidate whatever the program");
  const web = judgeListeners([{ proto: "tcp", address: "192.168.1.20", port: 8443, pid: 1, process: "docker-proxy", container: { name: "web", image: "nginx:1.27" } }], { allow });
  assert.equal(web[0].level, "ok");
});

test("normalizeIp writes every IPv6 address in one form, so a chosen address matches its socket", () => {
  assert.equal(normalizeIp("2001:DB8:0::10"), "2001:db8::10");
  assert.equal(normalizeIp("2001:0db8:0000:0000:0000:0000:0000:0010"), "2001:db8::10");
  assert.equal(normalizeIp("[2001:db8::10]"), "2001:db8::10");
  assert.equal(normalizeIp("FE80::1%eth0"), "fe80::1");
  assert.ok(sameIp("2001:DB8:0::10", "[2001:db8::10]"));
  const f = judgeListeners([{ proto: "tcp", address: "2001:db8::10", port: 3000, pid: null, process: null }], { allow: ["2001:DB8:0::10"] });
  assert.equal(f[0].level, "ok");
});
