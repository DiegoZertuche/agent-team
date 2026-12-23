import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { DEFAULT_LIMITS, type Limits } from "./core/types.ts";

export const git = (dir: string, ...a: string[]) => execFileSync("git", ["-C", dir, ...a], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 32 << 20 });
/** What git itself said when it failed. */
export const gitSaid = (e: unknown) => String((e as { stderr?: string }).stderr || (e as Error).message).trim();
export const inRepo = (dir: string): boolean => existsSync(join(dir, ".git")) || (dirname(dir) !== dir && inRepo(dirname(dir)));
export const home = () => process.env.AGENT_TEAM_HOME || join(homedir(), ".agent-team");

export type Config = {
  messages: Record<string, any>; engine: Record<string, any>; limits: Limits;
  /** The command that decides whether work is good, for example `./check.sh` or `npm test`. */
  check: string;
  /** auto: the engine starts sessions. manual: you start them and run `team adopt`. */
  start: "auto" | "manual";
  /** A notification on this Mac when something waits for you, or when the goal is met. */
  alerts: boolean;
  tick_ms: number;
};

/** The project a folder belongs to, also from inside an agent's worktree. All its state lives outside the repo. */
export function project(cwd: string) {
  let common: string;
  try { common = git(cwd, "rev-parse", "--path-format=absolute", "--git-common-dir").trim(); }
  catch (e) { throw new Error(inRepo(resolve(cwd)) ? `git cannot read this repo. It said: ${gitSaid(e)}` : "there is no team in this folder. Run `team up` to start one"); }
  const repo = realpathSync(dirname(common));
  const name = basename(repo).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "project";
  return { repo, name, dir: join(home(), "projects", `${name}-${createHash("sha256").update(repo).digest("hex").slice(0, 8)}`) };
}
export function config(repo: string): Config {
  const file = join(repo, ".team/config.json");
  if (!existsSync(file)) throw new Error("this repo has no team yet. Run `team up`");
  const c = JSON.parse(readFileSync(file, "utf8"));
  for (const k of Object.keys(c.limits ?? {})) if (!(k in DEFAULT_LIMITS)) throw new Error(`.team/config.json: there is no limit called "${k}"`);
  const limits = { ...DEFAULT_LIMITS, ...c.limits };
  if (limits.max_agents < 5) throw new Error(".team/config.json: max_agents must be at least 5: the coordinator, someone who does the work, a checker for each of them, and a verifier");
  if (!(limits.max_working >= 1)) throw new Error(".team/config.json: max_working must be at least 1");
  if (!(limits.seconds_for_checker >= 0 && limits.seconds_for_checker <= 240)) throw new Error(".team/config.json: seconds_for_checker must be from 0 to 240, because a command that waits longer than that is cut off");
  return { check: "", start: "auto", alerts: true, tick_ms: 3000, ...c, limits };
}
