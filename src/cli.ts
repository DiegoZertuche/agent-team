import { execFile, spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, openSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline/promises";
import { call } from "./client.ts";
import { loadEngine } from "./connectors/index.ts";
import { hookReply, readHook } from "./guardrails/claude-code.ts";
import { closeOffice, openOffice } from "./office/open.ts";
import { phoneOff, phoneOn, tailnet } from "./office/phone.ts";
import { qr } from "./office/qr.ts";
import { record } from "./office/record.ts";
import { setLimit, showLimits } from "./limits.ts";
import { allowPrs, mayOpenPrs, openPr } from "./pr.ts";
import { config, git, home, project } from "./project.ts";
import { placeCommand, ready, setup } from "./setup.ts";

const HELP = `team: a coordinator and the agents it briefs, on one repo

You
  up / down                               start or stop the team. The first \`up\` in a folder does the setup too
  setup [--check CMD] [--protect GLOB,…] [--remote URL]
                                          only get this folder ready: git, the team's files, and the engine
  goal TEXT                               say what you want done
  office [stop]                           see all your teams at work, answer them and talk to them, in your browser
  office --phone [off]                    the same on your phone, through Tailscale
  board                                   a link to sign in to the team's board
  status                                  goal, agents, tasks, and what waits for you
  approve                                 accept the coordinator's plan
  answer N TEXT · tell AGENT TEXT         answer a question, or talk to one agent
  pause / resume                          stop or restart waking agents
  open AGENT                              link to an agent's session
  limits [NAME NUMBER]                    see how big the team can get and when it stops to ask you, or change one of these
  prs [on|off]                            let the team put its own branches online and open pull requests
  connect                                 let the team keep its agents out of your list of sessions
  adopt AGENT SESSION · retry AGENT       hand over a session, or start a new one
  log [N] · where                         what happened, and where it is kept

Everyone
  tasks · show N · read [--thread ID]
  search WORDS                            find posts on the board that have all of these words
  branches                                the branches that finished work goes into, and what is in each
  memory                                  what the team wrote down for later
  roles · role NAME                       the roles that were made for this project, or all of what one does
  models                                  what each role runs on, and which models there are
  remember TEXT · forget N WHY            write down one fact, or take one out
  post TEXT [--thread ID]                 post on the board; mention with @name

Everyone who does the work, and the coordinator
  brief ROLE TITLE --done TEXT --files A,B [--body TEXT] [--needs N,N] [--branch NAME] [--verify]
                                          ask a researcher, an engineer, a verifier, a role made for this project, or one agent by name, for work
  edit N [--add TEXT] [--title …] [--body …] [--done …] [--files …] [--needs …] [--verify]
                                          change a brief that is not finished; whoever works on it hears what is new
  done N TEXT [--verify]                  bring your work into its branch, or have a new verifier check it first
  branch N NAME                           have the work of a task go into another branch, or a new one
  pr BRANCH TITLE [--body TEXT] [--base BRANCH]
                                          open a pull request for a branch, or bring it up to date, once you allowed that
  wait MINUTES TEXT                       say what you wait for, and be woken when the time is over
  block N TEXT · unblock N TEXT · cancel N [TEXT]
  files N A,B                             let your task change more files
  ask TEXT                                goes to whoever briefed you, and from the coordinator to you
  role NAME TEXT                          (coordinator, or you) make a role for this project, or describe one anew
  model ROLE MODEL [--effort LEVEL]       (coordinator, or you) choose what new agents of a role run on. What you choose stays,
                                          and "default" as the model takes a choice back
  plan JSON · report TEXT                 (coordinator)

Verifiers and checkers
  pass N TEXT · fail N TEXT               a verifier's verdict on finished work
  note TEXT                               a checker's advice to the agent it follows

TEXT can be "-" to read it from standard input.`;

const argv = process.argv.slice(2), cmd = argv.some((a) => a === "--help" || a === "-h") ? "help" : argv.shift() ?? "help";
const flags: Record<string, string | true> = {}, words: string[] = [];
const VALUE = ["base", "branch", "check", "effort", "protect", "remote", "thread", "title", "body", "add", "needs", "reviewer", "files", "done"], SWITCH = ["json", "verify", "phone"];
for (let i = 0; i < argv.length; i++) {
  const m = argv[i].match(/^--([a-z]+)$/);
  if (m && VALUE.includes(m[1])) flags[m[1]] = argv[++i] ?? fail(`--${m[1]} needs a value`);
  else if (m && SWITCH.includes(m[1])) flags[m[1]] = true;
  else words.push(argv[i]);
}
function fail(m: string): never { console.error(`team: ${m}`); process.exit(1); }
const text = (from: number) => { const w = words.slice(from).join(" "); return w && w !== "-" ? w : w === "-" ? readFileSync(0, "utf8") : ""; };

/** Reads that are harmless anywhere. Everything else done with the person's key needs the person. */
const READS = ["status", "tasks", "show", "log", "read", "search", "memory", "roles", "models", "branches", "whoami"];

/** An agent's session has the person's files at hand, so it could take the person's place by accident. */
function personOnly() {
  if (process.env.TEAM_KEY || (process.env.CLAUDECODE && !process.env.TEAM_AS_PERSON)) throw new Error("this is one of your person's commands, and it is off inside an agent session. They can run it in their own terminal");
}
async function rpc(c: string, args: object = {}, ms?: number) {
  const dir = process.env.TEAM_DIR || project(process.cwd()).dir;
  let key = process.env.TEAM_KEY;
  if (!key) {
    if (!READS.includes(c)) personOnly();
    if (!existsSync(join(dir, "person.key"))) throw new Error("the team is not running here. Run `team up`");
    key = readFileSync(join(dir, "person.key"), "utf8").trim();
  }
  return call("/rpc", dir, { key, cmd: c, args }, ms);
}

async function office() {
  personOnly();
  if (words[0] === "stop") return (await closeOffice()) ? "the office is closed. Your teams go on without it" : "the office was not open";
  if (flags.phone) return onPhone();
  const link = await openOffice(), { phone, port } = record();
  if (phone && phone.to !== port) await phoneOn(port!, phone.host.replace(/:\d+$/, ""), () => {}).catch((e) => console.error(`team: the office is open, but not on your phone. ${e.message}\n`));
  if (process.platform === "darwin" && process.stdout.isTTY) execFile("open", [link], () => {});
  return `${link}\n\nThis link works once, for five minutes. After that, this browser stays signed in at ${new URL(link).origin}`;
}
async function onPhone() {
  if (words[0] === "off") return (await phoneOff()) ? "your phone cannot reach the office any more. It is still open on this computer" : "the office has no address for your phone";
  const net = await tailnet(), link = new URL(await openOffice()), { host } = await phoneOn(Number(link.port), net.name, (t) => process.stderr.write(t)), there = `https://${host}/${link.hash}`;
  return lines(process.stdout.isTTY ? `Point your phone's camera at this:\n\n${qr(there) ?? ""}\n` : undefined, `${there}\n`, `This link works once, for five minutes. After that, your phone stays signed in at https://${host}`,
    net.phones ? "Tailscale has to be on, here and on your phone" : "There is no phone in your Tailscale network yet. Install the Tailscale app on it, sign in with the account you use here, and turn it on", "`team office --phone off` takes this address away");
}
const running = () => rpc("whoami").then(() => true, () => false);
/** Asks for a remote, but only when there is a person at the keyboard. */
const ask = process.stdin.isTTY && process.stdout.isTTY ? async (why?: string) => {
  const rl = createInterface({ input: process.stdin, output: process.stdout }); rl.on("SIGINT", () => { console.log(); process.exit(130); });
  try { return (await Promise.race([rl.question(`${why ? `${why}\n\n` : ""}Should this repo track one that is online, for example on GitHub?\nPaste its address, or press Enter for none: `), new Promise<string>((ok) => rl.once("close", () => ok("")))])).trim(); }
  finally { rl.close(); }
} : undefined;
const setUp = () => setup(process.cwd(), { check: flags.check as string, protect: String(flags.protect ?? "").split(",").filter(Boolean), remote: flags.remote as string, ask });
/** What the engine needs before it can start agents here, and what it has to tell the person. */
async function prepare() {
  const { repo, name, dir } = project(process.cwd()), engine = await loadEngine({ project: name, repo, dir, shared: home(), options: config(repo).engine });
  return [await engine.prepare?.(repo), engine.advice?.()];
}
function limits() {
  const { repo } = project(process.cwd()), [name, n] = words, now = config(repo).limits;
  if (!name) return showLimits(now);
  personOnly();
  if (n === undefined) throw new Error(`which number? For example \`team limits ${name} 40\``);
  return setLimit(repo, name, n);
}
function prs() {
  const { repo } = project(process.cwd()), now = mayOpenPrs(repo);
  if (!words[0]) return now ? "The team can put its own branches online and open pull requests. `team prs off` takes that back." : "The team opens no pull requests here. `team prs on` lets it.";
  personOnly();
  if (!["on", "off"].includes(words[0])) throw new Error("`team prs on` or `team prs off`?");
  return allowPrs(repo, words[0] === "on");
}
/** The team says whether this may go online, before anything does, and keeps where it is. */
async function pr() {
  const ask = { name: words[0] ?? "", title: words.slice(1).join(" ") }, body = long(flags.body) ?? "", branch = await rpc("pr", ask);
  return rpc("pr", { ...ask, url: openPr(git(process.cwd(), "rev-parse", "--show-toplevel").trim(), { branch, title: ask.title, body: String(body), base: flags.base as string }) });
}
const lines = (...l: (string | undefined)[]) => l.filter(Boolean).join("\n");

async function setupOnly() {
  const did = await setUp(); placeCommand();
  return lines(did || "This folder was already set up.", ...await prepare(), "Next: `team up` starts the team.");
}
async function up() {
  const wishes = flags.check !== undefined || flags.protect !== undefined || flags.remote !== undefined;
  if (await running()) { if (wishes) throw new Error("the team is already running. Run `team down` first, and then this again"); return "already running"; }
  if (wishes || !ready(process.cwd())) console.log(await setUp());
  placeCommand();
  const { repo, dir } = project(process.cwd()); config(repo);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const log = join(dir, "daemon.log"), out = openSync(log, "a", 0o600);
  const child = spawn(realpathSync(process.execPath), ["--no-warnings", join(import.meta.dirname, "daemon.ts"), repo], { detached: true, stdio: ["ignore", out, out], cwd: repo });
  let ended = false; child.once("exit", () => (ended = true)); child.unref();
  for (let i = 0; i < 150 && !ended; i++) {
    if (await running()) return lines("running", ...await prepare(), JSON.parse(await rpc("status", { json: true })).goal ? "" : 'Next: `team goal "what you want done"`. `team office` shows your teams in the browser.');
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`it did not start:\n${readFileSync(log, "utf8").trim().split("\n").slice(-8).join("\n")}\n(${log})`);
}
/** Called by the repo's hooks. It must never get in an agent's way, so every problem is ignored. */
async function hook() {
  try { const h = readHook(JSON.parse(readFileSync(0, "utf8"))); return hookReply(h.event, await call("/hook", project(h.cwd).dir, h, 4000)); }
  catch { return ""; }
}
/** Handing in may wait for a checker to read along, as long as the team's limits say. */
const HAND_IN = 290_000;
/** Hand something in. The project's check runs here, so "it passes" is never only something an agent says. */
async function handIn(args: { id?: number; text: string; verify?: boolean }) {
  const check = await rpc("check", { id: args.id });
  if (!check) return rpc(cmd, args, HAND_IN);
  const top = git(process.cwd(), "rev-parse", "--show-toplevel").trim(), commit = git(top, "rev-parse", "HEAD").trim();
  const { TEAM_KEY, ...env } = process.env; // the check may print its environment
  const r = spawnSync("sh", ["-c", check], { cwd: top, env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 64 << 20 });
  return rpc(cmd, { ...args, ran: { commit, ok: r.status === 0, output: `${r.stdout ?? ""}${r.stderr ?? ""}${r.error?.message ?? ""}`.trim().slice(-6000) || `exit code ${r.status}` } }, HAND_IN);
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
const list = (v: string | true | undefined) => (v === undefined ? undefined : String(v).split(",").filter((f) => f && f !== "none"));
const long = (v: string | true | undefined) => (v === "-" ? readFileSync(0, "utf8") : v);
/** The parts of a brief that were given. */
const parts = () => ({ body: long(flags.body), done: flags.done, files: list(flags.files), needs: list(flags.needs)?.map(Number), verify: flags.verify });
const run: Record<string, () => Promise<string> | string> = {
  help: () => HELP, setup: setupOnly, init: setupOnly, up, office, hook, limits, prs, pr,
  branch: () => rpc(words.length ? cmd : "branches", { id: num(words[0]), name: words[1] }),
  role: () => (words.length > 1 ? rpc(cmd, { name: words[0], text: text(1) }) : rpc("roles", { name: words[0] })),
  model: () => rpc(cmd, { name: words[0], model: words[1], effort: flags.effort }),
  where: () => process.env.TEAM_DIR || project(process.cwd()).dir,
  brief: () => rpc(cmd, { to: words[0] ?? "", title: words.slice(1).join(" "), ...parts(), reviewer: flags.reviewer, branch: flags.branch }),
  edit: () => rpc(cmd, { id: num(words[0]), title: flags.title, add: long(flags.add), ...parts() }),
  files: () => rpc(cmd, { id: num(words[0]), files: words.slice(1).join(",").split(",").filter(Boolean) }),
  done: () => handIn({ id: num(words[0]), text: text(1), verify: !!flags.verify }), report,
  answer: () => rpc(cmd, { id: num(words[0]), text: text(1) }), tell: () => rpc(cmd, { agent: words[0], text: text(1) }),
  adopt: () => rpc(cmd, { agent: words[0], session: words[1] }), log: () => rpc(cmd, { limit: num(words[0]) }),
  wait: () => rpc(cmd, { minutes: num(words[0]), text: text(1) }),
  read: () => rpc(cmd, { thread: flags.thread }),
  post: () => rpc(cmd, { text: text(0), thread: flags.thread }), status: () => rpc(cmd, { json: flags.json }),
};
for (const c of ["open", "retry"]) run[c] = () => rpc(c, { agent: words[0] });
for (const c of ["show"]) run[c] = () => rpc(c, { id: num(words[0]) });
for (const c of ["pass", "fail", "block", "unblock", "cancel", "forget"]) run[c] = () => rpc(c, { id: num(words[0]), text: text(1) });
for (const c of ["goal", "ask", "plan", "note", "remember", "search"]) run[c] = () => rpc(c, { text: text(0) });
for (const c of ["tasks", "branches", "memory", "roles", "models", "whoami", "approve", "pause", "resume", "board", "connect", "down"]) run[c] = () => rpc(c);

try { const out = await (run[cmd] ?? (() => fail(`there is no command "${cmd}". Try \`team help\``)))(); if (out) console.log(out); }
catch (e) { fail((e as Error).message); }
