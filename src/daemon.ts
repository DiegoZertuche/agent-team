import { execFile } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { join, resolve } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { loadEngine, loadMessages } from "./connectors/index.ts";
import { Code } from "./core/code.ts";
import { command } from "./core/commands.ts";
import { Runner } from "./core/runner.ts";
import { Store } from "./core/store.ts";
import { Refused, Team } from "./core/team.ts";
import { follow } from "./guardrails/transcript.ts";
import { setWish, wishesOf } from "./models.ts";
import { playbook } from "./playbook.ts";
import { mayOpenPrs } from "./pr.ts";
import { config, git, home, project, settings } from "./project.ts";

const ROOT = resolve(import.meta.dirname, "..");
const { repo, name, dir } = project(process.argv[2] ?? process.cwd());
const cfg = config(repo);
mkdirSync(join(dir, "agents"), { recursive: true, mode: 0o700 });

const ctx = (kind: "messages" | "engine") => {
  const d = join(dir, kind); mkdirSync(d, { recursive: true, mode: 0o700 });
  return { project: name, repo, dir: kind === "engine" ? dir : d, shared: home(), options: cfg[kind] };
};
const store = new Store(join(dir, "team.db"));
const messages = await loadMessages(ctx("messages")), engine = await loadEngine(ctx("engine"));
const code = new Code(repo, git), team = new Team(store, messages, cfg.limits, code); team.check = cfg.check;
// Passed as arguments and not as part of the script, so nothing an agent writes can run.
if (cfg.alerts && process.platform === "darwin") team.alert = (text) => { execFile("osascript", ["-e", "on run a", "-e", "display notification (item 2 of a) with title (item 1 of a)", "-e", "end run", `agent-team: ${name}`, text], () => {}); };

const personKey = join(dir, "person.key");
if (!existsSync(personKey)) writeFileSync(personKey, randomBytes(24).toString("hex"), { mode: 0o600 });
team.setPersonKey(readFileSync(personKey, "utf8").trim());

/** Each agent gets its own copy of the `team` command that already knows who it is. */
const wrapper = (agent: string) => join(dir, "agents", agent, "team");
function giveCommand(agent: string, key: string) {
  mkdirSync(join(dir, "agents", agent), { recursive: true, mode: 0o700 });
  const q = (s: string) => `'${s.replaceAll("'", `'\\''`)}'`;
  writeFileSync(wrapper(agent), `#!/bin/sh\nTEAM_KEY=${q(key)} TEAM_DIR=${q(dir)} TEAM_NODE=${q(process.execPath)} exec ${q(join(ROOT, "bin/team"))} "$@"\n`, { mode: 0o700 });
}
team.memoryFile = () => { try { return git(repo, "show", "HEAD:.team/memory.md"); } catch { return ""; } };
team.mayOpen = () => mayOpenPrs(repo);
team.onJoined = (keys) => { for (const k of keys) giveCommand(k.name, k.key); };
if (!store.agent("coordinator")) team.onJoined(team.join("coordinator"));
team.sized();

/** The person can change the limits and the models while the team runs. If what is in the file cannot work, the team goes on with what it had. */
async function readSettings() {
  await part("limits", () => {
    const now = config(repo).limits;
    if (!isDeepStrictEqual(now, team.limits)) { team.limits = now; store.log("you", "limits", now); team.sized(); }
  });
  let set: Record<string, any>; try { set = settings(repo).engine ?? {}; } catch { return; } // said above already
  const text = JSON.stringify(set); if (text === read && !store.get("error:models")) return;
  if (await part("models", async () => { team.wishes = wishesOf(set, await team.models()); })) read = text;
}
async function part(what: string, f: () => void | Promise<void>): Promise<boolean> {
  let why: string | null = null;
  try { await f(); } catch (e) { why = `not changed. ${(e as Error).message}`; }
  if (store.get("error:" + what) !== why) store.set("error:" + what, why);
  return !why;
}
team.models = async () => (await engine.models?.()) ?? [];
let read = JSON.stringify(cfg.engine); team.wishes = wishesOf(cfg.engine, await team.models());
team.onWish = async (role, on) => { setWish(repo, role, on); await readSettings(); };

const runner = new Runner(team, engine, {
  repo, briefing: playbook(team, repo, wrapper), follow, autostart: cfg.start !== "manual",
  place: (a) => ({ base: team.startsAt(a.name), branch: code.free(`team/${a.name}`) }),
});

await messages.setup(["runner", ...store.agents().filter((a) => a.state !== "stopped").map((a) => a.name)]);
if (store.get("bookmark") === null) store.set("bookmark", (await messages.since(null)).bookmark);

/** Things that need a connector rather than a rule. */
async function local(role: string, cmd: string, args: any): Promise<string | undefined> {
  if (!["board", "open", "down", "connect"].includes(cmd)) return;
  if (role !== "person") throw new Refused("only your person can do this");
  if (cmd === "connect") return engine.connect ? await engine.connect(`http://127.0.0.1:${(server.address() as any).port}/connected`) : "there is nothing to connect here";
  if (cmd === "board") return messages.signIn?.() ?? "your message service has its own sign-in";
  if (cmd === "down") { setTimeout(stop, 50); return "the team is stopping. Agents that are working finish their turn on their own"; }
  const s = store.agent(String(args.agent))?.session;
  if (!s) throw new Refused(`${args.agent} has no session yet`);
  return engine.link(s);
}
const server = createServer((req, res) => {
  const say = (code: number, body: object) => { res.writeHead(code, { "content-type": "application/json" }); res.end(JSON.stringify(body)); };
  if (req.method === "GET" && req.url?.startsWith("/connected?") && engine.connected) { // the person's browser, back from the page of `team connect`
    const tell = (code: number, t: string) => { res.writeHead(code, { "content-type": "text/plain; charset=utf-8" }); res.end(t); };
    return void engine.connected(new URL(req.url, "http://localhost").searchParams).then((t) => tell(200, t), (e) => tell(400, `That did not work: ${(e as Error).message}`));
  }
  // A web page can send a plain request to localhost, but it cannot add this header.
  if (req.method !== "POST" || req.headers["x-agent-team"] !== "1") return say(403, { error: "not allowed" });
  let s = ""; req.setEncoding("utf8");
  req.on("data", (d) => { s += d; if (s.length > 4 << 20) req.destroy(); });
  req.on("end", async () => {
    let b: any, who = "";
    try {
      b = JSON.parse(s);
      if (req.url === "/hook") return say(200, { text: await runner.hook(b) });
      const by = team.identify(String(b.key ?? "")); who = by.name;
      say(200, { text: (await local(by.role, b.cmd, b.args)) ?? (await command(team, by, b.cmd, b.args)) });
    } catch (e) {
      if (!(e instanceof Refused)) console.error(e);
      else if (who) store.log(who, "refused", { cmd: b.cmd, why: e.message.slice(0, 300) }); // shows which rules the agents run into
      say(e instanceof Refused ? 409 : 500, { error: (e as Error).message });
    }
  });
});
const portFile = join(dir, "port");
server.listen(0, "127.0.0.1", () => writeFileSync(portFile, String((server.address() as any).port), { mode: 0o600 }));

let stopping = false;
async function stop() {
  if (stopping) return; stopping = true;
  rmSync(portFile, { force: true }); server.close();
  await messages.close?.().catch(() => {}); process.exit(0);
}
process.on("SIGTERM", stop); process.on("SIGINT", stop);
while (!stopping) { await readSettings(); await runner.tick(); await new Promise((r) => setTimeout(r, cfg.tick_ms)); }
