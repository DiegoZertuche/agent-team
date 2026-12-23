import { test } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import t3 from "../src/connectors/engine/t3.ts";

/** A stand-in for the `t3` command that answers with what T3 Code 0.1.16 printed for a real thread. */
function fakeT3(options: object = {}) {
  const dir = mkdtempSync(join(tmpdir(), "team-t3-")), bin = join(dir, "t3");
  const thread = { threadId: "th1", link: "https://app.t3.codes/threads/e/th1", status: "completed", activeRunId: null, runtimeMode: "auto", worktreePath: "/w/engineer-1", runCount: 1, pendingRequestCount: 0 };
  writeFileSync(join(dir, "thread.json"), JSON.stringify({ thread, messages: [], error: null }));
  writeFileSync(bin, `#!/bin/sh\nfor a in "$@"; do printf '%s\\n' "$a" >> "${dir}/calls"; done\nif [ "$2" = start ]; then echo '{"threadId":"th1","thread":{"threadId":"th1"}}'; else cat "${dir}/thread.json"; fi\n`);
  chmodSync(bin, 0o755);
  return { engine: t3({ project: "demo", repo: "/repo", dir, shared: dir, options: { bin, ...options } }), calls: () => readFileSync(join(dir, "calls"), "utf8"),
    /** From now on the command fails, and says this. */
    fails: (text: string) => writeFileSync(bin, `#!/bin/sh\necho "${text}" >&2; exit 1\n`),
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
test("each role can run on a model of its own", async () => {
  const a = { agent: "a", repo: "/repo", branch: "b", base: "main", message: "hi" }, x = fakeT3({ model: "big", models: { checker: "small" } });
  await x.engine.start({ ...a, role: "engineer" }); assert.match(x.calls(), /--model\nbig\n/); await x.engine.start({ ...a, role: "checker" }); assert.match(x.calls(), /--model\nsmall\n/);
});

test("only what the person typed in T3 counts as theirs", () => {
  const { engine } = fakeT3();
  assert.equal(engine.typed!("use tabs"), true);
  assert.equal(engine.typed!("[T3 Code: this message came through T3 Code's tools, not from the user typing in this chat.]\n\nuse tabs"), false);
});
