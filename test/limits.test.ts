import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DEFAULT_LIMITS } from "../src/core/types.ts";
import { limitsOf, setLimit, showLimits } from "../src/limits.ts";

const ROOT = join(import.meta.dirname, "..");
/** A repo with a team's settings in it. */
function repo(t: { after(f: () => void): void }, settings: object = { check: "make check", limits: { hours_per_goal: 48 } }) {
  const at = realpathSync(mkdtempSync(join(tmpdir(), "team-limits-"))), file = join(at, ".team/config.json"); t.after(() => rmSync(at, { recursive: true, force: true }));
  mkdirSync(join(at, ".team")); writeFileSync(file, JSON.stringify(settings)); return { at, file, read: () => JSON.parse(readFileSync(file, "utf8")) };
}

test("a limit is changed in the team's settings file, and the rest of that file stays", (t) => {
  const r = repo(t); assert.match(setLimit(r.at, "max_working", "40"), /max_working is 40 now, and was 20/);
  assert.deepEqual(r.read(), { check: "make check", limits: { hours_per_goal: 48, max_working: 40 } }); setLimit(r.at, "max_working", "8"); assert.equal(r.read().limits.max_working, 8);
  const bare = repo(t, {}); setLimit(bare.at, "steps_per_look", "10"); assert.deepEqual(bare.read(), { limits: { steps_per_look: 10 } });
});
test("a limit that is not there, or a number that cannot work, is refused and changes nothing", (t) => {
  const r = repo(t), before = readFileSync(r.file, "utf8");
  for (const [name, n, why] of [["max_workers", "9", /no limit called "max_workers"/], ["max_working", "many", /max_working.*at least 1/], ["max_working", "", /max_working.*at least 1/], ["max_agents", "3", /at least 5/], ["seconds_for_checker", "900", /from 0 to 240/], ["hours_per_goal", "0", /hours_per_goal.*above 0/], ["wakes_per_hour", "-1", /wakes_per_hour.*above 0/], ["steps_per_look", "Infinity", /steps_per_look.*number/]] as const) assert.throws(() => setLimit(r.at, name, n), why);
  assert.equal(readFileSync(r.file, "utf8"), before);
});
test("room for all agents grows with how many can work, unless the person set it", () => {
  assert.deepEqual([undefined, 3, 20, 50].map((n) => limitsOf(n ? { max_working: n } : {}).max_agents), [60, 60, 60, 150]); assert.equal(limitsOf({ max_working: 50, max_agents: 70 }).max_agents, 70);
  assert.throws(() => limitsOf({ thread_rest_hours: "long" } as any), /thread_rest_hours/); assert.equal(limitsOf({ thread_rest_hours: 0.5 }).thread_rest_hours, 0.5);
});
test("the list shows each limit as it is, what it does and how to change it, and says when one holds another back", () => {
  const l = showLimits(limitsOf({ max_working: 7 })); for (const k of Object.keys(DEFAULT_LIMITS)) assert.match(l, new RegExp(`^${k} +\\d+ +.{15}`, "m"));
  assert.match(l, /^max_working +7 .*\(normally 20\)/m); assert.match(l, /^wakes_per_hour +200 (?!.*normally)/m); assert.match(l, /team limits max_working 40/); assert.doesNotMatch(l, /only \d+ fit/);
  assert.match(showLimits(limitsOf({ max_working: 50, max_agents: 60 })), /only 28 fit.*max_agents/);
});
test("the settings page lists every limit with the number it really has", () => {
  const rows = [...readFileSync(join(ROOT, "docs/settings.md"), "utf8").matchAll(/^\| `(\w+)` \| (\d+) \|/gm)].map((m) => [m[1], Number(m[2])]); assert.deepEqual(rows, Object.entries(DEFAULT_LIMITS));
});
test("the command shows limits to anyone, and changes them only for the person", (t) => {
  const r = repo(t); execFileSync("git", ["init", "-q"], { cwd: r.at }); mkdirSync(join(r.at, "sub"));
  const run = (env: object, ...a: string[]) => execFileSync(join(ROOT, "bin/team"), ["limits", ...a], { cwd: join(r.at, "sub"), encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, CLAUDECODE: "", TEAM_KEY: "", TEAM_AS_PERSON: "", TEAM_NODE: process.execPath, ...env } });
  assert.match(run({ CLAUDECODE: "1" }), /^hours_per_goal +48/m); assert.throws(() => run({ CLAUDECODE: "1" }, "max_working", "40"), /off inside an agent session/); assert.throws(() => run({ TEAM_KEY: "k" }, "max_working", "40"), /off inside an agent session/); assert.equal(r.read().limits.max_working, undefined);
  assert.match(run({}, "max_working", "40"), /is 40 now/); assert.equal(r.read().limits.max_working, 40); assert.throws(() => run({}, "max_working"), /which number/);
});
