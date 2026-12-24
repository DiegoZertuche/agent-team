// The two sockets. Nothing in src/core may name a product: a connector is the only
// place that knows whether messages live in Openboard or Slack, or what runs an agent.

export type Post = {
  id: string;
  thread: string;
  author: string;
  /** True only when the messages connector itself vouches that a person wrote it. */
  person: boolean;
  text: string;
  mentions: string[];
};

export interface Messages {
  /** Make sure the service is reachable and each of these agents can post under its own name. */
  setup(agents: string[]): Promise<void>;
  /** Post as an agent. Without a thread, starts one. */
  post(agent: string, text: string, thread?: string): Promise<{ id: string; thread: string }>;
  /** One thread in full, or the latest threads' first posts. */
  read(thread?: string): Promise<Post[]>;
  /** Posts after a bookmark, oldest first. `null` means "from now": no posts, just a bookmark. */
  since(bookmark: string | null): Promise<{ posts: Post[]; bookmark: string }>;
  /** A way for the person to sign in and take part. */
  signIn?(): Promise<string>;
  close?(): Promise<void>;
}

export type SessionStatus = {
  state: "busy" | "idle" | "failed" | "needs-person";
  /** The agent's own checkout, once the engine knows it. */
  workdir?: string;
  /** Set when the session runs with no permission checks. The core will not give it work. */
  unsafe?: string;
};

/** What an agent runs on. `model` is the full name that the engine has for it. */
export type Choice = { model: string; effort?: string };
/** A model that the engine can run agents on. `aka`: shorter names for it. `efforts`: how much it can put into thinking, and `usual` is what it does by itself. `old`: works, but is not offered. */
export type Model = { name: string; label: string; aka: string[]; efforts: string[]; usual?: string; old?: boolean };
/** What the person set about models: for everyone, for a role, and which ones the coordinator may use. Without that last one it can use any. */
export type Wishes = { all?: Choice; roles: Record<Role, Choice>; may?: string[] };

export interface Engine {
  /** `on`: the model for it. Without that, the engine uses its own default. */
  start(a: { agent: string; role: Role; repo: string; branch: string; base: string; message: string; on?: Choice }): Promise<string>;
  /** Optional: the models that agents can run on. Without it, or when it is empty, only the person can choose one. */
  models?(): Promise<Model[]>;
  /** Deliver a message. The runner only calls this when the session is idle. */
  wake(session: string, text: string): Promise<void>;
  status(session: string): Promise<SessionStatus>;
  link(session: string): Promise<string>;
  /** False when the engine can tell that a program, not the person, sent this prompt. */
  typed?(prompt: string): boolean;
  /** Optional: take a session out of the person's sight while its agent rests, or for good when its work is over.
   *  False when that is not possible now, because it is busy or the person has not allowed it. */
  tidy?(session: string, over: boolean): Promise<boolean>;
  /** Optional: this session's turn is about to end, and the person does not need to hear about it. */
  hush?(session: string): Promise<void>;
  /** Optional: tells the person which page to open to give this program more access to the engine. The page leads back to `back`, with an answer for `connected`. */
  connect?(back: string): Promise<string>;
  connected?(answer: URLSearchParams): Promise<string>;
  /** Optional: what the engine needs before it can start agents in this repo. Runs at every start, and says what the person should know. */
  prepare?(repo: string): Promise<string | undefined>;
  /** Optional: something the person can do to make this work better. */
  advice?(): string | undefined;
  /** Optional: an engine without it is stopped by never waking the agent again. */
  stop?(session: string): Promise<void>;
}

/** The kind of work an agent does. Every team has these five, and the coordinator can make more for its project, which work like a researcher or an engineer.
 *  coordinator: takes the goal from the person, briefs the others, and says when it is met.
 *  researcher: finds things out. engineer: builds, checks its own work and brings it into the branch it is for.
 *  verifier: checks one finished piece, knowing nothing of its history, and then stops.
 *  checker: follows one agent of any role but verifier as it works, and can only send it notes. */
export type Role = string;
/** A role that was made for this project. `text` is what its agents are told about their work, and `by` is who wrote that. */
export type Made = { name: Role; text: string; by: string };
export type TaskState = "ready" | "working" | "blocked" | "review" | "done" | "canceled";

/** The record of one brief: what someone asked for, who has it, and how it went. */
export type Task = {
  id: number;
  title: string;
  body: string;
  state: TaskState;
  /** The kind of agent it is for. */
  role: Role;
  /** Who wrote the brief. Questions, blockers and the result go back to them. */
  created_by: string;
  /** Set when it has to be one particular agent, such as whoever has to fix its own work. */
  assignee: string | null;
  /** The verifier that has it, or "you" when the person checks it. */
  reviewer: string | null;
  holder: string | null;
  /** True when someone else checks it before it counts as done, because whoever wrote the brief or did the work asked for that. */
  verify: boolean;
  needs: number[];
  /** Paths this task may change. When two tasks share one, both agents are told. */
  files: string[];
  evidence: string;
  note: string;
  commit_id: string;
  /** Where the branch it goes into was when this was handed in, so that base to commit_id is the whole change. For a verifier, the commit to look at. */
  base: string;
  /** The branch it is worked on in. */
  branch: string;
  /** The branch that the finished work goes into. Empty: the goal's own one. */
  target: string;
  /** The commit that a verifier or the person passed, and what they said. */
  passed: string;
  verdict: string;
  /** The commit that last failed, so the verifier can look at what changed since. */
  sent_back: string;
  attempts: number;
};

export type Agent = {
  name: string;
  role: Role;
  /** For a checker: the agent it follows. */
  watches: string | null;
  session: string | null;
  workdir: string | null;
  /** new: no session yet. checking: started, guardrails not proven. active: may work. */
  state: "new" | "checking" | "active" | "unguarded" | "failed" | "stopped";
};

export type Limits = {
  /** Agents that do the work at one time: all but the coordinator, checkers and verifiers. How many there really are is up to the coordinator, so this is only a ceiling. */
  max_working: number;
  /** All agents at one time, counting checkers and verifiers. */
  max_agents: number;
  /** Open briefs that anyone but the coordinator may have written. The coordinator has no cap. */
  open_briefs_per_agent: number;
  /** Agent posts in one thread since a person last posted there. */
  replies_without_you: number;
  /** How long a thread that reached this rests. What is said in it meanwhile arrives afterwards. */
  thread_rest_hours: number;
  wakes_per_hour: number;
  /** Hours the team may run on one goal before it pauses and asks. */
  hours_per_goal: number;
  /** Failed checks before whoever wrote the brief has to decide. */
  review_attempts: number;
  /** Steps an agent takes before its checker looks again. It also looks whenever the agent stops. */
  steps_per_look: number;
  /** How long work that is handed in waits, at most, for its checker to read the last steps. 0: not at all. */
  seconds_for_checker: number;
  /** Notes in the team's memory. Every new agent reads all of them. */
  memory_notes: number;
};

/** How many can do the work at one time, beside the coordinator, its checker and a verifier. Each brings a checker. */
export const mostOf = (l: Limits) => Math.min(l.max_working, Math.floor((l.max_agents - 3) / 2));

export const DEFAULT_LIMITS: Limits = {
  max_working: 20,
  max_agents: 60, // 20 at work, a checker for each, the coordinator and its checker, and 18 verifiers
  open_briefs_per_agent: 20,
  replies_without_you: 50,
  thread_rest_hours: 1,
  wakes_per_hour: 200,
  hours_per_goal: 24,
  review_attempts: 3,
  steps_per_look: 5,
  seconds_for_checker: 180,
  memory_notes: 40,
};
