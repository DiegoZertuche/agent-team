import { test } from "node:test";
import assert from "node:assert/strict";
import { command } from "../src/core/commands.ts";
import { as, boxes, e1, e2, lead, r1, running, wakes, you } from "./helpers.ts";

const B = (title: string, more: object = {}) => ({ to: "engineer", title, body: "Read every line.", done: "it works", files: [`${title}.ts`], ...more });
const edit = (x: any, id: number, more: object, by = lead) => command(x.t, by, "edit", { id, ...more });
const tool = (x: any, a: string) => x.runner.hook({ event: "PostToolUse", cwd: `/w/${a}` });
const busy = async (x: any, ...who: string[]) => { await x.runner.tick(); for (const a of who) x.engine.of(a).status.state = "busy"; };

test("a brief that waits can be changed, and keeps its number and everything that is not mentioned", async () => {
  const x = await running(); x.t.brief(lead, B("one")); x.t.brief(lead, B("two", { needs: [1] })); x.t.brief(lead, B("three"));
  assert.match(await edit(x, 2, { done: "it prints 2" }), /two\n[\s\S]*Read every line\.\n\nDone when: it prints 2/); assert.deepEqual([x.store.task(2)!.title, x.store.task(2)!.files, x.store.task(2)!.needs], ["two", ["two.ts"], [1]]);
  await edit(x, 2, { body: "Read the first line." }); assert.equal(x.store.task(2)!.body, "Read the first line.\n\nDone when: it prints 2");
  await edit(x, 2, { add: "Skip comments." }); assert.equal(x.store.task(2)!.body, "Read the first line.\n\nSkip comments.\n\nDone when: it prints 2");
  await edit(x, 2, { title: "both", files: ["b.ts", "c.ts"], needs: [1, 3], verify: true }); const t = x.store.task(2)!;
  assert.deepEqual([t.title, t.files, t.needs, t.verify, t.body], ["both", ["b.ts", "c.ts"], [1, 3], true, "Read the first line.\n\nSkip comments.\n\nDone when: it prints 2"]);
  await edit(x, 2, { add: "And that." }); assert.equal(x.store.task(2)!.verify, true); await edit(x, 3, { body: "The old one said:\n\nDone when: never" }); await edit(x, 3, { done: "it prints 3" }); assert.equal(x.store.task(3)!.body, "The old one said:\n\nDone when: never\n\nDone when: it prints 3");
  assert.equal(x.store.tasks().length, 3); assert.deepEqual(wakes(x, "engineer-1").filter((w) => /changed task/.test(w)), []); // nobody has it yet
});
test("whoever gets a changed brief sees only how it reads now", async () => {
  const x = await running(); x.t.brief(lead, B("one", { body: "", done: "it prints 1" })); await edit(x, 1, { add: "Budget: 100." }); assert.equal(x.store.task(1)!.body, "Budget: 100.\n\nDone when: it prints 1");
  await x.runner.tick(); assert.match(boxes(x, "engineer-1").at(-1)!, /A brief for you[\s\S]*Budget: 100\./);
});
test("whoever is working on it hears what is new at the next step, and cannot hand in before", async () => {
  const x = await running(); x.t.brief(lead, B("one")); await busy(x, "engineer-1"); x.repo.changed = ["one.ts"];
  assert.match(await edit(x, 1, { add: "The budget is 100 now." }), /engineer-1 hears/); assert.equal(x.store.task(1)!.state, "working"); assert.equal(x.store.task(1)!.holder, "engineer-1");
  await assert.rejects(command(x.t, e1, "done", { id: 1, text: "ok" }), /not yet[\s\S]*coordinator changed task 1[\s\S]*The budget is 100 now\.[\s\S]*send this again/);
  await edit(x, 1, { done: "it prints 1" }); const said = await tool(x, "engineer-1"); assert.match(said, /^\[team runner\]\ncoordinator changed task 1[\s\S]*Done when: it prints 1[\s\S]*team show 1/); assert.doesNotMatch(said, /Read every line|budget/); assert.equal(await tool(x, "engineer-1"), "");
  await command(x.t, e1, "done", { id: 1, text: "ok" }); assert.equal(x.store.task(1)!.state, "done");
});
test("a long change reaches an agent at work as well", async () => {
  const x = await running(); x.t.brief(lead, B("one", { verify: true })); await busy(x, "engineer-1"); await edit(x, 1, { body: "wordy ".repeat(3000) }); const said = await tool(x, "engineer-1"); assert.match(said, /wordy/); assert.doesNotMatch(said, /verifier/); // that was asked for before
  await assert.rejects(edit(x, 1, {}), /what should change/);
});
test("only whoever wrote a brief, the coordinator and the person can change it", async () => {
  const x = await running({}, ["engineer-1", "engineer-2", "researcher-1"]); x.t.brief(r1, B("one", { to: "engineer-1" })); await busy(x, "engineer-1");
  for (const by of [e1, e2]) await assert.rejects(edit(x, 1, { add: "more" }, by), /only whoever asked for it, or the coordinator/); await assert.rejects(edit(x, 1, { add: "more" }, as("verifier-1")), /only whoever asked/);
  await edit(x, 1, { add: "from r1", files: ["one.ts", "r.ts"] }, r1); await edit(x, 1, { add: "from the lead" }); await edit(x, 1, { add: "from you" }, you);
  assert.match(x.store.task(1)!.body, /from r1\n\nfrom the lead\n\nfrom you/); assert.match(wakes(x, "engineer-1").at(-1)!, /^From your person[\s\S]*from you/);
  assert.deepEqual(wakes(x, "researcher-1").map((w) => w.split("\n")[0].replace(/\..*/, "")), ["coordinator changed task 1, which you asked for", "your person changed task 1, which you asked for"]);
});
test("a brief that is finished, dropped or being checked stays as it is", async () => {
  const x = await running(); for (const n of ["one", "two", "three"]) x.t.brief(lead, B(n, { verify: n === "three" })); await busy(x, "engineer-1", "engineer-2"); x.repo.changed = ["one.ts"];
  await x.t.done(e1, 1, "ok"); x.t.cancel(lead, 2); x.t.dispatch(); x.repo.changed = ["three.ts"]; await x.t.done(as(x.store.task(3)!.holder!), 3, "ok"); const before = x.store.tasks();
  await assert.rejects(edit(x, 1, { add: "more" }), /already done[\s\S]*new brief/); await assert.rejects(edit(x, 2, { add: "more" }), /already canceled/); await assert.rejects(edit(x, 3, { add: "more" }), /being checked/); assert.deepEqual(x.store.tasks(), before);
});
test("a change that breaks a brief is refused and changes nothing", async () => {
  const x = await running({}, ["engineer-1"]); x.t.brief(lead, B("one")); x.t.brief(lead, B("two", { needs: [1] })); x.t.brief(lead, B("three", { needs: [2] })); x.t.brief(lead, { to: "verifier", title: "look", done: "what is broken", files: [], needs: [3] }); await busy(x, "engineer-1"); const before = x.store.tasks();
  for (const [id, more, why] of [[2, {}, /what should change/], [2, { title: "two", files: ["two.ts"], verify: false }, /what should change/], [2, { title: " " }, /needs a title/], [2, { done: " " }, /how someone else can tell/], [2, { needs: [3] }, /task 3 waits for task 2/], [2, { needs: [2] }, /task 2 waits for task 2/],
    [2, { needs: [9] }, /no task 9/], [1, { needs: [3] }, /has begun/], [4, { files: ["a.ts"] }, /verifier changes nothing/], [9, { add: "x" }, /no task 9/]] as const) await assert.rejects(edit(x, id, more), why, JSON.stringify(more));
  assert.deepEqual(x.store.tasks(), before);
});
test("files added in a change are treated like any others that are added", async () => {
  const x = await running(); x.t.brief(lead, B("one")); x.t.brief(lead, B("two")); await busy(x, "engineer-1", "engineer-2"); for (const a of ["engineer-1", "engineer-2"]) await tool(x, a);
  await edit(x, 1, { files: ["one.ts", "two.ts"] }); assert.match(await tool(x, "engineer-2"), /engineer-1 also changes `two\.ts`/); assert.match(await tool(x, "engineer-1"), /Files: one\.ts, two\.ts[\s\S]*engineer-2 also changes `two\.ts`|engineer-2 also changes `two\.ts`[\s\S]*Files: one\.ts, two\.ts/);
  assert.deepEqual(x.store.all("select data from log where kind='files.added'").map((l) => JSON.parse(l.data)), [{ id: 1, files: ["two.ts"] }]);
  x.t.brief(lead, B("tests", { reviewer: "you" })); x.store.run("update tasks set state='done' where title='tests'"); await assert.rejects(edit(x, 1, { files: ["tests.ts"], add: "x" }), /your person approved that/); assert.doesNotMatch(x.store.task(1)!.body, /x$/);
  await edit(x, 1, { files: ["one.ts", "tests.ts"] }, you); assert.deepEqual([x.store.task(1)!.reviewer, x.store.task(1)!.verify], ["you", true]); // the person can, and looks at it again
  await edit(x, 1, { files: ["one.ts"] }); assert.deepEqual(x.store.task(1)!.files, ["one.ts"]);
});
test("work that passed its check needs a new one when the brief changes after that", async () => {
  const x = await running(); x.t.brief(lead, B("one", { verify: true })); await busy(x, "engineer-1"); x.repo.changed = ["one.ts"]; await x.t.done(e1, 1, "ok"); x.t.dispatch(); x.repo.head = "beef"; x.repo.tip = "f00d"; x.repo.behind = true;
  await x.t.pass(as(x.store.task(1)!.reviewer!), 1, "fine"); assert.equal(x.store.task(1)!.state, "ready"); assert.ok(x.store.task(1)!.passed);
  await edit(x, 1, { add: "And tabs." }); assert.equal(x.store.task(1)!.passed, ""); x.t.dispatch(); assert.match(wakes(x, "engineer-1").at(-1)!, /And tabs\./); assert.doesNotMatch(wakes(x, "engineer-1").at(-1)!, /passed its check/);
});
test("a blocked task can be changed before it goes on, and its agent then reads all of it", async () => {
  const x = await running(); x.t.brief(lead, B("one")); x.t.brief(lead, B("two")); await busy(x, "engineer-1"); await x.t.block(e1, 1, "no key"); await edit(x, 1, { add: "Use the fake key.", needs: [2] }); assert.deepEqual(x.store.task(1)!.needs, [2]); assert.ok(!wakes(x, "engineer-1").some((w) => /changed task/.test(w))); // it has stopped, so nothing is urgent
  assert.match(x.t.unblock(e1, 1, "found it"), /Use the fake key\./);
});
test("nobody gives work out or changes it past something the person just said", async () => {
  const x = await running(); x.t.brief(lead, B("one")); await x.t.tell(you, "coordinator", "stop, the limit is 50"); await assert.rejects(edit(x, 1, { add: "The limit is 100." }), /not yet[\s\S]*the limit is 50/); assert.doesNotMatch(x.store.task(1)!.body, /100/);
});
test("an agent that starts over does not hear of changes to work that it no longer has", async () => {
  const x = await running(); x.t.brief(lead, B("one", { to: "engineer-1" })); await busy(x, "engineer-1"); await edit(x, 1, { add: "And tabs." }); x.engine.of("engineer-1").status.state = "failed"; await x.runner.tick(); assert.deepEqual(wakes(x, "engineer-1"), []);
});
test("the log keeps how a brief read before, and who changed it", async () => {
  const x = await running(); x.t.brief(lead, B("one")); await edit(x, 1, { done: "it prints 1" }, you); const l = x.store.one("select actor, data from log where kind='task.edited'")!;
  assert.equal(l.actor, "you"); assert.deepEqual(JSON.parse(l.data).was, { title: "one", body: "Read every line.\n\nDone when: it works", files: ["one.ts"], needs: [], verify: false });
});
