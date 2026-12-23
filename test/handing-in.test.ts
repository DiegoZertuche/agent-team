import { test } from "node:test";
import assert from "node:assert/strict";
import { command } from "../src/core/commands.ts";
import { as, boxes, e1, lead, running, you } from "./helpers.ts";

const c = "engineer-1-checker", B = (title: string, more: object = {}) => ({ to: "engineer", title, done: "it works", files: [`${title}.ts`], ...more });
/** An engineer at work on task 1, with a checker that has read everything so far. */
const atWork = async (limits = {}) => {
  const x = await running({ steps_per_look: 5, ...limits }, []); x.t.brief(lead, B("one")); for (let i = 0; i < 3; i++) await x.runner.tick();
  for (const a of ["engineer-1", "coordinator"]) x.engine.of(a).status.state = "busy"; x.repo.changed = ["one.ts"]; return x;
};
const did = (x: any, ...steps: string[]) => x.activity.set("/t/engineer-1", [...(x.activity.get("/t/engineer-1") ?? []), ...steps]);
/** Hand in while the runner goes on ticking. `reads`: what the checker does with what it is shown. */
const handIn = async (x: any, reads: (text: string) => Promise<unknown> | void = () => {}, { who = e1, id = 1, text = "I ran the tests" } = {}) => {
  const s = x.engine.of(`${who.name}-checker`), before = x.engine.onMessage; let over = false;
  x.engine.onMessage = async (a: string, t: string) => { await before(a, t); if (a === s.agent) { s.status.state = "busy"; setTimeout(async () => { await reads(t); s.status.state = "idle"; }, 5); } };
  const ticking = (async () => { while (!over) { await x.runner.tick(); await new Promise((r) => setTimeout(r, 2)); } })();
  try { return await (who === lead ? command(x.t, who, "report", { text }) : command(x.t, who, "done", { id, text })); } finally { over = true; await ticking; x.engine.onMessage = before; }
};

test("before work goes in, its checker reads the last steps and what is said about them", async () => {
  const x = await atWork(), n = boxes(x, c).length; did(x, "DOES edit", "DOES commit"); let state = "";
  await handIn(x, () => { state = x.store.task(1)!.state; });
  assert.equal(boxes(x, c).length, n + 1); assert.match(boxes(x, c).at(-1)!, /DOES edit\nDOES commit[\s\S]*engineer-1 is handing in task 1[\s\S]*> I ran the tests/);
  assert.equal(state, "working"); assert.equal(x.store.task(1)!.state, "done"); // it was not in yet while the checker read
});
test("a note that the checker sends then is heard before the work goes in", async () => {
  const x = await atWork(); did(x, "DOES commit");
  await assert.rejects(handIn(x, () => x.t.note(as(c), "no test was run")), /^Error: not yet[\s\S]*From your checker[\s\S]*you decide[\s\S]*> no test was run[\s\S]*send this again/);
  assert.equal(x.store.task(1)!.state, "working"); assert.equal(await x.runner.hook({ event: "PostToolUse", cwd: "/w/engineer-1" }), ""); // and only once
});
test("a note that was still on its way is heard first too", async () => {
  const x = await atWork(); await x.t.note(as(c), "the brief says tabs"); await assert.rejects(handIn(x), /the brief says tabs/);
});
test("a checker can hold a piece of work up once, and then its agent decides", async () => {
  const x = await atWork(); did(x, "one"); await assert.rejects(handIn(x, () => x.t.note(as(c), "first")), /first/); did(x, "two");
  await handIn(x, () => x.t.note(as(c), "second")); assert.equal(x.store.task(1)!.state, "done");
  x.t.brief(lead, B("two", { to: "engineer-1", files: ["one.ts"] })); x.t.dispatch(); did(x, "three"); await assert.rejects(handIn(x, () => x.t.note(as(c), "third"), { id: 2 }), /third/); // the next piece starts afresh
});
test("nobody waits long for a checker that is slow, and not at all for one that cannot look", async () => {
  const x = await atWork({ seconds_for_checker: 0.05 }), at = Date.now(); did(x, "one"); await handIn(x, () => new Promise((r) => setTimeout(r, 400))); assert.equal(x.store.task(1)!.state, "done"); assert.ok(Date.now() - at < 390);
  for (const cannot of [(y: any) => y.store.run(`update agents set state='failed' where name='${c}'`), (y: any) => y.store.set("paused", "1"), (y: any) => y.store.set("transcript:engineer-1", null), (y: any) => y.store.set(`activity:${c}`, "needs-person")]) {
    const y = await atWork(); cannot(y); const from = Date.now(); await command(y.t, e1, "done", { id: 1, text: "ok" }); assert.equal(y.store.task(1)!.state, "done"); assert.ok(Date.now() - from < 1000, String(cannot));
  }
});
test("an agent whose hand-in still waits for its checker is not told to get on with it", async () => {
  const x = await atWork(), s = x.engine.of("engineer-1"); x.engine.of(c).status.state = "busy"; did(x, "one"); const n = s.inbox.length, waits = command(x.t, e1, "done", { id: 1, text: "ok" });
  s.status.state = "idle"; for (let i = 0; i < 3; i++) await x.runner.tick(); assert.equal(s.inbox.length, n); // its command went on in the background, and its turn is over
  x.engine.of(c).status.state = "idle"; for (let i = 0; i < 3; i++) await x.runner.tick(); await waits; assert.equal(x.store.task(1)!.state, "done");
});
test("a checker at its hourly limit still reads what is handed in", async () => {
  const x = await atWork({ wakes_per_hour: 1 }), n = boxes(x, c).length; x.store.log("runner", "wake", { agent: c, count: 1 }); did(x, "one"); await handIn(x); assert.equal(boxes(x, c).length, n + 1);
});
test("work that would be refused anyway does not wait for a checker", async () => {
  const x = await atWork(), n = boxes(x, c).length; x.t.check = "make test"; did(x, "one");
  await assert.rejects(handIn(x, undefined, { id: 7 }), /there is no task 7/); x.t.brief(lead, B("two")); x.t.dispatch(); await assert.rejects(handIn(x, undefined, { id: 2 }), /you do not have task 2/); assert.equal(boxes(x, c).length, n);
  await assert.rejects(command(x.t, e1, "done", { id: 1, text: "ok", ran: { commit: x.repo.head, ok: false, output: "1 failed" } }), /1 failed/); assert.equal(x.store.get("look:engineer-1"), null);
});
test("the person comes first, and is heard together with the checker", async () => {
  const x = await atWork(); await x.t.tell(you, "engineer-1", "use tabs"); await assert.rejects(handIn(x, () => x.t.note(as(c), "no test was run")), /From your person:\nuse tabs[\s\S]*no test was run/);
});
test("a hand-in that came back for another reason does not use up the checker's turn", async () => {
  const x = await atWork(); await x.t.tell(you, "engineer-1", "use tabs"); await assert.rejects(handIn(x), /use tabs/); await assert.rejects(handIn(x, () => x.t.note(as(c), "no test was run")), /no test was run/);
});
test("what happens while the checker reads is shown to it too, however little it is", async () => {
  const x = await atWork(), n = boxes(x, c).length; did(x, "DOES commit"); let looks = 0;
  await handIn(x, () => { if (!looks++) did(x, "GETS a late result"); }); assert.equal(boxes(x, c).length, n + 2); assert.match(boxes(x, c).at(-1)!, /GETS a late result/); assert.doesNotMatch(boxes(x, c).at(-1)!, /DOES commit|handing in/);
});
test("the coordinator's checker reads the report before the person gets it", async () => {
  const x = await running({}, []); x.engine.of("coordinator").status.state = "busy"; x.t.addAgent("coordinator-checker", "checker", "coordinator"); for (let i = 0; i < 3; i++) await x.runner.tick(); x.repo.head = x.repo.tip;
  await assert.rejects(handIn(x, () => x.t.note(as("coordinator-checker"), "nobody opened the page"), { who: lead, text: "all done" }), /nobody opened the page/); assert.equal(x.store.get("goal_state"), "active");
  await handIn(x, undefined, { who: lead, text: "all done, and I opened the page" }); assert.equal(x.store.get("goal_state"), "finished");
});
