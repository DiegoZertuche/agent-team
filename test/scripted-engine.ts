import { execFileSync, execFile } from "node:child_process";
import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Engine, SessionStatus } from "../src/core/types.ts";
import type { Context } from "../src/connectors/index.ts";
import { STAMP } from "../src/core/runner.ts";

/** Agents that follow a fixed script instead of a model. They run in real worktrees, fire the repo's
 *  real hooks and act only through the `team` command they are given, exactly as a real agent must. */
export default function scripted(ctx: Context): Engine {
  const file = join(ctx.dir, "scripted.json");
  const all: Record<string, { agent: string; dir: string; status: SessionStatus }> = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {};
  const save = () => writeFileSync(file, JSON.stringify(all));
  const sh = (dir: string, cmd: string, input = "") => new Promise<string>((ok, bad) => {
    const c = execFile("sh", ["-c", cmd], { cwd: dir, encoding: "utf8" }, (e, o, r) => (e ? bad(new Error(r || o)) : ok(o))); c.stdin!.end(input);
  });
  const session = (dir: string) => `${dir}.jsonl`;
  /** What Claude Code would write to its session file, which is what a checker gets to read. */
  const did = (dir: string, ...content: object[]) => appendFileSync(session(dir), JSON.stringify({ type: "assistant", message: { content } }) + "\n");
  const hook = async (dir: string, event: string, more = {}) => {
    const s = JSON.parse(readFileSync(join(dir, ".claude/settings.json"), "utf8"));
    for (const g of s.hooks[event] ?? []) for (const h of g.hooks) await sh(dir, h.command, JSON.stringify({ hook_event_name: event, cwd: dir, transcript_path: session(dir), ...more }));
  };
  async function act(s: (typeof all)[string], text: string) {
    await hook(s.dir, "UserPromptSubmit", { prompt: text });
    if (!text.startsWith(STAMP)) throw new Error("the runner did not stamp its message");
    if (/\{\{/.test(text)) throw new Error(`a page of the playbook has a gap: ${text.match(/.*\{\{.*/)}`);
    const team = join(ctx.dir, "agents", s.agent, "team");
    const run = async (args: string, input?: string) => { await hook(s.dir, "PreToolUse", { tool_name: "Bash", tool_input: { command: `team ${args}` } }); did(s.dir, { type: "tool_use", name: "Bash", input: { command: `team ${args}` } }); return sh(s.dir, `'${team}' ${args}`, input); };
    const id = text.match(/^(\d+)  working  /m)?.[1];
    if (s.agent === "coordinator") {
      if (/approved the plan/.test(text)) { await run("edit 3 --add - --needs 1", "Keep it short."); await run("role scout -", "You look for what nobody asked about."); await run("model scout small --effort low"); await run('brief scout "look around" --done "anything odd" --files none'); }
      if (/Every brief is done/.test(text)) {
        await sh(s.dir, text.match(/`(git switch [^`]+)`/)![1]);
        await run('brief verifier "the whole result" --done "both files say what they should" --files none --body -', "open both\nand read them");
      } else if (/task \d+, the whole result/.test(text)) await run("report -", "both files are there");
      else if (/add two files/.test(text) && !/approved/.test(text)) await run("plan -", JSON.stringify({ briefs: [{ key: "q", role: "researcher", title: "which names", done: "two names", files: [] },
        ...["one", "two"].map((n) => ({ key: n, role: "engineer", title: n, done: `${n}.txt says ${n}`, files: [`${n}.txt`, "list.txt"], needs: ["q"], verify: n === "one" }))] }));
    } else if (s.agent.endsWith("-checker")) {
      if (/DOES: Bash .*team done/.test(text) && /engineer/.test(s.agent)) await run('note "you handed that in without trying an empty file"');
    } else if (s.agent.startsWith("scout")) { if (id) { if (!/The coordinator made this role[\s\S]*> You look for what nobody asked about/.test(text)) throw new Error("the scout was not told what its role is"); await run(`done ${id} "nothing odd"`); } }
    else if (s.agent.startsWith("researcher")) { if (id) { await run('remember "names are in lower case"'); await run(`done ${id} "one and two"`); } }
    else if (s.agent.startsWith("verifier")) {
      const [, sha] = text.match(/git switch --detach (\w+)/)!; if ((await sh(s.dir, "git rev-parse HEAD")).trim() !== sha) throw new Error("the verifier did not start at the commit it has to check");
      const m = text.match(/Check task (\d+)/); await run(m ? `pass ${m[1]} "looked at the commit"` : `done ${id} "both are there"`);
    } else if (id) { // an engineer
      const name = text.match(/^\d+  working  \S+  (\w+)$/m)![1]; await sh(s.dir, text.match(/`(git switch [^`]+)`/)![1]);
      const wait = await run(`wait 5 "the other one"`), said = await run("tasks"); if (!/woken in 5 minutes/.test(wait) || !said.includes(`${s.agent} waits until`)) throw new Error(`waiting did not work: ${wait}\n${said}`);
      // Both engineers add a line to list.txt, so whoever is second meets a real conflict and keeps both lines.
      const handIn = (args: string): Promise<string> => run(`done ${id} ${args}`).catch(async (e) => {
        if (/^not yet|team: not yet/m.test(e.message) && /From your checker/.test(e.message)) return handIn(args); // it has heard its checker, and decides to go on
        if (!/`team\/result` has moved on/.test(e.message)) throw e;
        await sh(s.dir, "git merge -q --no-edit team/result || { git show :2:list.txt; git show :3:list.txt; } | sort -u > both && mv both list.txt && git add -A && git commit -qm 'take in the other one'"); return handIn(args);
      });
      if (/passed its check/.test(text)) return void await handIn('"took in the other one"');
      if (!/one and two/.test(text)) throw new Error("the answer that its brief needed is missing"); if (!/names are in lower case \(researcher-1/.test(text)) throw new Error("the notes are missing from its instructions");
      const put = async (f: string, body: string) => { writeFileSync(join(s.dir, f), body); await sh(s.dir, `git add -A && git commit -qm ${name}`); };
      const refused = (why: RegExp) => run(`done ${id} "file is there"`).then(() => { throw new Error(`expected a refusal: ${why}`); }, (e) => { if (!why.test(e.message)) throw e; });
      await put(`${name}.txt`, "BROKEN\n"); await refused(/check fails[\s\S]*BROKEN/);
      await put(`${name}.txt`, `${name}\n`); await put("stray.txt", "x\n"); await refused(/does not list stray\.txt/);
      await sh(s.dir, "git rm -q stray.txt && git commit -qm tidy"); await put("list.txt", `${name}\n`); await handIn(`"file is there"${name === "two" ? " --verify" : ""}`);
    }
  }
  return {
    async start(a) {
      const seen = join(process.env.HOME!, "ran-on.json"); writeFileSync(seen, JSON.stringify({ ...(existsSync(seen) ? JSON.parse(readFileSync(seen, "utf8")) : {}), [a.agent]: a.on ?? null }));
      const dir = join(ctx.dir, "wt-" + a.agent); execFileSync("git", ["worktree", "add", "-q", "-b", a.branch, dir, a.base], { cwd: a.repo });
      all[a.agent] = { agent: a.agent, dir, status: { state: "idle", workdir: dir } }; save();
      await hook(dir, "SessionStart"); return a.agent;
    },
    async wake(id, text) {
      const s = all[id]; s.status.state = "busy";
      act(s, text).then(() => { s.status.state = "idle"; save(); }, (e) => { console.error(id, e); s.status.state = "failed"; });
    },
    async status(id) { return all[id].status; },
    async link(id) { return `scripted://${id}`; },
    async models() { return [{ name: "big-2", label: "Big", aka: ["big"], efforts: ["low", "high"] }, { name: "small-2", label: "Small", aka: ["small"], efforts: ["low"] }]; },
    async prepare(repo) { return `the engine knows ${repo} now`; },
  };
}
