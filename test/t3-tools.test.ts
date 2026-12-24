import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { chmodSync, existsSync, mkdtempSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import t3 from "../src/connectors/engine/t3.ts";

const BACK = "http://127.0.0.1:5555/connected";
/** The address in what the person is told to do. */
const pageIn = (told: string) => new URL(told.match(/^http\S+$/m)![0]);
/** A stand-in for T3 Code's server. Addresses, fields and errors are those of T3 Code 0.1.16; the person's approval is `approve`. */
async function fakeServer() {
  const calls: { name: string; args: any }[] = [], codes = new Map<string, any>(); const x = { archived: false, valid: true, sessions: 0, refuse: "" };
  const server = createServer((req, res) => {
    let body = ""; req.on("data", (d) => (body += d)); req.on("end", () => {
      const say = (code: number, o: unknown, h = {}) => { res.writeHead(code, { "content-type": "application/json", ...h }); res.end(o === undefined ? "" : JSON.stringify(o)); }, u = new URL(req.url!, origin);
      if (u.pathname === "/.well-known/oauth-authorization-server") return say(200, { issuer: origin, authorization_endpoint: `${origin}/oauth/mcp/authorize`, token_endpoint: `${origin}/oauth/mcp/token`, registration_endpoint: `${origin}/oauth/mcp/register` });
      if (u.pathname === "/oauth/mcp/register") return say(200, { client_id: "c1", ...JSON.parse(body) });
      if (u.pathname === "/oauth/mcp/token") {
        const p = new URLSearchParams(body), c = codes.get(p.get("code")!); codes.delete(p.get("code")!);
        const ok = c && c.redirect_uri === p.get("redirect_uri") && c.client_id === p.get("client_id") && c.code_challenge === createHash("sha256").update(p.get("code_verifier")!).digest("base64url");
        return ok ? say(200, { access_token: "secret", token_type: "Bearer", expires_in: 2592000 }) : say(400, { error: "invalid_grant", error_description: "The authorization code is invalid or expired." });
      }
      if (u.pathname !== "/mcp") return say(404, {});
      if (req.headers.authorization !== "Bearer secret" || !x.valid) return say(401, { error: "invalid_mcp_credential", message: "A valid T3 Code MCP credential is required." });
      const m = JSON.parse(body), event = (r: object) => { res.writeHead(200, { "content-type": "text/event-stream", ...(m.method === "initialize" && { "mcp-session-id": `s${++x.sessions}` }) }); res.end(`event: message\ndata: ${JSON.stringify({ jsonrpc: "2.0", id: m.id, result: r })}\n\n`); };
      if (m.method === "initialize") return event({ protocolVersion: "2025-06-18", capabilities: {}, serverInfo: { name: "t3", version: "0" } });
      if (req.headers["mcp-session-id"] !== `s${x.sessions}`) return say(404, {});
      if (m.id === undefined) return say(202, undefined);
      calls.push({ name: m.params.name, args: m.params.arguments });
      if (x.refuse) return event({ isError: true, content: [{ type: "text", text: x.refuse }] });
      event({ content: [], structuredContent: m.params.name === "t3_project_list" ? (m.params.arguments.cursor ? { projects: [{ id: "p2", workspaceRoot: "/repo" }], nextCursor: null } : { projects: [{ id: "p1", workspaceRoot: "/other" }], nextCursor: 1 }) : m.params.name === "t3_thread_launch" ? { threadId: "th9", projectId: "p2" } : { sequence: 1 } });
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r)); server.unref(); const origin = `http://127.0.0.1:${(server.address() as any).port}`;
  const dir = mkdtempSync(join(tmpdir(), "team-t3-")), bin = join(dir, "t3");
  writeFileSync(bin, `#!/bin/sh\nprintf '%s ' "$@" >> "${dir}/calls"; echo >> "${dir}/calls"\n[ "$2" = show ] && cat "${dir}/thread.json" || echo '{"threadId":"th1"}'\n`); chmodSync(bin, 0o755);
  const thread = (f = {}) => writeFileSync(join(dir, "thread.json"), JSON.stringify({ thread: { threadId: "th1", status: "completed", activeRunId: null, runtimeMode: "auto", runCount: 1, pendingRequestCount: 0, archived: false, ...f } })); thread();
  const make = (options = {}) => t3({ project: "demo", repo: "/repo", dir, shared: dir, options: { bin, url: origin, ...options } });
  /** What the person does on T3's page: say yes, which sends the browser back with a code. */
  const approve = (told: string) => { const q = pageIn(told).searchParams, code = `code${codes.size + 1}`; codes.set(code, Object.fromEntries(q)); return new URLSearchParams({ code, state: q.get("state")!, iss: origin }); };
  const connected = async (options = {}) => { const e = make(options); await e.connected!(approve(await e.connect!(BACK))); return e; };
  return { x, calls, make, approve, connected, dir, origin, thread, cli: () => (existsSync(join(dir, "calls")) ? readFileSync(join(dir, "calls"), "utf8") : ""), file: join(dir, "t3-access.json"), stop: () => server.close() };
}
const start = { agent: "engineer-1", role: "engineer" as const, repo: "/repo", branch: "team/engineer-1", base: "abc", message: "hi" };

test("without the person's approval T3 is used as before, and the person hears what approval would give", async () => {
  const s = await fakeServer(), e = s.make(); assert.equal(await e.tidy!("th1", false), false); assert.equal(await e.start(start), "th1"); assert.match(s.cli(), /thread start/); assert.deepEqual(s.calls, []);
  assert.match(e.advice!()!, /team connect/); s.stop();
});
test("the person approves on T3's own page, and the key is kept for this user only", async () => {
  const s = await fakeServer(), e = s.make(), page = pageIn(await e.connect!(BACK)).href, q = new URL(page).searchParams;
  assert.ok(page.startsWith(`${s.origin}/oauth/mcp/authorize?`)); assert.deepEqual([q.get("response_type"), q.get("redirect_uri"), q.get("code_challenge_method"), q.get("resource")], ["code", BACK, "S256", `${s.origin}/mcp`]);
  const yes = s.approve(page); assert.match(await e.connected!(yes), /can now/); await assert.rejects(e.connected!(yes), /team connect/); assert.equal(statSync(s.file).mode & 0o077, 0); assert.equal(e.advice!(), undefined);
  assert.equal(await s.make().tidy!("th1", false), true); // a later start of the program, or another project, needs no new approval
  writeFileSync(s.file, JSON.stringify({ ...JSON.parse(readFileSync(s.file, "utf8")), until: Date.now() - 1 })); assert.match(s.make().advice!()!, /team connect/); assert.equal(await s.make().tidy!("th1", false), false); assert.equal(s.calls.length, 1); s.stop(); // the key has ended
});
test("the person hears how to get the code that T3's page asks for, and what it is worth", async () => {
  const s = await fakeServer(), told = await s.make().connect!(BACK); s.stop();
  assert.match(told, /at least "auto"/); assert.match(told, /^ *t3 auth pairing create --scope orchestration:read --scope orchestration:operate --ttl 10m$/m); assert.equal(pageIn(told).pathname, "/oauth/mcp/authorize");
});
test("an answer that this program did not ask for is refused, and so is a no", async () => {
  const s = await fakeServer(), e = s.make(); await assert.rejects(e.connected!(new URLSearchParams({ code: "x", state: "y" })), /team connect/);
  const good = s.approve(await e.connect!(BACK)); good.set("state", "forged"); await assert.rejects(e.connected!(good), /team connect/);
  const state = pageIn(await e.connect!(BACK)).searchParams.get("state")!; await assert.rejects(e.connected!(new URLSearchParams({ error: "access_denied", state })), /access_denied/); assert.equal(existsSync(s.file), false); s.stop();
});
test("a resting thread is settled, a finished one archived, and one that is needed again comes back first", async () => {
  const s = await fakeServer(), e = await s.connected(); await e.tidy!("th1", false); await e.tidy!("th1", true);
  s.thread({ activeRunId: "r1" }); assert.equal(await e.tidy!("th1", true), false); s.thread({ pendingRequestCount: 1 }); assert.equal(await e.tidy!("th1", true), false); s.thread(); // at work, or needs the person
  assert.deepEqual(s.calls, [{ name: "t3_thread_organize", args: { threadId: "th1", action: "settle" } }, { name: "t3_thread_organize", args: { threadId: "th1", action: "archive" } }]);
  await e.wake("th1", "go"); assert.equal(s.calls.length, 2); s.thread({ archived: true }); await e.wake("th1", "go"); assert.deepEqual(s.calls[2].args, { threadId: "th1", action: "unarchive" }); s.stop();
});
test("a turn that ends while its thread is snoozed gives no notification, and the thread comes back by itself", async () => {
  const s = await fakeServer(), e = await s.connected(), now = Date.now(); await e.hush!("th1"); const { snoozedUntil, ...args } = s.calls[0].args, left = Date.parse(snoozedUntil) - now;
  assert.deepEqual({ name: s.calls[0].name, args }, { name: "t3_thread_organize", args: { threadId: "th1", action: "snooze" } }); assert.ok(left > 10_000 && left <= 61_000, String(left));
  const other = s.make(); writeFileSync(s.file, "{}"); await other.hush!("th1"); assert.equal(s.calls.length, 1); s.stop(); // without the person's approval nothing happens
});
test("with approval, an agent starts with permission checks on and exactly at our commit", async () => {
  const s = await fakeServer(), e = await s.connected(); assert.equal(await e.start({ ...start, on: { model: "big", effort: "low" } }), "th9"); assert.equal(s.cli(), "");
  assert.deepEqual(s.calls.at(-1), { name: "t3_thread_launch", args: { projectId: "p2", title: "demo: engineer-1", message: "hi", runtimeMode: "auto", workspaceStrategy: { type: "worktree", baseRef: "abc", branch: "team/engineer-1", startFromOrigin: false }, modelSelection: { instanceId: "claudeAgent", model: "big", options: { effort: "low" } } } });
  await e.start({ ...start, on: { model: "big" } }); assert.deepEqual(s.calls.at(-1)!.args.modelSelection, { instanceId: "claudeAgent", model: "big" }); await e.start(start); assert.equal("modelSelection" in s.calls.at(-1)!.args, false);
  s.thread({ runCount: 0 }); assert.equal((await e.status("th9")).state, "busy"); await assert.rejects(e.start({ ...start, repo: "/nowhere" }), /own project/); s.stop();
});
test("a refusal from T3 is passed on, a lost session is opened again, and an approval that ended is asked for again", async () => {
  const s = await fakeServer(), e = await s.connected(); await e.tidy!("th1", false); s.x.sessions++; assert.equal(await e.tidy!("th1", false), true); // T3 was restarted
  s.x.refuse = "The thread was not found."; await assert.rejects(e.tidy!("th1", false), /thread was not found/); s.x.refuse = "";
  s.x.valid = false; assert.equal(await e.tidy!("th1", false), false); assert.match(e.advice!()!, /team connect/); assert.equal(await e.start(start), "th1"); s.stop();
});
test("the key goes only to the T3 that gave it", async () => {
  const s = await fakeServer(); await s.connected(); const other = await fakeServer(); writeFileSync(other.file, readFileSync(s.file)); assert.equal(await other.make().tidy!("th1", false), false); assert.deepEqual(other.calls, []); s.stop(); other.stop();
});
