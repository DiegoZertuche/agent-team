export type Git = (dir: string, ...args: string[]) => string;

/** What the team needs from git. Every agent has its own checkout, and all of them share one history.
 *  Finished work is on one branch or several, and each of them only moves forward. */
export class Code {
  repo: string; git: Git;
  constructor(repo: string, git: Git) { this.repo = repo; this.git = git; }

  /** A branch for a new goal. It starts at what the person has now. */
  begin(): string { const b = this.free("team/result"); this.git(this.repo, "branch", "--no-track", b, "HEAD"); return b; }
  make(branch: string, at: string) { this.git(this.repo, "branch", "--no-track", branch, at); }
  /** Can git have a branch with this name? */
  fine(name: unknown): name is string { try { return typeof name === "string" && this.git(this.repo, "check-ref-format", "--branch", name).trim() === name; } catch { return false; } }
  /** Every branch that is here, or that a remote had when it was last asked. */
  names(): string[] { return this.git(this.repo, "for-each-ref", "--format=%(refname)", "refs/heads", "refs/remotes").split("\n").filter(Boolean).map((r) => r.replace(/^refs\/(heads|remotes\/[^/]+)\//, "")); }
  exists(branch: string) { return this.git(this.repo, "branch", "--list", "--format=%(refname:short)", branch).trim() !== ""; }
  /** This name, or with a number behind it when it is taken. */
  free(name: string): string { let b = name; for (let i = 2; this.exists(b); i++) b = `${name}-${i}`; return b; }
  at(ref: string, dir = this.repo) { return this.git(dir, "rev-parse", "--verify", `${ref}^{commit}`).trim(); }
  dirty(dir: string) { return this.git(dir, "status", "--porcelain").trim() !== ""; }
  /** Is the older commit part of this one? */
  has(commit: string, older: string) { return this.git(this.repo, "rev-list", "--count", `${commit}..${older}`).trim() === "0"; }
  /** Every file that differs between two commits. A file that moved counts under both names. */
  changed(from: string, to: string) { return this.git(this.repo, "diff", "--name-only", "--no-renames", "-z", from, to).split("\0").filter(Boolean); }
  /** The files in commits that are in none of the known ones. */
  own(commit: string, known: string[]) { return [...new Set(this.git(this.repo, "log", "--name-only", "--format=", "-z", commit, "--not", ...known).split("\0").filter(Boolean))]; }
  /** The files that two branches change in ways git cannot put together. Undefined when this git is too old to say. */
  clash(a: string, b: string): string[] | undefined {
    try { this.git(this.repo, "merge-tree", "--write-tree", "--name-only", "--no-messages", a, b); return []; }
    catch (e) { const { status, stdout } = e as { status?: number; stdout?: string }; return status === 1 && stdout ? [...new Set(stdout.trim().split("\n").slice(1))] : undefined; }
  }
  /** Move the branch forward to a commit that contains it. Throws when the branch is not where the caller saw it,
   *  or when someone has it open with changes that are in the way. */
  land(branch: string, commit: string, from: string) {
    const open = this.git(this.repo, "worktree", "list", "--porcelain").split("\n\n").find((w) => w.split("\n").includes(`branch refs/heads/${branch}`));
    if (open) this.git(open.match(/^worktree (.*)$/m)![1], "merge", "-q", "--ff-only", commit); // so that their files follow
    else this.git(this.repo, "update-ref", `refs/heads/${branch}`, commit, from);
  }
}
