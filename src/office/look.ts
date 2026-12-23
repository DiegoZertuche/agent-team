import type { Store } from "../core/store.ts";
import type { Agent, Task } from "../core/types.ts";

type Post = { id: string; thread: string; author: string; text: string; at: number };
/** Where someone is in the office.
 *  asking: has something for the person. stuck: needs the person in its own session, or its session failed. reporting: the goal is met.
 *  asking-lead: waits for whoever gave it the work. review: its work is being looked at. awaiting-fix: sent work back, and looks at it again once it is fixed.
 *  broke-off: its last turn broke off, and it is tried again by itself.
 *  waiting: it said what it waits for, and until when. */
export type Doing = "arriving" | "working" | "idle" | "review" | "awaiting-fix" | "asking-lead" | "broke-off" | "waiting" | "asking" | "stuck" | "reporting";
/** What the person can do about something. plan, review: approve, or say what to change. question: answer. session: go there. restart, resume: one click. board: write in the thread. */
export type AskKind = "plan" | "review" | "question" | "session" | "restart" | "resume" | "board";

const STEPS = 8, POSTS = 40, LONG = 4000;
const flat = (s: string) => s.replace(/\s+/g, " ").trim();
const cut = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + "…" : s);

/** What the office shows of one team. It only reads. */
export function look(store: Store) {
  const all = store.agents(), here = all.filter((a) => a.state !== "stopped"), names = new Set(all.map((a) => a.name)), lead = here.find((a) => a.role === "coordinator")?.name ?? "coordinator";
  const goal_state = store.get("goal_state") ?? "none", from = Number(store.get("goal_from") ?? 0), tasks = store.tasks().filter((t) => t.id > from && t.state !== "canceled");
  const posts: Post[] = store.all("select * from (select rowid r, * from posts order by r desc limit ?) order by r", POSTS).map((p) => ({ id: p.id as string, thread: p.thread as string, author: names.has(p.author) || p.author === "runner" ? p.author as string : "you", text: cut(p.text, LONG), at: p.at as number }));
  const asks = store.all("select * from asks where answer is null order by id").map((a) => { const kind = kindOf(a.kind); return { id: a.id as number, who: /^(session|agent):/.test(a.kind) ? a.kind.split(":")[1] as string : lead, kind, text: a.text as string, short: kind === "plan" ? planIn(a.text) : cut(flat(a.text), 160), thread: a.thread as string, at: a.at as number }; });
  const steps = new Map<string, { at: number; text: string }[]>();
  for (const l of store.all("select actor, at, data from log where kind='action' order by id desc limit 600")) {
    const mine = steps.get(l.actor) ?? []; steps.set(l.actor, mine);
    if (mine.length < STEPS) { const { tool, input } = JSON.parse(l.data); mine.unshift({ at: l.at, text: step(tool, input) }); }
  }

  const agent = (a: Agent) => {
    const task = tasks.find((t) => t.holder === a.name && ["working", "blocked", "review"].includes(t.state)) ?? tasks.find((t) => t.reviewer === a.name && t.state === "review") ?? tasks.find((t) => t.reviewer === a.name && t.state !== "done");
    const busy = store.get("activity:" + a.name) === "busy", question = busy ? "" : unanswered(a, task, posts);
    const w = JSON.parse(store.get("wait:" + a.name) ?? "null"), waits = w && !w.asked && (w.task === null || w.task === task?.id) ? { why: w.why as string, until: w.until as number } : null;
    const doing: Doing = asks.some((q) => q.who === a.name) ? (a.role === "coordinator" ? "asking" : "stuck") : ["failed", "unguarded"].includes(a.state) ? "stuck" : store.get("broke:" + a.name) ? "broke-off" : a.state !== "active" ? "arriving"
      : busy ? "working" : a.role === "coordinator" && goal_state === "finished" ? "reporting" : question ? "asking-lead" : waits ? "waiting" : task?.state === "review" && task.holder === a.name ? "review" : task && task.reviewer === a.name && task.state !== "review" ? "awaiting-fix" : "idle";
    return { name: a.name, role: a.role, watches: a.watches, state: a.state, doing, question, waits, steps: steps.get(a.name) ?? [], task: task && { id: task.id, title: task.title, state: task.state, body: cut(task.body, LONG), files: task.files } };
  };
  return {
    goal: store.get("goal"), goal_state, paused: !!store.get("paused"), branch: store.get("branch") ?? "", asks, posts,
    done: tasks.filter((t) => t.state === "done").length, total: tasks.length,
    report: goal_state === "finished" ? JSON.parse(store.one("select data from log where kind='report' order by id desc limit 1")?.data ?? "{}").text as string ?? "" : "",
    agents: here.map(agent),
    tasks: tasks.map((t) => ({ id: t.id, title: t.title, role: t.role, state: t.state, holder: t.holder ?? t.assignee })),
    notes: store.all("select * from (select * from log where kind='note' order by id desc limit 12) order by id").map((l) => ({ id: l.id as number, by: l.actor as string, at: l.at as number, ...JSON.parse(l.data) as { to: string; text: string } })),
    problems: store.all("select value from kv where key like 'error:%' order by key").map((r) => r.value as string),
  };
}
export type Look = ReturnType<typeof look>;

function kindOf(k: string): AskKind {
  if (k === "plan" || k === "question") return k;
  return ({ review: "review", session: "session", agent: "restart", hours: "resume", loop: "board" } as Record<string, AskKind>)[k.split(":")[0]] ?? "question";
}
const planIn = (text: string) => { const n = text.match(/^\d+\. /gm)?.length ?? 0; return `I have a plan with ${n === 1 ? "1 brief" : `${n} briefs`}. Shall we start?`; };
/** What an agent that rests is waiting to hear: why its task is blocked, or its own question when nobody has written below it. */
function unanswered(a: Agent, task: Task | undefined, posts: Post[]): string {
  if (task?.state === "blocked") return cut(flat(task.note), 300);
  const last = posts.findLast((p) => p.author === a.name), q = last?.text.match(/^question: @[\w-]+ ([\s\S]*)/)?.[1];
  return a.role !== "coordinator" && q && posts.findLast((p) => p.thread === last!.thread) === last ? cut(flat(q), 300) : "";
}

/** One action of an agent, in words. What was recorded may have been cut short, so it can be broken JSON. */
export function step(tool: string, input?: string): string {
  const get = (k: string) => { const m = input?.match(new RegExp(`"${k}":"((?:[^"\\\\]|\\\\.)*)`)); if (!m) return ""; try { return JSON.parse(`"${m[1]}"`) as string; } catch { return m[1]; } };
  const file = get("file_path").split("/").filter(Boolean).slice(-2).join("/"), said = get("description");
  const does = { Read: "Reads", Edit: "Edits", Write: "Writes" }[tool];
  const text = file && does ? `${does} ${file}` : said || (tool === "Bash" && get("command") ? `Runs: ${get("command").split("\n")[0]}` : tool === "WebSearch" && get("query") ? `Searches the web: ${get("query")}` : tool === "WebFetch" && get("url") ? `Reads ${get("url")}` : `Uses ${tool}`);
  return cut(flat(text), 160);
}
