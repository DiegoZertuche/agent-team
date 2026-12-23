import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Store } from "../src/core/store.ts";
import { TALL } from "../src/office/places.js";
import { office } from "../src/office/server.ts";
import { browser, CHROME } from "./browser.ts";

test("on a phone the person sees who works, taps someone to read more, and answers", { skip: !CHROME && "Chrome is not installed", timeout: 60_000 }, async () => {
  const home = mkdtempSync(join(tmpdir(), "team-page-phone-")), was = process.env.AGENT_TEAM_HOME, dir = join(home, "projects/demo-12345678"); process.env.AGENT_TEAM_HOME = home; mkdirSync(dir, { recursive: true });
  const s = new Store(join(dir, "team.db")), got: any[] = [], team = createServer((q, r) => { let b = ""; q.on("data", (d) => (b += d)); q.on("end", () => { if (b) { const { cmd, args } = JSON.parse(b); got.push([cmd, args]); if (cmd === "answer") s.run("update asks set answer='x' where id=?", args.id); } r.end(JSON.stringify({ text: "noted" })); }); });
  await new Promise<void>((ok) => team.listen(0, "127.0.0.1", ok)); writeFileSync(join(dir, "port"), String((team.address() as AddressInfo).port)); writeFileSync(join(dir, "person.key"), "k");
  s.set("goal", "ship it ".repeat(30)); s.set("goal_state", "active"); for (const [n, w] of [["coordinator"], ["coordinator-checker", "coordinator"], ["engineer-1"], ["engineer-2"], ["researcher-1"], ["engineer-3"]]) s.run("insert into agents(name,role,watches,key_hash,state) values(?,?,?,'x','active')", n, w ? "checker" : n.split("-")[0], w ?? null);
  for (const n of ["engineer-1", "engineer-2", "researcher-1", "engineer-3"]) { s.run("insert into tasks(title,body,state,role,created_by,holder) values(?,?,'working','engineer','coordinator',?)", `Task of ${n}`, "do it ".repeat(200), n); s.set(`activity:${n}`, "busy"); }
  const say = (id: string, text: string) => s.run("insert into posts values(?,?,'engineer-1',?,?)", id, id, text, Date.now()); say("p1", "hello " + "https://example.com/".repeat(20));
  const o = office({ key: "secret", build: "b", stop() {}, phone: () => host }); await new Promise<void>((ok) => o.listen(0, "127.0.0.1", ok)); const name = "my-mac.tail1234.example", host = `${name}:${(o.address() as AddressInfo).port}`, url = `http://${host}/`, p = await browser({ phone: name });
  const has = (sel: string, text: string) => `document.querySelector(${JSON.stringify(sel)}).innerText.includes(${JSON.stringify(text)})`, box = "document.querySelector('#panel form textarea')", press = (sel: string, text: string) => p.js(`[...document.querySelectorAll(${JSON.stringify(sel + " button")})].find((b) => b.innerText === ${JSON.stringify(text)}).click()`);
  const code = async () => ((await (await fetch(`http://127.0.0.1:${host.split(":")[1]}/code`, { method: "POST", headers: { "x-office-key": "secret" }, body: "{}" })).json()) as any).code;
  /** Tap a place in the drawing, which is measured in the units of the room plus the edge around it. */
  const tap = async (x: number, y: number) => { const [l, t, k] = await p.js(`(() => { const b = document.getElementById("floor").getBoundingClientRect(); return [b.left, b.top, b.width / ${TALL.w + 12}]; })()`); await p.tap(l + (x + 6) * k, t + (y + 6) * k); };
  const fits = async () => assert.deepEqual(await p.js("[document.documentElement.scrollWidth, document.querySelector('.floorwrap').scrollWidth <= document.querySelector('.floorwrap').clientWidth]"), [390, true]), seen = (sel: string, from = -5, to = 300) => p.until(`(() => { const t = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect().top; return t >= ${from} && t < ${to}; })()`);
  try {
    await p.first("Object.defineProperty(navigator, 'standalone', { value: false })"); // as Safari on an iPhone has it
    await p.go(url); await p.until(has("#notice", "team office --phone")); await p.js(`location.hash = ${JSON.stringify(await code())}`); await p.until(has("#roster", "engineer-1")); await fits();
    assert.doesNotMatch(await p.js("document.body.innerText"), /\bclick|\bEsc\b/i); assert.equal(await p.js("document.getElementById('back').hidden"), true);

    // Into the room by its card, and to someone in there. What they do comes into view, and there is a way back.
    await p.until("document.getElementById('floor').clientHeight > 250"); const front = await p.js("document.getElementById('floor').clientHeight"); assert.ok(front < 400, String(front)); await tap(250, 200); await p.until(has("#panel h2", "demo")); await p.until(`document.getElementById("floor").clientHeight > ${front} + 100`); await fits();
    const [x, y] = TALL.desk(1); await tap(x, y); await p.until(has("#panel h2", "engineer-2")); await seen("#panel"); await fits();
    assert.equal(await p.js("document.getElementById('back').innerText"), "Back to the room"); await p.js("document.getElementById('back').click()"); await p.until(has("#panel h2", "demo")); await seen(".stage");
    assert.equal(await p.js("document.getElementById('back').innerText"), "Back to the front office"); await p.js("document.getElementById('back').click()"); await p.until(has("#panel h2", "Front office")); await p.until("document.getElementById('back').hidden"); await p.until(`document.getElementById("floor").clientHeight === ${front}`);
    await press("#roster", "researcher-1"); await p.until(has("#panel h2", "researcher-1")); await seen("#panel"); await p.js("document.getElementById('back').click()"); await p.js("document.getElementById('back').click()"); await p.until(has("#panel h2", "Front office"));

    // A question. News must not take away the field that the person is typing in, because that closes the keyboard of a phone.
    s.run("insert into asks(agent,text,thread,kind,at) values('coordinator','which region?','t','question',1)"); await p.until(has("#stats .alert", "waiting for you")); await p.js("scrollTo(0, 0)"); await p.js("document.querySelector('#stats .alert').click()"); await p.until(has("#panel", "which region?")); await seen("#panel");
    assert.ok(await p.js(`parseFloat(getComputedStyle(${box}).fontSize)`) >= 16); // with smaller letters an iPhone zooms in on the field
    await p.js(`window.field = ${box}; field.focus()`); await p.type("us-east-1"); s.run("insert into asks(agent,text,thread,kind,at) values('coordinator','which size?','t','question',2)"); await p.until("document.title.startsWith('(2)')"); await p.js("new Promise((ok) => setTimeout(ok, 300))"); assert.deepEqual(await p.js("[field.isConnected, document.activeElement === field, field.value]"), [true, true, "us-east-1"]);
    await press("#panel", "Answer"); await p.until(`!${has("#panel", "which region?")}`); assert.deepEqual(got, [["answer", { id: 1, text: "us-east-1" }]]); await p.until(has("#panel", "which size?"));

    // A page on the home screen of an iPhone shares nothing with the browser, so it gets a code of its own.
    await press("#keep", "Put this on your home screen"); await p.until("location.hash.length > 20"); await p.until(has("#keep", "Add to Home Screen")); const given = await p.js("location.hash.slice(1)"); assert.equal(((await (await fetch(`http://127.0.0.1:${host.split(":")[1]}/sign-in`, { method: "POST", body: JSON.stringify({ code: given }) })).json()) as any).key, "secret");
    await p.go("about:blank"); await p.go(`${url}#${given}`); await p.until(has("#roster", "engineer-1")); assert.equal(await p.js("document.getElementById('notice').hidden"), true); // it opens with the old code every time

    await fits(); o.close(); o.closeAllConnections(); await p.until(has("#notice", "Tailscale")); assert.deepEqual(p.problems, []);
  } finally { await p.close(); o.close(); team.close(); o.closeAllConnections(); team.closeAllConnections(); s.close(); if (was === undefined) delete process.env.AGENT_TEAM_HOME; else process.env.AGENT_TEAM_HOME = was; rmSync(home, { recursive: true, force: true }); }
});
