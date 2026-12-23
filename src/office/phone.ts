import { execFile, spawn } from "node:child_process";
import { keep, record, type Phone } from "./record.ts";

/* The office listens on this computer only. For a phone, Tailscale gives it an address that only the person's own devices can reach.
   Whatever else is shared through Tailscale here is someone else's business: only the address that was made here is ever changed. */

/** The command is not always where the terminal looks. The app from the App Store keeps it inside. */
const PLACES = process.env.TEAM_TAILSCALE ? [process.env.TEAM_TAILSCALE] : ["tailscale", "/Applications/Tailscale.app/Contents/MacOS/Tailscale", "/opt/homebrew/bin/tailscale", "/usr/local/bin/tailscale"];
const env = { ...process.env, TAILSCALE_BE_CLI: "1" }, FIRST = 4870;

async function run(...args: string[]) {
  for (const bin of PLACES) {
    const r = await new Promise<{ out: string; gone?: boolean; bad?: string }>((ok) => execFile(bin, args, { encoding: "utf8", env, timeout: 15_000, maxBuffer: 1 << 26 }, (e, out, err) => ok({ out, gone: (e as NodeJS.ErrnoException | null)?.code === "ENOENT", bad: e ? err.trim() || e.message : undefined })));
    if (!r.gone) { if (r.bad) throw new Error(`Tailscale said: ${r.bad}`); return { bin, out: r.out }; }
  }
  throw Object.assign(new Error("to open the office on your phone you need Tailscale. It connects your own devices to each other, and nobody else can come in. Install it on this computer and on your phone, and sign in to both with the same account:\n\n  https://tailscale.com/download\n\nThen run `team office --phone` again"), { missing: true });
}

/** Everything that is shared through Tailscale on this computer. */
async function shares() {
  const c = JSON.parse((await run("serve", "status", "--json")).out || "{}") ?? {}, all: any[] = [c, ...Object.values(c.Foreground ?? {})];
  return { ports: new Set(all.flatMap((x) => Object.keys(x?.TCP ?? {}).map(Number))), web: Object.assign({}, ...all.map((x) => x?.Web)) as { [host: string]: { Handlers?: { [path: string]: { Proxy?: string } } } } };
}
const leads = (now: Awaited<ReturnType<typeof shares>>, p: Phone) => now.web[p.host]?.Handlers?.["/"]?.Proxy === `http://127.0.0.1:${p.to}`;

/** This computer's name in Tailscale, and whether there is a phone too. */
export async function tailnet() {
  const s = await run("status", "--json").then((r) => JSON.parse(r.out), (e) => { if (e.missing) throw e; return {}; });
  if (s.BackendState !== "Running") throw new Error("Tailscale is installed here, but it is not on. Open it, sign in, and run `team office --phone` again");
  const name = String(s.Self?.DNSName ?? "").replace(/\.$/, ""); if (!name) throw new Error("this computer has no name in Tailscale. Turn on MagicDNS at https://login.tailscale.com/admin/dns, and run `team office --phone` again");
  return { name, phones: Object.values<any>(s.Peer ?? {}).some((p) => /^(ios|android)$/i.test(p.OS)) };
}

/** The first time, Tailscale may print a page where the person has to agree, and wait for that. So whatever it says is passed on when it takes long. */
async function share(p: Phone, say: (text: string) => void) {
  const { bin } = await run("serve", "status", "--json"), q = spawn(bin, ["serve", "--bg", `--https=${p.port}`, `http://127.0.0.1:${p.to}`], { env, stdio: ["ignore", "pipe", "pipe"] }); let said = "", slow = false;
  for (const s of [q.stdout, q.stderr]) s.setEncoding("utf8").on("data", (d: string) => { said += d; if (slow) say(d); });
  const late = setTimeout(() => { slow = true; say(`${said}\nThis goes on by itself when you have done that.\n`); }, 2500);
  await new Promise<void>((ok, bad) => { q.once("error", bad); q.once("close", () => ok()); }).finally(() => clearTimeout(late));
  if (!leads(await shares(), p)) throw new Error(`Tailscale did not set up an address for your phone. It said:\n\n${said.trim()}`);
}

/** Make sure that the phone's address leads to the office at this port. It stays the same from one time to the next. */
export async function phoneOn(to: number, name: string, say: (text: string) => void): Promise<Phone> {
  const was = record().phone, now = await shares(), mine = was && leads(now, was) ? was : undefined; let port = mine?.port ?? FIRST; if (!mine) while (now.ports.has(port)) port++;
  const p: Phone = { host: `${name}:${port}`, port, to }; if (mine?.host === p.host && mine.to === to) return p;
  keep({ phone: p }); try { await share(p, say); } catch (e) { keep({ phone: undefined }); throw e; }
  return p;
}
/** Take the phone's address away. False when there was none. */
export async function phoneOff(): Promise<boolean> {
  const p = record().phone; if (!p) return false;
  if (leads(await shares(), p)) await run("serve", `--https=${p.port}`, "off"); keep({ phone: undefined }); return true;
}
