import { test } from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ownPort } from "./port.ts";

test("`team office` opens it once, signs a browser in, and closes it again", { timeout: 60_000 }, async () => {
  const home = mkdtempSync(join(tmpdir(), "team-open-")), file = join(home, "office.json"), asked: string[] = [], taken = createServer((q, r) => { asked.push(q.url!); r.writeHead(404).end("{}"); }); await new Promise<void>((ok) => taken.listen(0, "127.0.0.1", ok));
  const team = (env: object, ...a: string[]) => new Promise<string>((ok, bad) => { execFile(join(import.meta.dirname, "../bin/team"), a, { encoding: "utf8", cwd: home, env: { ...process.env, AGENT_TEAM_HOME: home, TEAM_NODE: process.execPath, TEAM_KEY: "", CLAUDECODE: "", ...env } }, (e, o, r) => (e ? bad(new Error(r)) : ok(o))); }), link = async () => new URL((await team({}, "office")).split("\n")[0]);
  const post = async (at: URL, path: string, body: object, key = "") => { const r = await fetch(new URL(path, at.origin), { method: "POST", headers: { "x-office-key": key }, body: JSON.stringify(body) }); return { status: r.status, ...await r.json() as any }; };
  try {
    for (const env of [{ CLAUDECODE: "1" }, { TEAM_KEY: "engineer" }]) { await assert.rejects(team(env, "office"), /inside an agent session/); assert.equal(existsSync(file), false); }
    writeFileSync(file, JSON.stringify({ key: "mine", port: (taken.address() as AddressInfo).port }), { mode: 0o600 }); // another program has its port by now
    const a = await link(); assert.ok(asked.every((u) => u === "/ping"), String(asked)); assert.notEqual(Number(a.port), (taken.address() as AddressInfo).port); assert.equal(statSync(file).mode & 0o077, 0); const { key } = await post(a, "/sign-in", { code: a.hash.slice(1) }); assert.equal(key, "mine"); // a browser that was signed in still is
    assert.deepEqual((await post(a, "/state", {}, key)).rooms, []); const b = await link(); assert.equal(b.port, a.port); assert.notEqual(b.hash, a.hash); assert.equal((await post(a, "/state", {}, key)).status, 200);
    // One that runs older code is replaced, at the same address. That needs a port of our own, because the one before can go to another program as soon as it is let go.
    await post(a, "/stop", {}, key); for (let i = 0; i < 50; i++) { if (await fetch(a.origin).then(() => false, () => true)) break; await new Promise((r) => setTimeout(r, 50)); }
    let stops = 0; const own = await ownPort(); writeFileSync(file, JSON.stringify({ key, port: own }), { mode: 0o600 }); const old = createServer((q, r) => { const j = q.url === "/ping" ? { build: "old" } : {}; r.writeHead(200).end(JSON.stringify(j), () => { if (q.url === "/stop") { stops++; old.close(); old.closeAllConnections(); } }); }); await new Promise<void>((ok) => old.listen(own, "127.0.0.1", ok));
    const c = await link();
    assert.equal(stops, 1); assert.equal(Number(c.port), own); assert.equal((await post(c, "/state", {}, key)).status, 200);
    assert.match(await team({}, "office", "stop"), /closed/); assert.equal(existsSync(file), false); assert.match(await team({}, "office", "stop"), /not open/); await assert.rejects(fetch(c.origin)); assert.equal(readFileSync(join(home, "office.log"), "utf8"), "");
    await link(); assert.equal(statSync(file).mode & 0o077, 0); assert.notEqual(JSON.parse(readFileSync(file, "utf8")).key, "mine"); // closing it signs every browser out
  } finally { await team({}, "office", "stop").catch(() => {}); taken.close(); rmSync(home, { recursive: true, force: true }); }
});
