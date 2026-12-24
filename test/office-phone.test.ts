import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createServer, request } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ownPort } from "./port.ts";

const NAME = "my-mac.tail1234.ts.net", OTHERS = { TCP: { 443: { HTTPS: true }, 4870: { HTTPS: true } }, Web: { [`${NAME}:443`]: { Handlers: { "/": { Proxy: "http://127.0.0.1:4300" } } }, [`${NAME}:4870`]: { Handlers: { "/": { Proxy: "http://127.0.0.1:3773" } } } } };
/** A stand-in for `tailscale` that keeps what is shared in a file, and answers like Tailscale 1.102 does. */
const FAKE = `
const fs = require("fs"), dir = __dirname, a = process.argv.slice(2), read = (f) => JSON.parse(fs.readFileSync(dir + "/" + f, "utf8")), mode = fs.existsSync(dir + "/mode") ? fs.readFileSync(dir + "/mode", "utf8") : "";
fs.appendFileSync(dir + "/calls", a.join(" ") + "\\n");
if (mode === "dead") { console.error("failed to connect to local Tailscale service; is Tailscale running?"); process.exit(1); }
if (a[0] === "status") return console.log(JSON.stringify(read("status.json")));
if (a[1] === "status") return console.log(JSON.stringify(read("serve.json")));
const port = a.find((x) => x.startsWith("--https=")).slice(8), c = read("serve.json"), host = read("status.json").Self.DNSName.slice(0, -1) + ":" + port;
const save = () => fs.writeFileSync(dir + "/serve.json", JSON.stringify(c));
if (a.at(-1) === "off") { if (!c.TCP?.[port]) { console.error("error: failed to remove web serve: handler does not exist"); process.exit(1); } delete c.TCP[port]; delete c.Web[host]; return save(); }
const add = () => { (c.TCP ??= {})[port] = { HTTPS: true }; (c.Web ??= {})[host] = { Handlers: { "/": { Proxy: a.at(-1) } } }; save(); console.log("Available within your tailnet:"); };
if (mode === "") return add();
console.log("Serve is not enabled on your tailnet.\\nTo enable, visit:\\n\\n         https://login.tailscale.com/f/serve?node=n1\\n");
if (mode === "wait") { const t = setInterval(() => { if (fs.existsSync(dir + "/enabled")) { clearInterval(t); console.log("Success."); add(); } }, 50); }
`;
function setUp(t: { after(f: () => Promise<void>): void }) {
  const home = mkdtempSync(join(tmpdir(), "team-phone-")), bin = join(home, "tailscale.cjs"), file = join(home, "office.json"), put = (f: string, x: unknown) => writeFileSync(join(home, f), typeof x === "string" ? x : JSON.stringify(x));
  put("tailscale.cjs", `#!${process.execPath}\n${FAKE}`); chmodSync(bin, 0o755); put("serve.json", OTHERS); const status = { BackendState: "Running", Self: { DNSName: `${NAME}.` }, Peer: { k1: { OS: "iOS" }, k2: { OS: "linux" } } }; put("status.json", status);
  const team = (a: string[], env: object = {}, heard?: (s: string) => void) => new Promise<{ code: number; out: string; err: string }>((ok) => { const p = execFile(join(import.meta.dirname, "../bin/team"), a, { encoding: "utf8", cwd: home, env: { ...process.env, AGENT_TEAM_HOME: home, TEAM_NODE: process.execPath, TEAM_KEY: "", CLAUDECODE: "", TEAM_TAILSCALE: bin, ...env } }, (e, out, err) => ok({ code: e ? 1 : 0, out, err })); if (heard) p.stderr!.on("data", heard); });
  t.after(async () => { put("mode", ""); await team(["office", "stop"]); rmSync(home, { recursive: true, force: true }); });
  const shared = () => JSON.parse(readFileSync(join(home, "serve.json"), "utf8")), kept = () => JSON.parse(readFileSync(file, "utf8"));
  /** What the phone gets, which reaches the office through Tailscale with the name it asked for. */
  const phone = (path: string, body?: object, host = `${NAME}:4871`, key = "") => new Promise<any>((ok, bad) => { const q = request({ host: "127.0.0.1", port: kept().port, path, method: body ? "POST" : "GET", headers: { host, "x-office-key": key } }, (r) => { let s = ""; r.on("data", (d) => (s += d)); r.on("end", () => ok({ status: r.statusCode, ...(body ? JSON.parse(s) : { text: s }) })); }); q.on("error", bad); q.end(body && JSON.stringify(body)); });
  return { home, file, team, put, status, shared, kept, phone, calls: () => (existsSync(join(home, "calls")) ? readFileSync(join(home, "calls"), "utf8").trim().split("\n") : []) };
}
const linkIn = (out: string) => new URL(out.match(/https:\/\/\S+#\S+/)![0]);

describe("the office on a phone", { concurrency: 4 }, () => {
test("`team office --phone` gives the phone an address of its own, and takes only that away again", { timeout: 60_000 }, async (t) => {
  const o = setUp(t), a = await o.team(["office", "--phone"]); assert.equal(a.code, 0, a.err); const link = linkIn(a.out); assert.equal(link.origin, `https://${NAME}:4871`); // 4870 is shared already, for something else
  assert.deepEqual(o.shared(), { TCP: { ...OTHERS.TCP, 4871: { HTTPS: true } }, Web: { ...OTHERS.Web, [`${NAME}:4871`]: { Handlers: { "/": { Proxy: `http://127.0.0.1:${o.kept().port}` } } } } });
  assert.match((await o.phone("/")).text, /<canvas/); assert.equal((await o.phone("/state", {})).status, 401); const { key } = await o.phone("/sign-in", { code: link.hash.slice(1) }); assert.deepEqual((await o.phone("/state", {}, undefined, key)).rooms, []);
  const twice = await o.phone("/sign-in", { code: link.hash.slice(1) }); assert.equal(twice.status, 401); assert.match(twice.error, /team office --phone/);
  for (const host of [NAME, `${NAME}:443`, `${NAME}:48710`, `x${NAME}:4871`, "evil.example:4871"]) assert.equal((await o.phone("/", undefined, host)).status, 403, host);
  // Again: the same address, a new code, and nothing is set up twice.
  const n = o.calls().filter((c) => c.includes("--bg")).length, b = linkIn((await o.team(["office", "--phone"])).out); assert.equal(b.origin, link.origin); assert.notEqual(b.hash, link.hash); assert.equal(n, 1); assert.equal(o.calls().filter((c) => c.includes("--bg")).length, 1); assert.equal(statSync(o.file).mode & 0o077, 0);
  const off = await o.team(["office", "--phone", "off"]); assert.equal(off.code, 0, off.err); assert.deepEqual(o.shared(), OTHERS); assert.equal((await o.phone("/")).status, 403); assert.equal((await o.phone("/", undefined, "localhost")).status, 200); // the office itself stays open
  assert.match((await o.team(["office", "--phone", "off"])).out, /no address/); assert.ok(!o.calls().some((c) => /reset|funnel/.test(c)));
});
test("the phone's address goes on working when the office starts again, and goes when it is closed", { timeout: 60_000 }, async (t) => {
  const o = setUp(t), port = await ownPort(); o.put("office.json", { port }); const first = linkIn((await o.team(["office", "--phone"])).out), { key } = o.kept(), stop = async () => { await fetch(`http://127.0.0.1:${port}/stop`, { method: "POST", headers: { "x-office-key": key }, body: "{}" }); while (await fetch(`http://127.0.0.1:${port}/`).then(() => true, () => false)) await new Promise((r) => setTimeout(r, 50)); };
  await stop(); const c = await o.team(["office"]); assert.equal(c.code, 0, c.err); assert.equal(o.kept().port, port); assert.equal((await o.phone("/state", {}, first.host, key)).status, 200);
  // Its port was taken by something else in the meantime, so the address has to follow it.
  await stop(); const other = createServer((_, r) => r.end("{}")); await new Promise<void>((ok) => other.listen(port, "127.0.0.1", ok));
  try { const d = await o.team(["office"]); assert.equal(d.code, 0, d.err); const now = o.kept().port; assert.notEqual(now, port); assert.equal(o.shared().Web[first.host].Handlers["/"].Proxy, `http://127.0.0.1:${now}`); assert.equal((await o.phone("/state", {}, first.host, key)).status, 200); } finally { other.close(); other.closeAllConnections(); }
  assert.match((await o.team(["office", "stop"])).out, /closed/); assert.deepEqual(o.shared(), OTHERS); assert.equal(existsSync(o.file), false);
});
test("an address that someone else has set up in the meantime is left alone", { timeout: 60_000 }, async (t) => {
  const o = setUp(t); await o.team(["office", "--phone"]); const theirs = o.shared(); theirs.Web[`${NAME}:4871`].Handlers["/"].Proxy = "http://127.0.0.1:9"; o.put("serve.json", theirs);
  const again = linkIn((await o.team(["office", "--phone"])).out); assert.equal(again.port, "4872"); assert.equal(o.shared().Web[`${NAME}:4871`].Handlers["/"].Proxy, "http://127.0.0.1:9");
  await o.team(["office", "--phone", "off"]); assert.deepEqual(o.shared(), theirs);
  await o.team(["office", "--phone"]); const taken = o.shared(); taken.Web[`${NAME}:4872`].Handlers["/"].Proxy = "http://127.0.0.1:9"; o.put("serve.json", taken); await o.team(["office", "--phone", "off"]); assert.deepEqual(o.shared(), taken);
});
test("without Tailscale it says what to do, and changes nothing", { timeout: 60_000 }, async (t) => {
  const o = setUp(t), says = async (what: RegExp, env = {}) => { const r = await o.team(["office", "--phone"], env); assert.equal(r.code, 1); assert.match(r.err, what); assert.doesNotMatch(r.err, /\n\s+at /); assert.equal(existsSync(o.file), false); };
  await says(/tailscale\.com\/download[\s\S]*phone/, { TEAM_TAILSCALE: join(o.home, "nothing") });
  o.put("status.json", { BackendState: "NeedsLogin", Self: { DNSName: "" } }); await says(/not on/); o.put("status.json", { BackendState: "Running", Self: { DNSName: "" } }); await says(/MagicDNS/); o.put("mode", "dead"); await says(/not on/);
  assert.deepEqual(o.shared(), OTHERS); assert.equal((await o.team(["office"], { TEAM_TAILSCALE: join(o.home, "nothing") })).code, 0); // the office does not need it
});
test("when Tailscale first wants to be asked, the person sees its page, and it goes on by itself", { timeout: 60_000 }, async (t) => {
  const o = setUp(t); o.put("mode", "wait"); let heard = ""; const r = await o.team(["office", "--phone"], {}, (s) => { heard += s; if (/f\/serve\?node=n1/.test(heard)) o.put("enabled", ""); });
  assert.equal(r.code, 0, r.err); assert.match(r.err, /https:\/\/login\.tailscale\.com\/f\/serve\?node=n1/); assert.equal(linkIn(r.out).origin, `https://${NAME}:4871`);
});
test("when Tailscale sets nothing up, that is not called a success", { timeout: 60_000 }, async (t) => {
  const o = setUp(t); o.put("mode", "refuse"); const r = await o.team(["office", "--phone"]); assert.equal(r.code, 1); assert.match(r.err, /did not[\s\S]*https:\/\/login\.tailscale\.com\/f\/serve\?node=n1/); assert.equal(o.kept().phone, undefined);
});
test("it says so when there is no phone in the network yet", { timeout: 60_000 }, async (t) => {
  const o = setUp(t); assert.doesNotMatch((await o.team(["office", "--phone"])).out, /no phone/); o.put("status.json", { ...o.status, Peer: { k2: { OS: "linux" } } }); assert.match((await o.team(["office", "--phone"])).out, /no phone/);
});
test("an agent cannot open the office to a phone", { timeout: 60_000 }, async (t) => {
  const o = setUp(t); for (const env of [{ CLAUDECODE: "1" }, { TEAM_KEY: "engineer" }]) { const r = await o.team(["office", "--phone"], env); assert.equal(r.code, 1); assert.match(r.err, /inside an agent session/); } assert.deepEqual(o.calls(), []); assert.deepEqual(o.shared(), OTHERS);
});
});
