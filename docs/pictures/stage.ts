/** The real office page with teams that are made up, for the pictures in the README. */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Store } from "../../src/core/store.ts";
import { office } from "../../src/office/server.ts";
import { browser } from "../../test/browser.ts";

/** One made-up team. It writes what a real one would have written. */
export class Cast {
  private n = 0;
  readonly s: Store;
  constructor(dir: string, goal: string) {
    mkdirSync(dir, { recursive: true }); this.s = new Store(join(dir, "team.db"));
    this.s.set("goal", goal); this.s.set("goal_state", "active"); this.s.set("branch", "team/result"); this.join("coordinator");
  }
  /** An agent comes in, with its checker. A verifier has none. */
  join(...names: string[]) {
    for (const n of names) for (const [name, role, watches] of [[n, n.split("-")[0], null], ...(n.startsWith("verifier") ? [] : [[`${n}-checker`, "checker", n]])]) this.s.run("insert into agents(name,role,watches,key_hash,state) values(?,?,?,'x','active')", name, role, watches);
  }
  leave(...names: string[]) { for (const n of names) this.s.run("update agents set state='stopped' where name in (?,?)", n, `${n}-checker`); }
  busy(...names: string[]) { for (const n of names) this.s.set(`activity:${n}`, "busy"); }
  rests(...names: string[]) { for (const n of names) this.s.set(`activity:${n}`, "idle"); }
  brief(title: string, holder: string | null, o: { body?: string; state?: string; files?: string[] } = {}) {
    this.s.run("insert into tasks(title,body,state,role,created_by,holder,files) values(?,?,?,?,'coordinator',?,?)", title, o.body ?? "", o.state ?? "working", (holder ?? "engineer").split("-")[0], holder, JSON.stringify(o.files ?? []));
    return this.s.one("select max(id) id from tasks")!.id as number;
  }
  state(id: number, state: string, reviewer: string | null = null) { this.s.run("update tasks set state=?, reviewer=? where id=?", state, reviewer, id); }
  post(author: string, text: string, thread?: string) { const id = `p${++this.n}`; this.s.run("insert into posts values(?,?,?,?,?)", id, thread ?? id, author, text, Date.now()); return id; }
  ask(kind: string, text: string) { this.s.run("insert into asks(agent,text,thread,kind,at) values('coordinator',?,'t',?,?)", text, kind, Date.now()); }
  answered() { this.s.run("update asks set answer='approve' where answer is null"); }
  step(who: string, tool: string, input: object) { this.s.log(who, "action", { tool, input: JSON.stringify(input) }); }
}

/** A clock that only moves when it is told to, so that each picture shows exactly the moment that is wanted. */
const CLOCK = `(() => { let now = 1000, next = []; performance.now = () => now; window.requestAnimationFrame = (f) => { next.push(f); return next.length; };
  const later = setTimeout; window.setTimeout = (f, ms, ...a) => later(f, Math.min(ms, 80), ...a); // so that it looks for news right away
  let seed = 7; Math.random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  window.advance = (ms) => { now += ms; const l = next; next = []; for (const f of l) f(now); }; })()`;

export async function stage(o: { phone?: boolean; width?: number; height?: number; scale?: number } = {}) {
  const home = mkdtempSync(join(tmpdir(), "team-pictures-")), was = process.env.AGENT_TEAM_HOME, teams: Cast[] = []; process.env.AGENT_TEAM_HOME = home;
  const program = createServer((q, r) => { q.resume(); q.on("end", () => r.end(JSON.stringify({ text: "noted" }))); }); await new Promise<void>((ok) => program.listen(0, "127.0.0.1", ok));
  const web = office({ key: "k", build: "b", stop() {} }); await new Promise<void>((ok) => web.listen(0, "127.0.0.1", ok));
  const url = `http://127.0.0.1:${(web.address() as AddressInfo).port}/`, p = await browser({ lasts: 170_000, ...(o.phone && { phone: "phone.test" }) });
  await p.cdp("Emulation.setDeviceMetricsOverride", o.phone ? { width: 390, height: o.height ?? 844, deviceScaleFactor: 3, mobile: true } : { width: o.width ?? 1440, height: o.height ?? 1000, deviceScaleFactor: o.scale ?? 2, mobile: false });
  await p.cdp("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "no-preference" }] }); await p.first(CLOCK);
  const advance = async (ms: number, step = 40) => { for (let t = 0; t < ms; t += step) await p.js(`window.advance(${step})`); };
  return {
    p, advance,
    team(name: string, goal: string) {
      const dir = join(home, "projects", `${name}-00000000`), c = new Cast(dir, goal); writeFileSync(join(dir, "port"), String((program.address() as AddressInfo).port)); writeFileSync(join(dir, "person.key"), "k"); teams.push(c); return c;
    },
    async open() {
      const { code } = await (await fetch(url + "code", { method: "POST", headers: { "x-office-key": "k" }, body: "{}" })).json() as { code: string };
      await p.go(`${url}#${code}`); await p.until("document.querySelector('#roster button')"); await p.js("document.fonts.ready.then(() => 1)"); await advance(3000);
    },
    /** Wait until the page has read what is new. The clock stands still meanwhile. */
    async news() { await p.js("window.seen = 0; window.real ??= window.fetch; window.fetch = (...a) => window.real(...a).then((r) => { setTimeout(() => window.seen++, 60); return r; })"); await p.until("window.seen > 1"); },
    press: (inside: string, label: string) => p.js(`[...document.querySelectorAll(${JSON.stringify(inside + " button")})].find((b) => b.innerText.trim().startsWith(${JSON.stringify(label)})).click()`),
    /** One picture, of the whole window or of one part of the page. */
    async shot(part?: string, type: "png" | "jpeg" = "png"): Promise<Buffer> {
      const clip = part && await p.js(`(() => { const b = document.querySelector(${JSON.stringify(part)}).getBoundingClientRect(); return { x: b.x + scrollX, y: b.y + scrollY, width: b.width & ~3, height: b.height & ~3, scale: 1 }; })()`); // whole pixels at every scale in use, or the last line is half white
      return Buffer.from((await p.cdp("Page.captureScreenshot", { format: type, ...(clip && { clip, captureBeyondViewport: true }) })).result.data, "base64");
    },
    async close() {
      await p.close(); for (const c of teams) c.s.close(); for (const s of [web, program]) { s.close(); s.closeAllConnections(); }
      if (was === undefined) delete process.env.AGENT_TEAM_HOME; else process.env.AGENT_TEAM_HOME = was; rmSync(home, { recursive: true, force: true });
    },
  };
}
export type Stage = Awaited<ReturnType<typeof stage>>;
