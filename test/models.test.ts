import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { command } from "../src/core/commands.ts";
import type { Model } from "../src/core/types.ts";
import { setWish, wishesOf } from "../src/models.ts";
import { playbook } from "../src/playbook.ts";
import { as, e1, lead, r1, running, v1, you } from "./helpers.ts";

const noo = (f: () => Promise<unknown>, why: RegExp) => assert.rejects(f, why);
const M = (name: string, more: Partial<Model> = {}): Model => ({ name, label: name[0].toUpperCase() + name.slice(1), aka: [], efforts: ["low", "high"], ...more });
const MODELS = [M("big-2", { aka: ["big"], usual: "high" }), M("small-2", { aka: ["small"] }), M("plain-1", { efforts: [] }), M("big-1", { old: true })];
/** A running team whose engine has these models. */
async function offered(limits = {}, names: string[] = [], models = MODELS) { const x = await running(limits, names); x.t.models = async () => models; return x; }
const E = (title: string, more: object = {}) => ({ to: "engineer", title, done: "d", files: [] as string[], ...more });
/** What each agent was started on. */
const on = (x: any, name: string) => x.engine.of(name).on;
const go = async (x: any, n = 3) => { for (let i = 0; i < n; i++) await x.runner.tick(); };
const free = (x: any) => { x.store.run("update wakes set delivered=1"); };

// ---- what the coordinator chooses ----

test("agents start on the model and the effort that the coordinator chose for their role", async () => {
  const x = await offered(); await x.t.model(lead, "engineer", "small-2", "low"); await x.t.model(lead, "checker", "big-2"); x.t.brief(lead, E("one")); x.t.brief(lead, E("find", { to: "researcher" })); await go(x);
  assert.deepEqual([on(x, "engineer-1"), on(x, "engineer-1-checker"), on(x, "researcher-1")], [{ model: "small-2", effort: "low" }, { model: "big-2" }, undefined]);
});
test("a short name works too, and what cannot run is refused with what there is", async () => {
  const x = await offered(); assert.match(await x.t.model(lead, "engineer", "Small"), /engineer runs on Small-2/); assert.deepEqual(x.t.runsOn("engineer"), { model: "small-2" });
  await noo(() => x.t.model(lead, "engineer", "smal"), /"smal"[\s\S]*big-2, small-2, plain-1/); await noo(() => x.t.model(lead, "engineer", "big-1"), /"big-1"/); await noo(() => x.t.model(lead, "engineer", ""), /which model/);
  await noo(() => x.t.model(lead, "engineer", "small", "extreme"), /Small-2[\s\S]*low, high/); await noo(() => x.t.model(lead, "engineer", "plain-1", "low"), /Plain-1 has no effort/); await noo(() => x.t.model(lead, "engineer", "default", "low"), /effort.*model/);
  await noo(() => x.t.model(lead, "enginer", "small"), /no role "enginer"[\s\S]*researcher, engineer, verifier, checker/); assert.deepEqual(x.t.runsOn("engineer"), { model: "small-2" }); // none of these changed it
});
test("only the coordinator and the person choose, and the coordinator does not choose for itself", async () => {
  const x = await offered({}, ["engineer-1", "researcher-1", "verifier-1"]); for (const by of [e1, r1, v1, as("engineer-1-checker")]) await noo(() => command(x.t, by, "model", { name: "engineer", model: "small" }), /only the coordinator|a checker only/);
  await noo(() => x.t.model(lead, "coordinator", "small"), /only your person/); assert.match(await command(x.t, as("engineer-1-checker"), "models"), /small-2/); // anyone can look
});
test("two roles for the same kind of work can run on two models", async () => {
  const x = await offered(); await x.t.role(lead, "light-engineer", "You do the small jobs."); await x.t.model(lead, "light-engineer", "small", "low"); x.t.brief(lead, E("one")); x.t.brief(lead, E("two", { to: "light-engineer" })); await go(x);
  assert.deepEqual([on(x, "engineer-1"), on(x, "light-engineer-1")], [undefined, { model: "small-2", effort: "low" }]);
});
test("the coordinator takes its choice back with `default`", async () => {
  const x = await offered(); await x.t.model(lead, "engineer", "small"); assert.match(await x.t.model(lead, "engineer", "default"), /engineer runs on the engine's own default/); assert.equal(x.t.runsOn("engineer"), undefined);
});
test("when the engine does not say which models it has, the coordinator cannot guess one", async () => {
  const x = await offered({}, [], []); await noo(() => x.t.model(lead, "engineer", "small"), /does not say which models/); assert.match(await x.t.whichModels(), /does not say which models/);
});
test("a choice outlives a restart", async () => {
  const x = await offered(); await x.t.model(lead, "engineer", "small", "low"); assert.deepEqual({ ...x.store.one("select * from models") }, { role: "engineer", model: "small-2", effort: "low" });
});

// ---- agents that are here already ----

test("after a change, those at work finish on what they have, and new work goes to agents on the new model", async () => {
  const x = await offered(); x.t.brief(lead, E("one")); await go(x); await x.t.model(lead, "engineer", "small"); assert.equal(x.store.task(1)!.holder, "engineer-1"); await x.t.done(e1, 1, "ok"); free(x);
  x.t.brief(lead, E("two")); await go(x); assert.equal(x.store.task(2)!.holder, "engineer-2"); assert.deepEqual(on(x, "engineer-2"), { model: "small-2" }); await x.t.done(as("engineer-2"), 2, "ok"); free(x);
  x.t.brief(lead, E("three")); await go(x); assert.equal(x.store.task(3)!.holder, "engineer-2"); // and whoever is on the right one is used again
  x.t.brief(lead, E("four", { to: "engineer-1" })); await go(x); assert.equal(x.store.task(4)!.holder, "engineer-1"); // by name it is still that agent
});
test("another effort counts as a change too", async () => {
  const x = await offered(); await x.t.model(lead, "engineer", "small", "low"); x.t.brief(lead, E("one")); await go(x); await x.t.done(e1, 1, "ok"); free(x); await x.t.model(lead, "engineer", "small", "high");
  x.t.brief(lead, E("two")); await go(x); assert.deepEqual(on(x, x.store.task(2)!.holder!), { model: "small-2", effort: "high" });
});
test("in a full team, one on the old model makes room for one on the new", async () => {
  const x = await offered({ max_working: 1 }); x.t.brief(lead, E("one")); await go(x); await x.t.done(e1, 1, "ok"); free(x); await x.t.model(lead, "engineer", "small");
  x.t.brief(lead, E("two")); await go(x); assert.equal(x.store.agent("engineer-1")!.state, "stopped"); assert.equal(x.store.task(2)!.holder, "engineer-2");
});
test("when nobody can make room, a free one on the old model does the work", async () => {
  const x = await offered({ max_working: 1 }); x.t.brief(lead, E("one")); await go(x); x.t.brief(e1, E("asked by it", { to: "researcher" })); await x.t.done(e1, 1, "ok"); free(x); await x.t.model(lead, "engineer", "small"); // it still waits for an answer, so it stays
  x.t.brief(lead, E("two")); await go(x); assert.equal(x.store.task(3)!.holder, "engineer-1");
});
test("a team that began before anyone chose keeps its agents until a choice is made", async () => {
  const x = await offered(); x.t.brief(lead, E("one")); await go(x); x.store.run("delete from kv where key like 'on:%'"); await x.t.done(e1, 1, "ok"); free(x); x.t.brief(lead, E("two")); await go(x); assert.equal(x.store.task(2)!.holder, "engineer-1");
  await x.t.done(e1, 2, "ok"); free(x); await x.t.model(lead, "engineer", "small"); x.t.brief(lead, E("three")); await go(x); assert.equal(x.store.task(3)!.holder, "engineer-2");
});

// ---- what the person set comes first ----

const wish = (x: any, engine: object) => { x.t.wishes = wishesOf(engine, MODELS); };
test("what the person set for a role stays, and the coordinator hears that", async () => {
  const x = await offered(); await x.t.model(lead, "checker", "big"); wish(x, { models: { checker: { model: "small", effort: "low" } } }); assert.deepEqual(x.t.runsOn("checker"), { model: "small-2", effort: "low" });
  await noo(() => x.t.model(lead, "checker", "big"), /your person set[\s\S]*Small-2, low effort/); await noo(() => x.t.model(lead, "checker", "default"), /your person set/); wish(x, {}); assert.deepEqual(x.t.runsOn("checker"), { model: "big-2" });
});
test("what the person set for everyone holds until the coordinator chooses", async () => {
  const x = await offered(); wish(x, { model: "big", effort: "low" }); assert.deepEqual(x.t.runsOn("engineer"), { model: "big-2", effort: "low" }); await x.t.model(lead, "engineer", "small"); assert.deepEqual([x.t.runsOn("engineer"), x.t.runsOn("verifier")], [{ model: "small-2" }, { model: "big-2", effort: "low" }]);
});
test("the person can say which models the coordinator may use, also after it chose", async () => {
  const x = await offered(); await x.t.model(lead, "engineer", "big"); wish(x, { coordinator_may_use: ["small"] }); assert.equal(x.t.runsOn("engineer"), undefined); // no longer allowed
  await noo(() => x.t.model(lead, "engineer", "big"), /"big"[\s\S]*: small-2\./); await x.t.model(lead, "engineer", "small"); assert.deepEqual(x.t.runsOn("engineer"), { model: "small-2" }); assert.doesNotMatch(await x.t.whichModels(), /plain-1/);
  wish(x, { coordinator_may_use: [] }); await noo(() => x.t.model(lead, "engineer", "small"), /your person chooses the models/);
});
test("the person's own choice is written into the settings, and `default` takes it out", async () => {
  const x = await offered(), wrote: any[] = []; x.t.onWish = (role, c) => { wrote.push([role, c]); wish(x, { models: c ? { [role]: c } : {} }); };
  assert.match(await x.t.model(you, "checker", "small", "low"), /checker runs on Small-2, low effort[^]*the agent it follows/); assert.match(await x.t.model(you, "coordinator", "big-1"), /keeps its model/); await x.t.model(you, "checker", "default"); // also for the coordinator, and an older one
  assert.deepEqual(wrote, [["checker", { model: "small-2", effort: "low" }], ["coordinator", { model: "big-1" }], ["checker", undefined]]); assert.equal(x.store.all("select * from models").length, 0);
});

// ---- in the settings file ----

test("the settings can name a model for everyone, for one role, and the ones to choose from", () => {
  assert.deepEqual(wishesOf({ use: "t3", model: "big", effort: "high", models: { checker: "small", scout: { model: "small-2", effort: "low" } }, coordinator_may_use: ["small", "big-1"] }, MODELS),
    { all: { model: "big-2", effort: "high" }, roles: { checker: { model: "small-2" }, scout: { model: "small-2", effort: "low" } }, may: ["small-2", "big-1"] });
  assert.deepEqual(wishesOf({ use: "t3" }, MODELS), { roles: {} });
});
test("settings that cannot work are refused, and say where", () => {
  for (const [engine, why] of [[{ model: "bigg" }, /config\.json: .*"bigg".*big-2/], [{ models: { checker: "bigg" } }, /"bigg"/], [{ models: { checker: {} } }, /checker.*needs a model/], [{ models: "small" }, /"models"/], [{ models: ["small"] }, /"models"/], [{ effort: "low" }, /effort.*needs a model/], [{ model: "big", effort: "extreme" }, /extreme.*low, high/s], [{ coordinator_may_use: "small" }, /coordinator_may_use.*list/], [{ coordinator_may_use: ["bigg"] }, /"bigg"/], [{ model: 5 }, /model/]] as [object, RegExp][]) assert.throws(() => wishesOf(engine, MODELS), why, JSON.stringify(engine));
  assert.deepEqual(wishesOf({ model: "anything", effort: "odd" }, []), { all: { model: "anything", effort: "odd" }, roles: {} }); // an engine that does not say what it has
});
test("one role's model is changed in the settings file, and the rest of it stays", (t) => {
  const at = realpathSync(mkdtempSync(join(tmpdir(), "team-models-"))), file = join(at, ".team/config.json"), read = () => JSON.parse(readFileSync(file, "utf8")); t.after(() => rmSync(at, { recursive: true, force: true }));
  mkdirSync(join(at, ".team")); writeFileSync(file, JSON.stringify({ check: "x", engine: { use: "t3", models: { scout: "big" } } }));
  setWish(at, "checker", { model: "small-2", effort: "low" }); setWish(at, "verifier", { model: "big-2" }); assert.deepEqual(read(), { check: "x", engine: { use: "t3", models: { scout: "big", checker: { model: "small-2", effort: "low" }, verifier: "big-2" } } });
  for (const r of ["checker", "scout", "verifier"]) setWish(at, r, undefined); assert.deepEqual(read(), { check: "x", engine: { use: "t3" } });
});

// ---- what they see ----

test("the list says what each role runs on, whose choice that is, and what there is to choose from", async () => {
  const x = await offered(); await x.t.role(lead, "scout", "You look."); wish(x, { model: "big", models: { checker: "small" } }); await x.t.model(lead, "engineer", "small", "low"); const l = await x.t.whichModels();
  assert.match(l, /^checker +Small-2 +\(your person set this, and it stays\)$/m); assert.match(l, /^engineer +Small-2, low effort +\(the coordinator chose this\)$/m); assert.match(l, /^scout +Big-2 +\(your person's usual one\)$/m); assert.match(l, /^coordinator /m);
  assert.match(l, /^big-2 +\(or: big\) +effort: low, high \(normally\)$/m); assert.match(l, /^plain-1 *$/m); assert.doesNotMatch(l, /big-1/); wish(x, {}); assert.match(await x.t.whichModels(), /^researcher +the engine's own default$/m);
});
test("the status says who runs on a model that someone chose", async () => {
  const x = await offered(); await x.t.model(lead, "engineer", "small", "low"); x.t.brief(lead, E("one")); await go(x); const s = await command(x.t, you, "status"); assert.match(s, /^engineer-1  engineer  .*  small-2, low effort$/m); assert.doesNotMatch(s, /^coordinator .*(small|effort)/m);
});
test("the coordinator is told that it can choose, and how, without being told what to pick", async () => {
  const x = await offered({}, ["engineer-1"]), of = (n: string) => playbook(x.t, "/nowhere", (a) => `/bin/${a}/team`)(x.store.agent(n)!), p = of("coordinator");
  assert.match(p, /team model ROLE MODEL/); assert.match(p, /team models/); assert.match(p, /"models": \{/); assert.doesNotMatch(p, /opus|sonnet|haiku|fable/i); assert.doesNotMatch(of("engineer-1"), /team model /);
});

// ---- in a plan ----

const P = (key: string, role: string) => ({ key, role, title: key, done: "d", files: [] as string[] });
test("a plan can choose models, which the person reads before anything starts", async () => {
  const x = await offered(); await x.t.plan(lead, { roles: [{ name: "scout", text: "You look." }], models: { scout: { model: "small", effort: "low" }, researcher: "big" }, briefs: [P("a", "scout"), P("b", "researcher")] });
  assert.match(x.t.openAsks()[0].text, /Models: \*\*scout\*\* on Small-2, low effort; \*\*researcher\*\* on Big-2\./); assert.equal(x.t.runsOn("scout"), undefined);
  await x.t.approve(you); await go(x); assert.deepEqual([on(x, "scout-1"), on(x, "researcher-1")], [{ model: "small-2", effort: "low" }, { model: "big-2" }]);
});
test("a plan with a model or role that is not there, or one the person set, is refused as a whole", async () => {
  const x = await offered(), bad = (models: any, why: RegExp) => noo(() => x.t.plan(lead, { models, briefs: [P("a", "engineer")] }), why); wish(x, { models: { verifier: "small" } });
  await bad({ engineer: "bigg" }, /"bigg"/); await bad({ scout: "big" }, /no role "scout"/); await bad({ verifier: "big" }, /your person set/); await bad(["big"], /"models"/); await bad({ engineer: { effort: "low" } }, /which model/); assert.equal(x.t.openAsks().length, 0);
});
test("the report says which models the coordinator chose, and leaves out what the person decided instead", async () => {
  const x = await offered(); await x.t.model(lead, "verifier", "big"); await x.t.model(lead, "engineer", "small", "low"); wish(x, { models: { verifier: "small" } }); x.t.brief(lead, E("one")); await go(x); await x.t.done(e1, 1, "ok"); await x.t.report(lead, "all good"); assert.match(x.board.posts.at(-1)!.text, /Models that the coordinator chose: engineer on Small-2, low effort$/m);
});
