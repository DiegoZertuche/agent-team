import { execFileSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, relative, resolve } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { withGuardrails } from "./guardrails/claude-code.ts";
import { git, gitSaid, inRepo, project } from "./project.ts";

const CONFIG = ".team/config.json", SETTINGS = ".claude/settings.json", FILES = [SETTINGS, CONFIG];
export type Wishes = {
  check?: string; protect?: string[]; remote?: string;
  /** Asks the person for the address of a remote. "" means none. `why` says what was wrong with the last answer. */
  ask?: (why?: string) => Promise<string>;
};

const holdsHome = (dir: string) => !relative(dir, realpathSync(homedir())).startsWith("..");
/** The repo a folder belongs to. A home folder that is a repo, as some people have for their settings, does not count for what is inside it. */
function repoOf(cwd: string) { if (!inRepo(cwd)) return; const { repo } = project(cwd); return holdsHome(repo) ? undefined : repo; }
const committed = (repo: string, file: string) => { try { return git(repo, "show", `HEAD:${file}`); } catch { return undefined; } };
const begun = (repo: string) => { try { git(repo, "rev-parse", "--verify", "-q", "HEAD"); return true; } catch { return false; } };

/** Agents work in fresh copies of the repo, so only rules that are committed reach them. */
export function ready(cwd: string) {
  const repo = repoOf(cwd);
  return !!repo && existsSync(join(repo, CONFIG)) && !!committed(repo, SETTINGS)?.includes("agent-team/bin/team");
}

/** Everything a folder needs before a team can work in it. It can run again at any time, and says what it did. */
export async function setup(cwd: string, wish: Wishes = {}): Promise<string> {
  const did: string[] = [], repo = repoOf(cwd) ?? begin(realpathSync(cwd), did), first = !begun(repo);
  await track(repo, wish, did);
  if (addFiles(repo, wish)) did.push(`Added the team's settings (${CONFIG}) and its safety rules (${SETTINGS}), and committed those two files.`);
  if (first && git(repo, "status", "--porcelain").split("\n").some((l) => l && !l.endsWith(".DS_Store"))) did.push("Your other files here are not committed yet. Agents only get what is committed, so commit the ones they need.");
  return did.join("\n");
}

function begin(dir: string, did: string[]) {
  if (holdsHome(dir)) throw new Error("this is your home folder, or one above it. Make a folder for your project, go into it, and run `team up` there");
  const others = readdirSync(dir).filter((f) => existsSync(join(dir, f, ".git")));
  if (others.length) throw new Error(`there are other repos in this folder (${others.slice(0, 3).join(", ")}${others.length > 3 ? ", …" : ""}). Go into one of them, or make a new folder for your project, and run \`team up\` there`);
  git(dir, "init", "-q"); did.push("Made this folder a git repository.");
  return project(dir).repo;
}

/** Git may not ask for a password here: the question would come from nowhere, and GitHub takes none. */
const online = (repo: string, ...a: string[]) => execFileSync("git", ["-C", repo, ...a], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, GIT_TERMINAL_PROMPT: "0" } });
async function track(repo: string, wish: Wishes, did: string[]) {
  if (git(repo, "remote").trim()) { if (wish.remote) throw new Error("this repo already has a remote. `git remote -v` shows it, and `git remote set-url` changes it"); return; }
  let url = wish.remote ?? await wish.ask?.(), head = "";
  for (; url; url = await wish.ask!(head)) {
    try { head = online(repo, "ls-remote", "--symref", "--", url, "HEAD"); break; }
    catch (e) { head = `git could not reach that. It said: ${gitSaid(e)}`; if (!wish.ask) throw new Error(head); }
  }
  if (!url) return;
  git(repo, "remote", "add", "origin", url);
  const theirs = head.match(/^ref: refs\/heads\/(\S+)\s/m)?.[1], fresh = !begun(repo);
  try {
    if (theirs) online(repo, "fetch", "-q", "origin");
    if (theirs && fresh) git(repo, "checkout", "-q", "-B", theirs, `origin/${theirs}`);
  } catch (e) { git(repo, "remote", "remove", "origin"); throw new Error(`what is in that repo could not be put in this folder, so nothing was changed. Git said: ${gitSaid(e)}`); }
  did.push(`${theirs && fresh ? "This repo now has what was in the remote, and tracks it" : "Added the remote as `origin`"}. Nothing was pushed: \`git push -u origin ${git(repo, "symbolic-ref", "--short", "HEAD").trim()}\` does that when you want it.`);
}

/** Write the team's two files and commit them, and nothing else that is going on in the repo. */
function addFiles(repo: string, { check, protect = [] }: Wishes) {
  const read = (text: string | undefined, file: string) => { try { return JSON.parse(text ?? "{}"); } catch (e) { throw new Error(`${file} is not valid JSON: ${(e as Error).message}`); } };
  const here = (file: string) => (existsSync(join(repo, file)) ? readFileSync(join(repo, file), "utf8") : undefined);
  const rules = withGuardrails(read(here(SETTINGS), SETTINGS), protect);
  if (!isDeepStrictEqual(rules, withGuardrails(read(committed(repo, SETTINGS), SETTINGS), protect))) throw new Error(`${SETTINGS} has changes that are not committed. The team adds its rules to that file and commits it, so commit or undo your changes first, and then run this again`);
  let ignored = ""; try { ignored = git(repo, "check-ignore", "--", ...FILES).trim(); } catch {} // it fails when there are none
  if (ignored) throw new Error(`git ignores ${ignored.split("\n").join(" and ")} here, and agents only get files that are committed. Take that out of .gitignore, and then run this again`);
  const config = here(CONFIG) === undefined ? { messages: { use: "openboard" }, engine: { use: "t3" }, check: "", start: "auto", alerts: true, limits: {} } : read(here(CONFIG), CONFIG);
  for (const [file, body] of [[SETTINGS, rules], [CONFIG, check === undefined ? config : { ...config, check }]] as const) {
    mkdirSync(join(repo, file, ".."), { recursive: true });
    if (!isDeepStrictEqual(read(here(file), file), body) || here(file) === undefined) writeFileSync(join(repo, file), JSON.stringify(body, null, 2) + "\n");
  }
  try {
    git(repo, "add", "--", ...FILES);
    if (!git(repo, "status", "--porcelain", "--", ...FILES).trim()) return false;
    git(repo, "commit", "-qm", "Set up the agent team", "--", ...FILES); return true;
  } catch (e) { throw new Error(`git could not commit the team's files. It said:\n${gitSaid(e)}\n\nFix that, and then run \`team up\` again`); }
}

/** Hooks are committed with the repo, so they call the command through one fixed place on each computer. */
export function placeCommand() {
  const bin = join(homedir(), ".agent-team/bin"), file = join(bin, "team"), q = (s: string) => `'${s.replaceAll("'", `'\\''`)}'`;
  const body = `#!/bin/sh\nTEAM_NODE=${q(realpathSync(process.execPath))} exec ${q(resolve(import.meta.dirname, "../bin/team"))} "$@"\n`;
  if (existsSync(file) && readFileSync(file, "utf8") === body) return; // other teams may be calling it right now
  mkdirSync(bin, { recursive: true }); writeFileSync(file, body); chmodSync(file, 0o755);
}
