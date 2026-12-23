import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { Code } from "../src/core/code.ts";
import { git } from "../src/project.ts";

/** A real repo with one commit on main, and a checkout for each name. */
export function repo(...names: string[]) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "team-code-"))), main = join(root, "main"), at = (n: string) => join(root, n);
  const g = (d: string, ...a: string[]) => git(d, "-c", "user.name=t", "-c", "user.email=t@t.local", ...a);
  const put = (d: string, f: string, body: string) => { mkdirSync(dirname(join(d, f)), { recursive: true }); writeFileSync(join(d, f), body); g(d, "add", "-A"); g(d, "commit", "-qm", f); return git(d, "rev-parse", "HEAD").trim(); };
  git(root, "init", "-qb", "main", "main"); put(main, "shared.txt", "0\n");
  for (const n of names) git(main, "worktree", "add", "-q", "-b", n, at(n));
  return { main, at, g, put, code: new Code(main, git), end: () => rmSync(root, { recursive: true, force: true }) };
}
