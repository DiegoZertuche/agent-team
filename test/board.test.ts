import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { command } from "../src/core/commands.ts";
import { STAMP } from "../src/core/runner.ts";
import { DEFAULT_LIMITS } from "../src/core/types.ts";
import { as, boxes, e1, e2, lead, r1, running, team, wakes, you } from "./helpers.ts";

const tool = (x: any, a: string) => x.runner.hook({ event: "PostToolUse", cwd: `/w/${a}`, tool: "Bash" });
const busy = (x: any, ...names: string[]) => { for (const n of names) x.engine.of(n).status.state = "busy"; };
/** Deliver what is queued already, so that a test sees only what it causes itself. */
const settle = async (x: any) => { for (let i = 0; i < 4; i++) await x.runner.tick(); };
const clock = (t: TestContext) => t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
const HOUR = 3600_000;

// ---- everyone at work sees new posts ----

test("an agent at work sees the first line of every new post, and an idle one is not woken for it", async () => {
  const x = await running(); await settle(x); busy(x, "engineer-1");
  const n = boxes(x, "coordinator").length, p = await x.t.messages.post("engineer-2", "The old files\nuse two date formats"); await x.runner.tick();
  const seen = await tool(x, "engineer-1");
  assert.ok(seen.startsWith(STAMP)); assert.match(seen, new RegExp(`- engineer-2, thread ${p.thread}: The old files use two date formats`)); assert.match(seen, /team read --thread/);
  assert.equal(await tool(x, "engineer-1"), ""); assert.equal(await tool(x, "engineer-2"), ""); // once, and not to its author
  await settle(x); assert.equal(boxes(x, "coordinator").length, n); assert.equal(boxes(x, "engineer-2").at(-1)!.includes("two date formats"), false);
});
test("an idle agent finds what it missed next to whatever wakes it", async () => {
  const x = await running(); await settle(x);
  await x.t.post(e2, "dates are fixed"); await settle(x); await x.t.post(e2, "@coordinator done?"); await x.runner.tick();
  const got = boxes(x, "coordinator").at(-1)!;
  assert.match(got, /mentioned you[\s\S]*done\?[\s\S]*- engineer-2, thread \w+: dates are fixed/); assert.equal(got.match(/done\?/g)!.length, 1); // not as a headline too
});
test("only the latest headlines are shown when there are many, and a long post is cut", async () => {
  const x = await running(); await settle(x); busy(x, "engineer-1");
  for (let i = 1; i <= 20; i++) await x.t.post(e2, `finding ${i}. ${"x".repeat(400)}`);
  await x.runner.tick(); const seen = await tool(x, "engineer-1");
  assert.equal(seen.match(/^- /gm)!.length, 15); assert.doesNotMatch(seen, /finding 5\./); assert.match(seen, /finding 6\.[\s\S]*finding 20\./); assert.match(seen, /5 earlier/); assert.ok(seen.length < 4500);
  assert.equal(await tool(x, "engineer-1"), "");
});
test("nobody hears the same thing twice: not from a headline when the core told them already", async () => {
  const x = await running({}, ["engineer-1", "engineer-2", "researcher-1"]); await settle(x); busy(x, "engineer-1", "engineer-2", "researcher-1", "coordinator");
  await x.t.tell(you, "engineer-1", "use tabs"); await x.runner.tick();
  const one = await tool(x, "engineer-1"), two = await tool(x, "engineer-2");
  assert.equal(one.match(/use tabs/g)!.length, 1); assert.match(two, /- runner, thread \w+: your person told engineer-1: use tabs/);
  const t = x.t.brief(e1, { to: "researcher", title: "Find the formats", done: "a list", files: [] }); x.t.dispatch();
  await x.t.done(r1, t.id, "two formats"); await x.runner.tick();
  assert.equal((await tool(x, "engineer-1")).match(/Find the formats/g)!.length, 1); assert.match(await tool(x, "engineer-2"), /- researcher-1, thread \w+: done: finished task 1, Find the formats/);
  await x.runner.hook({ event: "UserPromptSubmit", cwd: "/w/engineer-1", prompt: "and spaces in yaml" }); await x.runner.tick();
  assert.equal(await tool(x, "engineer-1"), ""); assert.match(await tool(x, "engineer-2"), /told engineer-1 directly: and spaces in yaml/);
});
test("what the person says to one agent on the board, the others at work see as a headline", async () => {
  const x = await running(); await settle(x); busy(x, "engineer-1", "engineer-2");
  x.board.person("@engineer-1 drop the cache"); await x.runner.tick();
  assert.equal((await tool(x, "engineer-1")).match(/^From your person.*:\n@engineer-1 drop the cache$/m)?.input!.match(/drop the cache/g)!.length, 1); assert.match(await tool(x, "engineer-2"), /- your person, thread \w+: @engineer-1 drop the cache/);
});
test("checkers and verifiers get no headlines, nor does anyone for questions that are about running the team", async () => {
  const x = await running({}, ["engineer-1", "verifier-1"]); x.t.addAgent("engineer-1-checker", "checker", "engineer-1"); await settle(x);
  await x.t.post(lead, "the plan has changed"); await x.t.askPerson("runner", "the team has gone quiet", "quiet"); await x.runner.tick();
  for (const a of ["verifier-1", "engineer-1-checker"]) assert.doesNotMatch(wakes(x, a).join(), /the plan has changed/);
  assert.match(wakes(x, "engineer-1").join(), /the plan has changed/); assert.doesNotMatch(wakes(x, "engineer-1").join(), /gone quiet/);
});
test("headlines alone do not count as something to do, so a stalled team is still noticed", async () => {
  const x = await running(); await settle(x); const n = boxes(x, "coordinator").length;
  await x.t.post(e2, "just saying"); x.t.setGoal(you, "another"); await settle(x); await settle(x);
  assert.ok(boxes(x, "coordinator").length > n); assert.equal(x.t.openAsks().filter((q) => /gone quiet/.test(q.text)).length, 1);
});
test("what stands beside a tool's result never gets so long that it is cut, whatever comes together", async () => {
  const x = await running(); await settle(x); busy(x, "engineer-1");
  x.t.wake("engineer-1", `NEWS ${"n".repeat(7000)}`); x.t.wake("engineer-1", `From your person: ${"p".repeat(4000)}`, "you");
  const one = await tool(x, "engineer-1"); assert.match(one, /From your person/); assert.doesNotMatch(one, /NEWS/); assert.match(await tool(x, "engineer-1"), /NEWS/);
});

// ---- a thread that goes on without the person ----

test("a long thread rests for an hour, and what was said in it arrives then", async (t) => {
  clock(t); const x = await running({ replies_without_you: 3 }); const p = await x.t.messages.post("engineer-1", "about dates"); await settle(x);
  for (let i = 0; i < 3; i++) await x.t.post(e2, `@engineer-1 reply ${i}`, p.thread);
  const asks = () => x.t.openAsks().filter((q) => q.kind === "loop"); await settle(x); assert.equal(asks().length, 1); assert.match(asks()[0].text, /for an hour/);
  const said = await x.t.post(e2, "@engineer-1 one more", p.thread); assert.match(said, /rests until \d\d:\d\d/); await settle(x);
  const all = () => boxes(x, "engineer-1").join("\n"); assert.match(all(), /reply 1/); assert.doesNotMatch(all(), /reply 2|one more/);
  busy(x, "engineer-1", "coordinator"); assert.equal(await tool(x, "engineer-1"), ""); assert.doesNotMatch(await tool(x, "coordinator"), /reply 2|one more/); x.engine.of("engineer-1").status.state = "idle"; // nor while it works, and to others not as a headline
  t.mock.timers.tick(HOUR - 1000); await settle(x); assert.doesNotMatch(all(), /one more/);
  t.mock.timers.tick(2000); await settle(x); assert.match(all(), /reply 2[\s\S]*one more/); assert.equal(asks().length, 0);
  assert.doesNotMatch(await x.t.post(e2, "@engineer-1 and again", p.thread), /rests/); await settle(x); assert.match(all(), /and again/); assert.equal(asks().length, 0); // it counts from the start
});
test("a post from the person ends the rest at once, and lets through what waited", async () => {
  const x = await running({ replies_without_you: 1 }); const p = await x.t.messages.post("engineer-1", "about dates"); await x.t.post(e2, "@engineer-1 held back", p.thread); await settle(x);
  assert.doesNotMatch(boxes(x, "engineer-1").join(), /held back/);
  x.board.person("go on", p.thread); await settle(x); assert.match(boxes(x, "engineer-1").join(), /held back/); assert.equal(x.t.openAsks().filter((q) => q.kind === "loop").length, 0);
  assert.doesNotMatch(await x.t.post(e2, "thanks", p.thread), /rests/);
});
test("another thread is not held up by one that rests", async () => {
  const x = await running({ replies_without_you: 1 }); const p = await x.t.messages.post("engineer-1", "a"); await x.t.post(e2, "@engineer-1 held back", p.thread); await settle(x);
  await x.t.post(e2, "@engineer-1 over here"); await settle(x); assert.match(boxes(x, "engineer-1").join(), /over here/);
});
test("the team starts out free: fifty posts in a thread, and an hour of rest", () => {
  assert.equal(DEFAULT_LIMITS.replies_without_you, 50); assert.equal(DEFAULT_LIMITS.thread_rest_hours, 1);
});

// ---- search ----

test("anyone can search everything that was said, by words and by who said it", async (t) => {
  clock(t); const x = await team(); const say = async (a: string, s: string) => { const p = await x.t.messages.post(a, s); t.mock.timers.tick(60_000); return p; };
  const one = await say("engineer-1", `${"intro ".repeat(60)}the Parser drops 100% of leap days`), two = await say("engineer-2", "parser is fast now"); x.board.person("keep the parser small"); await say("engineer-2", "docs are done");
  await x.runner.tick(); const find = (q: string, by = as("engineer-1-checker")) => command(x.t, by, "search", { text: q });
  const both = await find("PARSER"); assert.equal(both.split("\n").length, 3); assert.ok(both.indexOf("your person") < both.indexOf(`[${two.thread}]`) && both.indexOf(`[${two.thread}]`) < both.indexOf(`[${one.thread}]`)); // newest first
  assert.match(both, /\[\w+\] engineer-1, \d{4}-\d\d-\d\d \d\d:\d\d: ….*Parser drops 100% of leap days/);
  assert.match(await find("days parser"), /leap days/); assert.match(await find("engineer-2 parser"), /^\[\w+\] engineer-2, [^\n]*parser is fast now$/);
  assert.match(await find("100%"), /leap/); assert.match(await find("zebra"), /nothing on the board/); await assert.rejects(find("  "), /search for what/);
  assert.match(await find("docs", you), /docs are done/);
});
test("a search shows the newest twenty and says how many more there are", async () => {
  const x = await team(); for (let i = 1; i <= 25; i++) await x.t.messages.post("engineer-1", `note ${i}.`);
  await x.runner.tick(); const r = await x.t.search(e1, "note"); assert.equal(r.match(/^\[/gm)!.length, 20); assert.match(r, /note 25\./); assert.doesNotMatch(r, /note 5\./); assert.match(r, /5 older/);
});
test("an agent that the person wrote to from outside its session is told how an answer reaches them", async () => {
  const x = await running(); await x.t.tell(you, "engineer-1", "why tabs?"); const { thread, text } = x.board.posts.at(-1)!; assert.equal(text, "your person told engineer-1: why tabs?");
  const heard = wakes(x, "engineer-1").at(-1)!; assert.match(heard, /^From your person:\nwhy tabs\?\n\n\(/); assert.ok(heard.includes(`team post "…" --thread ${thread}`), heard); await command(x.t, e1, "post", { text: "so that it lines up", thread }); assert.equal(x.board.posts.at(-1)!.thread, thread);
});
