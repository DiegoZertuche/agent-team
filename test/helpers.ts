import { Store } from "../src/core/store.ts";
import { Team, type Actor } from "../src/core/team.ts";
import { Runner } from "../src/core/runner.ts";
import type { Code } from "../src/core/code.ts";
import { DEFAULT_LIMITS, type Limits, type Role } from "../src/core/types.ts";
import { FakeMessages } from "../src/connectors/messages/fake.ts";
import { FakeEngine } from "../src/connectors/engine/fake.ts";

export const you: Actor = { name: "you", role: "person" };
export const lead: Actor = { name: "coordinator", role: "coordinator" };
/** `as("engineer-1")` acts as that agent. The role is the first part of the name. */
export const as = (name: string): Actor => ({ name, role: name.endsWith("-checker") ? "checker" : (name.split("-")[0] as Role) });
export const e1 = as("engineer-1"), e2 = as("engineer-2"), r1 = as("researcher-1"), v1 = as("verifier-1");

/** A team with fake sockets and a real store in memory. `repo` stands in for git.
 *  The agents named here have no checkers, so a test shows only what it is about. */
export async function team(limits: Partial<Limits> = {}, names = ["engineer-1", "engineer-2"]) {
  const store = new Store(":memory:"), board = new FakeMessages(), engine = new FakeEngine();
  // Every checkout is at `head`, and the team's branch at `tip`. `behind`: head lacks what is in the branch. `holds`: other commits that head contains.
  const repo = { dirty: false, head: "c0ffee1234567890", tip: "c0ffee1234567890", changed: [] as string[], own: [] as string[], behind: false, holds: [] as string[], branches: [] as string[], landed: [] as string[], gone: [] as string[], inTheWay: "", mine: "" }; // `mine`: where the person is, when that is not the tip
  const code = {
    free(b: string) { let n = b; for (let i = 2; repo.branches.includes(n); i++) n = `${b}-${i}`; return n; },
    begin() { const b = code.free("team/result"); repo.branches.push(b); return b; },
    make(b: string) { repo.branches.push(b); }, fine: () => true, names: () => repo.branches, clash: () => [],
    exists: (b: string) => repo.branches.includes(b), at: (ref: string, dir?: string) => (dir ? repo.head : (ref === "HEAD" && repo.mine) || repo.tip), dirty: () => repo.dirty,
    has: (c: string, older: string) => { if (repo.gone.includes(older)) throw new Error(`bad object ${older}`); return code.holds(c, older); },
    holds: (c: string, older: string) => (older === repo.tip ? !repo.behind : c !== repo.tip && repo.holds.includes(older)), changed: () => repo.changed, own: (_c: string, known: string[]) => { for (const k of known) code.has("", k); return repo.own; },
    land(_b: string, c: string) { if (repo.inTheWay) throw new Error(repo.inTheWay); repo.tip = c; repo.landed.push(c); },
  };
  const t = new Team(store, board, { ...DEFAULT_LIMITS, ...limits }, code as unknown as Code);
  t.addAgent("coordinator", "coordinator");
  for (const n of names) t.addAgent(n, as(n).role as Role);
  await board.setup(["runner", "coordinator", ...names]);
  const activity = new Map<string, string[]>(); // what each agent did, one entry per step, for its checker to read
  const runner = new Runner(t, engine, {
    repo: "/repo", briefing: (a) => `BRIEFING for ${a.name}`, autostart: true, place: (a) => ({ base: t.startsAt(a.name), branch: `team/${a.name}` }),
    follow: (file, from) => { const l = activity.get(file) ?? []; return { text: l.slice(from).join("\n"), steps: l.length - from, next: l.length }; },
  });
  store.set("bookmark", "0");
  return { t, store, board, engine, runner, repo, activity };
}
/** The same team, with every agent started, checked and briefed. */
export async function running(limits: Partial<Limits> = {}, names?: string[]) {
  const x = await team(limits, names);
  x.engine.workdir = (a) => `/w/${a}`;
  // A session's hook runs before its first turn, so any agent that is started later is proven too.
  x.engine.onMessage = async (a) => { await x.runner.hook({ event: "SessionStart", cwd: `/w/${a}`, transcript: `/t/${a}` }); };
  x.t.setGoal(you, "ship it");
  await x.runner.tick(); // starts them with the probe
  await x.runner.tick(); // proves the guardrails, sends the briefing
  return x;
}
export const wakes = (x: { store: Store }, agent: string) =>
  x.store.all("select text from wakes where agent=? and delivered is null order by id", agent).map((w) => w.text as string);
/** Its session fails, and trying again did not help either. */
export const dies = (x: { engine: FakeEngine; store: Store }, a: string) => { x.engine.of(a).status.state = "failed"; x.store.set("broke:" + a, JSON.stringify({ at: 0, tries: 2, alone: 2 })); };
export const boxes = (x: { engine: FakeEngine }, a: string): string[] => x.engine.of(a).inbox;
