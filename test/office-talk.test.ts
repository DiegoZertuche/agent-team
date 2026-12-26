import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Store } from "../src/core/store.ts";
import { office } from "../src/office/server.ts";
import { browser, CHROME } from "./browser.ts";

/** The office with one team, whose coordinator has done and said so much that its panel is several screens long. */
async function open(phone?: string) {
  const home = mkdtempSync(join(tmpdir(), "team-talk-")), was = process.env.AGENT_TEAM_HOME, dir = join(home, "projects/demo-12345678"); process.env.AGENT_TEAM_HOME = home; mkdirSync(dir, { recursive: true });
  const s = new Store(join(dir, "team.db")), got: any[] = [], team = createServer((q, r) => { let b = ""; q.on("data", (d) => (b += d)); q.on("end", () => { if (b) { const { cmd, args } = JSON.parse(b); got.push([cmd, args]); } r.end(JSON.stringify({ text: "noted" })); }); });
  await new Promise<void>((ok) => team.listen(0, "127.0.0.1", ok)); writeFileSync(join(dir, "port"), String((team.address() as AddressInfo).port)); writeFileSync(join(dir, "person.key"), "k");
  s.set("goal", "ship it"); s.set("goal_state", "active"); s.set("activity:coordinator", "busy"); for (const [n, w] of [["coordinator"], ["coordinator-checker", "coordinator"], ["engineer-1"]]) s.run("insert into agents(name,role,watches,key_hash,state) values(?,?,?,'x','active')", n, w ? "checker" : n.split("-")[0], w ?? null);
  let n = 0; const say = (author: string, text: string, thread = `t${n}`) => s.run("insert into posts values(?,?,?,?,?)", `p${++n}`, thread, author, text, Date.now());
  for (let i = 0; i < 8; i++) { s.log("coordinator", "action", { tool: "Bash", input: JSON.stringify({ description: `Looks at piece ${i} of the work, and at what is still to come` }) }); s.log("coordinator-checker", "note", { to: "coordinator", text: `note ${i} `.repeat(30) }); say("coordinator", `news ${i} `.repeat(40)); }
  const o = office({ key: "secret", build: "b", stop() {}, phone: () => phone && host }); await new Promise<void>((ok) => o.listen(0, "127.0.0.1", ok)); const host = `${phone ?? "127.0.0.1"}:${(o.address() as AddressInfo).port}`, p = await browser({ phone });
  if (!phone) await p.cdp("Emulation.setDeviceMetricsOverride", { width: 1440, height: 850, deviceScaleFactor: 1, mobile: false }); // a laptop
  const { code } = await (await fetch(`http://127.0.0.1:${host.split(":")[1]}/code`, { method: "POST", headers: { "x-office-key": "secret" }, body: "{}" })).json() as any; await p.go(`http://${host}/#${code}`); await p.until("document.querySelector('#roster button')");
  const box = "document.querySelector('#panel .talk textarea')", has = (text: string) => `document.querySelector("#panel").innerText.includes(${JSON.stringify(text)})`;
  return {
    s, p, got, say, box, has, press: (sel: string, text: string) => p.js(`[...document.querySelectorAll(${JSON.stringify(sel + " button")})].find((b) => b.innerText === ${JSON.stringify(text)}).click()`),
    /** Can the person see all of the field and its button, with nothing on top of them? */
    sees: () => p.js(`[...document.querySelectorAll("#panel .talk textarea, #panel .talk button")].map((el) => { const b = el.getBoundingClientRect(), on = (x, y) => document.elementFromPoint(x, y) === el; return on(b.left + 4, b.top + 4) && on(b.right - 4, b.bottom - 4); }).join()`),
    async end() { await p.close(); for (const x of [o, team]) { x.close(); x.closeAllConnections(); } s.close(); if (was === undefined) delete process.env.AGENT_TEAM_HOME; else process.env.AGENT_TEAM_HOME = was; rmSync(home, { recursive: true, force: true }); },
  };
}
const SKIP = { skip: !CHROME && "Chrome is not installed", timeout: 60_000 };

test("the field to write to an agent is in view as soon as it is chosen, and stays there", SKIP, async () => {
  const x = await open(), { p, s } = x; try {
    await x.press("#roster", "coordinator"); await p.until(x.has("news 7")); assert.ok(await p.js("document.querySelector('#panel').scrollHeight > 2 * document.querySelector('#panel').clientHeight")); assert.equal(await x.sees(), "true,true");
    await p.js("document.querySelector('#panel').scrollTop = 500"); assert.equal(await x.sees(), "true,true"); await p.js("document.querySelector('#panel').scrollTop = 1e6"); assert.equal(await x.sees(), "true,true");
    // Long questions of its own come first, and have a field for the answer. This one is for anything else.
    for (const q of ["which region?", "which size?"]) s.run("insert into asks(agent,text,thread,kind,at) values('coordinator',?,'t','question',1)", `${q} `.repeat(200)); await p.until(x.has("which size?")); await p.js("document.querySelector('#panel').scrollTop = 0"); assert.equal(await x.sees(), "true,true"); assert.match(await p.js(`${x.box}.placeholder`), /something else/i);
    await x.press("#roster", "coordinator-checker"); await p.until(x.has("follows coordinator")); assert.equal(await p.js(x.box), null); assert.deepEqual(p.problems, []); // a checker listens to nobody but the one it follows
  } finally { await x.end(); }
});
test("a message goes out with Enter, and the answer to it comes back in the same place", SKIP, async () => {
  const x = await open(), { p } = x; try {
    // From the front office and from the room, one click gets them to the field.
    await x.press("#panel", "Talk to the coordinator"); await p.until(x.has("news 7")); assert.equal(await p.js(`document.activeElement === ${x.box}`), true); await p.key("Escape"); await p.key("Escape"); await p.until(x.has("Front office"));
    await x.press("#panel", "Go in"); await p.until(x.has("Briefs")); await x.press("#panel", "Talk to the coordinator"); assert.equal(await p.js(`document.activeElement === ${x.box}`), true);
    const enter = async (modifiers = 0) => { for (const type of ["keyDown", "keyUp"]) await p.cdp("Input.dispatchKeyEvent", { type, key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, modifiers, ...(type === "keyDown" && { text: "\r" }) }); };
    await enter(); await p.type("why AWS?"); await enter(8); await p.type("And what does it cost?"); assert.deepEqual(x.got, []); await enter(); await p.until(x.has("noted")); assert.deepEqual(x.got, [["tell", { agent: "coordinator", text: "why AWS?\nAnd what does it cost?" }]]); assert.equal(await p.js(`${x.box}.value`), "");
    x.say("runner", "your person told coordinator: why AWS?", "mine"); x.say("runner", "your person told engineer-1: use tabs", "other"); x.say("coordinator", `Because it is there. ${"And more. ".repeat(100)}The end.`, "mine"); await p.until(x.has("The end."));
    assert.match(await p.js("document.querySelector('#panel').innerText"), /coordinator\s+Because it is there[\s\S]*The end\.\s+\d\d:\d\d you\s+why AWS\?/); assert.equal(await p.js(x.has("use tabs")), false); assert.equal(await p.js(x.has("your person told")), false);
    assert.ok(await p.js("(() => { const t = document.querySelector('#panel').innerText; return t.indexOf('The end.') < t.indexOf('Latest steps'); })()")); assert.deepEqual(p.problems, []);
  } finally { await x.end(); }
});
test("on a phone the field is in view too, and Enter starts a new line there", SKIP, async () => {
  const x = await open("my-mac.tail1234.example"), { p } = x, settled = () => p.until("(() => { const y = scrollY; return new Promise((ok) => setTimeout(() => ok(scrollY === y), 120)); })()"); try {
    await x.press("#roster", "coordinator"); await p.until(x.has("news 7")); await p.until("document.querySelector('#panel').getBoundingClientRect().top < 40"); await settled(); assert.equal(await x.sees(), "true,true");
    await p.js("scrollBy(0, 900)"); await settled(); assert.equal(await x.sees(), "true,true"); assert.equal(await p.js("document.documentElement.scrollWidth"), 390); assert.ok(await p.js(`parseFloat(getComputedStyle(${x.box}).fontSize)`) >= 16);
    await p.js(`${x.box}.focus()`); await p.type("one"); for (const type of ["keyDown", "keyUp"]) await p.cdp("Input.dispatchKeyEvent", { type, key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, ...(type === "keyDown" && { text: "\r" }) }); assert.deepEqual([x.got, await p.js(`${x.box}.value`)], [[], "one\n"]);
    await x.press("#panel .talk", "Send"); await p.until(x.has("noted")); assert.deepEqual(x.got, [["tell", { agent: "coordinator", text: "one" }]]); assert.deepEqual(p.problems, []);
  } finally { await x.end(); }
});
