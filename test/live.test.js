// Live tests: start a real listener and read it back with this system's own tool (netstat, ss or
// lsof). The every-interface case runs only on Linux, where it opens no firewall prompt; CI runs it
// on Ubuntu. Nothing here leaves the machine.

import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:net";
import { once } from "node:events";
import { collectListeners, judgeListeners } from "../src/listeners.js";

async function listen(host) {
  const server = createServer();
  server.listen(0, host);
  await once(server, "listening");
  return server;
}

// The listener can take a moment to show in the system table: retry instead of failing at once.
async function findPort(port, tries = 10) {
  for (let i = 0; i < tries; i++) {
    try {
      const { listeners: list } = await collectListeners();
      const hit = list.filter((l) => l.port === port);
      if (hit.length) return hit;
    } catch (e) {
      if (!["ENOTOOL", "EUNREADABLE"].includes(e.code) || i === tries - 1) throw e;
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  return [];
}

test("a real listener on 127.0.0.1 is found and judged as this machine only", async () => {
  const server = await listen("127.0.0.1");
  try {
    const port = server.address().port;
    const hit = await findPort(port);
    assert.ok(hit.length, `port ${port} not found by the system tool`);
    assert.equal(hit[0].address, "127.0.0.1");
    if (hit[0].pid !== null && process.platform !== "linux") assert.equal(hit[0].pid, process.pid);
    const f = judgeListeners(hit);
    assert.equal(f[0].level, "ok");
  } finally {
    server.close();
  }
});

test("a real listener on every interface is a failure", { skip: process.platform !== "linux" && "binding 0.0.0.0 can open a firewall prompt; runs on Linux (CI)" }, async () => {
  const server = await listen("0.0.0.0");
  try {
    const port = server.address().port;
    const hit = await findPort(port);
    assert.ok(hit.length);
    const f = judgeListeners(hit);
    assert.equal(f[0].level, "fail");
    assert.match(f[0].message, /every network card/);
  } finally {
    server.close();
  }
});

test("a real listener on IPv6 every-interface [::] is a failure", { skip: process.platform !== "linux" && "binding :: can open a firewall prompt; runs on Linux (CI)" }, async (t) => {
  let server;
  try {
    server = await listen("::");
  } catch (e) {
    return t.skip(`IPv6 is not available here: ${e.code}`);
  }
  try {
    const port = server.address().port;
    const hit = await findPort(port);
    assert.ok(hit.length);
    const f = judgeListeners(hit);
    assert.equal(f[0].level, "fail");
    assert.match(f[0].message, /every network card/);
  } finally {
    server.close();
  }
});
