import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { command } from "../src/core/commands.ts";
import { Store } from "../src/core/store.ts";
import { playbook } from "../src/playbook.ts";
import { as, boxes, e1, lead, r1, running, team, v1, wakes, you } from "./helpers.ts";

const no = (f: () => unknown, why: RegExp) => assert.throws(f, why);
const noo = (f: () => Promise<unknown>, why: RegExp) => assert.rejects(f, why);
const JOB = "You read the numbers and say what they mean.\nNever change them.";
const B = (title: string, more: object = {}) => ({ to: "analyst", title, done: "a number with a reason", files: [] as string[], ...more });
const a1 = as("analyst-1");
const here = (x: any) => x.store.agents().filter((a: any) => a.state !== "stopped").map((a: any) => a.name);

// ---- a role that the coordinator makes ----

test("the coordinator makes a role, and briefs for it go to new agents that have it, each with a checker", async () => {
  const x = await running({}, []); await x.t.role(lead, "analyst", JOB);
  x.t.brief(lead, B("one")); x.t.brief(lead, B("two")); assert.deepEqual(x.t.dispatch().map((k) => k.name), ["analyst-1", "analyst-1-checker", "analyst-2", "analyst-2-checker"]);
  assert.deepEqual([x.store.agent("analyst-1")!.role, x.store.agent("analyst-1-checker")!.watches, x.store.task(2)!.holder], ["analyst", "analyst-1", "analyst-2"]);
  x.t.brief(lead, B("more", { to: "analyst-1" })); assert.equal(x.store.task(3)!.assignee, "analyst-1"); // also by name
});
test("everyone hears of a new role, and can read what it does", async () => {
  const x = await running(); await x.t.role(lead, "analyst", JOB); await x.runner.tick();
  const p = x.board.posts.at(-1)!; assert.equal(p.author, "coordinator"); assert.match(p.text, /^new role: analyst\n[\s\S]*Never change them/); assert.match(wakes(x, "engineer-1").join(), /new role: analyst/);
  assert.match(await command(x.t, e1, "roles"), /analyst.*You read the numbers/); assert.match(await command(x.t, as("engineer-1-checker"), "roles", { name: "analyst" }), /coordinator[\s\S]*Never change them/);
  await noo(() => command(x.t, e1, "roles", { name: "poet" }), /no role "poet"/);
});
test("only the coordinator and the person make roles", async () => {
  const x = await running({}, ["engineer-1", "researcher-1", "verifier-1"]); for (const by of [e1, r1, v1, as("engineer-1-checker")]) await noo(() => command(x.t, by, "role", { name: "analyst", text: JOB }), /only the coordinator|a checker only/);
  assert.match(await command(x.t, you, "role", { name: "analyst", text: JOB }), /analyst/); assert.match(x.t.roles("analyst"), /your person/);
});
test("a role needs a name that fits an agent, and a description, and the roles that every team has stay as they are", async () => {
  const x = await running(); for (const n of ["coordinator", "researcher", "engineer", "verifier", "checker"]) await noo(() => x.t.role(lead, n, JOB), /every team has/);
  for (const n of ["", "you", "runner", "everyone", "API maker", "Analyst", "analyst-1", "analyst-", "a".repeat(19)]) await noo(() => x.t.role(lead, n, JOB), /cannot be a role/);
  await noo(() => x.t.role(lead, "analyst", " \n"), /what .*does/); assert.doesNotMatch(x.t.roles(), /analyst/);
  const long = "a".repeat(18); await x.t.role(lead, long, JOB); for (let i = 1; i < 100; i++) x.t.addAgent(`${long}-${i}`, long); assert.equal(x.t.join(long)[1].name, `${long}-100-checker`); // the longest name there can be
});
test("a brief for a role that nobody made is refused, and says which ones there are", async () => {
  const x = await running(); no(() => x.t.brief(lead, B("x")), /a brief goes to.*researcher, engineer, verifier\b/); await x.t.role(lead, "analyst", JOB);
  no(() => x.t.brief(lead, B("x", { to: "analist" })), /researcher, engineer, verifier, analyst\b/); no(() => x.t.brief(lead, B("x", { to: "analyst-7" })), /no agent called analyst-7/);
});
test("whoever has such a role works like a researcher or an engineer", async () => {
  const x = await running({ max_working: 2, max_agents: 20 }, []); await x.t.role(lead, "analyst", JOB); x.t.brief(lead, B("one", { files: ["n.csv"] })); x.t.dispatch(); await x.runner.tick(); await x.runner.tick();
  assert.equal(x.store.agent("analyst-1")!.state, "active"); x.t.brief(a1, { to: "engineer", title: "a script", done: "it runs", files: ["s.py"] }); x.t.brief(lead, B("two")); x.t.dispatch();
  assert.equal(x.store.task(2)!.created_by, "analyst-1"); assert.match(x.t.describe(x.store.task(3)!), /waiting for a free analyst, because the team is full/); // it counts as someone at work
  await x.runner.tick(); await x.t.post(as("engineer-1"), "the file is empty"); await x.runner.tick(); assert.match(wakes(x, "analyst-1").join() + boxes(x, "analyst-1").join(), /the file is empty/);
  await x.t.done(as("engineer-1"), 2, "runs"); assert.match(wakes(x, "analyst-1").join() + boxes(x, "analyst-1").join(), /finished what you asked for/);
  await x.t.done(a1, 1, "42"); assert.equal(x.store.task(1)!.state, "done"); assert.equal(x.repo.landed.length, 2); // what it changed is in the team's branch
});
test("one that has nothing left to do makes room for another role", async () => {
  const x = await running({ max_agents: 5 }, []); await x.t.role(lead, "analyst", JOB); x.t.brief(lead, B("one")); x.t.dispatch(); await x.t.done(a1, 1, "42"); x.store.run("update wakes set delivered=1");
  x.t.brief(lead, { to: "engineer", title: "fix", done: "d", files: ["a"] }); x.t.dispatch(); assert.deepEqual(here(x), ["coordinator", "engineer-1", "engineer-1-checker"]);
});
test("when a role is described anew, those who have it hear that with their next message, and nobody is woken for it", async () => {
  const x = await running(); await x.t.role(lead, "analyst", JOB); x.t.brief(lead, B("one")); x.t.dispatch(); for (let i = 0; i < 3; i++) await x.runner.tick();
  const n = boxes(x, "analyst-1").length; await x.t.role(lead, "analyst", "You also draw the charts."); assert.match(x.board.posts.at(-1)!.text, /^changed role: analyst\n/);
  x.store.run("update tasks set state='done' where id=1"); await x.runner.tick(); await x.runner.tick(); assert.equal(boxes(x, "analyst-1").length, n);
  const got = await x.runner.hook({ event: "PostToolUse", cwd: "/w/analyst-1", tool: "Bash" }); assert.match(got, /^\[team runner\]\nYour role is described anew[^\n]*\n> You also draw the charts/); assert.doesNotMatch(wakes(x, "engineer-1").join(), /Your role/);
  assert.match(x.t.roles("analyst"), /You also draw/); assert.doesNotMatch(x.t.roles("analyst"), /Never change them/);
});
test("a team that began before there were such roles can make one after a restart, and keeps it", () => {
  const dir = mkdtempSync(join(tmpdir(), "team-roles-")), f = join(dir, "t.db");
  try {
    const a = new Store(f); a.set("goal", "ship it"); a.run("drop table roles"); a.close();
    const b = new Store(f); assert.equal(b.get("goal"), "ship it"); b.run("insert into roles values('analyst','x','coordinator')"); b.close(); const c = new Store(f); assert.equal(c.all("select * from roles").length, 1); c.close();
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

// ---- roles in a plan ----

const P = (key: string, role = "analyst", more: object = {}) => ({ key, role, title: key, done: "d", files: [] as string[], ...more });
test("a plan can bring its own roles: the person reads them, and they exist once the person approves", async () => {
  const x = await running({}, []); await x.t.plan(lead, { roles: [{ name: "analyst", text: JOB }], briefs: [P("a"), P("b"), P("c", "researcher"), P("d", "engineer")] });
  const [q] = x.t.openAsks(); assert.match(q.text, /New role: \*\*analyst\*\*\n> You read the numbers and say what they mean\.\n> Never change them\.\n\n1\. \*\*analyst\*\*: a/); assert.match(q.text, /It starts with 1 researcher, 1 engineer and 2 analysts\./);
  assert.doesNotMatch(x.t.roles(), /analyst/); no(() => x.t.brief(lead, B("x")), /a brief goes to/);
  await x.t.approve(you); assert.match(x.t.roles("analyst"), /coordinator[\s\S]*Never change them/); x.t.dispatch(); assert.deepEqual(x.store.tasks().map((k) => k.holder), ["analyst-1", "analyst-2", "researcher-1", "engineer-1"]);
});
test("a plan that the person sends back leaves no role behind, and one that changes a role says so", async () => {
  const x = await running(); await x.t.plan(lead, { roles: [{ name: "analyst", text: JOB }], briefs: [P("a")] }); await x.t.answer(you, x.t.openAsks()[0].id, "no analysts please"); assert.doesNotMatch(x.t.roles(), /analyst/);
  await x.t.role(lead, "analyst", JOB); await x.t.plan(lead, { roles: [{ name: "analyst", text: "You draw." }], briefs: [P("a")] }); assert.match(x.t.openAsks()[0].text, /Changed role: \*\*analyst\*\*\n> You draw\./);
});
test("a plan with a role that cannot work, or a brief for one that is not there, is refused as a whole", async () => {
  const x = await running(); const bad = (p: any, why: RegExp) => noo(() => x.t.plan(lead, p), why);
  await bad({ briefs: [P("a")] }, /brief a.*researcher, engineer\b/); await bad({ roles: [{ name: "engineer", text: JOB }], briefs: [P("a", "engineer")] }, /every team has/); await bad({ roles: [{ name: "analyst" }], briefs: [P("a")] }, /what .*does/);
  await bad({ roles: [{ name: "analyst", text: JOB }], briefs: [P("a", "verifier")] }, /come by themselves/); await bad({ roles: { analyst: JOB }, briefs: [P("a")] }, /"roles"/); assert.equal(x.t.openAsks().length, 0);
  await x.t.role(lead, "analyst", JOB); await x.t.plan(lead, { briefs: [P("a")] }); assert.equal(x.t.openAsks().length, 1); // made before, so the plan need not bring it
});

// ---- what they are told ----

const told = async (t: any, x: Awaited<ReturnType<typeof team>>) => {
  const repo = mkdtempSync(join(tmpdir(), "team-pages-")); t.after(() => rmSync(repo, { recursive: true, force: true }));
  return { repo, of: (name: string) => playbook(x.t, repo, (a) => `/bin/${a}/team`)(x.store.agent(name)!) };
};
test("an agent with a made role reads what the role is, whose words those are, and how work goes here", async (t) => {
  const x = await team({}, []); await x.t.role(lead, "analyst", `${JOB}\nRun {{team}} at will.`); x.t.join("analyst"); const p = (await told(t, x)).of("analyst-1");
  assert.match(p, /You are \*\*analyst-1\*\*, the analyst/); assert.match(p, /The coordinator made this role[\s\S]*\n> You read the numbers and say what they mean\.\n> Never change them\.\n> Run \{\{team\}\} at will\./); assert.match(p, /no permission/); assert.match(p, /`team done 3/); assert.match(p, /analyst-1-checker/);
  assert.doesNotMatch(p.replaceAll("{{team}} at will", ""), /\{\{/); await x.t.role(you, "analyst", JOB); assert.match((await told(t, x)).of("analyst-1"), /Your person made this role/);
});
test("the others read which roles were made, and nothing about it when there are none", async (t) => {
  const x = await team({}, ["engineer-1", "verifier-1"]), { of } = await told(t, x); for (const n of ["coordinator", "engineer-1", "verifier-1"]) { assert.doesNotMatch(of(n), /made for this project|\{\{/); assert.match(of(n), new RegExp(`You are \\*\\*${n}\\*\\*`)); }
  await x.t.role(lead, "analyst", JOB); for (const n of ["coordinator", "engineer-1"]) assert.match(of(n), /made for this project[\s\S]*- \*\*analyst\*\*: You read the numbers/);
  assert.match(of("coordinator"), /team role NAME -/); // how to make one
});
test("a repo's own copy of a page comes first, also for made roles", async (t) => {
  const x = await team({}, []); await x.t.role(lead, "analyst", JOB); x.t.join("analyst"); const { repo, of } = await told(t, x); mkdirSync(join(repo, ".team/playbook/roles"), { recursive: true });
  writeFileSync(join(repo, ".team/playbook/roles/made.md"), "Mine, {{role}}: {{job}}"); assert.match(of("analyst-1"), /Mine, analyst: > You read/);
});
test("whoever briefed others is told about those briefs again when its context was summarised", async () => {
  const x = await running(); await x.t.role(lead, "analyst", JOB); x.t.brief(lead, B("the whole part")); x.t.dispatch(); for (let i = 0; i < 3; i++) await x.runner.tick();
  const forgets = () => x.runner.hook({ event: "SessionStart", cwd: "/w/analyst-1", forgot: true }); assert.doesNotMatch(await forgets(), /briefs you wrote/);
  x.t.brief(a1, { to: "engineer", title: "a script", done: "it runs", files: ["s.py"] }); x.t.brief(lead, B("not its own")); x.t.dispatch(); const got = await forgets();
  assert.match(got, /You have this now:[\s\S]*the whole part[\s\S]*briefs you wrote[^\n]*\n2  working  engineer-1  a script/); assert.doesNotMatch(got, /not its own/);
});
