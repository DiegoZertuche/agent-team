import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { git, settings } from "./project.ts";

/** Whether the team may put its own branches online and open pull requests for them. Only the person decides that. */
export const mayOpenPrs = (repo: string) => { try { return settings(repo).pull_requests === true; } catch { return false; } };
export function allowPrs(repo: string, yes: boolean): string {
  const file = join(repo, ".team/config.json"), now = settings(repo);
  writeFileSync(file, JSON.stringify({ ...now, pull_requests: yes }, null, 2) + "\n");
  return yes ? "The team can put the branches it makes online now, and open pull requests for them. It never forces a push, and merging stays with you. `team prs off` takes this back."
    : "The team opens no pull requests here, and pushes nothing.";
}

const said = (e: unknown) => String((e as { stderr?: string }).stderr || (e as Error).message).trim();

/** Put one branch online and open a pull request for it, or bring the one that is open up to date. The `team` command does this
 *  itself, so agents need no way to push anything else. It never forces, so nothing that someone else put there is lost. */
export function openPr(dir: string, o: { branch: string; title: string; body: string; base?: string; gh?: string }): string {
  const { TEAM_KEY, ...env } = process.env, gh = o.gh ?? "gh", base = o.base ? ["--base", o.base] : [];
  const run = (cmd: string, args: string[], input = "") => execFileSync(cmd, args, { cwd: dir, input, encoding: "utf8", stdio: ["pipe", "pipe", "pipe"], env: { ...env, GIT_TERMINAL_PROMPT: "0", GH_PROMPT_DISABLED: "1" } });
  const remotes = git(dir, "remote").trim().split("\n").filter(Boolean), remote = remotes.includes("origin") ? "origin" : remotes[0];
  if (!remote) throw new Error("this repo has no remote, so there is nowhere to open a pull request");
  try { run(gh, ["--version"]); } catch { throw new Error("pull requests need GitHub's own command, `gh`, installed and signed in: https://cli.github.com"); }
  try { run("git", ["push", "--porcelain", remote, `refs/heads/${o.branch}:refs/heads/${o.branch}`]); }
  catch (e) { throw new Error(`\`${o.branch}\` could not be put online. Git said:\n${said(e)}\n${(e as { stdout?: string }).stdout ?? ""}`.trim()); }
  try {
    const [open] = JSON.parse(run(gh, ["pr", "list", "--head", o.branch, "--state", "open", "--json", "number,url"]) || "[]") as { number: number; url: string }[];
    if (open) { run(gh, ["pr", "edit", String(open.number), "--title", o.title, "--body-file", "-", ...base], o.body); return open.url; }
    const out = run(gh, ["pr", "create", "--head", o.branch, "--title", o.title, "--body-file", "-", ...base], o.body);
    return out.match(/https?:\/\/\S+/g)?.at(-1) ?? out.trim();
  } catch (e) { throw new Error(`\`${o.branch}\` is online, but the pull request could not be opened. GitHub's command said:\n${said(e)}`); }
}
