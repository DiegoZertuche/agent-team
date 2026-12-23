import { execFile } from "node:child_process";
import { join } from "node:path";
import type { Engine, SessionStatus } from "../../core/types.ts";
import type { Context } from "../index.ts";
import { t3Tools } from "./t3-tools.ts";

const IDLE = ["completed", "idle"], FAILED = ["failed", "error"];

/** Claude Code sessions as T3 Code threads, driven by the `t3` command. T3 cannot stop a thread from
 *  the command line, so there is no `stop` here: the core stops an agent by not waking it again. */
export default function t3(ctx: Context): Engine {
  const bin = ctx.options.bin ?? "t3";
  const run = (args: string[]) => new Promise<any>((ok, bad) => {
    execFile(bin, ["thread", ...args], { maxBuffer: 32 << 20, timeout: 60_000 }, (e, out, err) => {
      if (e) return bad(new Error(`t3 thread ${args[0]}: ${(err || out).trim().slice(0, 300) || e.message}`));
      try { ok(JSON.parse(out)); } catch { bad(new Error(`t3 thread ${args[0]} did not answer with JSON: ${out.slice(0, 200)}`)); }
    });
  });
  const show = async (id: string) => (await run(["show", "--messages", "1", "--json", id])).thread;
  /** Threads just sent a message, with the run count from before, until T3 shows the new run. */
  const sent = new Map<string, { runs: number; at: number }>();
  const tools = t3Tools(join(ctx.shared, "t3-access.json"), ctx.options.url);
  const organize = (threadId: string, action: string) => tools.call("t3_thread_organize", { threadId, action });
  /** T3's name for this repo. */
  async function projectId(repo: string) {
    for (let cursor: number | null = 0; cursor !== null;) {
      const r: any = await tools.call("t3_project_list", { cursor, limit: 100 }); if (!r) return undefined;
      const p = r.projects.find((p: any) => p.workspaceRoot === repo); if (p) return p.id as string;
      cursor = r.nextCursor;
    }
    throw new Error(`T3 does not know ${repo}. Add it to T3 Code as its own project`);
  }

  return {
    async start(a) {
      const name = ctx.options.models?.[a.role] ?? ctx.options.model, provider = ctx.options.provider ?? "claudeAgent", title = `${ctx.project}: ${a.agent}`;
      const project = await projectId(a.repo);
      const r = (project && await tools.call("t3_thread_launch", { projectId: project, title, message: a.message, runtimeMode: "auto", // the command cannot choose this
        workspaceStrategy: { type: "worktree", baseRef: a.base, branch: a.branch, startFromOrigin: false }, ...(name && { modelSelection: { instanceId: provider, model: name } }) }))
        ?? await run(["start", "--title", title, ...(name ? ["--provider", provider, "--model", name] : []), "--worktree", a.base, "--branch", a.branch, "--json", a.repo, a.message]);
      const id = r.threadId ?? r.thread?.threadId;
      if (!id) throw new Error(`T3 did not return a thread id: ${JSON.stringify(r).slice(0, 200)}`);
      sent.set(id, { runs: 0, at: Date.now() });
      return id;
    },
    async wake(id, text) {
      const { runCount, archived } = await show(id);
      if (archived) await organize(id, "unarchive");
      await run(["send", "--json", id, text]);
      sent.set(id, { runs: runCount, at: Date.now() });
    },
    async status(id): Promise<SessionStatus> {
      const t = await show(id), s = sent.get(id);
      const settling = s && t.runCount <= s.runs && Date.now() - s.at < 60_000;
      if (s && !settling) sent.delete(id);
      const state = t.pendingRequestCount > 0 || t.status === "interrupted" ? "needs-person"
        : settling || t.activeRunId ? "busy"
        : FAILED.includes(t.status) ? "failed"
        : IDLE.includes(t.status) ? "idle" : "busy";
      const mode = t.runtimeMode;
      const unsafe = !mode ? "T3 did not say what its permission mode is" : /full/i.test(mode) ? "it runs with full access, so nothing it does is checked. T3's default permission mode for new threads has to be auto or stricter" : undefined;
      return { state, workdir: t.worktreePath ?? undefined, unsafe };
    },
    typed: (prompt) => !prompt.startsWith("[T3 Code:"), // T3 puts this above messages that came through its tools
    async tidy(id, over) {
      if (!tools.ready() || (await this.status(id)).state !== "idle") return false;
      return !!(await organize(id, over ? "archive" : "settle"));
    },
    /** T3 tells the person's phone about every turn that ends, unless the thread is snoozed at that moment. The snooze has to
     *  last until T3 has seen the end. After that the thread is back in the list by itself. */
    async hush(id) { await tools.call("t3_thread_organize", { threadId: id, action: "snooze", snoozedUntil: new Date(Date.now() + 30_000).toISOString() }); },
    /** Claude Code loads a repo's rules only when it starts inside that repo, so the repo has to be a project of its own in T3. */
    prepare: (repo) => new Promise((ok) => {
      execFile(bin, ["project", "add", repo], { timeout: 30_000 }, (e, _out, err) =>
        ok(!e ? "Added this repo to T3 Code as a project." : /already exists/i.test(err) ? undefined
          : `T3 Code could not add this repo as a project, and agents cannot start without that. Run \`t3 project add .\` here, or add the folder in T3 Code. It said: ${(err.trim() || e.message).split("\n")[0].slice(0, 300)}`));
    }),
    async connect(back) {
      return `Open this page and approve it. Choose at least "auto" when it asks what the team may do:\n${await tools.page(back)}\n\nIf it asks for a sign-in code, this makes one. It works once, and only for reading and running threads:\n  t3 auth pairing create --scope orchestration:read --scope orchestration:operate --ttl 10m`;
    },
    async connected(answer) { await tools.answered(answer); return "The team can now keep its agents out of your list of threads in T3 Code. You can close this page."; },
    advice: () => (tools.ready() ? undefined : "T3 Code shows every agent in your list of threads. `team connect` lets the team keep only coordinators there."),
    async link(id) { return (await show(id)).link; },
  };
}
