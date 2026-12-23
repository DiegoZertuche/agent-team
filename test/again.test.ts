import { test } from "node:test";
import assert from "node:assert/strict";
import { STAMP } from "../src/core/runner.ts";
import { readHook } from "../src/guardrails/claude-code.ts";
import { as, boxes, e1, lead, running, v1, you } from "./helpers.ts";

// What an agent was told at the start can get lost when its context fills up and is summarised. It gets all of it back.
const tool = (x: any, a: string) => x.runner.hook({ event: "PostToolUse", cwd: `/w/${a}`, tool: "Bash" });
const forgets = (x: any, a: string, more = {}) => x.runner.hook({ event: "SessionStart", cwd: `/w/${a}`, forgot: true, ...more });
const B = { to: "engineer", title: "Read the dates", body: "Leave the export alone", done: "it loads", files: ["dates.ts"] };

test("an agent whose context was summarised gets its instructions, its task and what the person said, word for word", async () => {
  const x = await running(); x.t.brief(lead, B); await x.runner.tick();
  await x.t.tell(you, "engineer-1", "never touch the archive"); await x.runner.tick(); await x.runner.hook({ event: "UserPromptSubmit", cwd: "/w/engineer-1", prompt: "and keep it in one file" });
  const got = await forgets(x, "engineer-1");
  assert.ok(got.startsWith(STAMP)); for (const r of [/summarised/, /BRIEFING for engineer-1/, /1  working  engineer-1  Read the dates/, /Leave the export alone/, /Done when: it loads/, /`team\/task-1`/, /never touch the archive/, /and keep it in one file/, /ship it/]) assert.match(got, r);
  assert.equal(await tool(x, "engineer-1"), ""); // all of it came at once
});
test("it is not told what the person said for an earlier goal, or to someone else", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() }); const x = await running();
  await x.t.tell(you, "engineer-1", "old wish"); await x.runner.tick(); t.mock.timers.tick(5000); x.t.setGoal(you, "a new one"); await x.t.tell(you, "engineer-2", "for the other"); await x.runner.tick();
  const got = await forgets(x, "engineer-1"); assert.doesNotMatch(got, /old wish|for the other/); assert.match(got, /a new one/); assert.match(got, /no task/);
});
test("the coordinator gets the whole list of work, and the questions it is waiting on", async () => {
  const x = await running(); x.t.brief(lead, B); await x.runner.tick(); await x.t.ask(lead, "which archive?");
  const got = await forgets(x, "coordinator"); assert.match(got, /1  working  engineer-1  Read the dates/); assert.match(got, /which archive\?/); assert.match(got, /BRIEFING for coordinator/);
});
test("a verifier gets back what it checks, and a checker what its agent is working on", async () => {
  const x = await running({}, ["engineer-1", "verifier-1"]); x.t.addAgent("engineer-1-checker", "checker", "engineer-1"); x.engine.workdir = (a) => `/w/${a}`;
  x.t.brief(lead, { ...B, verify: true }); await x.runner.tick(); x.engine.of("engineer-1").status.state = "busy"; await x.runner.hook({ event: "PreToolUse", cwd: "/w/engineer-1", transcript: "/t/engineer-1" });
  x.activity.set("/t/engineer-1", ["DOES: a", "DOES: b", "DOES: c", "DOES: d", "DOES: e"]); for (let i = 0; i < 4; i++) await x.runner.tick();
  assert.equal(x.store.agent("engineer-1-checker")!.state, "active"); assert.match(await forgets(x, "engineer-1-checker"), /engineer-1 has this now[\s\S]*Read the dates[\s\S]*BRIEFING for engineer-1-checker/);
  await x.t.done(e1, 1, "loads fine"); x.store.run("update tasks set reviewer='verifier-1' where id=1"); assert.match(await forgets(x, "verifier-1"), /Check task 1, Read the dates[\s\S]*loads fine/);
  void v1;
});
test("instructions too long for one go come in parts, each at the next step, before anything else, and without waking anyone", async () => {
  const x = await running(); x.runner.opts.briefing = () => Array.from({ length: 300 }, (_, i) => `rule ${i} ${"r".repeat(60)}`).join("\n"); // about 20,000 characters
  const n = boxes(x, "engineer-1").length, parts = [await forgets(x, "engineer-1")]; await x.runner.tick(); await x.runner.tick(); assert.equal(boxes(x, "engineer-1").length, n);
  x.t.wake("engineer-1", "NEWS"); parts.push(await tool(x, "engineer-1"), await tool(x, "engineer-1"));
  assert.ok(parts.every((p) => p.length > 1000 && p.length < 9600), parts.map((p) => p.length).join()); assert.match(parts[1], /^\[team runner\]\n.*part 2 of 3/); assert.match(parts[1], /NEWS$/); assert.match(parts[2], /part 3 of 3/);
  const rules = parts.join("\n").match(/^rule .*|^r+$/gm)!; assert.deepEqual(rules, Array.from({ length: 300 }, (_, i) => `rule ${i} ${"r".repeat(60)}`)); // no line is cut or lost
  assert.equal(await tool(x, "engineer-1"), "");
});
test("a second summary starts over, so old parts do not mix with new ones", async () => {
  const x = await running(); x.runner.opts.briefing = () => "x".repeat(20_000); await forgets(x, "engineer-1"); await forgets(x, "engineer-1");
  assert.match(await tool(x, "engineer-1"), /part 2 of 3/); assert.match(await tool(x, "engineer-1"), /part 3 of 3/); assert.equal(await tool(x, "engineer-1"), "");
});
test("nothing comes back at a normal start, before the agent has its work, or for a helper of the agent", async () => {
  const x = await running(); assert.equal(await x.runner.hook({ event: "SessionStart", cwd: "/w/engineer-1" }), ""); assert.equal(await forgets(x, "engineer-1", { inner: true }), "");
  x.store.run("update agents set state='checking' where name='engineer-1'"); assert.equal(await forgets(x, "engineer-1"), ""); assert.equal(await x.runner.hook({ event: "SessionStart", cwd: "/elsewhere", forgot: true }), "");
  void as;
});
test("Claude Code says when a session lost its context: after a summary, and after /clear", () => {
  const at = (source: string) => readHook({ hook_event_name: "SessionStart", cwd: "/w", source }).forgot;
  assert.deepEqual(["startup", "resume", "compact", "clear"].map(at), [false, false, true, true]);
});
