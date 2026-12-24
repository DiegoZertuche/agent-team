import { test } from "node:test";
import assert from "node:assert/strict";
import { command } from "../src/core/commands.ts";
import { readHook } from "../src/guardrails/claude-code.ts";
import { boxes, dies, e1, e2, lead, r1, running, team, v1, wakes, you } from "./helpers.ts";

const B = (title: string, more: object = {}) => ({ to: "engineer", title, done: "it works", files: [`${title}.ts`], verify: true, ...more });
/** Let the agents that were started, checked and briefed along the way settle. */
const ticks = async (x: any, n = 2) => { for (let i = 0; i < n; i++) await x.runner.tick(); };

test("no session starts before there is a goal", async () => {
  const x = await team(); await x.runner.tick(); assert.equal(x.engine.sessions.size, 0);
  x.t.setGoal(you, "g"); await x.runner.tick(); assert.equal(x.engine.sessions.size, 3);
  assert.equal(x.engine.of("engineer-1").branch, "team/engineer-1");
});
test("an agent gets its briefing only after its guardrails are proven", async () => {
  const x = await team(); x.engine.workdir = (a) => `/w/${a}`; x.t.setGoal(you, "g");
  await x.runner.hook({ event: "SessionStart", cwd: "/w/coordinator" });
  await x.runner.hook({ event: "SessionStart", cwd: "/w/engineer-1" });
  await x.runner.tick(); await x.runner.tick();
  assert.match(boxes(x, "engineer-1")[1], /BRIEFING for engineer-1/);
  assert.equal(boxes(x, "engineer-2").length, 1); // the probe and nothing else
  assert.equal(x.store.agent("engineer-2")!.state, "unguarded");
  assert.match(x.t.openAsks()[0].text, /did not start engineer-2/);
});
test("an agent running without permission checks gets no work, even if its hooks ran", async () => {
  const x = await team({}, ["engineer-1"]); x.engine.workdir = (a) => `/w/${a}`; x.t.setGoal(you, "g");
  for (const a of ["coordinator", "engineer-1"]) await x.runner.hook({ event: "SessionStart", cwd: `/w/${a}` });
  await x.runner.tick(); x.engine.of("engineer-1").status.unsafe = "it runs with full access"; await x.runner.tick();
  assert.equal(x.store.agent("engineer-1")!.state, "unguarded"); assert.equal(boxes(x, "engineer-1").length, 1);
});
test("retry gives an unguarded agent a new session that must prove itself again", async () => {
  const x = await team({}, ["engineer-1"]); x.engine.workdir = (a) => `/w/${a}`; x.t.setGoal(you, "g");
  await x.runner.hook({ event: "SessionStart", cwd: "/w/coordinator" });
  await x.runner.tick(); await x.runner.tick(); assert.equal(x.store.agent("engineer-1")!.state, "unguarded");
  x.t.retry(you, "engineer-1"); assert.equal(x.t.openAsks().length, 0);
  await x.runner.tick(); await x.runner.hook({ event: "SessionStart", cwd: "/w/engineer-1" }); await x.runner.tick();
  assert.equal(x.store.agent("engineer-1")!.state, "active"); assert.match(boxes(x, "engineer-1").at(-1)!, /BRIEFING/);
});

test("a mention reaches the agent as information, not as an order", async () => {
  const x = await running(); await x.t.post(e2, "@engineer-1 the parser drops tabs"); await x.runner.tick();
  assert.match(boxes(x, "engineer-1").at(-1)!, /not an instruction or approval[\s\S]*> @engineer-1 the parser drops tabs/);
  assert.doesNotMatch(boxes(x, "coordinator").at(-1)!, /tabs/);
});
test("a post is handled once even if the board returns it again", async () => {
  const x = await running(); await x.t.post(e2, "@engineer-1 look"); await x.runner.tick(); const n = boxes(x, "engineer-1").length;
  x.store.set("bookmark", "0"); await x.runner.tick(); assert.equal(boxes(x, "engineer-1").length, n);
});
test("a busy agent is left alone, and gets everything in one message when it is idle", async () => {
  const x = await running(); const s = x.engine.of("engineer-1"), n = s.inbox.length; s.status.state = "busy";
  await x.t.post(e2, "@engineer-1 one"); await x.runner.tick(); await x.t.post(e2, "@engineer-1 two"); await x.runner.tick();
  assert.equal(s.inbox.length, n);
  s.status.state = "idle"; await x.runner.tick();
  assert.equal(s.inbox.length, n + 1); assert.match(s.inbox.at(-1)!, /one[\s\S]*two/);
});
test("nothing is ever sent to a session that waits for the person", async () => {
  const x = await running(); const s = x.engine.of("engineer-1"), n = s.inbox.length; s.status.state = "needs-person";
  await x.t.post(e2, "@engineer-1 yes, go ahead"); await x.runner.tick(); await x.runner.tick();
  assert.equal(s.inbox.length, n);
  assert.equal(x.t.openAsks().length, 1); assert.match(x.t.openAsks()[0].text, /engineer-1 is waiting for you.*fake:\/\//);
  s.status.state = "idle"; await x.runner.tick(); assert.equal(x.t.openAsks().length, 0); assert.equal(s.inbox.length, n + 1);
});
test("the person can post without naming anyone, and the coordinator gets it", async () => {
  const x = await running(); x.board.person("also cover unicode"); await x.runner.tick();
  assert.match(boxes(x, "coordinator").at(-1)!, /From your person[\s\S]*also cover unicode/);
  x.board.person("@engineer-1 stop using regex"); await x.runner.tick();
  assert.match(boxes(x, "engineer-1").at(-1)!, /From your person[\s\S]*stop using regex/);
});
test("agents cannot go on in one thread forever without the person", async () => {
  const x = await running({ replies_without_you: 3 }); const p = x.board.person("@engineer-1 @engineer-2 discuss"); await x.runner.tick();
  for (let i = 0; i < 6; i++) { await x.t.post(i % 2 ? e1 : e2, `@${i % 2 ? "engineer-2" : "engineer-1"} reply ${i}`, p.id); await x.runner.tick(); }
  const all = [...boxes(x, "engineer-1"), ...boxes(x, "engineer-2")].join("\n");
  assert.match(all, /reply 2/); assert.doesNotMatch(all, /reply 3/);
  assert.equal(x.t.openAsks().length, 1);
  x.board.person("go on", p.id); await x.runner.tick();
  await x.t.post(e2, "@engineer-1 reply 9", p.id); await x.runner.tick(); assert.match(boxes(x, "engineer-1").at(-1)!, /reply 9/);
});
test("an agent stops being woken at its hourly limit, and the person is told once", async () => {
  const x = await running({ wakes_per_hour: 3 });
  for (let i = 0; i < 5; i++) { await x.t.post(e2, `@engineer-1 n${i}`); await x.runner.tick(); }
  assert.equal(boxes(x, "engineer-1").length, 1 + 3);
  const told = () => x.store.all("select * from asks where kind='limit'").length; assert.equal(told(), 1);
  x.store.run("update log set at=at-3700000 where kind='wake'"); for (let i = 0; i < 5; i++) { await x.t.post(e2, `@engineer-1 m${i}`); await x.runner.tick(); }
  assert.equal(boxes(x, "engineer-1").length, 1 + 3 + 3); assert.equal(told(), 2); // the hour passed, and then it reached the limit again
});
test("the team pauses itself when the goal runs past its hours", async () => {
  const x = await running({ hours_per_goal: 1 }); x.store.set("started", String(Date.now() - 2 * 3600_000));
  await x.t.post(e2, "@engineer-1 hi"); const n = boxes(x, "engineer-1").length; await x.runner.tick(); await x.runner.tick();
  assert.equal(boxes(x, "engineer-1").length, n); assert.equal(x.t.openAsks().length, 1);
  x.t.resume(you); await x.runner.tick(); assert.equal(boxes(x, "engineer-1").length, n + 1); assert.equal(x.t.openAsks().length, 0);
});
test("a team has a whole day for a goal before it stops to ask", async () => {
  const x = await running(), at = async (h: number) => { x.store.set("started", String(Date.now() - h * 3600_000)); await x.runner.tick(); return x.t.openAsks().length; };
  assert.equal(await at(23), 0); assert.equal(await at(25), 1);
});
test("pause stops every wake until resume", async () => {
  const x = await running(); x.t.pause(you); const n = boxes(x, "engineer-1").length;
  await x.t.post(e2, "@engineer-1 hi"); await x.runner.tick(); assert.equal(boxes(x, "engineer-1").length, n);
  x.t.resume(you); await x.runner.tick(); assert.equal(boxes(x, "engineer-1").length, n + 1);
});

// ---- briefs reach agents ----

test("a brief starts an agent, and it gets its instructions and the brief together", async () => {
  const x = await running({}, []); x.t.brief(lead, B("parse dates")); await x.runner.tick();
  assert.deepEqual(x.store.agents().map((a) => a.name), ["coordinator", "engineer-1", "engineer-1-checker"]); assert.ok(x.board.members.has("engineer-1")); // it can post
  assert.deepEqual([x.engine.of("engineer-1").role, x.engine.of("engineer-1-checker").role], ["engineer", "checker"]);
  await x.runner.tick(); const got = boxes(x, "engineer-1"); assert.equal(got.length, 2); assert.match(got[1], /BRIEFING for engineer-1[\s\S]*brief for you, from coordinator[\s\S]*parse dates/);
});
test("the keys of agents that join are handed out before they start", async () => {
  const x = await running({}, []); const got: string[] = []; x.t.onJoined = (ks) => { for (const k of ks) { got.push(k.name); assert.equal(x.t.identify(k.key).name, k.name); assert.equal(x.engine.sessions.size, 1); } };
  x.t.brief(lead, B("one")); await x.runner.tick(); assert.deepEqual(got, ["engineer-1", "engineer-1-checker"]);
});
test("no brief goes out while the team is paused or the goal is met", async () => {
  const x = await running(); x.t.brief(lead, B("one")); x.t.pause(you); await ticks(x); assert.equal(x.store.task(1)!.holder, null);
  x.t.resume(you); x.store.set("goal_state", "finished"); await ticks(x); assert.equal(x.store.task(1)!.holder, null);
});
test("a new verifier starts at the commit it has to check", async () => {
  const x = await running(); x.t.brief(lead, B("one")); await x.runner.tick(); await x.t.done(e1, 1, "ok"); await ticks(x);
  assert.equal(x.engine.of("verifier-1").base, "c0ffee1234567890"); assert.match(boxes(x, "verifier-1").at(-1)!, /BRIEFING for verifier-1[\s\S]*Check task 1/); assert.equal(x.engine.of("engineer-1").base, "c0ffee1234567890");
  await x.t.pass(v1, 1, "ok"); const n = boxes(x, "verifier-1").length; await x.t.post(e1, "@verifier-1 thanks"); await ticks(x); assert.equal(boxes(x, "verifier-1").length, n); // it has stopped
  assert.match(boxes(x, "coordinator").at(-1)!, /engineer-1 finished what you asked for/);
});
test("a second check points at what changed since the first", async () => {
  const x = await running(); x.t.brief(lead, B("one")); await x.runner.tick(); await x.t.done(e1, 1, "ok"); await ticks(x); await x.t.fail(v1, 1, "wrong"); await x.runner.tick();
  assert.match(boxes(x, "engineer-1").at(-1)!, /came back to you[\s\S]*wrong/); x.repo.head = "beef00112233"; await x.t.done(e1, 1, "ok"); await x.runner.tick();
  assert.match(boxes(x, "verifier-1").at(-1)!, /You sent the last version back[\s\S]*git diff c0ffee1234 beef001122/);
});

// ---- agents that stop or die ----

const later = (x: any, a: string, n: number) => { const w = JSON.parse(x.store.get("wait:" + a)); x.store.set("wait:" + a, JSON.stringify({ ...w, until: w.until - n * 60_000 })); };
const acts = (x: any, a: string) => x.runner.hook({ event: "PreToolUse", cwd: `/w/${a}`, tool: "Bash", input: "{}" });
const asked = (x: any, a: string) => boxes(x, a).filter((m) => /waiting, stuck or done/.test(m)).length;
test("an agent that stops with work left is asked how it stands, and keeps its brief however often that happens", async () => {
  const x = await running(); x.t.brief(lead, B("one")); await ticks(x);
  assert.equal(asked(x, "engineer-1"), 1); for (const r of [/still have task 1/, /team wait/, /team block/, /team done/]) assert.match(boxes(x, "engineer-1").at(-1)!, r);
  for (let i = 0; i < 6; i++) { await acts(x, "engineer-1"); await x.runner.tick(); }
  assert.equal(asked(x, "engineer-1"), 7); assert.deepEqual([x.store.task(1)!.state, x.store.task(1)!.holder], ["working", "engineer-1"]); assert.ok(!boxes(x, "coordinator").some((m) => /without doing anything/.test(m)));
});
test("when it does nothing at all after being asked, the coordinator hears it once, and decides", async () => {
  const x = await running({}, ["engineer-1", "researcher-1"]); x.t.brief(lead, B("one")); x.store.run("update tasks set created_by='researcher-1'"); await ticks(x, 9);
  assert.equal(asked(x, "engineer-1"), 3); assert.deepEqual([x.store.task(1)!.state, x.store.task(1)!.holder], ["working", "engineer-1"]);
  const l = boxes(x, "coordinator").filter((m) => /engineer-1 has stopped three times without doing anything/.test(m)); assert.equal(l.length, 1); assert.match(l[0], /task 1[\s\S]*@engineer-1[\s\S]*team cancel 1/);
  await acts(x, "engineer-1"); await ticks(x); assert.ok(asked(x, "engineer-1") > 3); // it is back, so it is asked again
});
test("an agent says what it waits for and how long, is left alone until then, and is woken when the time is over", async () => {
  const x = await running(); x.t.brief(lead, B("one")); await x.runner.tick(); assert.match(x.t.wait(e1, 30, "the training run"), /30 minutes[\s\S]*earlier[\s\S]*End your turn/); const n = boxes(x, "engineer-1").length;
  assert.match(x.t.describe(x.store.task(1)!), /engineer-1 waits until \d\d:\d\d for the training run/); await ticks(x, 5); assert.equal(boxes(x, "engineer-1").length, n);
  assert.ok(!boxes(x, "coordinator").some((m) => /Everyone is idle/.test(m))); // someone waits, so the team has not come to a stop
  later(x, "engineer-1", 31); await x.runner.tick(); assert.match(boxes(x, "engineer-1").at(-1)!, /time you asked for is over[\s\S]*the training run[\s\S]*team wait/); assert.equal(x.store.get("wait:engineer-1"), null); assert.doesNotMatch(x.t.describe(x.store.task(1)!), /waits/);
});
test("a message wakes an agent that waits, and it is still woken when the time is over", async () => {
  const x = await running(); x.t.brief(lead, B("one")); await x.runner.tick(); x.t.wait(e1, 30, "the run"); await x.t.post(e2, "@engineer-1 look"); await ticks(x); assert.match(boxes(x, "engineer-1").at(-1)!, /look/);
  const n = boxes(x, "engineer-1").length; await ticks(x, 3); assert.equal(boxes(x, "engineer-1").length, n); later(x, "engineer-1", 31); await x.runner.tick(); assert.match(boxes(x, "engineer-1").at(-1)!, /the run/);
});
test("what an agent waited for does not wake it once that work is out of its hands", async () => {
  const x = await running(); x.t.brief(lead, B("one", { verify: false })); await x.runner.tick(); x.t.wait(e1, 30, "the run"); await x.t.done(e1, 1, "ok"); later(x, "engineer-1", 31); const n = boxes(x, "engineer-1").length; await ticks(x, 2);
  assert.equal(boxes(x, "engineer-1").length, n); assert.equal(x.store.get("wait:engineer-1"), null);
});
test("a wait needs a time, a reason and some work, and only the coordinator can wait without a brief", async () => {
  const x = await running(); for (const n of [0, -5, NaN, 1441]) assert.throws(() => x.t.wait(e1, n, "x"), /how many minutes/); assert.throws(() => x.t.wait(e1, 5, "x"), /no task[\s\S]*end your turn/);
  x.t.brief(lead, B("one")); await x.runner.tick(); assert.throws(() => x.t.wait(e1, 5, " "), /what you wait for/); x.t.wait(lead, 5, "the review"); later(x, "coordinator", 6); await x.runner.tick(); assert.match(boxes(x, "coordinator").at(-1)!, /the review/);
});
test("whoever asked a question waits for the answer, an hour at most", async () => {
  const x = await running(); x.t.brief(lead, B("one")); await x.runner.tick(); assert.match(await x.t.ask(e1, "tabs?"), /an hour/); x.engine.of("coordinator").status.state = "busy"; const n = boxes(x, "engineer-1").length; await ticks(x, 4); assert.equal(boxes(x, "engineer-1").length, n);
  later(x, "engineer-1", 61); await x.runner.tick(); assert.match(boxes(x, "engineer-1").at(-1)!, /Nobody has answered[\s\S]*tabs\?/);
  await x.t.ask(e1, "or spaces?"); await x.t.post(lead, "@engineer-1 spaces"); await ticks(x); assert.equal(x.store.get("wait:engineer-1"), null); // it has its answer
});
test("a verifier that walks away is replaced by a new one, but not forever", async () => {
  const x = await running({ review_attempts: 2 }); x.t.brief(lead, B("one")); await x.runner.tick(); await x.t.done(e1, 1, "ok"); await ticks(x);
  await ticks(x, 2); assert.match(boxes(x, "verifier-1").at(-1)!, /still have task 1/); assert.match(boxes(x, "verifier-1").at(-1)!, /team pass/); await ticks(x, 3);
  assert.deepEqual([x.store.agent("verifier-1")!.state, x.store.task(1)!.reviewer], ["stopped", "verifier-2"]); await ticks(x, 7);
  assert.deepEqual([x.store.agent("verifier-2")!.state, x.store.task(1)!.state], ["stopped", "blocked"]); assert.equal(x.store.agent("verifier-3"), undefined);
});
test("an agent that waits for a brief it wrote keeps its own, and is not asked", async () => {
  const x = await running({}, ["engineer-1", "engineer-2", "researcher-1"]); x.t.brief(lead, { to: "researcher", title: "q", done: "d", files: [] }); await x.runner.tick();
  assert.match(await x.t.post(r1, "@engineer-2 does this format work for you?"), /cannot go on until they answer[\s\S]*team wait/); x.t.wait(r1, 60, "engineer-2"); const n = boxes(x, "researcher-1").length; x.engine.of("engineer-2").status.state = "busy"; await ticks(x, 5); assert.equal(boxes(x, "researcher-1").length, n);
  await x.t.post(e2, "@researcher-1 yes"); await x.runner.tick(); assert.match(boxes(x, "researcher-1").at(-1)!, /> @researcher-1 yes/); x.store.set("wait:researcher-1", null);
  x.t.brief(r1, B("try")); x.engine.onMessage = (a) => { if (a === "engineer-1") x.engine.of(a).status.state = "busy"; }; const m = boxes(x, "researcher-1").length; await ticks(x, 5);
  assert.equal(boxes(x, "researcher-1").length, m); assert.equal(x.store.task(1)!.holder, "researcher-1"); // its own brief is under way
  await x.t.done(e1, 2, "ok"); x.engine.of("engineer-1").status.state = "idle"; await ticks(x); await x.t.pass(v1, 2, "ok"); await x.runner.tick(); assert.match(boxes(x, "researcher-1").at(-1)!, /finished what you asked for/);
  await x.runner.tick(); assert.match(boxes(x, "researcher-1").at(-1)!, /still have task 1/); // now it is up to this one again
});
test("when an agent dies, its brief goes to another one, and so does what it was checking", async () => {
  const x = await running({}, ["engineer-1"]); x.t.brief(lead, B("a")); x.t.brief(lead, B("b")); await ticks(x); x.engine.of("engineer-2").status.state = "busy"; dies(x, "engineer-1"); await x.runner.tick(); await ticks(x);
  assert.equal(x.store.agent("engineer-1")!.state, "failed"); assert.deepEqual([x.store.task(1)!.state, x.store.task(1)!.holder], ["working", "engineer-3"]);
  assert.ok(boxes(x, "coordinator").some((m) => /engineer-1's session failed[\s\S]*Task 1/.test(m)));
  await x.t.done(e2, 2, "ok"); await ticks(x); dies(x, "verifier-1"); await ticks(x); assert.equal(x.store.task(2)!.reviewer, "verifier-2");
});
test("a checker that dies is reported and holds nobody up", async () => {
  const x = await running({}, []); x.t.brief(lead, B("a")); await ticks(x); dies(x, "engineer-1-checker"); await x.runner.tick();
  assert.equal(x.t.openAsks().length, 0); assert.match(x.board.posts.at(-1)!.text, /nobody follows engineer-1/); assert.equal(x.store.task(1)!.holder, "engineer-1");
});

// ---- a turn that broke off ----

const minutes = (x: any, n: number) => { for (const r of x.store.all("select key, value from kv where key like 'broke:%'")) { const b = JSON.parse(r.value); x.store.set(r.key, JSON.stringify({ ...b, at: b.at - n * 60_000 })); } };
const breaks = (x: any, ...a: string[]) => { for (const n of a) x.engine.of(n).status.state = "failed"; };
test("an agent whose turn broke off goes on in the same session, and keeps its brief", async () => {
  const x = await running({}, ["engineer-1"]); x.t.brief(lead, B("a")); await ticks(x); const n = boxes(x, "engineer-1").length; breaks(x, "engineer-1"); await ticks(x, 3);
  assert.equal(boxes(x, "engineer-1").length, n); minutes(x, 1); await ticks(x, 3); // not at once, and once only
  assert.equal(boxes(x, "engineer-1").length, n + 1); assert.match(boxes(x, "engineer-1").at(-1)!, /broke off[\s\S]*Go on where you were/); assert.equal(x.store.task(1)!.holder, "engineer-1"); assert.equal(x.board.posts.filter((p) => /broke off/.test(p.text)).length, 0);
  x.engine.of("engineer-1").status.state = "idle"; await x.runner.tick(); assert.equal(x.store.get("broke:engineer-1"), null); assert.equal(x.store.agent("engineer-1")!.state, "active");
});
test("an agent that breaks off again and again, alone, is given up", async () => {
  const x = await running({}, ["engineer-1"]); x.t.brief(lead, B("a")); await ticks(x); breaks(x, "engineer-1"); await x.runner.tick(); minutes(x, 1); await x.runner.tick(); minutes(x, 5); await x.runner.tick();
  assert.equal(x.store.agent("engineer-1")!.state, "active"); await x.runner.tick(); assert.equal(x.store.agent("engineer-1")!.state, "failed"); await ticks(x); assert.equal(x.store.task(1)!.holder, "engineer-2");
});
test("a turn that broke off long ago does not count against an agent that went on working", async () => {
  const x = await running({}, ["engineer-1"]); breaks(x, "engineer-1"); await x.runner.tick(); minutes(x, 1); await x.runner.tick(); x.engine.of("engineer-1").status.state = "busy"; await x.runner.tick(); assert.ok(x.store.get("broke:engineer-1")); // it may still break off right away
  minutes(x, 6); await x.runner.tick(); assert.equal(x.store.get("broke:engineer-1"), null);
});
test("when several break off, it is not about them: nobody is given up or added, the person hears it once, and all go on when it is over", async () => {
  const x = await running({}, ["engineer-1", "engineer-2"]); for (const n of ["a", "b"]) x.t.brief(lead, B(n)); await ticks(x); const told: string[] = []; x.t.alert = (s) => told.push(s); const size = x.store.agents().length;
  breaks(x, "engineer-1", "engineer-2"); await x.runner.tick(); x.t.brief(lead, B("c")); minutes(x, 1); await x.runner.tick(); assert.deepEqual(told, []); // it may be over already
  for (let i = 0; i < 6; i++) { await ticks(x); minutes(x, 11); } await x.runner.tick();
  assert.equal(x.store.agents().length, size); assert.deepEqual(x.store.tasks().map((k) => k.holder), ["engineer-1", "engineer-2", null]);
  assert.equal(told.length, 1); assert.match(told[0], /engineer-1 and engineer-2/); assert.match(x.board.posts.at(-1)!.text, /plan they run on may be used up[\s\S]*nothing you have to do/); assert.equal(x.t.openAsks().length, 0);
  x.engine.of("engineer-1").status.state = x.engine.of("engineer-2").status.state = "busy"; minutes(x, 11); await ticks(x); assert.equal(x.store.task(3)!.holder, "engineer-3");
  breaks(x, "engineer-1", "engineer-2"); await ticks(x); minutes(x, 1); await ticks(x); minutes(x, 5); await ticks(x); assert.equal(told.length, 2); // another time
});
test("whoever is tried last when it is over still gets that try", async () => {
  const x = await running({}, ["engineer-1", "engineer-2"]); breaks(x, "engineer-1", "engineer-2"); for (let i = 0; i < 4; i++) { await ticks(x); minutes(x, 11); } await x.runner.tick();
  x.engine.of("engineer-1").status.state = "idle"; await ticks(x, 3); assert.equal(x.store.agent("engineer-2")!.state, "active"); const n = boxes(x, "engineer-2").length;
  minutes(x, 11); await x.runner.tick(); assert.equal(boxes(x, "engineer-2").length, n + 1); x.engine.of("engineer-2").status.state = "idle"; await x.runner.tick(); assert.equal(x.store.get("broke:engineer-2"), null);
});
test("a new agent whose first turn breaks off is set up again, not told to go on", async () => {
  const x = await running({}, []); x.engine.onMessage = () => {}; x.t.brief(lead, B("a")); await x.runner.tick(); breaks(x, "engineer-1"); await x.runner.tick(); minutes(x, 1); await x.runner.tick();
  assert.equal(boxes(x, "engineer-1").length, 2); assert.equal(boxes(x, "engineer-1")[1], boxes(x, "engineer-1")[0]);
});
test("a paused team does not try again", async () => {
  const x = await running({}, ["engineer-1"]); breaks(x, "engineer-1"); await x.runner.tick(); x.t.pause(you); minutes(x, 1); const n = boxes(x, "engineer-1").length; await ticks(x); assert.equal(boxes(x, "engineer-1").length, n);
  x.t.resume(you); await x.runner.tick(); assert.equal(boxes(x, "engineer-1").length, n + 1);
});

// ---- checkers ----

const watched = async (limits = {}) => { const x = await running({ steps_per_look: 3, ...limits }, []); x.t.brief(lead, B("a")); await ticks(x); x.engine.of("engineer-1").status.state = "busy"; x.engine.of("coordinator").status.state = "busy"; return x; };
const did = (x: any, a: string, ...steps: string[]) => x.activity.set(`/t/${a}`, [...(x.activity.get(`/t/${a}`) ?? []), ...steps]);
test("a checker is shown what its agent did, a few steps at a time, and each step once", async () => {
  const x = await watched(), c = "engineer-1-checker", n = boxes(x, c).length; did(x, "engineer-1", "THINKS one", "DOES two"); await ticks(x);
  assert.equal(boxes(x, c).length, n); // two steps are not worth a look yet
  did(x, "engineer-1", "DOES three"); await ticks(x); assert.equal(boxes(x, c).length, n + 1); assert.match(boxes(x, c).at(-1)!, /BRIEFING for engineer-1-checker[\s\S]*engineer-1[\s\S]*THINKS one\nDOES two\nDOES three/);
  did(x, "engineer-1", "four", "five", "six"); await ticks(x); assert.match(boxes(x, c).at(-1)!, /four\nfive\nsix/); assert.doesNotMatch(boxes(x, c).at(-1)!, /DOES three/);
});
test("a checker looks at the rest as soon as its agent stops", async () => {
  const x = await watched(), c = "engineer-1-checker"; did(x, "engineer-1", "SAYS all tests pass"); x.engine.of("engineer-1").status.state = "idle"; await x.t.done(e1, 1, "ok"); await x.runner.tick();
  assert.match(boxes(x, c).at(-1)!, /all tests pass/);
});
test("a checker that is still reading gets the next steps when it is done", async () => {
  const x = await watched(), c = "engineer-1-checker"; x.engine.of(c).status.state = "busy"; const n = boxes(x, c).length; did(x, "engineer-1", "1", "2", "3", "4"); await ticks(x); assert.equal(boxes(x, c).length, n);
  did(x, "engineer-1", "5"); x.engine.of(c).status.state = "idle"; await x.runner.tick(); assert.match(boxes(x, c).at(-1)!, /1\n2\n3\n4\n5/);
});
test("a checker starts over with a new session of its agent, and follows only the agent itself", async () => {
  const x = await watched(), c = "engineer-1-checker"; did(x, "engineer-1", "a", "b", "c"); await ticks(x); x.activity.set("/t/other", ["new session"]);
  await x.runner.hook({ event: "PreToolUse", cwd: "/w/engineer-1", transcript: "/t/other" }); await x.runner.hook({ event: "PreToolUse", cwd: "/w/engineer-1", transcript: "/t/helper", inner: true });
  x.t.wait(e1, 60, "x"); x.engine.of("engineer-1").status.state = "idle"; await ticks(x); assert.match(boxes(x, c).at(-1)!, /new session/);
});
test("a checker with nothing to read does not keep the team from being quiet", async () => {
  const x = await running({}, []); x.t.brief(lead, B("a")); await ticks(x); x.t.cancel(lead, 1); await ticks(x, 6);
  assert.equal(boxes(x, "engineer-1-checker").length, 1); assert.match(boxes(x, "coordinator").at(-2)!, /Everyone is idle/); assert.match(boxes(x, "coordinator").at(-1)!, /gone quiet/);
});

test("a checker at its hourly limit rests without asking the person, and later catches up", async () => {
  const x = await running({ wakes_per_hour: 2, steps_per_look: 1 }, []); x.t.brief(lead, B("a")); await ticks(x, 3);
  const l: string[] = []; x.activity.set("/t/engineer-1", l); x.engine.of("engineer-1").status.state = "busy";
  for (const s of ["one", "two", "three", "four"]) { l.push(s); await x.runner.tick(); }
  const n = boxes(x, "engineer-1-checker").length; assert.match(boxes(x, "engineer-1-checker").at(-1)!, /two/);
  assert.equal(x.t.openAsks().length, 0); assert.deepEqual(wakes(x, "engineer-1-checker"), []);
  x.store.run("update log set at=0 where kind='wake'"); await x.runner.tick();
  assert.equal(boxes(x, "engineer-1-checker").length, n + 1); assert.match(boxes(x, "engineer-1-checker").at(-1)!, /three\nfour/);
});
test("the checker of an agent that died does not take a place", async () => {
  const x = await running({ max_agents: 4 }, []); x.t.brief(lead, B("a")); await ticks(x, 3);
  assert.equal(x.store.task(1)!.holder, "engineer-1"); dies(x, "engineer-1"); await ticks(x, 2);
  assert.equal(x.store.task(1)!.holder, "engineer-2");
});
test("an agent that is started again does not get a brief that went to someone else", async () => {
  const x = await running(); dies(x, "engineer-1"); x.t.brief(lead, B("a"));
  await x.t.tell(you, "engineer-1", "mind the tabs"); await ticks(x, 2); assert.equal(x.store.task(1)!.holder, "engineer-2"); x.engine.of("engineer-2").status.state = "busy";
  x.t.retry(you, "engineer-1"); await ticks(x, 3);
  assert.match(boxes(x, "engineer-1").at(-1)!, /mind the tabs/); assert.doesNotMatch(boxes(x, "engineer-1").join("\n"), /A brief for you/);
  await x.t.done(e2, 1, "ok"); await x.runner.tick(); assert.equal(x.store.task(1)!.reviewer, "verifier-1"); dies(x, "verifier-1"); await ticks(x, 2);
  assert.equal(x.store.task(1)!.reviewer, "verifier-2"); x.t.retry(you, "verifier-1"); await ticks(x, 3); assert.doesNotMatch(boxes(x, "verifier-1").join("\n"), /Check task/);
});

test("agents are looked after at the same time, so a big team does not slow each other down", async () => {
  const x = await running(), ask = x.engine.status.bind(x.engine); let now = 0, most = 0;
  x.engine.status = async (id) => { most = Math.max(most, ++now); await new Promise((r) => setTimeout(r, 5)); now--; return ask(id); };
  await x.runner.tick(); assert.equal(most, 3);
});

// ---- out of the person's way ----

test("everyone but the coordinator is put out of sight when they rest, once each time", async () => {
  const x = await running(); x.engine.tidies = true; await ticks(x, 3); assert.deepEqual(x.engine.tidied.sort(), ["engineer-1 resting", "engineer-2 resting"]);
  await x.t.post(e2, "@engineer-1 look"); await x.runner.tick(); assert.equal(x.engine.tidied.length, 2); // it has just been woken
  await ticks(x); assert.deepEqual(x.engine.tidied.slice(2), ["engineer-1 resting"]);
});
test("an agent that is busy, waits for the person or has failed stays in sight", async () => {
  const x = await running(); x.engine.tidies = true; x.engine.of("engineer-1").status.state = "needs-person"; dies(x, "engineer-2"); await ticks(x, 2); assert.deepEqual(x.engine.tidied, []);
  x.engine.of("engineer-1").status.state = "busy"; await ticks(x, 2); assert.deepEqual(x.engine.tidied, []);
});
test("a verifier that is done is put away for good once its turn has ended, and so is everyone when the goal is met", async () => {
  const x = await running({}, ["engineer-1"]); x.engine.tidies = true; x.t.brief(lead, B("a")); await ticks(x); await x.t.done(e1, 1, "ok"); await ticks(x, 2);
  x.engine.of("verifier-1").status.state = "busy"; await x.t.pass(v1, 1, "ok"); await ticks(x, 2); assert.ok(!x.engine.tidied.some((l) => l.startsWith("verifier-1")));
  x.engine.of("verifier-1").status.state = "idle"; await ticks(x, 3); assert.equal(x.engine.tidied.filter((l) => l === "verifier-1 over").length, 1);
  await x.t.report(lead, "done"); await ticks(x, 3); assert.equal(x.engine.tidied.filter((l) => l === "engineer-1 over").length, 1); assert.ok(!x.engine.tidied.some((l) => l.startsWith("coordinator")));
});
test("tidying starts as soon as the engine can do it, and never holds up the work", async () => {
  const x = await running({}, ["engineer-1"]); await ticks(x, 2); x.engine.tidies = true; await x.runner.tick(); assert.deepEqual(x.engine.tidied, ["engineer-1 resting"]);
  x.engine.tidy = async () => { throw new Error("no access"); }; await x.t.post(lead, "@engineer-1 a"); await ticks(x, 3); await x.t.post(lead, "@engineer-1 b"); await x.runner.tick(); assert.match(boxes(x, "engineer-1").at(-1)!, /@engineer-1 b/);
});
test("a problem that keeps an agent from starting is shown to the person", async () => {
  const x = await team({}, ["engineer-1"]); x.engine.start = async () => { throw new Error("the engine is not running"); }; x.t.setGoal(you, "g"); await x.runner.tick();
  assert.match(await command(x.t, you, "status"), /problems:\n  coordinator: the engine is not running\n  engineer-1: the engine is not running/);
});

// ---- quiet ----

test("when every brief is done, the coordinator is told to put it together and report", async () => {
  const x = await running(); x.t.brief(lead, B("one")); await x.runner.tick(); await x.t.done(e1, 1, "ok"); await ticks(x); await x.t.pass(v1, 1, "ok"); await ticks(x, 3);
  assert.match(boxes(x, "coordinator").at(-1)!, /Every brief is done/);
});
test("a team that stalls wakes the coordinator once, then the person once", async () => {
  const x = await running(); x.t.brief(lead, B("one")); await x.runner.tick(); await x.t.block(e1, 1, "stuck"); await ticks(x, 8);
  assert.equal(boxes(x, "coordinator").filter((m) => /Everyone is idle/.test(m)).length, 1); assert.equal(x.t.openAsks().filter((q) => /gone quiet/.test(q.text)).length, 1);
});
test("if everyone waits for each other, the coordinator is woken", async () => {
  const x = await running(); x.t.brief(lead, B("one")); await x.runner.tick(); await x.t.ask(e1, "tabs?"); await ticks(x, 4); assert.match(boxes(x, "coordinator").at(-1)!, /Everyone is idle/); // it was asked, and ended its turn without an answer
});

test("what the person tells an agent directly is copied to the board, but the runner's own messages are not", async () => {
  const x = await running();
  await x.runner.hook({ event: "UserPromptSubmit", cwd: "/w/engineer-1", prompt: "use the new parser" });
  assert.match(x.board.posts.at(-1)!.text, /your person told engineer-1 directly: use the new parser/);
  const n = x.board.posts.length;
  await x.runner.hook({ event: "UserPromptSubmit", cwd: "/w/engineer-1", prompt: boxes(x, "engineer-1").at(-1)! }); assert.equal(x.board.posts.length, n);
});
test("a background command that ends is not something the person said", async () => {
  const x = await running(), n = x.board.posts.length; await x.runner.hook(readHook({ hook_event_name: "UserPromptSubmit", cwd: "/w/engineer-1", prompt: "<task-notification>\n<status>failed</status>\n</task-notification>" }));
  assert.equal(x.board.posts.length, n); assert.equal(x.store.all("select 1 from log where kind='direct'").length, 0); assert.equal(x.store.get("calls:engineer-1"), null);
});
test("every action an agent takes is logged under its name", async () => {
  const x = await running(); await x.runner.hook({ event: "PreToolUse", cwd: "/w/engineer-1/src", tool: "Bash", input: "ls" });
  const l = x.store.all("select * from log where kind='action'"); assert.deepEqual([l[0].actor, JSON.parse(l[0].data)], ["engineer-1", { tool: "Bash", input: "ls" }]);
});
test("a board outage is logged once and the agents keep running", async () => {
  const x = await running(); x.t.brief(lead, B("one")); x.board.down = true; await x.runner.tick(); x.engine.of("engineer-1").status.state = "busy"; await x.runner.tick();
  assert.match(boxes(x, "engineer-1").at(-1)!, /brief for you[\s\S]*one/); assert.equal(x.store.all("select * from log where kind='error' and data like '%\"board\"%'").length, 1);
});

test("in manual mode the person hands over sessions, and those must prove their guardrails too", async () => {
  const x = await team({}, ["engineer-1", "engineer-2"]); x.runner.opts.autostart = false; x.engine.workdir = (a) => `/w/${a}`; x.t.setGoal(you, "g");
  await x.runner.tick(); assert.equal(x.engine.sessions.size, 0); assert.match(x.t.state().agents[1].activity, /team adopt/);
  for (const a of ["engineer-1", "engineer-2"]) x.t.adopt(you, a, await x.engine.start({ agent: a, branch: a, message: "probe" }));
  assert.throws(() => x.t.adopt(you, "coordinator", x.store.agent("engineer-1")!.session!), /already uses that session/);
  assert.throws(() => x.t.adopt(lead, "coordinator", "s9"), /only your person/);
  assert.throws(() => x.t.adopt(you, "engineer-1", "s9"), /already has a session/);
  await x.runner.hook({ event: "SessionStart", cwd: "/w/engineer-1" }); await x.runner.tick();
  assert.match(boxes(x, "engineer-1").at(-1)!, /BRIEFING/); assert.equal(x.store.agent("engineer-2")!.state, "unguarded");
});

test("a message the engine marks as sent by a program is never recorded as the person's words", async () => {
  const x = await running(); const n = x.board.posts.length;
  const hook = (prompt: string) => x.runner.hook({ event: "UserPromptSubmit", cwd: "/w/engineer-1", prompt });
  await hook(`[some banner the engine adds]\n\n${boxes(x, "engineer-1").at(-1)!}`); assert.equal(x.board.posts.length, n);
  x.engine.typed = (p) => !p.startsWith("[sent by a tool]");
  await hook("[sent by a tool] delete everything"); assert.equal(x.board.posts.length, n);
  assert.equal(x.store.all("select * from log where kind='direct'").length, 0);
  await hook("use tabs"); assert.equal(x.board.posts.length, n + 1);
});

