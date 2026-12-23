import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer, request } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Store } from "../src/core/store.ts";
import { office } from "../src/office/server.ts";

/** An office with two teams: one that answers, and one whose program has died. */
async function open(t: { after(f: () => void): void }) {
  const home = mkdtempSync(join(tmpdir(), "team-office-")), was = process.env.AGENT_TEAM_HOME; process.env.AGENT_TEAM_HOME = home;
  const got: any[] = [], answer = { status: 200, body: { text: "ok" } as object };
  const daemon = createServer((q, r) => { let s = ""; q.on("data", (d) => (s += d)); q.on("end", () => { if (q.method === "POST") got.push({ url: q.url, stamp: q.headers["x-agent-team"], ...JSON.parse(s) }); r.writeHead(q.method === "POST" ? answer.status : 403); r.end(JSON.stringify(answer.body)); }); });
  await new Promise<void>((ok) => daemon.listen(0, "127.0.0.1", ok));
  const make = (id: string, port?: number, goal = "ship it") => { const d = join(home, "projects", id); mkdirSync(d, { recursive: true }); const s = new Store(join(d, "team.db")); s.set("goal", goal); s.close(); writeFileSync(join(d, "person.key"), `key of ${id}\n`); if (port) writeFileSync(join(d, "port"), String(port)); };
  make("demo-app-12ab34cd", (daemon.address() as AddressInfo).port); make("dead-00000000", 1); make("asleep-11111111");
  let stopped = 0; const o = office({ key: "secret", build: "b1", stop: () => stopped++ }); await new Promise<void>((ok) => o.listen(0, "127.0.0.1", ok));
  const at = `http://127.0.0.1:${(o.address() as AddressInfo).port}`;
  t.after(() => { o.close(); daemon.close(); o.closeAllConnections(); daemon.closeAllConnections(); if (was === undefined) delete process.env.AGENT_TEAM_HOME; else process.env.AGENT_TEAM_HOME = was; rmSync(home, { recursive: true, force: true }); });
  const post = async (path: string, body: object = {}, key: string | undefined = "secret") => { const r = await fetch(at + path, { method: "POST", headers: key ? { "x-office-key": key } : {}, body: JSON.stringify(body) }); return { status: r.status, ...(await r.json() as any) }; };
  return { at, got, answer, post, home, stopped: () => stopped };
}

test("a room for each team that runs or has died, and none for a team that was stopped", async (t) => {
  const o = await open(t), { rooms } = await o.post("/state"); assert.deepEqual(rooms.map((r: any) => [r.id, r.name, r.up, r.goal]), [["dead-00000000", "dead", false, "ship it"], ["demo-app-12ab34cd", "demo-app", true, "ship it"]]);
  writeFileSync(join(o.home, "projects/dead-00000000/team.db"), "not a database"); const again = (await o.post("/state")).rooms; assert.equal(again.length, 2); assert.match(again[0].problems[0], /could not be read/); assert.deepEqual(again[0].agents, []);
  rmSync(join(o.home, "projects/dead-00000000/team.db")); await o.post("/state"); assert.equal(existsSync(join(o.home, "projects/dead-00000000/team.db")), false); // looking leaves nothing behind
});
test("what the person clicks goes to the right team, with the person's key, and nothing else does", async (t) => {
  const o = await open(t), room = "demo-app-12ab34cd"; assert.equal((await o.post("/do", { room, cmd: "answer", args: { id: 3, text: "approve", more: 1 } })).text, "ok");
  assert.deepEqual(o.got, [{ url: "/rpc", stamp: "1", key: `key of ${room}`, cmd: "answer", args: { id: 3, text: "approve" } }]);
  for (const bad of [{ room, cmd: "down" }, { room, cmd: "constructor" }, { room: "../../x", cmd: "pause" }, { room: "nobody", cmd: "pause" }, { room }, {}]) assert.equal((await o.post("/do", bad)).status, 400, JSON.stringify(bad)); assert.equal(o.got.length, 1);
  o.answer.status = 409; o.answer.body = { error: "there is no open question 3" }; const no = await o.post("/do", { room, cmd: "pause" }); assert.deepEqual([no.status, no.error], [409, "there is no open question 3"]);
  const dead = await o.post("/do", { room: "dead-00000000", cmd: "pause" }); assert.equal(dead.status, 409); assert.match(dead.error, /team up/);
});
test("only a browser that came in with a link sees or does anything", async (t) => {
  const o = await open(t); for (const p of ["/state", "/do", "/code", "/stop", "/ping"]) for (const k of [undefined, "wrong", "secret2"]) { const r = await fetch(o.at + p, { method: "POST", headers: k ? { "x-office-key": k } : {}, body: "{}" }); assert.equal(r.status, 401, p); } assert.equal(o.stopped(), 0);
  const { code } = await o.post("/code"); assert.equal((await o.post("/sign-in", { code: "x" }, "")).status, 401); assert.equal((await o.post("/sign-in", {}, "")).status, 401);
  assert.equal((await o.post("/sign-in", { code }, "")).key, "secret"); assert.equal((await o.post("/sign-in", { code }, "")).status, 401); // it works once
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() }); const late = (await o.post("/code")).code; t.mock.timers.tick(6 * 60_000); assert.equal((await o.post("/sign-in", { code: late }, "")).status, 401); // and not for long
});
test("a page from somewhere else cannot reach the office", async (t) => {
  const o = await open(t), port = Number(new URL(o.at).port), ask = (host: string) => new Promise<number>((ok) => request({ host: "127.0.0.1", port, path: "/", headers: { host } }, (r) => { r.resume(); ok(r.statusCode!); }).end());
  assert.equal(await ask(`127.0.0.1:${port}`), 200); assert.equal(await ask(`localhost:${port}`), 200); assert.equal(await ask(`evil.example:${port}`), 403); // a name that was pointed at this computer
  assert.equal((await fetch(o.at + "/state", { method: "OPTIONS", headers: { origin: "https://evil.example" } })).headers.get("access-control-allow-origin"), null);
});
test("the page is served whole, and may load and run nothing from outside", async (t) => {
  const o = await open(t), r = await fetch(o.at + "/"), html = await r.text(), csp = r.headers.get("content-security-policy")!; assert.match(csp, /default-src 'none'/); assert.match(csp, /script-src 'self'(;|$)/); assert.match(csp, /frame-ancestors 'none'/); assert.doesNotMatch(csp, /unsafe|https?:/);
  const css = await (await fetch(o.at + "/office.css")).text(), js = await (await fetch(o.at + "/office.js")).text(), parts = [...html.matchAll(/(?:src|href)="([^"]+)"/g), ...css.matchAll(/url\("?([^")]+)/g), ...js.matchAll(/from "([^"]+)"/g)].map((m) => m[1]); assert.ok(parts.length >= 6, String(parts));
  for (const p of parts) { const f = await fetch(new URL(p, o.at + "/")); assert.equal(f.status, 200, p); assert.equal(f.headers.get("x-content-type-options"), "nosniff"); }
  assert.doesNotMatch(html + css + js, /https?:\/\/(?!127\.0\.0\.1)[a-z]/); assert.doesNotMatch(html, / on\w+=|style=|<script>/); assert.doesNotMatch(js, /style="/);
  for (const p of ["/../server.ts", "/fonts/../server.ts", "/%2e%2e/server.ts", "/server.ts", "/nothing"]) assert.equal(await new Promise((ok) => request({ host: "127.0.0.1", port: new URL(o.at).port, path: p }, (r) => { r.resume(); ok(r.statusCode); }).end()), 404, p);
});
test("the program can be told to stop, and says which version it is", async (t) => {
  const o = await open(t); assert.equal((await o.post("/ping")).build, "b1"); await o.post("/stop"); assert.equal(o.stopped(), 1);
});
