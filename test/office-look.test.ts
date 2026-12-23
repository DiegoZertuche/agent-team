import { test } from "node:test";
import assert from "node:assert/strict";
import { look, step } from "../src/office/look.ts";
import { dies, e1, e2, lead, running, team, you } from "./helpers.ts";

const B = (title: string, f = {}) => ({ to: "engineer", title, done: "it works", files: ["a.ts"], ...f });
/** What everyone is seen doing. */
const doing = (x: any) => Object.fromEntries(look(x.store).agents.map((a) => [a.name, a.doing]));

test("everyone is where their work is", async () => {
  const x = await running(); assert.equal(doing(x)["engineer-1"], "working"); await x.runner.tick(); assert.deepEqual(doing(x), { coordinator: "idle", "engineer-1": "idle", "engineer-2": "idle" });
  x.t.brief(you, B("one")); await x.runner.tick(); x.engine.of("engineer-1").status.state = "busy"; await x.runner.tick();
  assert.equal(doing(x)["engineer-1"], "working"); const a = look(x.store).agents.find((a) => a.name === "engineer-1")!; assert.deepEqual([a.task!.title, a.task!.state], ["one", "working"]);
  const says = (activity: string) => x.store.set("activity:engineer-1", activity), seen = () => look(x.store).agents[1]; // the way the runner notes it down
  await x.t.ask(e1, "tabs or spaces?"); await x.runner.tick(); assert.deepEqual([seen().doing, seen().question], ["working", ""]); says("idle"); assert.equal(seen().doing, "asking-lead"); assert.match(seen().question, /^tabs or spaces/);
  const q = x.board.posts.find((p) => /tabs or spaces/.test(p.text))!; await x.t.post(lead, "spaces", q.thread); await x.runner.tick(); says("idle"); assert.deepEqual([seen().doing, seen().question], ["idle", ""]); // it has its answer
  await x.t.block(e1, 1, "no access to the server"); await x.runner.tick(); says("idle"); assert.equal(seen().doing, "asking-lead"); assert.match(seen().question, /no access/);
});
test("finished work waits at the review table, with whoever looks at it", async () => {
  const x = await running(); x.t.brief(lead, B("one", { verify: true })); await x.runner.tick(); x.repo.changed = ["a.ts"]; x.repo.head = "beef"; await x.t.done(e1, 1, "ok");
  for (let i = 0; i < 4; i++) await x.runner.tick(); assert.equal(doing(x)["engineer-1"], "review"); x.engine.of("verifier-1").status.state = "busy"; await x.runner.tick(); assert.equal(doing(x)["verifier-1"], "working");
  const v = () => look(x.store).agents.find((a) => a.name === "verifier-1")!; assert.equal(v().task!.title, "one");
  // It sent the work back, and stays to look at it again. So it is not just resting.
  await x.t.fail({ name: "verifier-1", role: "verifier" }, 1, "it breaks on an empty file"); await x.runner.tick(); assert.equal(doing(x)["verifier-1"], "working"); x.engine.of("verifier-1").status.state = "idle"; x.store.set("activity:verifier-1", "idle");
  assert.deepEqual([v().doing, v().task!.title, v().task!.state], ["awaiting-fix", "one", "working"]); assert.notEqual(doing(x)["engineer-1"], "review");
  await x.t.done(e1, 1, "fixed"); assert.deepEqual([v().doing, v().task!.state], ["idle", "review"]);
});
test("what waits for the person is with the agent it is about, and says what kind of answer it takes", async () => {
  const x = await running(); await x.t.ask(lead, "which region?"); await x.t.plan(lead, { briefs: [1, 2].map((n) => ({ key: "k" + n, role: "engineer" as const, title: "t" + n, done: "it works", files: ["a.ts"] })) });
  x.engine.of("engineer-2").status.state = "needs-person"; await x.runner.tick();
  const s = look(x.store); assert.deepEqual(s.asks.map((a) => [a.who, a.kind]), [["coordinator", "question"], ["coordinator", "plan"], ["engineer-2", "session"]]);
  assert.deepEqual([s.asks[0].short, s.asks[1].short], ["which region?", "I have a plan with 2 briefs. Shall we start?"]); assert.match(s.asks[1].text, /it works/); assert.ok(s.asks.every((a) => Number.isInteger(a.id) && a.at > 0));
  assert.deepEqual([doing(x).coordinator, doing(x)["engineer-2"], doing(x)["engineer-1"]], ["asking", "stuck", "idle"]);
  await x.t.approve(you); assert.deepEqual(look(x.store).asks.map((a) => a.kind), ["question", "session"]);
});
test("an agent that waits says what for and until when, until it works again", async () => {
  const x = await running(); x.t.brief(lead, { to: "engineer", title: "a", done: "b", files: ["a.ts"] }); await x.runner.tick(); const until = Date.now() + 30 * 60_000; x.t.wait(e1, 30, "the training run"); const seen = () => look(x.store).agents.find((a) => a.name === "engineer-1")!;
  x.store.set("activity:engineer-1", "busy"); assert.equal(seen().doing, "working"); x.store.set("activity:engineer-1", "idle"); assert.equal(seen().doing, "waiting"); assert.equal(seen().waits!.why, "the training run"); assert.ok(Math.abs(seen().waits!.until - until) < 5000);
});
test("an agent that has not started, or has failed, does not look like it is resting", async () => {
  const x = await team(); assert.equal(doing(x)["engineer-1"], "arriving"); const y = await running(); y.engine.of("engineer-1").status.state = "failed"; await y.runner.tick(); assert.equal(doing(y)["engineer-1"], "broke-off"); // it is tried again
  for (const n of ["engineer-1", "coordinator"]) { dies(y, n); await y.runner.tick(); }
  assert.equal(doing(y)["engineer-1"], "stuck"); assert.equal(doing(y).coordinator, "asking"); assert.equal(look(y.store).asks[0].kind, "restart"); // the coordinator is the one the person has to start again
});
test("checkers stay with the one they follow, and those who have left are gone", async () => {
  const x = await team({}, []); x.t.join("engineer"); const s = look(x.store); assert.deepEqual(s.agents.map((a) => [a.name, a.watches]), [["coordinator", null], ["engineer-1", null], ["engineer-1-checker", "engineer-1"]]);
  x.store.run("update agents set state='stopped' where name='engineer-1-checker'"); assert.equal(look(x.store).agents.length, 2);
});
test("the board, the notes of checkers and the latest steps are there, newest last", async () => {
  const x = await running(); await x.t.post(e1, "the parser is slow"); await x.t.post(e2, "@engineer-1 which one?"); x.board.person("the old one"); await x.runner.tick();
  assert.deepEqual(look(x.store).posts.slice(-3).map((p) => [p.author, p.text]), [["engineer-1", "the parser is slow"], ["engineer-2", "@engineer-1 which one?"], ["you", "the old one"]]);
  x.store.run("insert into posts values('m9','m9','sam','hello',1)"); assert.equal(look(x.store).posts.at(-1)!.author, "you"); // a board knows the person by a name of its own
  for (let i = 0; i < 12; i++) await x.runner.hook({ event: "PreToolUse", cwd: "/w/engineer-1", tool: "Read", input: JSON.stringify({ file_path: `/w/engineer-1/f${i}.ts` }) });
  const steps = look(x.store).agents[1].steps; assert.equal(steps.length, 8); assert.match(steps.at(-1)!.text, /f11\.ts/); assert.deepEqual(look(x.store).agents[2].steps, []);
  const y = await team({}, []); y.t.join("engineer"); await y.t.note({ name: "engineer-1-checker", role: "checker" }, "try an empty file"); assert.deepEqual(look(y.store).notes.map((n) => [n.by, n.to, n.text]), [["engineer-1-checker", "engineer-1", "try an empty file"]]);
});
test("progress counts this goal only, and a finished goal shows its report", async () => {
  const x = await running(); x.t.brief(you, B("old")); x.t.brief(you, B("dropped")); await x.t.cancel(you, 2, "no"); let s = look(x.store); assert.deepEqual([s.goal, s.goal_state, s.done, s.total, s.report], ["ship it", "active", 0, 1, ""]);
  x.store.run("update tasks set state='done' where id=1"); x.repo.head = x.repo.tip; await x.t.report(lead, "all done, see README"); s = look(x.store); assert.deepEqual([s.goal_state, s.branch], ["finished", "team/result"]); assert.match(s.report, /^all done, see README/); await x.runner.tick(); assert.equal(doing(x).coordinator, "reporting");
  x.t.setGoal(you, "next"); x.t.brief(you, B("new")); s = look(x.store); assert.deepEqual([s.total, s.report, s.tasks.map((t) => t.title)], [1, "", ["new"]]);
  x.t.pause(you); assert.equal(look(x.store).paused, true); const n = await team(); assert.deepEqual([look(n.store).goal, look(n.store).goal_state], [null, "none"]);
});
test("a step is said in plain words", () => {
  const s = (tool: string, input: object) => step(tool, JSON.stringify(input));
  assert.equal(s("Bash", { command: "npm test", description: "Run the tests" }), "Run the tests"); assert.equal(s("Bash", { command: "cd /x\nnpm test" }), "Runs: cd /x");
  assert.equal(s("Edit", { file_path: "/w/engineer-1/src/a.ts" }), "Edits src/a.ts"); assert.equal(s("Read", { file_path: "/a.ts" }), "Reads a.ts"); assert.equal(s("Write", { file_path: "/x/y/z/b.ts" }), "Writes z/b.ts");
  assert.equal(s("WebSearch", { query: "GRPO 2026" }), "Searches the web: GRPO 2026"); assert.equal(s("WebFetch", { url: "https://arxiv.org/abs/1" }), "Reads https://arxiv.org/abs/1"); assert.equal(s("Task", { description: "Look around" }), "Look around"); assert.equal(s("Odd", { a: 1 }), "Uses Odd");
  assert.equal(step("Bash", '{"command":"python3 - <<E\\nprint(\\"hi\\")\\n and it is cut he'), "Runs: python3 - <<E"); assert.equal(step("Grep", undefined), "Uses Grep"); // what is recorded of a step can be cut short, or missing
});
