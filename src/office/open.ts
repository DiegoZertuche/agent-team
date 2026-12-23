import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, openSync, readdirSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { join } from "node:path";
import { home } from "../project.ts";
import { phoneOff } from "./phone.ts";
import { officeFile, record } from "./record.ts";

/** Changes with the code of the office, so an older one that still runs is replaced. */
export function build() {
  const h = createHash("sha256"); for (const f of readdirSync(import.meta.dirname).filter((f) => /\.\w+$/.test(f)).sort()) h.update(readFileSync(join(import.meta.dirname, f)));
  return h.digest("hex").slice(0, 12);
}
async function ask(path: string): Promise<any> {
  const { key, port } = record(); if (!key) throw new Error("the office was never open");
  const r = await fetch(`http://127.0.0.1:${port}${path}`, { method: "POST", headers: { "x-office-key": key }, body: "{}", signal: AbortSignal.timeout(5000) });
  if (!r.ok) throw new Error(`the office said ${r.status}`); // something else has that port now
  return { ...await r.json() as object, port };
}
const running = () => ask("/ping").then((r) => (r.build ? r : undefined), () => undefined); // another program may answer there too
const until = async (f: () => Promise<boolean>) => { for (let i = 0; i < 100; i++) { if (await f()) return true; await new Promise((r) => setTimeout(r, 100)); } return false; };

/** Start the office if it is not open, and give a link that signs a browser in. */
export async function openOffice(): Promise<string> {
  let now = await running();
  if (now && now.build !== build()) { await ask("/stop"); await until(async () => !(await running())); now = undefined; }
  if (!now) {
    mkdirSync(home(), { recursive: true, mode: 0o700 }); const file = join(home(), "office.log"), log = openSync(file, "a", 0o600);
    spawn(realpathSync(process.execPath), ["--no-warnings", join(import.meta.dirname, "main.ts")], { detached: true, stdio: ["ignore", log, log], cwd: home() }).unref();
    if (!(await until(async () => !!(await running())))) throw new Error(`the office did not open:\n${readFileSync(file, "utf8").trim().split("\n").slice(-8).join("\n")}\n(${file})`);
  }
  const { code, port } = await ask("/code"); return `http://127.0.0.1:${port}/#${code}`;
}
/** Close it, take the phone's address away, and sign every browser out. */
export async function closeOffice() {
  const open = !!(await running()), { phone } = record(), left = await phoneOff().then(() => "", (e) => e.message); if (open) await ask("/stop"); rmSync(officeFile(), { force: true });
  if (left) throw new Error(`the office is closed, but Tailscale still has its address for your phone. Take it away with \`tailscale serve --https=${phone!.port} off\`. ${left}`);
  return open;
}
