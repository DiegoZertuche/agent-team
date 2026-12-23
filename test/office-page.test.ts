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

test("the page shows a team, and what the person writes and approves there goes out as they meant it", { skip: !CHROME && "Chrome is not installed", timeout: 60_000 }, async () => {
  const home = mkdtempSync(join(tmpdir(), "team-page-")), was = process.env.AGENT_TEAM_HOME, dir = join(home, "projects/demo-12345678"); process.env.AGENT_TEAM_HOME = home; mkdirSync(dir, { recursive: true });
  const s = new Store(join(dir, "team.db")), got: any[] = [], evil = `<img src=x onerror="window.bad=1"> **bold** \`code\` https://example.com/a?b=1&c="x"`;
  const team = createServer((q, r) => { let b = ""; q.on("data", (d) => (b += d)); q.on("end", () => { if (b) { const { cmd, args } = JSON.parse(b); got.push([cmd, args]); if (cmd === "answer") s.run("update asks set answer='x' where id=?", args.id); } r.end(JSON.stringify({ text: "noted" })); }); });
  await new Promise<void>((ok) => team.listen(0, "127.0.0.1", ok)); writeFileSync(join(dir, "port"), String((team.address() as AddressInfo).port)); writeFileSync(join(dir, "person.key"), "k");
  s.set("goal", "ship it"); s.set("goal_state", "active"); for (const [n, w] of [["coordinator"], ["coordinator-checker", "coordinator"], ["engineer-1"], ["engineer-2"]]) s.run("insert into agents(name,role,watches,key_hash,state) values(?,?,?,'x','active')", n, w ? "checker" : n.split("-")[0], w ?? null);
  s.run("insert into tasks(title,body,state,role,created_by,holder) values(?,?,'working','engineer','coordinator','engineer-1')", evil, evil); s.set("activity:engineer-1", "busy");
  for (const [kind, text] of [["question", "which region?"], ["plan", `here is the plan.\n\n1. **engineer**: ${evil}`]]) s.run("insert into asks(agent,text,thread,kind,at) values('coordinator',?,'t',?,1)", text, kind);
  const say = (id: string, text: string) => s.run("insert into posts values(?,?,'engineer-1',?,?)", id, id, text, Date.now()); say("p1", evil);
  const o = office({ key: "secret", build: "b", stop() {} }); await new Promise<void>((ok) => o.listen(0, "127.0.0.1", ok)); const url = `http://127.0.0.1:${(o.address() as AddressInfo).port}/`, p = await browser();
  const has = (sel: string, text: string) => `document.querySelector(${JSON.stringify(sel)}).innerText.includes(${JSON.stringify(text)})`, press = (sel: string, text: string) => p.js(`[...document.querySelectorAll(${JSON.stringify(sel + " button")})].find((b) => b.innerText === ${JSON.stringify(text)}).click()`), box = "document.querySelector('#panel textarea')";
  /** A place on the floor, in the measures of the drawing. */
  const at = (x: number, y: number) => p.js(`(() => { const b = document.getElementById("floor").getBoundingClientRect(); return [b.left + ${x} * b.width / 1200, b.top + ${y} * b.width / 1200]; })()`) as Promise<[number, number]>;
  try {
    await p.go(url); await p.until(has("#notice", "team office")); assert.equal(await p.js("document.getElementById('feed').innerText"), "");
    const { code } = await (await fetch(url + "code", { method: "POST", headers: { "x-office-key": "secret" }, body: "{}" })).json() as any; await p.js(`location.hash = ${JSON.stringify(code)}`); await p.until(has("#roster", "engineer-1")); assert.equal(await p.js("location.href"), url);
    assert.equal(await p.js("document.title"), "(2) Agent office"); await p.go("about:blank"); await p.go(url); await p.until(has("#panel", "which region?")); // still signed in

    // What agents write is shown as text. Only bold, code and links are more than that.
    assert.deepEqual(await p.js("[window.bad ?? null, document.querySelectorAll('.text img').length, document.querySelector('#feed b').innerText, document.querySelector('#feed code').innerText, document.querySelector('#feed a').href]"), [null, 0, "bold", "code", "https://example.com/a?b=1&c="]);
    // Looking around does not lose what the person was typing, and neither does news.
    await p.js(`${box}.focus()`); await p.type("us-east-1"); await press("#roster", "engineer-1"); await p.until(has("#panel h2", "engineer-1")); await p.until(has("#panel", "What was asked")); await p.key("Escape"); await p.until(has("#panel h2", "Front office")); assert.equal(await p.js(`${box}.value`), "us-east-1");
    await p.js(`${box}.focus(); ${box}.setSelectionRange(0, 0)`); s.run("insert into asks(agent,text,thread,kind,at) values('runner','engineer-2 is waiting for you','t','session:engineer-2',2)"); await p.until(has("#panel", "engineer-2 is waiting")); await p.type("use "); assert.equal(await p.js(`document.activeElement === ${box} && ${box}.value`), "use us-east-1");
    await press("#panel", "Answer"); await p.until(`!${has("#panel", "which region?")}`); assert.deepEqual(got.pop(), ["answer", { id: 1, text: "use us-east-1" }]);
    await press("#panel", "Approve"); await p.until(`!${has("#panel", "here is the plan")}`); assert.deepEqual(got.pop(), ["answer", { id: 2, text: "approve" }]);

    // Into the room and out again, by clicking on the floor.
    const high = await p.js("document.getElementById('floor').clientHeight"); await p.click(...await at(200, 500)); await p.until(has("#panel h2", "demo")); await p.until(`document.getElementById("floor").clientHeight > ${high} + 100 && !document.getElementById("back").hidden`);
    await press("#roster", "engineer-1"); await p.until(has("#panel h2", "engineer-1")); await p.js(`${box}.focus()`); await p.type("use tabs"); await press("#panel", "Send"); await p.until(has("#panel", "noted")); assert.deepEqual(got.pop(), ["tell", { agent: "engineer-1", text: "use tabs" }]); assert.equal(await p.js(`${box}.value`), "");
    // Two verifiers that wait for a fix. Each is where a click finds it, and not under the other one.
    for (const n of [1, 2]) { s.run("insert into agents(name,role,key_hash,state) values(?,'verifier','x','active')", `verifier-${n}`); s.run("insert into tasks(title,body,state,role,created_by,holder,reviewer) values(?,'b','working','engineer','coordinator','engineer-2',?)", `Lesson ${n}`, `verifier-${n}`); s.set(`activity:verifier-${n}`, "idle"); }
    const finds = async (name: string, x: number, y: number, ...says: string[]) => { for (const end = Date.now() + 8000; Date.now() < end && !(await p.js(has("#panel h2", name)));) { await p.click(...await at((x + 20) * 1.92, (y + 20) * 1.92)); await new Promise((r) => setTimeout(r, 100)); } for (const t of [name, ...says]) assert.ok(await p.js(has("#panel", t)), `${name} at ${x},${y}: ${t}`); };
    await finds("verifier-1", 444, 268, "waiting for a fix", "Lesson 1"); await finds("verifier-2", 524, 268, "waiting for a fix", "Lesson 2");
    s.run("update tasks set state='review' where reviewer='verifier-1'"); await finds("verifier-1", 552, 193, "Lesson 1"); await finds("verifier-2", 524, 268); // the fix is there, so only that one goes to the review table
    await press("#roster", "engineer-1"); await p.until(has("#panel h2", "engineer-1"));
    say("p2", "the newest news"); await p.until(has("#feed", "the newest news")); s.run("update agents set state='stopped' where name='engineer-1'"); await p.until(`!${has("#roster", "engineer-1")}`); await p.until(has("#panel h2", "demo")); // whoever was looked at has left
    await p.js("document.getElementById('back').click()"); await p.until(`Math.abs(document.getElementById("floor").clientHeight - ${high}) < 3`); await p.click(...await at(900, 400)); await p.until(has("#panel", "team up"));
    rmSync(join(dir, "port")); await p.until(has("#panel", "team up")); await p.until("document.getElementById('roster').innerText === 'nobody'"); assert.deepEqual(p.problems, []); assert.equal(got.length, 0);
    o.close(); o.closeAllConnections(); await p.until(has("#notice", "has closed"));
  } finally { await p.close(); o.close(); team.close(); o.closeAllConnections(); team.closeAllConnections(); s.close(); if (was === undefined) delete process.env.AGENT_TEAM_HOME; else process.env.AGENT_TEAM_HOME = was; rmSync(home, { recursive: true, force: true }); }
});
