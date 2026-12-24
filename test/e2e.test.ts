import { test } from "node:test";
import assert from "node:assert/strict";
import { execFile, execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { signInAsPerson } from "./person.ts";

const missing = (() => { try { execFileSync("openboard", ["--version"], { stdio: "ignore" }); return false; } catch { return "openboard is not installed"; } })();
const TEAM = join(import.meta.dirname, "../bin/team");

/** The real command line, daemon, board, git and hooks. Only the agents are scripted. */
test("a goal goes from the person to a merged, checked result", { skip: missing, timeout: 300_000 }, async () => {
  const home = realpathSync(mkdtempSync(join(tmpdir(), "team-e2e-"))), repo = join(home, "demo"); mkdirSync(repo);
  const env: NodeJS.ProcessEnv = { ...process.env, AGENT_TEAM_HOME: join(home, "state"), HOME: home, TEAM_NODE: process.execPath, TEAM_AS_PERSON: "1", PATH: `${join(home, "bin")}:${process.env.PATH}` };
  // A stand-in for the `t3` command. Without it, every run would add a project to the T3 of whoever runs the tests.
  mkdirSync(join(home, "bin")); writeFileSync(join(home, "bin/t3"), `#!/bin/sh\necho "$@" >> "${home}/t3-calls"\n`, { mode: 0o755 });
  const git = (...a: string[]) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t.local", ...a], { cwd: repo, encoding: "utf8" });
  const team = (...a: string[]) => new Promise<string>((ok, bad) => { const c = execFile(TEAM, a, { cwd: repo, env, encoding: "utf8" }, (e, o, r) => (e ? bad(new Error(r || o || e.message)) : ok(o.trim()))); c.stdin!.end(); });
  const until = async (what: string, f: () => Promise<boolean>) => { for (const end = Date.now() + 90_000; Date.now() < end;) { if (await f()) return; await new Promise((r) => setTimeout(r, 150)); } throw new Error(`gave up waiting: ${what}\n${await team("status")}\n${await team("log")}\n${readFileSync(join(await team("where"), "daemon.log"), "utf8").slice(-1500)}`); };
  try {
    writeFileSync(join(home, ".gitconfig"), "[user]\nname=t\nemail=t@t.local\n");
    git("init", "-qb", "main"); writeFileSync(join(repo, "README.md"), "demo\n"); git("add", "."); git("commit", "-qm", "start");
    await team("init", "--protect", "tests/**", "--check", "! grep -n BROKEN *.txt"); assert.equal(readFileSync(join(home, "t3-calls"), "utf8"), `project add ${repo}\n`);
    const cfg = JSON.parse(readFileSync(join(repo, ".team/config.json"), "utf8"));
    cfg.engine = { use: join(import.meta.dirname, "scripted-engine.ts") }; cfg.tick_ms = 100; cfg.alerts = false;
    writeFileSync(join(repo, ".team/config.json"), JSON.stringify(cfg)); git("add", "-A"); git("commit", "-qm", "team");

    mkdirSync(join(repo, "sub")); const up = execFileSync(TEAM, ["up"], { cwd: join(repo, "sub"), env, encoding: "utf8" }); assert.match(up, /^running$/m); assert.ok(up.includes(`the engine knows ${repo} now`), up); // from any folder in the repo
    assert.equal(await team("up"), "already running"); assert.match(await team("goal", "add two files"), /goal set/);
    const say = await signInAsPerson(await team("board"));
    let ask: any; await until("the plan", async () => { ask = JSON.parse(await team("status", "--json")).asks[0]; return ask?.kind === "plan"; });
    assert.doesNotMatch(git("branch", "--list", "team/*"), /engineer|researcher|task/); // nobody has started on it

    const state = JSON.parse(await team("status", "--json")); assert.deepEqual(state.agents.map((a: any) => a.name), ["coordinator", "coordinator-checker"]);
    await say("approve", "team/demo", ask.thread);
    await until("the report", async () => JSON.parse(await team("status", "--json")).goal_state === "finished");

    const end = JSON.parse(await team("status", "--json"));
    assert.deepEqual(end.tasks.map((t: any) => [t.role, t.state]), [["researcher", "done"], ["engineer", "done"], ["engineer", "done"], ["scout", "done"], ["verifier", "done"]]);
    // One brief asked for a verifier, one engineer asked for one itself, and the coordinator had the whole looked at.
    assert.deepEqual(new Set([end.tasks[1].reviewer, end.tasks[2].reviewer, end.tasks[4].holder]), new Set(["verifier-1", "verifier-2", "verifier-3"]));
    assert.match(git("show", "team/result:.team/memory.md"), /^- names are in lower case \(researcher-1, /m); assert.match(await team("memory"), /names are in lower case/);
    assert.equal(git("log", "--format=%s", "-1", "--", ".team/memory.md").trim(), ""); // not in the person's own branch until they merge it
    assert.match(end.tasks[4].body, /^open both\nand read them\n\nDone when: both files/); assert.deepEqual(end.tasks[4].files, []);
    assert.ok(end.agents.filter((a: any) => a.role === "verifier").every((a: any) => a.state === "stopped"));
    assert.match(end.tasks[2].body, /^Keep it short\.\n\nDone when: two\.txt says two/); assert.match(await team("log", "300"), /coordinator task\.edited \{"id":3/);
    const log = (await team("log", "900")).split("\n"), at = (what: RegExp) => log.findIndex((l) => what.test(l)), noted = log.find((l) => /engineer-\d-checker note/.test(l))!.match(/(engineer-\d)-checker/)![1];
    assert.ok(at(new RegExp(`${noted}-checker note`)) < at(new RegExp(` ${noted} task\\.(done|review)`)), "a checker is heard before the work goes in");
    assert.match(await team("log", "300"), /engineer-\d-checker note \{"to":"engineer-\d","text":"you handed that in without trying an empty file/);
    // Each engineer brought its own work in, and the one that came second took in the other's line first.
    assert.equal(git("show", "team/result:one.txt") + git("show", "team/result:two.txt") + git("show", "team/result:list.txt"), "one\ntwo\none\ntwo\n"); assert.match(git("log", "--format=%s", "team/result"), /take in the other one/);
    assert.deepEqual(end.tasks.slice(1, 3).map((t: any) => t.branch), ["team/task-2", "team/task-3"]);
    assert.throws(() => git("show", "main:one.txt"), "the person's own branch is untouched");
    const worker = end.agents.find((a: any) => a.role === "engineer"); assert.match(await team("log", "300"), new RegExp(`${worker.name} action \\{"tool":"Bash"`));

    assert.match(await team("log", "300"), /refused \{"cmd":"done"/);
    // The coordinator made a role along the way, and its agent had a checker like the others.
    assert.match(await team("roles"), /^- \*\*scout\*\*: You look for/); assert.ok(end.agents.some((a: any) => a.name === "scout-1-checker" && a.watches === "scout-1"));
    // It also chose a model for that role. The person changes another role's while the team runs, and that lands in the settings.
    const ran = (name: string) => JSON.parse(readFileSync(join(home, "ran-on.json"), "utf8"))[name]; assert.deepEqual([ran("scout-1"), ran("engineer-1")], [{ model: "small-2", effort: "low" }, null]);
    assert.match(await team("model", "verifier", "big", "--effort", "high"), /verifier runs on Big, high effort/); assert.deepEqual(JSON.parse(readFileSync(join(repo, ".team/config.json"), "utf8")).engine.models, { verifier: { model: "big-2", effort: "high" } }); assert.match(await team("models"), /^verifier +Big, high effort +\(your person set this/m);
    await assert.rejects(team("model", "verifier", "huge"), /"huge"/);
    // The person changes a limit while the team runs. A number that cannot work changes nothing, and they see why.
    await team("limits", "max_working", "7"); await until("the new limit", async () => /you limits \{"max_working":7,/.test(await team("log", "300"))); assert.match(await team("limits"), /^max_working +7 /m);
    const file = join(repo, ".team/config.json"), good = readFileSync(file, "utf8"); writeFileSync(file, good.replace('"max_working": 7', '"max_working": 0')); await until("the reason", async () => /limits: not changed\. .*max_working must be at least 1/.test(await team("status")));
    writeFileSync(file, good); await until("no problem any more", async () => !/not changed/.test(await team("status")));
    writeFileSync(file, good.replace('"big-2"', '"huge"')); await until("the reason", async () => /models: not changed\. .*"huge"/.test(await team("status"))); assert.match(await team("models"), /^verifier +Big, high/m); writeFileSync(file, good); await until("no problem any more", async () => !/not changed/.test(await team("status")));
    assert.equal((await team("log", "900")).match(/you limits /g)!.length, 1); // it took the number over once, and has it since
    // The person's words reach a busy agent through the repo's own hook, in the form Claude Code expects.
    const where = await team("where"), hook = (who: string, more: object) => { const cwd = join(where, `wt-${who}`); return execFileSync(join(home, ".agent-team/bin/team"), ["hook"], { cwd, env, encoding: "utf8", input: JSON.stringify({ cwd, ...more }) }); };
    const after = (who = worker.name) => hook(who, { hook_event_name: "PostToolUse", tool_name: "Bash" }), beside = (out: string) => JSON.parse(out).hookSpecificOutput.additionalContext as string;
    await team("pause"); await team("tell", worker.name, "use tabs"); // paused, so the runner does not deliver it first
    assert.match(beside(after()), /^\[team runner\]\nFrom your person:\nuse tabs/); assert.equal(after(), "");
    // After a summary an agent gets all of its instructions again. They do not fit in one go, because Claude Code cuts what is longer than 10,000 characters.
    for (const who of ["coordinator", worker.name]) {
      const start = hook(who, { hook_event_name: "SessionStart", source: "compact" }), got = [beside(start)]; assert.equal(JSON.parse(start).hookSpecificOutput.hookEventName, "SessionStart");
      for (let more = after(who); more; more = after(who)) got.push(beside(more));
      const all = got.join("\n"), role = who.split("-")[0]; assert.ok(got.every((g) => g.length < 10_000), String(got.map((g) => g.length)));
      for (const r of [/has been summarised/, new RegExp(`You are \\*\\*${who}\\*\\*`), /team search "words"/, new RegExp(`## Your job: ${role}`), /note when it sees a problem/, /names are in lower case/, /add two files/]) assert.match(all, r);
      assert.doesNotMatch(all, /\{\{/); assert.ok(got.length > 1); if (who === worker.name) assert.match(all, /use tabs/);
    }
    assert.match(await team("search", "USE", "tabs"), /^\[\w+\] runner, \d{4}-.*use tabs$/); assert.match(await team("search", "your", "person", "zebra"), /nothing on the board/);
    await team("resume");

    // Files that hold keys are for this user only, and an agent session cannot pick up the person's key by accident.
    const dir = await team("where"); assert.equal(statSync(join(dir, "person.key")).mode & 0o077, 0); assert.equal(statSync(join(dir, "agents", worker.name, "team")).mode & 0o077, 0);
    await assert.rejects(new Promise((ok, bad) => execFile(TEAM, ["pause"], { cwd: repo, env: { ...env, TEAM_AS_PERSON: "", CLAUDECODE: "1" } }, (e, o, r) => (e ? bad(new Error(r)) : ok(o)))), /inside an agent session/);
    // The office shows this team, and what the person writes there reaches it.
    const link = new URL((await team("office")).split("\n")[0]), post = async (path: string, body: object, key = "") => await (await fetch(new URL(path, link.origin), { method: "POST", headers: { "x-office-key": key }, body: JSON.stringify(body) })).json() as any;
    const { key } = await post("/sign-in", { code: link.hash.slice(1) }), [room] = (await post("/state", {}, key)).rooms; assert.deepEqual([room.name, room.up, room.goal, room.goal_state, room.done], ["demo", true, "add two files", "finished", 5]); assert.match(room.report, /team\/result/); assert.ok(room.agents[0].steps.length > 2);
    assert.match((await post("/do", { room: room.id, cmd: "tell", args: { agent: "coordinator", text: "thank you all" } }, key)).text, /told coordinator/); await until("what the person wrote in the office", async () => /thank you all/.test(await team("log", "20"))); assert.match((await post("/do", { room: room.id, cmd: "answer", args: { id: 1, text: "approve" } }, key)).error, /no open question 1/); // a plan that is no longer there cannot be approved by a page that still shows it
    // The person asks for one more piece in a branch of its own, and lets the team open pull requests. Nothing goes online before that, and only the branch that is meant.
    assert.match(await team("brief", "engineer", "more", "--done", "more.txt is there", "--files", "more.txt", "--branch", "extra"), /ready|waiting/); assert.match(await team("branches"), /^`team\/result`: .*one \(task 2\)[\s\S]*^`extra`: nothing yet\. On its way: more \(task 6\)$/m); assert.match(await team("branch", "6", "other"), /goes into `other`/);
    const bare = join(home, "remote.git"); execFileSync("git", ["init", "-q", "--bare", bare]); git("remote", "add", "origin", bare); writeFileSync(join(home, "bin/gh"), `#!/bin/sh\necho "$@" >> "${home}/gh-calls"\ncase "$2" in list) echo '[]' ;; create) cat > "${home}/gh-body"; echo https://example.com/pull/1 ;; esac\n`, { mode: 0o755 });
    const online = () => execFileSync("git", ["-C", bare, "for-each-ref", "--format=%(refname)"], { encoding: "utf8" }); await assert.rejects(team("pr", "team/result", "Two files"), /has not allowed/); assert.match(await team("prs"), /opens no pull requests/); assert.match(await team("prs", "on"), /never forces/); assert.equal(online(), "");
    await assert.rejects(new Promise((ok, bad) => execFile(TEAM, ["prs", "off"], { cwd: repo, env: { ...env, TEAM_AS_PERSON: "", CLAUDECODE: "1" } }, (e, o, r) => (e ? bad(new Error(r)) : ok(o)))), /inside an agent session/);
    assert.equal(await team("pr", "team/result", "Two files", "--body", "What and why", "--base", "main"), "https://example.com/pull/1"); assert.equal(online(), "refs/heads/team/result\n"); assert.match(readFileSync(join(home, "gh-calls"), "utf8"), /^pr create --head team\/result --title Two files --body-file - --base main$/m); assert.equal(readFileSync(join(home, "gh-body"), "utf8"), "What and why"); assert.match(await team("branches"), /Pull request: https:\/\/example\.com\/pull\/1/);
    // A crash is named as one, and a restart keeps everything.
    process.kill(Number(execFileSync("pgrep", ["-f", `daemon.ts ${repo}`], { encoding: "utf8" })), "SIGKILL");
    await until("the crash", async () => team("status").then(() => false, (e) => /stopped without being told to/.test(e.message))); assert.equal((await post("/state", {}, key)).rooms[0].up, false); await team("up");
    assert.equal(JSON.parse(await team("status", "--json")).goal_state, "finished");
    await team("down"); await new Promise((r) => setTimeout(r, 500)); // nothing may be left running, not even the board of the runner that was killed
    assert.deepEqual((await post("/state", {}, key)).rooms, []); assert.throws(() => execFileSync("pgrep", ["-f", `data-dir ${home}`]), "a board is still running");
  } finally { await team("down").catch(() => {}); await team("office", "stop").catch(() => {}); rmSync(home, { recursive: true, force: true }); }
});
