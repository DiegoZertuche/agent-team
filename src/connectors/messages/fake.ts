import type { Messages, Post } from "../../core/types.ts";

/** An in-memory board for tests. `person()` posts the way a signed-in person would. */
export class FakeMessages implements Messages {
  posts: Post[] = [];
  members = new Set<string>();
  down = false;
  async setup(agents: string[]) { for (const a of agents) this.members.add(a); }
  async post(agent: string, text: string, thread?: string) {
    if (this.down) throw new Error("the board is down");
    if (agent !== "runner" && !this.members.has(agent)) throw new Error(`${agent} has no login`);
    return this.write(agent, false, text, thread);
  }
  person(text: string, thread?: string) { return this.write("you", true, text, thread); }
  private write(author: string, person: boolean, text: string, thread?: string) {
    const id = `m${this.posts.length + 1}`;
    this.posts.push({ id, thread: thread ?? id, author, person, text, mentions: [...text.matchAll(/@([a-z][a-z0-9-]*)/g)].map((m) => m[1]) });
    return { id, thread: thread ?? id };
  }
  async read(thread?: string) { return this.posts.filter((p) => (thread ? p.thread === thread : p.thread === p.id)); }
  async since(bookmark: string | null) {
    if (this.down) throw new Error("the board is down");
    return { posts: bookmark === null ? [] : this.posts.slice(Number(bookmark)), bookmark: String(this.posts.length) };
  }
}
