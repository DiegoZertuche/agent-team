import { spawn, spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, openSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { hookReply, readHook, withGuardrails } from "./guardrails/claude-code.ts";
import { config, git, project } from "./project.ts";

const HELP = `team: a coordinator and the agents it briefs, on one repo

You
  init [--check CMD] [--protect GLOB,…]   set this repo up
  up / down                               start or stop the runner and the board
  goal TEXT                               say what you want done
  board                                   a link to sign in to the team's board
  status                                  goal, agents, tasks, and what waits for you
  approve                                 accept the coordinator's plan
  answer N TEXT · tell AGENT TEXT         answer a question, or talk to one agent
  pause / resume                          stop or restart waking agents
  open AGENT                              link to an agent's session
  connect                                 let the team keep its agents out of your list of sessions
  adopt AGENT SESSION · retry AGENT       hand over a session, or start a new one
  log [N] · where                         what happened, and where it is kept

Everyone
  tasks · show N · read [--thread ID]
  search WORDS                            find posts on the board that have all of these words
  memory                                  what the team wrote down for later
  remember TEXT · forget N WHY            write down one fact, or take one out
  post TEXT [--thread ID]                 post on the board; mention with @name

Coordinator, researchers and engineers
  brief ROLE TITLE --done TEXT --files A,B [--body TEXT] [--needs N,N] [--verify]
                                          ask a researcher, engineer or verifier, or one of them by name, for work
  done N TEXT [--verify]                  bring your work into the team's branch, or have a new verifier check it first
  block N TEXT · unblock N TEXT · cancel N [TEXT]
  files N A,B                             let your task change more files
  ask TEXT                                goes to whoever briefed you, and from the coordinator to you
  plan JSON · report TEXT                 (coordinator)

Verifiers and checkers
  pass N TEXT · fail N TEXT               a verifier's verdict on finished work
  note TEXT                               a checker's advice to the agent it follows

TEXT can be "-" to read it from standard input.`;

const argv = process.argv.slice(2), cmd = argv.some((a) => a === "--help" || a === "-h") ? "help" : argv.shift() ?? "help";
const flags: Record<string, string | true> = {}, words: string[] = [];
const VALUE = ["check", "protect", "thread", "body", "needs", "reviewer", "files", "done"], SWITCH = ["json", "verify"];
for (let i = 0; i < argv.length; i++) {
  const m = argv[i].match(/^--([a-z]+)$/);
  if (m && VALUE.includes(m[1])) flags[m[1]] = argv[++i] ?? fail(`--${m[1]} needs a value`);
  else if (m && SWITCH.includes(m[1])) flags[m[1]] = true;
  else words.push(argv[i]);
}
function fail(m: string): never { console.error(`team: ${m}`); process.exit(1); }
const text = (from: number) => { const w = words.slice(from).join(" "); return w && w !== "-" ? w : w === "-" ? readFileSync(0, "utf8") : ""; };

/** Reads that are harmless anywhere. Everything else done with the person's key needs the person. */
const READS = ["status", "tasks", "show", "log", "read", "search", "memory", "whoami"];

async function call(path: string, dir: string, body: object, ms = 60_000) {
  const file = join(dir, "port");
  if (!existsSync(file)) throw new Error("the team is not running here. Run `team up`");
  let r: Response;
  try { r = await fetch(`http://127.0.0.1:${readFileSync(file, "utf8")}${path}`, { method: "POST", headers: { "x-agent-team": "1" }, body: JSON.stringify(body), signal: AbortSignal.timeout(ms) }); }
  catch (e) {
    if ((e as Error).name === "TimeoutError") throw new Error("the team did not answer in time");
    throw new Error(process.env.TEAM_KEY ? "the program that runs the team has stopped. Commit your work and end your turn. Your person has to start it again, and nothing is lost"
      : "the team stopped without being told to. Nothing is lost: run `team up` and it goes on where it was");
  }
  const j = await r.json() as { text?: string; error?: string };
  if (j.error) throw new Error(j.error);
  return j.text ?? "";
}
async function rpc(c: string, args: object = {}) {
  const dir = process.env.TEAM_DIR || project(process.cwd()).dir;
  let key = process.env.TEAM_KEY;
  if (!key) {
    if (process.env.CLAUDECODE && !process.env.TEAM_AS_PERSON && !READS.includes(c)) throw new Error("this is one of your person's commands, and it is off inside an agent session. They can run it in their own terminal");
    if (!existsSync(join(dir, "person.key"))) throw new Error("the team is not running here. Run `team up`");
    key = readFileSync(join(dir, "person.key"), "utf8").trim();
  }
  return call("/rpc", dir, { key, cmd: c, args });
}

function init() {
  const { repo } = project(process.cwd()), file = join(repo, ".team/config.json"), set = join(repo, ".claude/settings.json");
  mkdirSync(join(repo, ".team"), { recursive: true }); mkdirSync(join(repo, ".claude"), { recursive: true });
  if (!existsSync(file)) writeFileSync(file, JSON.stringify({ messages: { use: "openboard" }, engine: { use: "t3" }, check: flags.check ?? "", start: "auto", alerts: true, limits: {} }, null, 2) + "\n");
  const now = existsSync(set) ? JSON.parse(readFileSync(set, "utf8")) : {};
  writeFileSync(set, JSON.stringify(withGuardrails(now, String(flags.protect ?? "").split(",").filter(Boolean)), null, 2) + "\n");
  // Hooks are committed with the repo, so they call the command through one fixed place on each computer.
  const bin = join(homedir(), ".agent-team/bin"); mkdirSync(bin, { recursive: true });
  const q = (s: string) => `'${s.replaceAll("'", `'\\''`)}'`;
  writeFileSync(join(bin, "team"), `#!/bin/sh\nTEAM_NODE=${q(realpathSync(process.execPath))} exec ${q(resolve(import.meta.dirname, "../bin/team"))} "$@"\n`); chmodSync(join(bin, "team"), 0o755);
  return `Set up ${repo}.\n\n1. Look at .team/config.json and .claude/settings.json, then commit both. Agents work in fresh copies, and only committed rules reach them.\n2. Run \`team up\`, then \`team goal "what you want done"\`.`;
}
async function up() {
  const { repo, dir } = project(process.cwd()); config(repo);
  if (await rpc("whoami").then(() => true, () => false)) return "already running";
  let committed = ""; try { committed = git(repo, "show", "HEAD:.claude/settings.json"); } catch {}
  if (!committed.includes("agent-team/bin/team")) throw new Error("the guardrails are not committed, so agents would start without them. Commit .claude/settings.json and .team/config.json first");
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const log = join(dir, "daemon.log"), out = openSync(log, "a", 0o600);
  const child = spawn(realpathSync(process.execPath), ["--no-warnings", join(import.meta.dirname, "daemon.ts"), repo], { detached: true, stdio: ["ignore", out, out], cwd: repo });
  let ended = false; child.once("exit", () => (ended = true)); child.unref();
  for (let i = 0; i < 150 && !ended; i++) {
    if (await rpc("whoami").then(() => true, () => false)) return ["running", await rpc("prepare").catch(() => "")].filter(Boolean).join("\n");
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`it did not start:\n${readFileSync(log, "utf8").trim().split("\n").slice(-8).join("\n")}\n(${log})`);
}
/** Called by the repo's hooks. It must never get in an agent's way, so every problem is ignored. */
async function hook() {
  try { const h = readHook(JSON.parse(readFileSync(0, "utf8"))); return hookReply(h.event, await call("/hook", project(h.cwd).dir, h, 4000)); }
  catch { return ""; }
}
/** Hand something in. The project's check runs here, so "it passes" is never only something an agent says. */
async function handIn(args: { id?: number; text: string; verify?: boolean }) {
  const check = await rpc("check", { id: args.id });
  if (!check) return rpc(cmd, args);
  const top = git(process.cwd(), "rev-parse", "--show-toplevel").trim(), commit = git(top, "rev-parse", "HEAD").trim();
  const { TEAM_KEY, ...env } = process.env; // the check may print its environment
  const r = spawnSync("sh", ["-c", check], { cwd: top, env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 64 << 20 });
  return rpc(cmd, { ...args, ran: { commit, ok: r.status === 0, output: `${r.stdout ?? ""}${r.stderr ?? ""}${r.error?.message ?? ""}`.trim().slice(-6000) || `exit code ${r.status}` } });
}

/** What the team wrote down goes in as the last commit, so the person sees it with the rest of the result. */
async function report() {
  await rpc("check"); // refuses unless the finished work is what is checked out here
  const notes = await rpc("memory", { save: true });
  if (notes) {
    const top = git(process.cwd(), "rev-parse", "--show-toplevel").trim(), file = ".team/memory.md";
    mkdirSync(join(top, ".team"), { recursive: true }); writeFileSync(join(top, file), notes); git(top, "add", "--", file);
    if (git(top, "status", "--porcelain", "--", file).trim()) git(top, "commit", "-qm", "Update what the team wrote down", "--", file);
  }
  return handIn({ text: text(0) });
}

const num = (s?: string) => (s === undefined ? undefined : Number(s));
const run: Record<string, () => Promise<string> | string> = {
  help: () => HELP, init, up, hook,
  where: () => process.env.TEAM_DIR || project(process.cwd()).dir,
  brief: () => rpc(cmd, { to: words[0] ?? "", title: words.slice(1).join(" "), body: flags.body === "-" ? readFileSync(0, "utf8") : flags.body, done: flags.done, needs: String(flags.needs ?? "").split(",").filter(Boolean).map(Number),
    files: flags.files === undefined ? undefined : String(flags.files).split(",").filter((f) => f && f !== "none"), verify: flags.verify, reviewer: flags.reviewer }),
  files: () => rpc(cmd, { id: num(words[0]), files: words.slice(1).join(",").split(",").filter(Boolean) }),
  done: () => handIn({ id: num(words[0]), text: text(1), verify: !!flags.verify }), report,
  answer: () => rpc(cmd, { id: num(words[0]), text: text(1) }), tell: () => rpc(cmd, { agent: words[0], text: text(1) }),
  adopt: () => rpc(cmd, { agent: words[0], session: words[1] }), log: () => rpc(cmd, { limit: num(words[0]) }),
  read: () => rpc(cmd, { thread: flags.thread }),
  post: () => rpc(cmd, { text: text(0), thread: flags.thread }), status: () => rpc(cmd, { json: flags.json }),
};
for (const c of ["open", "retry"]) run[c] = () => rpc(c, { agent: words[0] });
for (const c of ["show"]) run[c] = () => rpc(c, { id: num(words[0]) });
for (const c of ["pass", "fail", "block", "unblock", "cancel", "forget"]) run[c] = () => rpc(c, { id: num(words[0]), text: text(1) });
for (const c of ["goal", "ask", "plan", "note", "remember", "search"]) run[c] = () => rpc(c, { text: text(0) });
for (const c of ["tasks", "memory", "whoami", "approve", "pause", "resume", "board", "connect", "down"]) run[c] = () => rpc(c);

try { const out = await (run[cmd] ?? (() => fail(`there is no command "${cmd}". Try \`team help\``)))(); if (out) console.log(out); }
catch (e) { fail((e as Error).message); }
