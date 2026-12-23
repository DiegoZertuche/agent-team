import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { git } from "../src/project.ts";
import { ready, setup } from "../src/setup.ts";

/** A computer of its own: a home folder with a git name, and a folder in it to work in. */
function computer(t: { after(f: () => void): void }, name = true) {
  const home = realpathSync(mkdtempSync(join(tmpdir(), "team-setup-"))), was = process.env.HOME, at = join(home, "code/course"); mkdirSync(at, { recursive: true });
  writeFileSync(join(home, ".gitconfig"), `${name ? "[user]\nname=t\nemail=t@t.local\n" : "[user]\nuseConfigOnly=true\n"}[init]\ndefaultBranch=main\n`);
  process.env.HOME = home; t.after(() => { process.env.HOME = was; rmSync(home, { recursive: true, force: true }); });
  const put = (f: string, body: string | object, d = at) => { mkdirSync(dirname(join(d, f)), { recursive: true }); writeFileSync(join(d, f), typeof body === "string" ? body : JSON.stringify(body)); };
  return { home, at, put, committed: (d = at) => git(d, "ls-tree", "-r", "--name-only", "HEAD").trim().split("\n"), json: (f: string) => JSON.parse(git(at, "show", `HEAD:${f}`)) };
}
const TEAM = [".claude/settings.json", ".team/config.json"];

test("an empty folder becomes a repo with the team's files committed, in one go", async (t) => {
  const c = computer(t); assert.equal(ready(c.at), false);
  const said = await setup(c.at); assert.match(said, /git repository/); assert.match(said, /\.team\/config\.json[\s\S]*\.claude\/settings\.json[\s\S]*committed/); assert.doesNotMatch(said, /not committed/);
  assert.deepEqual(c.committed(), TEAM); assert.equal(git(c.at, "status", "--porcelain"), ""); assert.equal(ready(c.at), true);
  assert.match(JSON.stringify(c.json(".claude/settings.json").hooks), /agent-team\/bin\/team/); assert.equal(c.json(".team/config.json").engine.use, "t3");
  await setup(c.at); assert.equal(git(c.at, "rev-list", "--count", "HEAD").trim(), "1"); // nothing new, so nothing to commit
  c.put("a.txt", "mine"); assert.equal(await setup(c.at), ""); assert.equal(git(c.at, "rev-list", "--count", "HEAD").trim(), "1"); // also with other work going on, which is not new to the person
  rmSync(join(c.at, ".team"), { recursive: true }); assert.equal(ready(c.at), false);
});
test("files that were already in a new repo are left for the person to commit", async (t) => {
  const c = computer(t); c.put("notes.txt", "mine"); c.put(".env", "KEY=1");
  assert.match(await setup(c.at), /not committed[\s\S]*agents/i); assert.deepEqual(c.committed(), TEAM);
  const d = computer(t); d.put(".DS_Store", ""); assert.doesNotMatch(await setup(d.at), /not committed/); // Finder's, not the person's
});
test("in a repo with work in progress, only the team's files go in", async (t) => {
  const c = computer(t); git(c.at, "init", "-q"); c.put("a.txt", "1"); c.put(".claude/settings.json", { model: "opus" }); git(c.at, "add", "."); git(c.at, "commit", "-qm", "start");
  c.put("a.txt", "2"); c.put("b.txt", "new"); git(c.at, "add", "b.txt"); mkdirSync(join(c.at, "sub"));
  const said = await setup(join(c.at, "sub"), { check: "npm test", protect: ["tests/**"] }); assert.doesNotMatch(said, /Made/);
  assert.deepEqual(git(c.at, "show", "--format=", "--name-only", "HEAD").trim().split("\n"), TEAM); assert.equal(git(c.at, "status", "--porcelain"), " M a.txt\nA  b.txt\n");
  assert.equal(c.json(".claude/settings.json").model, "opus"); assert.ok(c.json(".claude/settings.json").permissions.deny.includes("Edit(/tests/**)")); assert.equal(c.json(".team/config.json").check, "npm test");
  assert.equal(existsSync(join(c.at, "sub/.git")), false);
});
test("a check can be added to a team that is already set up, and the rest of its settings stay", async (t) => {
  const c = computer(t); await setup(c.at); c.put(".team/config.json", { ...c.json(".team/config.json"), limits: { max_agents: 6 } });
  await setup(c.at, { check: "make check" }); assert.deepEqual([c.json(".team/config.json").check, c.json(".team/config.json").limits.max_agents], ["make check", 6]);
});
test("the person's own changes to Claude Code's settings are not committed for them", async (t) => {
  const c = computer(t); git(c.at, "init", "-q"); c.put(".claude/settings.json", { model: "opus" }); const before = readFileSync(join(c.at, ".claude/settings.json"), "utf8");
  await assert.rejects(setup(c.at), /\.claude\/settings\.json has changes[\s\S]*commit/i); assert.equal(readFileSync(join(c.at, ".claude/settings.json"), "utf8"), before); assert.equal(existsSync(join(c.at, ".team")), false);
  c.put(".claude/settings.json", "{ oops"); await assert.rejects(setup(c.at), /\.claude\/settings\.json is not valid JSON/);
});
test("files that git ignores are named, because agents would never get them", async (t) => {
  const c = computer(t); git(c.at, "init", "-q"); c.put(".gitignore", ".claude\n"); git(c.at, "add", "."); git(c.at, "commit", "-qm", "start");
  await assert.rejects(setup(c.at), /git ignores \.claude\/settings\.json/); assert.equal(existsSync(join(c.at, ".claude")), false);
});
test("when git cannot commit, the person hears why, and trying again works", async (t) => {
  const c = computer(t, false); await assert.rejects(setup(c.at, { protect: ["x/**"] }), /could not commit[\s\S]*user\.email[\s\S]*team up/); assert.equal(ready(c.at), false);
  writeFileSync(join(c.home, ".gitconfig"), "[user]\nname=t\nemail=t@t.local\n"); await setup(c.at, { protect: ["x/**"] }); assert.deepEqual(c.committed(), TEAM); assert.equal(ready(c.at), true);
});
test("a home folder, or one that holds other repos, does not become a repo by accident", async (t) => {
  const c = computer(t); mkdirSync(join(c.home, "code/other/.git"), { recursive: true });
  for (const [at, why] of [[c.home, /home folder/], [dirname(c.home), /home folder/], [join(c.home, "code"), /other repos[\s\S]*other/]] as const) { await assert.rejects(setup(at), why); assert.equal(existsSync(join(at, ".git")), false); }
});
test("a home folder that is a repo itself does not swallow a new project inside it", async (t) => {
  const c = computer(t); git(c.home, "init", "-q"); await setup(c.at);
  assert.ok(existsSync(join(c.at, ".git"))); assert.deepEqual(c.committed(), TEAM); assert.throws(() => git(c.home, "rev-parse", "--verify", "-q", "HEAD"));
});

/** A repo somewhere else, with or without a first commit. */
function online(c: ReturnType<typeof computer>, files?: Record<string, string>) {
  const url = join(c.home, "online.git"), w = join(c.home, "w"); git(c.home, "init", "-q", "--bare", "-b", "trunk", url);
  if (files) { git(c.home, "init", "-qb", "trunk", w); for (const [f, b] of Object.entries(files)) c.put(f, b, w); git(w, "add", "."); git(w, "commit", "-qm", "theirs"); git(w, "push", "-q", url, "trunk"); }
  return url;
}
test("the person is asked once for a remote, and nothing is pushed to it", async (t) => {
  const c = computer(t), url = online(c), asked: (string | undefined)[] = [], answers = [join(c.home, "nowhere"), url], ask = async (why?: string) => { asked.push(why); return answers.shift() ?? ""; };
  const said = await setup(c.at, { ask }); assert.equal(asked.length, 2); assert.equal(asked[0], undefined); assert.match(asked[1]!, /nowhere/); // a wrong address is asked again
  assert.equal(git(c.at, "remote", "get-url", "origin").trim(), url); assert.match(said, /nothing[\s\S]*pushed[\s\S]*git push -u origin main/i); assert.equal(git(url, "for-each-ref"), ""); assert.deepEqual(c.committed(), TEAM);
  await setup(c.at, { ask }); assert.equal(asked.length, 2); await assert.rejects(setup(c.at, { remote: url }), /already has a remote/);
});
test("no remote is fine too, and a wrong one is an error when there is nobody to ask", async (t) => {
  const c = computer(t); await assert.rejects(setup(c.at, { remote: join(c.home, "nowhere") }), /could not reach[\s\S]*nowhere/); assert.doesNotMatch(await setup(c.at, { ask: async () => "" }), /push/); assert.equal(git(c.at, "remote"), ""); assert.deepEqual(c.committed(), TEAM);
});
test("an empty folder that tracks a repo with work in it starts from that work", async (t) => {
  const c = computer(t), url = online(c, { "README.md": "theirs", ".claude/settings.json": '{"model":"opus"}' }); assert.match(await setup(c.at, { remote: url }), /git push -u origin trunk|git push/);
  assert.deepEqual(c.committed(), [".claude/settings.json", ".team/config.json", "README.md"]); assert.equal(c.json(".claude/settings.json").model, "opus"); assert.equal(git(c.at, "log", "--format=%s").trim(), "Set up the agent team\ntheirs");
  assert.equal(git(c.at, "rev-parse", "--abbrev-ref", "@{u}").trim(), "origin/trunk");
});
test("files here are never replaced by what the remote has", async (t) => {
  const c = computer(t), url = online(c, { "README.md": "theirs" }); c.put("README.md", "mine");
  await assert.rejects(setup(c.at, { remote: url }), /README\.md/); assert.equal(readFileSync(join(c.at, "README.md"), "utf8"), "mine"); assert.equal(git(c.at, "remote"), ""); // so the next try asks again
  git(c.at, "add", "."); git(c.at, "commit", "-qm", "mine"); await setup(c.at, { remote: url }); assert.deepEqual(c.committed(), [...TEAM, "README.md"]); assert.equal(git(c.at, "show", "HEAD:README.md"), "mine");
});
test("`team up` in an empty folder is all it takes, and it says what to do next", { timeout: 60_000 }, async (t) => {
  const c = computer(t), fake = (kind: string, name: string) => { const use = join(c.home, `${kind}.ts`); writeFileSync(use, `import { ${name} } from ${JSON.stringify(join(import.meta.dirname, `../src/connectors/${kind}/fake.ts`))};\nexport default () => Object.assign(new ${name}(), { prepare: async (repo) => "${kind} knows " + repo });\n`); return { use }; };
  c.put(".team/config.json", { messages: fake("messages", "FakeMessages"), engine: fake("engine", "FakeEngine"), alerts: false });
  const team = (...a: string[]) => execFileSync(join(import.meta.dirname, "../bin/team"), a, { cwd: c.at, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, AGENT_TEAM_HOME: join(c.home, "state"), TEAM_NODE: process.execPath, TEAM_AS_PERSON: "1", TEAM_KEY: "", TEAM_DIR: "" } });
  assert.throws(() => team("status"), /no team in this folder[\s\S]*`team up`/);
  try {
    assert.match(team("setup"), /git repository[\s\S]*engine knows \/[\s\S]*team up/); assert.throws(() => team("status"), /not running/);
    rmSync(join(c.at, ".git"), { recursive: true }); // and without that step, too
    const up = team("up"); assert.match(up, /git repository[\s\S]*^running$[\s\S]*team goal/m); assert.equal(up.match(/engine knows/g)!.length, 1); assert.deepEqual(c.committed(), TEAM); assert.equal(team("up"), "already running\n"); team("goal", "make it"); assert.throws(() => team("up", "--check", "true"), /already running[\s\S]*team down/); team("down");
    for (let i = 0; i < 50 && existsSync(join(team("where").trim(), "port")); i++) await new Promise((r) => setTimeout(r, 50));
    // Someone who clones a repo that has a team needs the command that its hooks call, and does not need to be told about goals.
    const hooks = join(c.home, ".agent-team/bin/team"); assert.ok(statSync(hooks).mode & 0o100); rmSync(hooks);
    const again = team("up", "--check", "npm test", "--protect", "tests/**,docs/**"); assert.ok(existsSync(hooks)); assert.equal(c.json(".team/config.json").check, "npm test"); for (const f of ["tests", "docs"]) assert.ok(c.json(".claude/settings.json").permissions.deny.includes(`Edit(/${f}/**)`)); assert.doesNotMatch(again, /git repository|team goal/);
  } finally { try { team("down"); } catch {} }
});
