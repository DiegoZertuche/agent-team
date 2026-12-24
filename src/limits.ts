import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DEFAULT_LIMITS, mostOf, type Limits } from "./core/types.ts";

/** What each limit does, for the person. */
const DOES: Record<keyof Limits, string> = {
  max_working: "agents that do the work at one time. Briefs wait when the team is full",
  max_agents: "all agents at one time, with checkers and verifiers",
  open_briefs_per_agent: "briefs that one agent can have open with others. The coordinator has no cap",
  replies_without_you: "posts in one thread without you, before it rests",
  thread_rest_hours: "hours that such a thread rests",
  wakes_per_hour: "times an agent is woken in an hour, before it rests",
  hours_per_goal: "hours on one goal, before the team pauses and asks you",
  review_attempts: "failed checks of one piece of work, before whoever asked for it decides",
  steps_per_look: "steps an agent takes before its checker looks again",
  seconds_for_checker: "seconds that finished work waits for its checker, at most. 0 turns that off",
  memory_notes: "notes the team keeps. Every new agent reads them all",
};
/** The fewest agents that can finish anything: the coordinator, someone who does the work, a checker for each of them, and a verifier. */
const FEWEST = 5;

/** All limits, with what the person set in place of the normal numbers. */
export function limitsOf(set: Partial<Limits> = {}): Limits {
  const no = (why: string): never => { throw new Error(`.team/config.json: ${why}`); };
  for (const [k, n] of Object.entries(set)) {
    if (!(k in DEFAULT_LIMITS)) no(`there is no limit called "${k}"`);
    const ok = typeof n === "number" && Number.isFinite(n);
    if (k === "max_agents" && !(ok && n >= FEWEST)) no(`max_agents must be at least ${FEWEST}: the coordinator, someone who does the work, a checker for each of them, and a verifier`);
    if (k === "max_working" && !(ok && n >= 1)) no("max_working must be at least 1");
    if (k === "seconds_for_checker" ? !(ok && n >= 0 && n <= 240) : !(ok && n > 0)) no(k === "seconds_for_checker" ? "seconds_for_checker must be from 0 to 240, because a command that waits longer than that is cut off" : `${k} must be a number above 0`);
  }
  const all = { ...DEFAULT_LIMITS, ...set };
  // Whoever works brings a checker, and their work needs verifiers. So one number is enough to make a team bigger.
  return { ...all, max_agents: set.max_agents ?? Math.max(all.max_agents, 3 * all.max_working) };
}

export function showLimits(l: Limits): string {
  const wide = Math.max(...Object.keys(DOES).map((k) => k.length)), most = mostOf(l);
  return [...Object.entries(DOES).map(([k, does]) => { const n = l[k as keyof Limits], normal = DEFAULT_LIMITS[k as keyof Limits]; return `${k.padEnd(wide)}  ${String(n).padEnd(5)} ${does}${n === normal ? "" : ` (normally ${normal})`}`; }),
    ...(most < l.max_working ? ["", tight(most)] : []), "", "Change one with, for example, `team limits max_working 40`. They are kept in .team/config.json, under \"limits\"."].join("\n");
}
const tight = (most: number) => `Of those that do the work, only ${most} fit, because of max_agents. Raise that too if you want more.`;

/** Change one limit in the repo's settings. A team that is running reads them again by itself. */
export function setLimit(repo: string, name: string, value: string): string {
  const file = join(repo, ".team/config.json"), c = JSON.parse(readFileSync(file, "utf8")), was = limitsOf(c.limits);
  const limits = { ...c.limits, [name]: value.trim() ? Number(value) : NaN }, now = limitsOf(limits);
  writeFileSync(file, JSON.stringify({ ...c, limits }, null, 2) + "\n");
  return [`${name} is ${now[name as keyof Limits]} now, and was ${was[name as keyof Limits]}. A team that is running follows it within seconds.`, mostOf(now) < now.max_working && ["max_working", "max_agents"].includes(name) && tight(mostOf(now))].filter(Boolean).join("\n");
}
