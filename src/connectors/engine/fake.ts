import type { Choice, Engine, Role, SessionStatus } from "../../core/types.ts";

/** Sessions that only record what they were sent. A test decides when each one is busy, idle or dead. */
export class FakeEngine implements Engine {
  sessions = new Map<string, { agent: string; role?: Role; base?: string; branch: string; on?: Choice; inbox: string[]; status: SessionStatus }>();
  /** Lets a test act as the agent: called with every message after the session has gone busy. */
  onMessage: (agent: string, text: string) => Promise<void> | void = () => {};
  workdir: (agent: string) => string | undefined = () => undefined;
  typed?: (prompt: string) => boolean;
  tidied: string[] = [];
  /** Says no until a test switches it on, like an engine that the person has not approved yet. */
  tidies = false;
  async tidy(id: string, over: boolean) { const { agent, status } = this.sessions.get(id)!, can = this.tidies && status.state === "idle"; if (can) this.tidied.push(`${agent} ${over ? "over" : "resting"}`); return can; }
  hushed: string[] = [];
  hush?: (id: string) => Promise<void> = async (id) => { this.hushed.push(this.sessions.get(id)!.agent); };
  async start(a: { agent: string; role?: Role; base?: string; branch: string; on?: Choice; message: string }) {
    const id = `s-${a.agent}-${this.sessions.size + 1}`;
    this.sessions.set(id, { agent: a.agent, role: a.role, base: a.base, branch: a.branch, on: a.on, inbox: [], status: { state: "idle", workdir: this.workdir(a.agent) } });
    await this.wake(id, a.message);
    return id;
  }
  async wake(id: string, text: string) { const s = this.sessions.get(id)!; s.inbox.push(text); await this.onMessage(s.agent, text); }
  async status(id: string) { return { ...this.sessions.get(id)!.status }; }
  async link(id: string) { return `fake://${id}`; }
  of(agent: string) { return [...this.sessions.values()].filter((s) => s.agent === agent).at(-1)!; }
}
