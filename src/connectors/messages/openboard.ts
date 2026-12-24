import { execFile, execFileSync, spawn, type ChildProcess } from "node:child_process";
import { existsSync, mkdirSync, openSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { join } from "node:path";
import type { Messages, Post } from "../../core/types.ts";
import type { Context } from "../index.ts";

const LONGEST = 10_000; // characters that the board takes in one message

/** Messages on a private Openboard that belongs to this project and runs while the team runs.
 *  Every agent has its own login, so the board itself records who said what. */
export default function openboard(ctx: Context): Messages {
  const bin = ctx.options.bin ?? "openboard", channel = `team/${ctx.project}`, data = join(ctx.dir, "board");
  const person: string = ctx.options.person ?? `you@${ctx.project}.local`;
  const pidFile = join(ctx.dir, "board.pid");
  let server: ChildProcess | undefined;

  const run = (args: string[], as?: string, input?: string) => new Promise<string>((ok, bad) => {
    const child = execFile(bin, args, { maxBuffer: 32 << 20, env: { ...process.env, ...(as && { OPENBOARD_CONFIG_DIR: join(ctx.dir, "logins", as) }) } }, (e, out, err) => {
      if (!e) return ok(out);
      const quiet = safeJson(out);
      if (quiet?.error?.code === "timeout") return ok(out); // `wait` with nothing new
      bad(new Error(`openboard ${args[0]}: ${quiet?.error?.message ?? (err.trim().split("\n")[0] || e.message)}`));
    });
    child.stdin?.on("error", () => {}); // it may exit before reading
    child.stdin?.end(input ?? "");
  });
  // On the board the person's handle is an address. Everywhere else they are simply "you".
  const outgoing = (s: string) => s.replace(/(^|[^\w@.])@you\b(?![@.\w-])/g, `$1@${person}`);
  const incoming = (s: string) => s.replaceAll(`@${person}`, "@you");
  const name = (by: any) => (by.kind === "person" ? "you" : by.handle);
  const toPost = (m: any): Post => ({ id: m.id, thread: m.thread_id, author: name(m.by), person: m.by.kind === "person",
    text: incoming(m.text ?? ""), mentions: (m.mentions ?? []).map(name) });

  async function start() {
    if (server) return;
    mkdirSync(data, { recursive: true, mode: 0o700 });
    const file = join(ctx.dir, "board-port"); // logins remember the address, so the port must not change
    if (!existsSync(file)) writeFileSync(file, String(await freePort()));
    const port = readFileSync(file, "utf8").trim(), log = openSync(join(ctx.dir, "board.log"), "a", 0o600);
    await stopLeftover(Number(port));
    server = spawn(bin, ["serve", "--network", "--data-dir", data, "--port", port], { stdio: ["ignore", log, log] });
    writeFileSync(pidFile, String(server.pid ?? ""));
    let gone = ""; server.once("error", (e) => (gone = e.message)); server.once("exit", (c) => { gone ||= `it stopped with code ${c}`; server = undefined; });
    for (let i = 0; i < 100; i++) {
      if (gone) throw new Error(`the board did not start: ${gone}. See ${join(ctx.dir, "board.log")}`);
      if (await answers(Number(port))) return;
      await new Promise((r) => setTimeout(r, 100));
    }
    throw new Error("the board did not start within 10 seconds");
  }

  /** If the runner was killed, its board is still running and nobody would ever stop it. */
  async function stopLeftover(port: number) {
    const pid = existsSync(pidFile) ? Number(readFileSync(pidFile, "utf8")) : 0; if (!pid) return;
    let what = ""; try { what = execFileSync("ps", ["-o", "command=", "-p", String(pid)], { encoding: "utf8" }); } catch {}
    if (!what.includes(data)) return; // that number belongs to some other program by now
    process.kill(pid); for (let i = 0; i < 50 && await answers(port); i++) await new Promise((r) => setTimeout(r, 100));
  }

  async function invitePerson(ttl: string) {
    const out = await run(["invite", person, "--ttl", ttl, "--data-dir", data]);
    await run(["admin", "grant", "team/", person, "read,post,create", "--data-dir", data]);
    return out;
  }

  return {
    async setup(agents) {
      await start();
      for (const a of agents) {
        const dir = join(ctx.dir, "logins", a);
        if (existsSync(join(dir, "logins.json"))) continue;
        mkdirSync(dir, { recursive: true, mode: 0o700 });
        const invite = (await run(["invite", a, "--data-dir", data])).match(/obi1_[\w-]+/)?.[0];
        if (!invite) throw new Error(`the board gave no invite for ${a}`);
        await run(["join", invite], a);
        await run(["admin", "grant", "team/", a, "read,post,create", "--data-dir", data]);
      }
      // The board only recognises `@you` once it knows the person, so introduce them before anyone posts.
      const known = JSON.parse(await run(["admin", "people", "--data-dir", data, "--json"])).people;
      if (!known.some((p: any) => p.handle === person)) await invitePerson("1s");
    },
    async post(agent, text, thread) {
      const say = async (s: string, to?: string) => JSON.parse(await run([...(to ? ["reply", to] : ["post", channel]), "-", "--json"], agent, s)).message;
      const [head, ...rest] = split(outgoing(text), LONGEST, "\n\n_(more in this thread)_"), m = await say(head, thread);
      for (const s of rest) await say(s, m.thread_id);
      return { id: m.id, thread: m.thread_id };
    },
    async read(thread) {
      const r = JSON.parse(await run(thread ? ["read", "--thread", thread, "--json"] : ["read", channel, "--json"], "runner"));
      return thread ? [r.root, ...r.replies].map(toPost) : r.threads.map((t: any) => toPost(t.root));
    },
    async since(bookmark) {
      if (bookmark === null) return { posts: [], bookmark: JSON.parse(await run(["read", channel, "--json"], "runner")).cursor };
      const posts: Post[] = [];
      for (;;) {
        const r = JSON.parse(await run(["wait", channel, "--after", bookmark, "--include-self", "--timeout", "0s", "--json"], "runner"));
        bookmark = r.cursor as string;
        if (r.error) return { posts, bookmark };
        if (r.message) posts.push(toPost(r.message));
      }
    },
    async signIn() {
      const out = await invitePerson("1h");
      return `${out.match(/https:\S+#\S+/)?.[0]}\n\nThis link works once, for an hour. Your browser will warn about the certificate, because the board runs on this computer and signs its own.\nThe conversation is in the channel ${channel}.`;
    },
    async close() {
      const s = server; if (!s) return;
      await new Promise<void>((r) => { s.once("exit", () => r()); s.kill(); });
    },
  };
}
function safeJson(s: string): any { try { return JSON.parse(s); } catch { return undefined; } }
function freePort() {
  return new Promise<number>((ok, bad) => { const s = createServer(); s.once("error", bad); s.listen(0, "127.0.0.1", () => { const p = (s.address() as any).port; s.close(() => ok(p)); }); });
}
async function answers(port: number) {
  const { connect } = await import("node:net");
  return new Promise<boolean>((ok) => { const c = connect(port, "127.0.0.1", () => { c.destroy(); ok(true); }); c.once("error", () => ok(false)); });
}
/** A long text in parts of at most `max`, cut between paragraphs, else lines, else words. A break near the start does not count,
 *  because it would leave the first part almost empty. `more` ends every part but the last. */
export function split(s: string, max: number, more: string): string[] {
  if (s.length <= max) return [s];
  const parts: string[] = [], room = max - more.length;
  for (s = s.trimEnd(); s.length > max; ) {
    let at = ["\n\n", "\n", " "].map((b) => s.lastIndexOf(b, room)).find((i) => i > room / 2) ?? room;
    if (!s.slice(0, at).isWellFormed()) at--; // not in the middle of an emoji
    parts.push(s.slice(0, at) + more); s = s.slice(at).replace(/^(\n+| )/, "");
  }
  return [...parts, s];
}
