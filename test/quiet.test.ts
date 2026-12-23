import { test } from "node:test";
import assert from "node:assert/strict";
import { as, e1, lead, running, team, you } from "./helpers.ts";

/** A turn of this agent ends. Says whether the person was spared the news. */
const ends = async (x: any, a: string, more = {}) => { const n = x.engine.hushed.length; assert.equal(await x.runner.hook({ event: "Stop", cwd: `/w/${a}`, ...more }), ""); return x.engine.hushed.length > n && x.engine.hushed.at(-1) === a; };
const B = (title: string, f = {}) => ({ to: "engineer", title, done: "it works", files: ["a.ts"], ...f });

test("the person does not hear of every turn that ends", async () => {
  const x = await running(); for (const a of ["coordinator", "engineer-1"]) assert.equal(await ends(x, a), true);
  assert.equal(await ends(x, "engineer-1", { inner: true }), false); assert.equal(await ends(x, "nobody"), false); await x.runner.hook({ event: "PreToolUse", cwd: "/w/engineer-1", tool: "Bash" }); assert.deepEqual(x.engine.hushed, ["coordinator", "engineer-1"]); // a helper inside the agent, a session that is not the team's, and work that goes on
});
test("the person hears when the coordinator asks, until its next turn", async () => {
  const x = await running(); await x.t.ask(lead, "tabs or spaces?");
  assert.equal(await ends(x, "coordinator"), false); assert.equal(await ends(x, "coordinator"), false); // another hook can make a turn go on after its end
  assert.equal(await ends(x, "engineer-1"), true);
  await x.t.post(e1, "@coordinator the parser is slow"); await x.runner.tick(); assert.equal(await ends(x, "coordinator"), true); // still no answer, but this turn was about something else
});
test("the person hears when a plan waits for them and when the goal is met", async () => {
  const x = await running(); await x.t.plan(lead, { briefs: [{ key: "a", role: "engineer", title: "one", done: "it works", files: ["a.ts"] }] }); assert.equal(await ends(x, "coordinator"), false);
  await x.t.approve(you); await x.runner.tick(); assert.equal(await ends(x, "coordinator"), true); // it only sends the briefs out
  const y = await running(); y.repo.head = y.repo.tip; await y.t.report(lead, "all done"); assert.equal(await ends(y, "coordinator"), false);
});
test("the person hears when they have to look at a piece of work", async () => {
  const x = await running(); x.t.brief(you, B("one", { reviewer: "you" })); await x.runner.tick(); x.repo.changed = ["a.ts"]; x.repo.head = "beef";
  await x.t.done(e1, 1, "ok"); assert.equal(x.t.openAsks().length, 1); assert.equal(await ends(x, "engineer-1"), false);
});
test("whoever the person talks to is heard when it is done", async () => {
  const x = await running(); await x.runner.hook({ event: "UserPromptSubmit", cwd: "/w/engineer-1", prompt: "how is it going?" }); assert.equal(await ends(x, "engineer-1"), false); assert.equal(await ends(x, "engineer-2"), true);
  await x.t.tell(you, "engineer-2", "use tabs"); await x.runner.tick(); assert.equal(await ends(x, "engineer-2"), false);
  x.engine.of("engineer-1").status.state = "busy"; await x.t.post(lead, "@engineer-1 go on"); await x.t.tell(you, "engineer-1", "and hurry"); x.store.set("calls:engineer-1", null);
  await x.runner.hook({ event: "PostToolUse", cwd: "/w/engineer-1" }); assert.equal(await ends(x, "engineer-1"), false); // it heard them in the middle of its work
  await x.t.post(lead, "@engineer-2 thanks"); await x.runner.tick(); assert.equal(await ends(x, "engineer-2"), true);
});
test("the turn that only sets an agent up is not news either, even before its folder is known", async () => {
  const x = await team(); x.engine.workdir = (a: string) => `/w/${a}`; x.t.setGoal(you, "g"); await x.runner.tick(); assert.equal(x.store.agent("engineer-1")!.workdir, null);
  assert.equal(await ends(x, "engineer-1"), true); assert.equal(x.store.agent("engineer-1")!.workdir, "/w/engineer-1");
});
test("when many agents start at once, none of their first turns is news", { timeout: 5000 }, async () => {
  const names = Array.from({ length: 8 }, (_, i) => `engineer-${i + 1}`), x = await team({}, names); x.engine.workdir = (a: string) => `/w/${a}`; x.t.setGoal(you, "g"); await x.runner.tick(); const all = x.store.agents().filter((a) => a.session && !a.workdir).length; assert.ok(all >= 8, String(all));
  // A turn that ends waits only a few seconds for the team. So the engine is asked about all of them at the same time, and once.
  let asked = 0, go = () => {}; const together = new Promise<void>((ok) => (go = ok)), status = x.engine.status.bind(x.engine); x.engine.status = async (id: string) => { if (++asked === all) go(); await together; return status(id); };
  await Promise.all(names.map((n) => x.runner.hook({ event: "Stop", cwd: `/w/${n}` }))); assert.deepEqual([...x.engine.hushed].sort(), names); assert.equal(asked, all);
});
test("an agent's folder is looked up when its first turn starts, not when it ends", async () => {
  const x = await team(); x.engine.workdir = (a: string) => `/w/${a}`; x.t.setGoal(you, "g"); await x.runner.tick(); assert.equal(x.store.agent("engineer-1")!.workdir, null);
  await x.runner.hook({ event: "SessionStart", cwd: "/w/engineer-1" }); await new Promise((r) => setTimeout(r, 20)); assert.equal(x.store.agent("engineer-1")!.workdir, "/w/engineer-1");
  x.store.run("update agents set workdir=null where name='engineer-2'"); assert.equal(await ends(x, "engineer-2"), true); // and again for whoever joins later
});
test("an engine that cannot do this, or fails at it, changes nothing for the agent", async () => {
  const x = await running(); x.engine.hush = async () => { throw new Error("no access"); }; for (let i = 0; i < 2; i++) assert.equal(await x.runner.hook({ event: "Stop", cwd: "/w/engineer-1" }), "");
  assert.equal(x.store.all("select * from log where kind='error' and data like '%no access%'").length, 1);
  x.engine.hush = undefined as any; assert.equal(await x.runner.hook({ event: "Stop", cwd: "/w/engineer-1" }), ""); assert.equal(x.store.all("select * from log where kind='error'").length, 1);
});
test("the last turn of an agent whose work is over is not news", async () => {
  const x = await running(); x.store.run("update agents set state='stopped' where name='engineer-1'"); assert.equal(await ends(x, as("engineer-1").name), true);
});
