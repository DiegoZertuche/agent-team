import { randomBytes, timingSafeEqual } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { createServer, type ServerResponse } from "node:http";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { call } from "../client.ts";
import { Store } from "../core/store.ts";
import { home } from "../project.ts";
import { look, type Look } from "./look.ts";

export type Room = Look & { id: string; name: string; up: boolean };

/** What the person can do from the page, and what each of these takes. */
const ACTS: Record<string, string[]> = { answer: ["id", "text"], tell: ["agent", "text"], goal: ["text"], open: ["agent"], retry: ["agent"], pause: [], resume: [] };
const FILES: Record<string, [string, string]> = {
  "/": ["page.html", "text/html; charset=utf-8"], "/office.css": ["office.css", "text/css; charset=utf-8"], "/office.js": ["office.js", "text/javascript; charset=utf-8"], "/places.js": ["places.js", "text/javascript; charset=utf-8"], "/icon.png": ["icon.png", "image/png"],
  ...Object.fromEntries(readdirSync(join(import.meta.dirname, "fonts")).filter((f) => f.endsWith(".woff2")).map((f) => [`/fonts/${f}`, [`fonts/${f}`, "font/woff2"]])),
};
/** The page shows text that agents wrote, and some of that comes from the web. So it may run and load only what is served here. */
const CSP = "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; font-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
const LINK_LASTS = 5 * 60_000;

const projects = () => join(home(), "projects");
/** Every team on this computer that was not stopped by its person. */
const teams = () => (existsSync(projects()) ? readdirSync(projects()).filter((id) => existsSync(join(projects(), id, "port"))).sort() : []);

async function room(id: string): Promise<Room> {
  const dir = join(projects(), id), name = id.replace(/-[0-9a-f]{8}$/, "");
  const up = await fetch(`http://127.0.0.1:${readFileSync(join(dir, "port"), "utf8")}/`, { signal: AbortSignal.timeout(1000) }).then((r) => { void r.body?.cancel(); return true; }, (e) => e.name === "TimeoutError"); // busy is not gone
  try { const s = new Store(join(dir, "team.db"), true); try { return { id, name, up, ...look(s) }; } finally { s.close(); } }
  catch (e) { return { id, name, up, goal: null, goal_state: "none", paused: false, branch: "", asks: [], posts: [], done: 0, total: 0, report: "", agents: [], tasks: [], notes: [], problems: [`What this team keeps could not be read: ${(e as Error).message}`] }; }
}

/** One page for all teams on this computer. It reads what each team keeps, and hands what the person clicks to the team's own program. `phone` is the one other name it goes by. */
export function office(o: { key: string; build: string; stop: () => void; phone?: () => string | undefined }) {
  const codes = new Map<string, number>();
  const knows = (given: unknown) => { const a = Buffer.from(String(given ?? "")), b = Buffer.from(o.key); return a.length === b.length && timingSafeEqual(a, b); };
  const send = (res: ServerResponse, code: number, type: string, body: string | Buffer) => { const zip = body.length > 2000 && !/^(image|font)/.test(type) && /\bgzip\b/.test(String(res.req.headers["accept-encoding"])); res.writeHead(code, { ...(zip && { "content-encoding": "gzip" }), "content-type": type, "content-security-policy": CSP, "x-content-type-options": "nosniff", "referrer-policy": "no-referrer", "cache-control": "no-store" }); res.end(zip ? gzipSync(body) : body); };
  const say = (res: ServerResponse, code: number, body: object) => send(res, code, "application/json", JSON.stringify(body));

  async function answer(path: string, b: any): Promise<[number, object]> {
    if (path === "/state") return [200, { rooms: await Promise.all(teams().map(room)) }];
    if (path === "/ping") return [200, { build: o.build }];
    if (path === "/code") { const code = randomBytes(24).toString("base64url"); codes.set(code, Date.now() + LINK_LASTS); return [200, { code }]; }
    if (path === "/stop") { o.stop(); return [200, {}]; }
    if (path !== "/do") return [404, { error: "there is nothing here" }];
    const takes = Object.hasOwn(ACTS, b.cmd) && ACTS[b.cmd];
    if (!takes || !teams().includes(b.room)) return [400, { error: "the office cannot do that" }];
    const dir = join(projects(), b.room);
    try { return [200, { text: await call("/rpc", dir, { key: readFileSync(join(dir, "person.key"), "utf8").trim(), cmd: b.cmd, args: Object.fromEntries(takes.map((k) => [k, b.args?.[k]])) }) }]; }
    catch (e) { return [409, { error: (e as Error).message }]; }
  }

  return createServer((req, res) => {
    const host = req.headers.host ?? "", phone = !!host && host === o.phone?.(), again = `run \`team office${phone ? " --phone" : ""}\` for a`;
    if (!phone && !/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(host)) return say(res, 403, { error: "not allowed" }); // another name that was pointed at this computer
    const file = req.method === "GET" && Object.hasOwn(FILES, req.url!) && FILES[req.url!];
    if (file) return send(res, 200, file[1], readFileSync(join(import.meta.dirname, file[0])));
    if (req.method !== "POST") return say(res, 404, { error: "there is nothing here" });
    let s = ""; req.setEncoding("utf8"); req.on("data", (d) => { s += d; if (s.length > 1 << 20) req.destroy(); });
    req.on("end", async () => {
      try {
        const b = JSON.parse(s || "{}");
        if (req.url === "/sign-in") { const until = codes.get(b.code) ?? 0; codes.delete(b.code); return until > Date.now() ? say(res, 200, { key: o.key }) : say(res, 401, { error: `this link was used before, or is too old: ${again} new one` }); }
        // The key is in a header of its own and not in a cookie, so a page from somewhere else cannot send it along.
        if (!knows(req.headers["x-office-key"])) return say(res, 401, { error: `${again} link` });
        say(res, ...await answer(req.url!, b));
      } catch (e) { say(res, 500, { error: (e as Error).message }); }
    });
  });
}
