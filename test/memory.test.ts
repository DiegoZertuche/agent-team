import { test } from "node:test";
import assert from "node:assert/strict";
import { as, e1, e2, lead, running, team, v1, wakes, you } from "./helpers.ts";
import { command } from "../src/core/commands.ts";

const B = (title: string, more: object = {}) => ({ to: "engineer", title, done: "it works", files: [`${title}.ts`], ...more });
const no = (f: () => unknown, why: RegExp) => assert.throws(f, why);

test("anyone who does work can write something down, and everyone can read who wrote it", async () => {
  const x = await team({}, ["engineer-1", "verifier-1"]); x.t.addAgent("engineer-1-checker", "checker", "engineer-1"); const c = as("engineer-1-checker");
  assert.match(x.t.memory(), /nothing yet/i);
  await command(x.t, e1, "remember", { text: "the tests need the database:\n  docker compose up" }); await command(x.t, v1, "remember", { text: "exports are read by billing" }); await command(x.t, you, "remember", { text: "no new packages" });
  const all = await command(x.t, c, "memory"); assert.match(all, /^1  the tests need the database: docker compose up \(engineer-1, \d{4}-\d\d-\d\d\)\n2  exports.*\(verifier-1.*\n3  no new packages \(your person/m);
  await assert.rejects(command(x.t, c, "remember", { text: "x" }), /a checker only/);
});
test("a note is one short fact, and the list stays short enough to read", async () => {
  const { t } = await team({ memory_notes: 2 }, ["engineer-1"]); no(() => t.remember(e1, " \n"), /empty/); no(() => t.remember(e1, "x".repeat(301)), /300/);
  t.remember(e1, "one"); no(() => t.remember(e1, "one"), /already/); t.remember(e1, "two"); no(() => t.remember(e1, "three"), /team forget/);
  no(() => t.forget(e1, 1, ""), /why/); no(() => t.forget(e1, 9, "gone"), /no note 9/); t.forget(e1, 1, "fixed since"); t.remember(e1, "three"); assert.doesNotMatch(t.memory(), /one/);
});
test("an agent that is already here hears new notes with its next brief, once, and not its own", async () => {
  const x = await running(); const { t } = x; t.remember(e2, "the parser is generated"); t.remember(e1, "mine"); t.brief(lead, B("one")); t.dispatch();
  const got = wakes(x, "engineer-1").at(-1)!; assert.match(got, /A brief for you[\s\S]*Written down since you last looked[\s\S]*the parser is generated/); assert.doesNotMatch(got, /mine/);
  await t.done(e1, 1, "ok"); t.brief(lead, B("two", { to: "engineer-1" })); t.dispatch(); assert.doesNotMatch(wakes(x, "engineer-1").at(-1)!, /the parser is generated/);
});
test("a new agent gets the notes once, with its instructions", async () => {
  const x = await running({}, []); const { t } = x; t.remember(lead, "the parser is generated"); t.brief(lead, B("one")); t.dispatch(); assert.doesNotMatch(wakes(x, "engineer-1").at(-1)!, /parser/);
  assert.match(t.memory("engineer-1"), /parser/); x.store.run("update agents set state='active' where name='engineer-1'"); await t.done(e1, 1, "ok"); t.brief(lead, B("two")); t.dispatch(); assert.doesNotMatch(wakes(x, "engineer-1").at(-1)!, /parser/);
});
test("the report tells the person what was written down and what was taken out, with the reason", async () => {
  const x = await running(); const { t, board } = x; t.remember(e1, "keep"); t.remember(e1, "wrong"); t.forget(e2, 2, "it was the cache"); await t.report(lead, "done");
  assert.match(board.posts.at(-1)!.text, /What the team wrote down:\n\+ keep \(engineer-1\)\n\+ wrong \(engineer-1\)\n- wrong \(engineer-2: it was the cache\)/);
  t.setGoal(you, "next"); await t.report(lead, "again"); assert.doesNotMatch(board.posts.at(-1)!.text, /wrote down/);
});

test("the notes go into the repo only when they changed, and come back the same", async () => {
  const a = (await team()).t, b = (await team()).t; assert.equal(a.memoryToSave(), ""); a.remember(e1, "the tests need (a lot of) memory"); a.remember(you, "no new packages");
  const file = a.memoryToSave(); assert.match(file, /^- the tests need \(a lot of\) memory \(engineer-1, /m); b.memoryFile = () => file; b.setGoal(you, "g"); assert.equal(b.memory(), a.memory()); assert.equal(b.memoryToSave(), "");
});
test("merging the notes does not make everyone read them again, and only the coordinator saves them", async () => {
  const x = await running(); const { t } = x; t.remember(e2, "the parser is generated"); t.brief(lead, B("one", { to: "engineer-1" })); t.dispatch(); await t.done(e1, 1, "ok");
  await assert.rejects(command(t, e1, "memory", { save: true }), /only the coordinator/); const file = await command(t, lead, "memory", { save: true }); await t.report(lead, "done");
  t.memoryFile = () => file; t.setGoal(you, "next"); t.brief(lead, B("two", { to: "engineer-1" })); t.dispatch(); assert.doesNotMatch(wakes(x, "engineer-1").at(-1)!, /parser/);
});
test("what the person changed in the file wins, and a branch they did not merge yet loses nothing", async () => {
  const x = await running(); const { t } = x; t.remember(e1, "one"); t.remember(e1, "two"); const file = t.memoryToSave(); await t.report(lead, "done"); assert.equal(t.memoryToSave(), "");
  t.setGoal(you, "not merged"); assert.match(t.memory(), /one[\s\S]*two/); await t.report(lead, "done");
  t.memoryFile = () => file; t.setGoal(you, "merged"); assert.match(t.memory(), /one[\s\S]*two/); t.remember(e1, "three"); await t.report(lead, "done");
  t.setGoal(you, "three is not merged"); assert.match(t.memory(), /three/); await t.report(lead, "done");
  t.memoryFile = () => file.replace(/^- one.*\n/m, "") + "- written by hand\n"; t.setGoal(you, "edited"); assert.doesNotMatch(t.memory(), /one|three/); assert.match(t.memory(), /two[\s\S]*written by hand \(your person/);
});
