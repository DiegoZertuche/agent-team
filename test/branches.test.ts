import { test } from "node:test";
import assert from "node:assert/strict";
import { command } from "../src/core/commands.ts";
import { git } from "../src/project.ts";
import { as, e1, e2, lead, team, v1, wakes, you } from "./helpers.ts";
import { repo } from "./repo.ts";

const B = (title: string, more: object = {}) => ({ to: "engineer", title, done: "it works", files: [`${title}.txt`], ...more });
const no = (f: () => unknown, why: RegExp) => assert.throws(f, why), noo = (f: () => Promise<unknown>, why: RegExp) => assert.rejects(f, why);

/** A team on a real repo, with a goal. `go`: an agent takes what it was given last and goes to the branch that it is told. */
async function real(names = ["engineer-1", "engineer-2"], before: (r: ReturnType<typeof repo>) => void = () => {}) {
  const r = repo("coordinator", ...names), x = await team({}, names); x.t.code = r.code; before(r);
  for (const n of ["coordinator", ...names]) x.store.run("update agents set state='active', workdir=? where name=?", r.at(n), n);
  x.t.setGoal(you, "ship it"); x.store.run("delete from wakes");
  const show = (ref: string, f: string) => git(r.main, "show", `${ref}:${f}`), files = (ref: string) => git(r.main, "ls-tree", "-r", "--name-only", ref).trim().split("\n");
  const go = (who: string) => { const how = wakes(x, who).findLast((w) => /`git switch /.test(w))!.match(/`git (switch [^`]+)`/)![1]; git(r.at(who), ...how.replace("switch", "switch -q").split(" ")); return how; };
  /** Everything from the brief to handing in: these files get this text. */
  const does = async (who: string, id: number, put: Record<string, string>) => { x.t.dispatch(); go(who); for (const [f, s] of Object.entries(put)) r.put(r.at(who), f, s); return x.t.done(as(who), id, "I ran it"); };
  const look = (who: string, ref: string) => git(r.at(who), "switch", "-q", "--detach", ref);
  return { ...x, r, go, does, show, files, look, at: r.at, last: () => x.board.posts.at(-1)!.text };
}

test("work goes into the branch that its brief names, which starts where the goal did and holds nothing else", async () => {
  const x = await real(); const { t, r } = x; try {
    t.brief(lead, B("login", { branch: "login" })); t.brief(lead, B("search", { branch: "feature/search" })); assert.match(await x.does("engineer-1", 1, { "login.txt": "1" }), /in login\b/); assert.match(await x.does("engineer-2", 2, { "search.txt": "2" }), /in feature\/search/);
    assert.deepEqual([x.files("login"), x.files("feature/search"), x.files("team/result")], [["login.txt", "shared.txt"], ["search.txt", "shared.txt"], ["shared.txt"]]);
    assert.match(wakes(x, "coordinator").join("\n"), /now in login\)[\s\S]*now in feature\/search\)/); assert.equal(git(r.main, "branch", "--show-current").trim(), "main");
    // More work for a branch goes on from what is in it, and has to have what came in meanwhile, as always.
    t.brief(lead, B("more", { branch: "login", to: "engineer-1" })); t.brief(lead, B("and", { branch: "login", to: "engineer-2" })); t.dispatch(); x.go("engineer-2"); await x.does("engineer-1", 3, { "more.txt": "3" }); r.put(x.at("engineer-2"), "and.txt", "4");
    await noo(() => t.done(e2, 4, "ok"), /`login` has moved on[^:]*: task 3 \(more, by engineer-1\)\. Take it in with `git merge login`/); r.g(x.at("engineer-2"), "merge", "-q", "--no-edit", "login"); await t.done(e2, 4, "ok"); assert.deepEqual(x.files("login"), ["and.txt", "login.txt", "more.txt", "shared.txt"]);
  } finally { r.end(); }
});
test("a branch that the team did not make is never used, and neither is a name that git cannot have", async () => {
  const x = await real(["engineer-1"], (r) => { git(r.main, "branch", "mine"); git(r.main, "branch", "docs/api"); git(r.main, "update-ref", "refs/remotes/origin/theirs", "HEAD"); }); const { t, r } = x; try {
    for (const name of ["main", "mine", "theirs"]) no(() => t.brief(lead, B("a", { branch: name })), /that the team did not make/);
    for (const name of ["docs", "mine/more", "team"]) no(() => t.brief(lead, B("a", { branch: name })), /beside/);
    for (const name of ["a b", "-x", "a..b", "HEAD", "x.lock", "@{-1}"]) no(() => t.brief(lead, B("a", { branch: name })), /cannot be the name of a branch/);
    assert.equal(x.store.tasks().length, 0); assert.equal(r.code.exists("a"), false);
    t.brief(lead, B("a", { branch: "team/result" })); assert.equal(x.store.task(1)!.target, ""); // the goal's own one, by its name
  } finally { r.end(); }
});
test("a part can build on another by taking it in, and what it takes in is not taken for its own change", async () => {
  const x = await real(); const { t, r } = x, dir = x.at("engineer-2"); try {
    t.brief(lead, B("login", { branch: "login", files: ["login.txt", "shared.txt"] })); await x.does("engineer-1", 1, { "login.txt": "1", "shared.txt": "0\nlogin\n" });
    t.brief(lead, B("search", { branch: "search", needs: [1], to: "engineer-2" })); t.dispatch(); assert.match(t.show(2), /task 1 at commit \w+, which is in `login`[\s\S]*`git merge login`/); x.go("engineer-2"); r.g(dir, "merge", "-q", "--no-edit", "login"); const start = git(dir, "rev-parse", "HEAD").trim(), again = () => git(dir, "reset", "-q", "--hard", start);
    // Its own changes still have to be in the brief: a new file, a change to what came along, and taking that back.
    r.put(dir, "stray.txt", "x"); await noo(() => t.done(e2, 2, "ok"), /does not list stray\.txt/); again();
    r.put(dir, "shared.txt", "0\nlogin\nmine\n"); await noo(() => t.done(e2, 2, "ok"), /does not list shared\.txt/); again();
    r.put(dir, "search.txt", "2"); await t.done(e2, 2, "ok"); assert.deepEqual(x.files("search"), ["login.txt", "search.txt", "shared.txt"]); assert.deepEqual(x.files("login"), ["login.txt", "shared.txt"]);
    t.brief(lead, B("undo", { branch: "search", to: "engineer-2" })); t.dispatch(); x.go("engineer-2"); r.put(dir, "shared.txt", "0\n"); await noo(() => t.done(e2, 3, "ok"), /does not list shared\.txt/); // login has another version, so nobody else's work explains this one
  } finally { r.end(); }
});
test("a file goes back to how it was only when the brief lists it, although another branch still has it that way", async () => {
  const x = await real(); const { t, r } = x, dir = x.at("engineer-2"); try {
    t.brief(lead, B("side", { branch: "side" })); await x.does("engineer-1", 1, { "side.txt": "1" }); t.brief(lead, B("fix", { branch: "main-part", files: ["shared.txt"], to: "engineer-2" })); await x.does("engineer-2", 2, { "shared.txt": "fixed\n" });
    t.brief(lead, B("next", { branch: "main-part", to: "engineer-2" })); t.dispatch(); x.go("engineer-2"); r.g(dir, "merge", "-q", "--no-edit", "side"); r.put(dir, "next.txt", "3"); r.put(dir, "shared.txt", "0\n"); await noo(() => t.done(e2, 3, "ok"), /does not list shared\.txt/);
  } finally { r.end(); }
});
test("a file goes back to an earlier version in the same branch only when the brief lists it", async () => {
  const x = await real(["engineer-1"]); const { t, r } = x, dir = x.at("engineer-1"); try {
    for (const [i, s] of ["first", "second"].entries()) { t.brief(lead, B(s, { files: ["shared.txt"] })); await x.does("engineer-1", i + 1, { "shared.txt": s }); }
    t.brief(lead, B("next")); t.dispatch(); x.go("engineer-1"); r.put(dir, "shared.txt", "first"); await noo(() => t.done(e1, 3, "ok"), /does not list shared\.txt/);
  } finally { r.end(); }
});
test("work that a verifier passed goes into its own branch, and is checked again when it moves to another one", async () => {
  const x = await real(); const { t, r } = x, dir = x.at("engineer-1"); try {
    t.brief(lead, B("login", { branch: "login", to: "engineer-1", verify: true })); await x.does("engineer-1", 1, { "login.txt": "1" }); t.dispatch(); assert.deepEqual(x.files("login"), ["shared.txt"]); await t.pass(as(x.store.task(1)!.reviewer!), 1, "tried it"); assert.deepEqual([x.files("login"), x.files("team/result")], [["login.txt", "shared.txt"], ["shared.txt"]]);
    // This one passes too late: others were faster. It would go in without a second check, but only where it was checked.
    t.brief(lead, B("more", { branch: "login", to: "engineer-1", verify: true })); await x.does("engineer-1", 2, { "more.txt": "2" }); t.dispatch(); t.brief(lead, B("quick", { branch: "login", to: "engineer-2" })); await x.does("engineer-2", 3, { "quick.txt": "3" });
    assert.match(await t.pass(as(x.store.task(2)!.reviewer!), 2, "tried it"), /bring/); t.dispatch(); assert.ok(x.store.task(2)!.passed); t.move(e1, 2, "extra"); git(dir, "rebase", "-q", "--onto", "extra", "login~1"); assert.match(await t.done(e1, 2, "ok"), /with a new verifier/); assert.deepEqual(x.files("extra"), ["shared.txt"]);
  } finally { r.end(); }
});
test("tests that the person approved go into other branches only as they are", async () => {
  const x = await real(); const { t, r } = x, dir = x.at("engineer-2"); try {
    t.brief(lead, B("old", { branch: "old", files: ["t.txt"] })); await x.does("engineer-1", 1, { "t.txt": "weak" }); t.brief(lead, B("tests", { files: ["t.txt"], reviewer: "you", to: "engineer-2" })); await x.does("engineer-2", 2, { "t.txt": "strict" }); await t.pass(you, 2, "yes");
    t.brief(lead, B("search", { branch: "search", to: "engineer-2" })); t.dispatch(); x.go("engineer-2"); const start = git(dir, "rev-parse", "HEAD").trim(); r.put(dir, "search.txt", "1");
    r.g(dir, "merge", "-q", "--no-edit", "old"); await noo(() => t.done(e2, 3, "ok"), /t\.txt: your person approved that in task 2/); // an older version, from someone else's finished work
    git(dir, "reset", "-q", "--hard", start); r.put(dir, "search.txt", "1"); r.g(dir, "merge", "-q", "--no-edit", "team/result"); await t.done(e2, 3, "ok"); assert.equal(x.show("search", "t.txt"), "strict");
  } finally { r.end(); }
});
test("whoever has a brief can move it to another branch, and so can whoever wrote it, until it is handed in", async () => {
  const x = await real(["engineer-1", "engineer-2", "verifier-1"]); const { t, r } = x; try {
    t.brief(lead, B("base")); await x.does("engineer-1", 1, { "base.txt": "0" }); t.brief(lead, B("login", { to: "engineer-1" })); t.dispatch(); x.go("engineer-1");
    no(() => t.move(e2, 2, "login"), /only whoever/); no(() => t.move(v1, 2, "login"), /only whoever/); no(() => t.move(e1, 2, "main"), /did not make/); no(() => t.move(e1, 2, " "), /which branch/i);
    const said = await command(t, e1, "branch", { id: 2, name: "login" }); assert.match(said, /task 2 goes into `login`/i); assert.match(said, /`git rebase --onto login team\/result`/); assert.match(wakes(x, "coordinator").at(-1)!, /engineer-1 moved task 2[\s\S]*`login`/);
    // Its work began in the other branch. Taking that out is up to it.
    r.put(x.at("engineer-1"), "login.txt", "1"); git(x.at("engineer-1"), "rebase", "-q", "--onto", "login", "team/result"); await t.done(e1, 2, "ok"); assert.deepEqual(x.files("login"), ["login.txt", "shared.txt"]);
    no(() => t.move(lead, 2, "search"), /already done/);
    // Someone else moves it: whoever works on it hears that, before it can hand in.
    t.brief(lead, B("search", { to: "engineer-2", branch: "login" })); t.dispatch(); t.move(lead, 3, "team/result"); await noo(() => command(t, e2, "done", { id: 3, text: "ok" }), /coordinator moved task 3[\s\S]*`team\/result`/); t.move(you, 3, "search");
    x.go("engineer-2"); r.put(x.at("engineer-2"), "search.txt", "2"); await t.done(e2, 3, "ok", undefined, true); no(() => t.move(lead, 3, "login"), /being checked/);
  } finally { r.end(); }
});
test("two who change the same file for different branches hear that they meet only when someone merges", async () => {
  const x = await real(); const { t, r } = x; try {
    t.brief(lead, B("login", { branch: "login", files: ["shared.txt"] })); t.brief(lead, B("search", { branch: "search", files: ["shared.txt"] })); t.dispatch();
    for (const [who, other, b] of [["engineer-1", "engineer-2", "search"], ["engineer-2", "engineer-1", "login"]]) { const w = wakes(x, who).join("\n"); assert.match(w, new RegExp(`${other} also changes \`shared\\.txt\`[\\s\\S]*goes into another branch, \`${b}\`[\\s\\S]*git diff ${b}\\.\\.\\.team/task-`)); assert.doesNotMatch(w, /hands in second/); }
    x.store.run("delete from wakes where agent='engineer-2'"); x.store.run("insert into wakes(agent,text,at,kind) values('engineer-1','`git switch -c team/task-1 login`',0,'job')"); x.go("engineer-1"); r.put(x.at("engineer-1"), "shared.txt", "0\nlogin\n"); await t.done(e1, 1, "ok");
    const w = wakes(x, "engineer-2").join("\n"); assert.match(w, /finished task 1[\s\S]*`login`, and yours goes into `search`/); assert.doesNotMatch(w, /cannot hand in without/);
  } finally { r.end(); }
});
test("the plan says which branches the person gets, and makes them only when they agree", async () => {
  const x = await real(); const { t, r } = x, b = (key: string, more = {}) => ({ key, role: "engineer", title: key, done: "ok", files: [`${key}.txt`], ...more }), plan = (...briefs: object[]) => t.plan(lead, { briefs } as any); try {
    await noo(() => plan(b("a", { branch: "main" })), /brief a: there is a branch "main"/); await noo(() => plan(b("a", { branch: "x" }), b("b", { branch: "x/y" })), /brief b: .*beside/); await noo(() => plan(b("a", { branch: 3 })), /cannot be the name/);
    await plan(b("a")); assert.match(x.last(), /Everything goes into one branch, `team\/result`\./); await t.answer(you, 1, "no, two please");
    await plan(b("a", { branch: "login" }), b("b", { branch: "search" }), b("c", { branch: "login", needs: ["a"] }), { ...b("q"), role: "researcher", files: [] }); assert.match(x.last(), /You get 2 branches: `login` \(1 and 3\) and `search` \(2\)\./); assert.equal(r.code.exists("login"), false);
    await plan(b("a", { branch: "login" }), b("b")); assert.match(x.last(), /You get 2 branches: `login` \(1\) and `team\/result` \(2\)\./); assert.equal(r.code.exists("login"), false); assert.match(await t.approve(you), /approved/); assert.equal(r.code.at("login"), r.code.at("HEAD")); assert.deepEqual(x.store.tasks().map((o) => o.target), ["login", ""]);
  } finally { r.end(); }
});
test("a new agent starts at the branch that its work goes into or that it is asked to look at", async () => {
  const x = await real(["engineer-1"]); const { t, r } = x; try {
    t.brief(lead, B("login", { branch: "login" })); await x.does("engineer-1", 1, { "login.txt": "1" }); t.brief(lead, { to: "verifier", title: "all of it", done: "what is broken", files: [], branch: "login" }); t.dispatch();
    assert.equal(t.startsAt("verifier-1"), r.code.at("login")); assert.match(wakes(x, "verifier-1")[0], new RegExp(`git switch --detach ${r.code.at("login")}`));
    t.brief(lead, B("more", { branch: "login" })); t.dispatch(); assert.equal(t.startsAt("engineer-1"), r.code.at("login")); assert.notEqual(r.code.at("login"), r.code.at("team/result"));
  } finally { r.end(); }
});
test("the report names every branch with what is in it, what to merge first, and where they clash", async () => {
  const x = await real(["engineer-1", "engineer-2"]); const { t, r } = x, dir = x.at("coordinator"); t.check = "make test"; const ran = (who: string) => ({ commit: git(x.at(who), "rev-parse", "HEAD").trim(), ok: true, output: "ok" }); try {
    const does = async (who: string, id: number, put: Record<string, string>, take?: string) => { t.dispatch(); x.go(who); if (take) r.g(x.at(who), "merge", "-q", "--no-edit", take); for (const [f, s] of Object.entries(put)) r.put(x.at(who), f, s); await t.done(as(who), id, "ok", ran(who)); };
    t.brief(lead, B("login", { branch: "login", files: ["shared.txt"] })); await does("engineer-1", 1, { "shared.txt": "login\n" }); t.brief(lead, B("search", { branch: "search", files: ["shared.txt"], to: "engineer-2" })); await does("engineer-2", 2, { "shared.txt": "search\n" });
    t.brief(lead, B("form", { branch: "form", to: "engineer-1" })); await does("engineer-1", 3, { "form.txt": "1" }, "login");
    assert.match(await command(t, lead, "branches"), /^`login`: login \(task 1\)\n`search`: search \(task 2\)\n`form`: form \(task 3\), and from `login`: login \(task 1\)$/);
    x.look("coordinator", "team/result"); await noo(() => t.report(lead, "done", ran("coordinator")), /`git switch --detach login`[\s\S]*`search`/); x.look("coordinator", "search"); await t.report(lead, "all done", ran("coordinator")); const said = x.last();
    assert.match(said, /The work is in 3 branches, and merging them is up to you:\n- `login`: login \(task 1\)\n- `search`: search \(task 2\)\n- `form`: form \(task 3\), and from `login`: login \(task 1\)\n/); assert.match(said, /Merge them in this order/);
    assert.match(said, /`login` and `search` change the same lines in shared\.txt/); assert.match(said, /`search` and `form` change the same lines/); assert.doesNotMatch(said, /`login` and `form` change/); assert.match(said, /check passed on each of them by itself, but was not run on all of them together/); assert.doesNotMatch(said, /Everything is in the branch/); assert.equal(dir, x.at("coordinator"));
  } finally { r.end(); }
});
test("a branch that builds on another is listed after it, also when its brief was written first", async () => {
  const x = await real(); const { t, r } = x; try {
    t.brief(lead, B("top", { branch: "top", to: "engineer-1" })); t.brief(lead, B("base", { branch: "base", to: "engineer-2" })); await x.does("engineer-2", 2, { "base.txt": "1" }); x.go("engineer-1"); r.g(x.at("engineer-1"), "merge", "-q", "--no-edit", "base"); r.put(x.at("engineer-1"), "top.txt", "2"); await t.done(e1, 1, "ok");
    assert.equal(t.where(), "`base` and `top`"); x.look("coordinator", "top"); await t.report(lead, "done"); assert.match(x.last(), /- `base`: base \(task 2\)\n- `top`: top \(task 1\), and from `base`: base \(task 2\)\n/);
  } finally { r.end(); }
});
test("the coordinator can report from all branches put together, and the notes then wait for the next goal", async () => {
  const x = await real(); const { t, r } = x, dir = x.at("coordinator"); t.check = "make test"; const ran = (who: string) => ({ commit: git(x.at(who), "rev-parse", "HEAD").trim(), ok: true, output: "ok" }); try {
    for (const [i, n] of ["login", "search"].entries()) { t.brief(lead, B(n, { branch: n, to: `engineer-${i + 1}` })); t.dispatch(); x.go(`engineer-${i + 1}`); r.put(x.at(`engineer-${i + 1}`), `${n}.txt`, "1"); await t.done(as(`engineer-${i + 1}`), i + 1, "ok", ran(`engineer-${i + 1}`)); }
    t.remember(e1, "names are in lower case"); x.look("coordinator", "login"); r.g(dir, "merge", "-q", "--no-edit", "search"); r.put(dir, ".team/memory.md", t.memoryToSave()); await t.report(lead, "all done", ran("coordinator")); const said = x.last();
    assert.match(said, /Git finds no conflicts between them/); assert.match(said, /passed on each of them by itself, and on all of them put together/); assert.doesNotMatch(said, /in this order/); assert.match(said, /What the team wrote down/); assert.match(said, /not in a branch yet/); assert.deepEqual([x.files("login"), x.files("search")], [["login.txt", "shared.txt"], ["search.txt", "shared.txt"]]);
    // Nobody wrote anything down since, but the file is still due.
    t.setGoal(you, "next"); assert.match(t.memoryToSave(), /names are in lower case/); x.look("coordinator", t.branch()); r.put(dir, ".team/memory.md", t.memoryToSave()); await t.report(lead, "done", ran("coordinator")); assert.match(x.show(t.branch(), ".team/memory.md"), /lower case/); assert.doesNotMatch(x.last(), /wrote down|not in a branch/); assert.equal(t.memoryToSave(), "");
  } finally { r.end(); }
});
test("one branch with a name of its own is reported like any single one, with the notes in it", async () => {
  const x = await real(["engineer-1"]); const { t, r } = x; try {
    t.brief(lead, B("login", { branch: "login" })); await x.does("engineer-1", 1, { "login.txt": "1" }); t.remember(e1, "a fact"); x.look("coordinator", "login"); r.put(x.at("coordinator"), ".team/memory.md", t.memoryToSave()); await t.report(lead, "done");
    assert.match(x.last(), /Everything is in the branch `login`\. Merging it is up to you\./); assert.match(x.show("login", ".team/memory.md"), /a fact/);
    // The person has not merged it. A new goal says so, by the name of the branch that has the work.
    assert.match(t.setGoal(you, "next"), /`login`, is not merged/); git(r.main, "merge", "-q", "login"); t.brief(lead, B("x")); t.cancel(lead, 2); x.store.set("goal_state", "finished"); assert.doesNotMatch(t.setGoal(you, "after that"), /not merged/);
    // An earlier branch of the team can be gone on with.
    t.brief(lead, B("more", { branch: "login" })); await x.does("engineer-1", 3, { "more.txt": "1" }); assert.ok(x.files("login").includes("more.txt")); assert.match(t.branches(), /^`login`: more \(task 3\)$/);
  } finally { r.end(); }
});
test("the coordinator hears of a branch that someone else adds, so that it can ask their person", async () => {
  const x = await real(); const { t, r } = x, heard = () => wakes(x, "coordinator").at(-1) ?? ""; try {
    t.brief(lead, B("login", { to: "engineer-1" })); t.dispatch(); t.brief(e1, B("api", { branch: "api" })); assert.match(heard(), /engineer-1 made a new branch, `api`, for task 2 \(api\)[\s\S]*ask/); const n = wakes(x, "coordinator").length;
    t.brief(e1, B("more", { branch: "api" })); t.brief(lead, B("own", { branch: "own" })); assert.equal(wakes(x, "coordinator").length, n); t.dispatch(); assert.equal(x.store.task(2)!.holder, "engineer-2"); t.move(e2, 2, "other"); assert.match(heard(), /engineer-2 moved task 2 \(api\)[\s\S]*`other`/); assert.match(wakes(x, "engineer-1").at(-1)!, /moved task 2 \(api\), which you asked for/);
  } finally { r.end(); }
});
test("the list shows what is still on its way, and who can move or list what", async () => {
  const x = await real(["engineer-1", "engineer-2"]); const { t, r } = x; try {
    assert.match(t.branches(), /^`team\/result`: nothing yet$/); t.brief(lead, B("login", { branch: "login" })); assert.match(t.branches(), /^`login`: nothing yet\. On its way: login \(task 1\)$/); t.cancel(lead, 1); assert.match(t.branches(), /^`team\/result`: nothing yet$/);
    t.brief(lead, B("a")); t.brief(lead, B("b", { branch: "login" })); assert.match(await command(t, lead, "tasks"), /  \(b\.txt\) into login$/m); assert.doesNotMatch(await command(t, lead, "tasks"), /\(a\.txt\) into/);
  } finally { r.end(); }
});
test("a branch that someone merged and deleted along the way stops nobody", async () => {
  const x = await real(); const { t, r } = x; try {
    for (const [i, n] of ["login", "search"].entries()) { t.brief(lead, B(n, { branch: n, to: `engineer-${i + 1}` })); await x.does(`engineer-${i + 1}`, i + 1, { [`${n}.txt`]: "1" }); }
    t.brief(lead, B("late", { branch: "login", to: "engineer-1" })); t.dispatch(); x.go("engineer-1"); r.put(x.at("engineer-1"), "late.txt", "1"); git(r.main, "merge", "-q", "login"); git(r.main, "branch", "-q", "-D", "login");
    assert.equal(t.where(), "`search`"); assert.match(t.branches(), /^`login`: login \(task 1\)\. This branch is not here any more\. On its way: late/m); await noo(() => t.done(e1, 3, "ok"), /`login` is not here any more[\s\S]*`team branch 3 NAME`/);
    assert.match(t.move(e1, 3, "login"), /goes into `login`/); assert.equal(r.code.at("login"), r.code.at("main~1")); t.move(e1, 3, "late"); r.g(x.at("engineer-1"), "rebase", "-q", "--onto", "late", "main"); await t.done(e1, 3, "ok"); git(r.main, "branch", "-q", "-D", "login");
    x.look("coordinator", "search"); await t.report(lead, "done"); assert.match(x.last(), /The work is in 2 branches[\s\S]*- `search`[\s\S]*- `late`[\s\S]*`login` is not here any more\. It had: login \(task 1\)/);
  } finally { r.end(); }
});
test("a file that someone else finished can be taken over by itself, and one that the person approved only as it is", async () => {
  const x = await real(); const { t, r } = x, dir = x.at("engineer-2"); try {
    t.brief(lead, B("tests", { files: ["t/**"], reviewer: "you" })); await x.does("engineer-1", 1, { "t/a.txt": "a", "t/b.txt": "b" }); await t.pass(you, 1, "yes"); t.brief(lead, B("search", { branch: "search", to: "engineer-2" })); t.dispatch(); x.go("engineer-2"); r.put(dir, "search.txt", "1");
    git(dir, "checkout", "-q", "team/result", "--", "t/a.txt"); r.g(dir, "commit", "-qm", "take a test"); const ok = git(dir, "rev-parse", "HEAD").trim(); r.put(dir, "t/b.txt", "easier"); await noo(() => t.done(e2, 2, "ok"), /^Error: t\/b\.txt: your person approved that in task 1/);
    git(dir, "reset", "-q", "--hard", ok); await t.done(e2, 2, "ok"); assert.deepEqual(x.files("search"), ["search.txt", "shared.txt", "t/a.txt"]);
  } finally { r.end(); }
});
test("when the person approved a file twice, the later one counts", async () => {
  const x = await real(); const { t, r } = x, dir = x.at("engineer-2"); try {
    for (const [i, s] of ["first", "second"].entries()) { t.brief(lead, B(s, { files: ["t.txt"], reviewer: "you", to: "engineer-1" })); await x.does("engineer-1", i + 1, { "t.txt": s }); await t.pass(you, i + 1, "yes"); }
    t.brief(lead, B("search", { branch: "search", to: "engineer-2" })); t.dispatch(); x.go("engineer-2"); r.put(dir, "search.txt", "1"); const start = git(dir, "rev-parse", "HEAD").trim();
    git(dir, "checkout", "-q", x.store.task(1)!.commit_id, "--", "t.txt"); r.g(dir, "commit", "-qm", "old"); await noo(() => t.done(e2, 3, "ok"), /t\.txt: your person approved that in task 2/); git(dir, "reset", "-q", "--hard", start); r.g(dir, "merge", "-q", "--no-edit", "team/result"); await t.done(e2, 3, "ok"); assert.equal(x.show("search", "t.txt"), "second");
  } finally { r.end(); }
});
test("when all work is done, the coordinator hears where it is", async () => {
  const x = await real(); const { t, r } = x; for (const n of ["coordinator", "engineer-1", "engineer-2"]) { x.engine.workdir = () => x.at(n); x.store.run("update agents set session=? where name=?", await x.engine.start({ agent: n, branch: "", message: "" }), n); }
  try {
    for (const [i, n] of ["login", "search"].entries()) { t.brief(lead, B(n, { branch: n, to: `engineer-${i + 1}` })); await x.does(`engineer-${i + 1}`, i + 1, { [`${n}.txt`]: "1" }); }
    for (let i = 0; i < 6 && !x.engine.of("coordinator").inbox.some((m: string) => /Every brief is done/.test(m)); i++) await x.runner.tick(); assert.match(x.engine.of("coordinator").inbox.join("\n"), /Every brief is done, and the work is in `login` and `search`\.[\s\S]*`git switch --detach login`/);
  } finally { r.end(); }
});
