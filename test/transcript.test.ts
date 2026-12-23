import { test } from "node:test";
import assert from "node:assert/strict";
import { appendFileSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { follow } from "../src/guardrails/transcript.ts";

const dir = mkdtempSync(join(tmpdir(), "team-transcript-")), file = join(dir, "s.jsonl");
test.after(() => rmSync(dir, { recursive: true, force: true }));
const line = (o: object) => JSON.stringify(o) + "\n";
const agent = (...content: object[]) => line({ type: "assistant", message: { content } });
const user = (content: unknown, more = {}) => line({ type: "user", message: { content }, ...more });

test("a session reads as what the agent was told, thought, did, got and said, in order", () => {
  writeFileSync(file, user("[team runner]\nA brief for you") + line({ type: "mode" }) + agent({ type: "thinking", thinking: "tests first" }) + agent({ type: "tool_use", name: "Bash", input: { command: "npm test" } })
    + user([{ type: "tool_result", content: "2 failed", is_error: true }]) + user([{ type: "tool_result", content: [{ type: "text", text: "fine" }] }]) + agent({ type: "text", text: "All tests pass." }));
  const r = follow(file, 0);
  assert.equal(r.text, 'IS TOLD: [team runner]\nA brief for you\nTHINKS: tests first\nDOES: Bash {"command":"npm test"}\nGETS AN ERROR: 2 failed\nGETS: fine\nSAYS: All tests pass.');
  assert.equal(r.steps, 1);
});
test("reading goes on where it stopped, and a line that is still being written waits", () => {
  writeFileSync(file, agent({ type: "text", text: "é one" })); const a = follow(file, 0); assert.deepEqual(follow(file, a.next), { text: "", steps: 0, next: a.next });
  const two = agent({ type: "text", text: "two" }); appendFileSync(file, two.slice(0, 20)); assert.equal(follow(file, a.next).text, "");
  appendFileSync(file, two.slice(20)); assert.equal(follow(file, a.next).text, "SAYS: two");
});
test("a note that reached the agent in the middle of its work is part of what it was told", () => {
  const note = (event: string, text: string) => line({ type: "attachment", attachment: { type: "hook_additional_context", hookEvent: event, content: [text] } });
  writeFileSync(file, note("SessionStart", "some plugin's banner") + note("PostToolUse", "[team runner]\nFrom your person:\nuse tabs")); assert.equal(follow(file, 0).text, "IS TOLD: [team runner]\nFrom your person:\nuse tabs");
});
test("what its own helpers do, empty thoughts and text the program adds are left out", () => {
  writeFileSync(file, line({ type: "assistant", isSidechain: true, message: { content: [{ type: "text", text: "helper" }] } }) + agent({ type: "thinking", thinking: "" }) + user([{ type: "text", text: "a skill" }], { isMeta: true }) + "not json\n");
  assert.equal(follow(file, 0).text, "");
});
test("long parts are shortened in the middle, and a brief at the end of long instructions survives", () => {
  writeFileSync(file, user("RULES " + "x".repeat(20_000) + " THE BRIEF") + user([{ type: "tool_result", content: "TOP " + "y".repeat(9000) + " END" }]));
  const { text } = follow(file, 0); assert.match(text, /RULES[\s\S]*\[…\][\s\S]*THE BRIEF[\s\S]*TOP[\s\S]*\[…\][\s\S]*END/); assert.ok(text.length < 9000, String(text.length));
});
test("a checker that is far behind gets it in parts, with nothing lost", () => {
  writeFileSync(file, Array.from({ length: 60 }, (_, i) => agent({ type: "text", text: `${i}:` + "z".repeat(3000) })).join("")); const seen: string[] = [];
  for (let at = 0, r; (r = follow(file, at)).text; at = r.next) { assert.ok(r.text.length < 70_000); seen.push(...r.text.match(/\d+:/g)!); } assert.equal(seen.length, 60);
});
test("only a session file is read, and one that is gone is not an error", () => {
  writeFileSync(join(dir, "secret.txt"), agent({ type: "text", text: "x" })); assert.equal(follow(join(dir, "secret.txt"), 0).text, ""); assert.equal(follow(join(dir, "gone.jsonl"), 5).text, "");
});
