import { test } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import t3 from "../src/connectors/engine/t3.ts";

/** A stand-in for the `t3` command that answers with what T3 Code 0.1.16 printed for a real thread. */
function fakeT3(options: object = {}) {
  const dir = mkdtempSync(join(tmpdir(), "team-t3-")), bin = join(dir, "t3");
  const thread = { threadId: "th1", link: "https://app.t3.codes/threads/e/th1", projectId: "p1", status: "completed", activeRunId: null, runtimeMode: "auto", worktreePath: "/w/engineer-1", runCount: 1, pendingRequestCount: 0 };
  writeFileSync(join(dir, "thread.json"), JSON.stringify({ thread, messages: [], error: null }));
  writeFileSync(join(dir, "list.json"), "[]");
  writeFileSync(bin, `#!/bin/sh\nfor a in "$@"; do printf '%s\\n' "$a" >> "${dir}/calls"; done\nif [ "$2" = list ]; then cat "${dir}/list.json"; elif [ "$2" = start ]; then echo '{"threadId":"th1","thread":{"threadId":"th1"}}'; else cat "${dir}/thread.json"; fi\n`);
  chmodSync(bin, 0o755);
  return { engine: t3({ project: "demo", repo: "/repo", dir, shared: dir, options: { bin, ...options } }), calls: () => readFileSync(join(dir, "calls"), "utf8"),
    /** From now on the command fails, and says this. */
    fails: (text: string) => writeFileSync(bin, `#!/bin/sh\necho "${text}" >&2; exit 1\n`),
    /** What T3 says about this thread in its list. */
    lists: (...rows: object[]) => writeFileSync(join(dir, "list.json"), JSON.stringify(rows.map((r) => ({ threadId: "th1", projectId: "p1", status: "completed", runtimeMode: "auto", waitingForInput: false, updatedAt: "1", ...r })))),
    asked: (what: string) => (readFileSync(join(dir, "calls"), "utf8").match(new RegExp(`^${what}$`, "gm")) ?? []).length,
    set: (f: object) => writeFileSync(join(dir, "thread.json"), JSON.stringify({ thread: { ...thread, ...f }, messages: [], error: null })) };
}
test("a T3 thread's status is read as busy, idle, waiting for you or failed", async () => {
  const x = fakeT3(); const is = async (f: object) => { x.set(f); return (await x.engine.status("th1")).state; };
  assert.equal(await is({}), "idle");
  assert.equal(await is({ status: "running", activeRunId: "r" }), "busy");
  assert.equal(await is({ status: "queued" }), "busy");
  assert.equal(await is({ status: "running", activeRunId: "r", pendingRequestCount: 1 }), "needs-person");
  assert.equal(await is({ status: "interrupted" }), "needs-person"); // the person pressed stop: do not restart it for them
  assert.equal(await is({ status: "failed" }), "failed");
  assert.equal(await is({ status: "something new" }), "busy"); // unknown: never send on a guess
});
const later = () => new Promise((r) => setTimeout(r, 1100)); // the list is asked for once a second at most
test("many threads are watched with one question to T3, and only one that changed is looked at", async () => {
  const x = fakeT3(); x.lists({}); const is = async () => (await x.engine.status("th1")).state; assert.equal(await is(), "idle"); assert.equal(x.asked("show"), 1); // it is new, so it has to be looked at
  await later(); assert.equal(await is(), "idle"); assert.deepEqual([x.asked("show"), x.asked("list")], [2, 1]); // now its line in the list is known too
  await later(); assert.deepEqual(await Promise.all([is(), is(), is()]), ["idle", "idle", "idle"]); assert.deepEqual([x.asked("show"), x.asked("list")], [2, 2]);
  x.set({ status: "failed" }); x.lists({ status: "failed", updatedAt: "2" }); await later(); assert.equal(await is(), "failed"); assert.equal(x.asked("show"), 3);
});
test("a thread that is running needs no look, unless it waits for the person", async () => {
  const x = fakeT3(); const is = async () => (await x.engine.status("th1")).state; await is(); x.lists({ status: "running", updatedAt: "2" }); await later(); const n = x.asked("show"); assert.equal(await is(), "busy");
  x.lists({ status: "running", updatedAt: "3" }); await later(); assert.equal(await is(), "busy"); assert.equal(x.asked("show"), n); assert.equal((await x.engine.status("th1")).workdir, "/w/engineer-1");
  x.lists({ status: "running", updatedAt: "4", runtimeMode: "full-access" }); await later(); assert.match((await x.engine.status("th1")).unsafe!, /full access/);
  x.set({ status: "running", activeRunId: "r", pendingRequestCount: 1 }); x.lists({ status: "running", updatedAt: "5", waitingForInput: true }); await later(); assert.equal(await is(), "needs-person");
});
test("a thread whose folder is not known yet is looked at until it is", async () => {
  const x = fakeT3(); x.set({ worktreePath: null, status: "running", activeRunId: "r" }); await x.engine.status("th1"); x.lists({ status: "running" }); await later(); x.set({ status: "running", activeRunId: "r" }); assert.equal((await x.engine.status("th1")).workdir, "/w/engineer-1");
});
test("after a message is sent, a list that does not show the new run yet does not make the thread look idle", async () => {
  const x = fakeT3(); x.lists({}); await x.engine.status("th1"); await later(); await x.engine.status("th1"); await x.engine.wake("th1", "- go"); await later(); assert.equal((await x.engine.status("th1")).state, "busy");
  x.set({ runCount: 2 }); x.lists({ updatedAt: "2" }); await later(); assert.equal((await x.engine.status("th1")).state, "idle");
});
test("a T3 thread with full access is reported as unsafe", async () => {
  const x = fakeT3(); assert.equal((await x.engine.status("th1")).unsafe, undefined);
  x.set({ runtimeMode: "full-access" }); assert.match((await x.engine.status("th1")).unsafe!, /full access[\s\S]*default permission mode/); // and says what to change
  x.set({ runtimeMode: undefined }); assert.ok((await x.engine.status("th1")).unsafe);
});
test("after a message is sent the thread counts as busy until T3 shows the new run", async () => {
  const x = fakeT3(); await x.engine.wake("th1", "- go"); assert.equal((await x.engine.status("th1")).state, "busy");
  x.set({ runCount: 2 }); assert.equal((await x.engine.status("th1")).state, "idle");
});
test("a T3 thread starts in its own worktree and branch", async () => {
  const x = fakeT3(); assert.equal(await x.engine.start({ agent: "engineer-1", role: "engineer", repo: "/repo", branch: "team/engineer-1", base: "main", message: "hi" }), "th1");
  assert.match(x.calls(), /thread\nstart\n[\s\S]*--worktree\nmain\n--branch\nteam\/engineer-1\n[\s\S]*\/repo\nhi\n$/); assert.doesNotMatch(x.calls(), /--model/);
});
test("the repo becomes a project in T3 when it is not one yet, and a problem with that is only told", async () => {
  const x = fakeT3(); assert.match((await x.engine.prepare!("/my repo"))!, /added[\s\S]*T3 Code/i); assert.equal(x.calls(), "project\nadd\n/my repo\n");
  x.fails("[11:02:32.417] ERROR (#2): ProjectAlreadyExistsError: An active project already exists for '/my repo'."); assert.equal(await x.engine.prepare!("/my repo"), undefined);
  x.fails("the server is gone"); assert.match((await x.engine.prepare!("/my repo"))!, /could not[\s\S]*t3 project add[\s\S]*the server is gone/);
});
test("a thread starts on the model and the effort that were chosen for it", async () => {
  const a = { agent: "a", role: "engineer", repo: "/repo", branch: "b", base: "main", message: "hi" }, x = fakeT3();
  await x.engine.start({ ...a, on: { model: "big" } }); assert.match(x.calls(), /--provider\nclaudeAgent\n--model\nbig\n--worktree/); await x.engine.start({ ...a, on: { model: "small", effort: "low" } }); assert.match(x.calls(), /--provider\nclaudeAgent\n--model\nsmall\n--option\neffort=low\n/);
});
/** The list that T3 Code 0.1.16 keeps, cut down to three models. */
const MANIFEST = { fetchedAtMs: 1, manifest: { version: 1, providers: { codex: { models: [{ slug: "gpt-x", name: "X", status: "current" }], profiles: {} }, claudeAgent: { defaults: { chat: "claude-opus-5-6" },
  models: [{ slug: "claude-opus-5-6", name: "Claude Opus 5.6", aliases: ["opus", "opus-5.6"], status: "current", profile: "opus-5-6" }, { slug: "claude-opus-4-5", name: "Claude Opus 4.5", status: "legacy", profile: "opus-4-5" }, { slug: "claude-tiny", name: "Tiny", status: "current", profile: "tiny" }],
  profiles: { "opus-5-6": { capabilities: { optionDescriptors: [{ id: "effort", type: "select", options: [{ id: "low" }, { id: "medium", isDefault: true }, { id: "max" }, { id: "ultracode" }, { id: "ultrathink" }], promptInjectedValues: ["ultrathink"] }] } }, tiny: { capabilities: { optionDescriptors: [{ id: "thinking", type: "boolean" }] } } } } } } };
test("the models come from the list that T3 keeps, without the settings that are not an effort", async (t) => {
  const home = mkdtempSync(join(tmpdir(), "team-t3home-")), was = process.env.T3CODE_HOME, x = fakeT3(); process.env.T3CODE_HOME = home; t.after(() => { if (was === undefined) delete process.env.T3CODE_HOME; else process.env.T3CODE_HOME = was; });
  assert.deepEqual(await x.engine.models!(), []); mkdirSync(join(home, "userdata")); const put = (o: unknown) => writeFileSync(join(home, "userdata/model-manifest.json"), typeof o === "string" ? o : JSON.stringify(o)); put(MANIFEST);
  assert.deepEqual(await x.engine.models!(), [{ name: "claude-opus-5-6", label: "Claude Opus 5.6", aka: ["opus", "opus-5.6"], efforts: ["low", "medium", "max"], usual: "medium", old: false }, { name: "claude-opus-4-5", label: "Claude Opus 4.5", aka: [], efforts: [], usual: undefined, old: true }, { name: "claude-tiny", label: "Tiny", aka: [], efforts: [], usual: undefined, old: false }]);
  for (const odd of ["{", "null", { manifest: { providers: {} } }, { manifest: { providers: { claudeAgent: { models: "soon" } } } }]) { put(odd); assert.deepEqual(await x.engine.models!(), []); } // another version of T3 may keep it differently
});

test("only what the person typed in T3 counts as theirs", () => {
  const { engine } = fakeT3();
  assert.equal(engine.typed!("use tabs"), true);
  assert.equal(engine.typed!("[T3 Code: this message came through T3 Code's tools, not from the user typing in this chat.]\n\nuse tabs"), false);
});
