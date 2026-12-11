import { test } from "node:test";
import assert from "node:assert/strict";
import { compareVersions, detectDocker, judgeDocker } from "../src/docker.js";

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
