import { test } from "node:test";
import assert from "node:assert/strict";
import { attachContainers, compareVersions, detectDocker, judgeDocker, listContainers, parseDockerPs, parsePorts } from "../src/docker.js";
import { judgeListeners } from "../src/listeners.js";
import { fixture } from "./helpers.js";

test("compareVersions orders Docker versions", () => {
  assert.equal(compareVersions("27.5.1", "28.0.0"), -1);
  assert.equal(compareVersions("28.0.0", "28.0.0"), 0);
  assert.equal(compareVersions("28.3.1", "28.0.0"), 1);
  assert.equal(compareVersions("29.0.0-rc.1", "28.0.0"), 1);
});

test("detectDocker reads the version only when the Docker socket exists, by full path", async () => {
  const calls = [];
  const runner = async (cmd, args) => (calls.push(`${cmd} ${args.join(" ")}`), "28.1.1\n");
  const none = await detectDocker({ platform: "linux", exists: () => false, runner });
  assert.deepEqual(none, { running: false, version: null });
  const on = await detectDocker({ platform: "linux", exists: (p) => p === "/var/run/docker.sock" || p === "/usr/bin/docker", runner, home: "/home/maya" });
  assert.deepEqual(on, { running: true, version: "28.1.1" });
  assert.deepEqual(calls, ["/usr/bin/docker version --format {{.Server.Version}}"]);
  const noBin = await detectDocker({ platform: "linux", exists: (p) => p === "/var/run/docker.sock", runner });
  assert.deepEqual(noBin, { running: true, version: null });
});

test("judgeDocker: nothing when Docker is not running", () => {
  assert.deepEqual(judgeDocker({ running: false, version: null }, []), []);
});

test("parsePorts reads host IPs, IPv6, ranges, and skips unpublished ports", () => {
  assert.deepEqual(parsePorts("10.1.1.149:11437->11434/tcp"), [{ hostIp: "10.1.1.149", from: 11437, to: 11437, proto: "tcp" }]);
  assert.deepEqual(parsePorts("0.0.0.0:8081->8080/tcp, [::]:8081->8080/tcp").map((p) => p.hostIp), ["0.0.0.0", "::"]);
  assert.deepEqual(parsePorts(":::8000->8000/tcp")[0].hostIp, "::");
  assert.deepEqual(parsePorts("192.168.1.20:8443-8444->443-444/tcp, 80/tcp"), [{ hostIp: "192.168.1.20", from: 8443, to: 8444, proto: "tcp" }]);
  assert.deepEqual(parsePorts(""), []);
});

test("parseDockerPs reads one JSON object per line; unreadable output is null", () => {
  const list = parseDockerPs(fixture("docker-ps.jsonl"));
  assert.deepEqual(list.map((c) => c.name), ["lan", "offline-ai-box-open-webui-1", "llama", "web", "vllm"]);
  assert.equal(parseDockerPs("permission denied while trying to connect"), null);
  assert.deepEqual(parseDockerPs(""), []);
});

test("attachContainers matches listeners by address, port and protocol", () => {
  const c = parseDockerPs(fixture("docker-ps.jsonl"));
  const l = attachContainers(
    [
      { proto: "tcp", address: "10.1.1.149", port: 11437, pid: 1, process: "docker-proxy" },
      { proto: "tcp", address: "0.0.0.0", port: 8081, pid: 2, process: "docker-proxy" },
      { proto: "tcp", address: "::", port: 8081, pid: 3, process: "docker-proxy" },
      { proto: "tcp", address: "192.168.1.20", port: 8444, pid: 4, process: "docker-proxy" },
      { proto: "tcp", address: "10.1.1.150", port: 11437, pid: 5, process: "docker-proxy" },
      { proto: "udp", address: "10.1.1.149", port: 11437, pid: 6, process: "docker-proxy" },
    ],
    c,
  );
  assert.deepEqual(l.map((x) => x.container?.name ?? null), ["lan", "llama", "llama", "web", null, null]);
  assert.deepEqual(attachContainers([{ port: 1 }], null), [{ port: 1 }]);
  const f = judgeListeners(l.slice(0, 2), { allow: ["10.1.1.149"] });
  assert.equal(f.find((x) => x.listener.port === 8081).level, "fail");
  assert.match(f.find((x) => x.listener.port === 8081).message, /container llama \(ghcr\.io\/ggml-org\/llama\.cpp:server\)/);
});

test("listContainers runs docker by full path with a timeout, and is null when Docker cannot be asked", async () => {
  const calls = [];
  const runner = async (cmd, args, opts) => (calls.push([cmd, args.join(" "), opts.timeout]), fixture("docker-ps.jsonl"));
  const list = await listContainers({ platform: "linux", exists: (p) => p === "/usr/bin/docker", runner });
  assert.equal(list.length, 5);
  assert.deepEqual(calls, [["/usr/bin/docker", "ps --no-trunc --format {{json .}}", 10000]]);
  assert.equal(await listContainers({ platform: "linux", exists: () => false, runner }), null);
  const denied = async () => {
    throw new Error("permission denied");
  };
  assert.equal(await listContainers({ platform: "linux", exists: () => true, runner: denied }), null);
});

test("Docker installed as a snap is found", async () => {
  const runner = async () => "28.1.1\n";
  const on = await detectDocker({ platform: "linux", exists: (p) => p === "/var/run/docker.sock" || p === "/snap/bin/docker", runner, home: "/home/maya" });
  assert.deepEqual(on, { running: true, version: "28.1.1" });
});
