import { test } from "node:test";
import assert from "node:assert/strict";
import { hookReply, readHook, withGuardrails } from "../src/guardrails/claude-code.ts";

test("guardrails are added to a repo's settings without losing what is there, and only once", () => {
  const had = { model: "x", permissions: { allow: ["Bash(ls:*)"], deny: ["Edit(/a)"] }, hooks: { Stop: [{ hooks: [{ type: "command", command: "mine" }] }] } };
  const one = withGuardrails(had, ["tests/**"]);
  assert.equal(one.model, "x"); assert.deepEqual(one.permissions.allow, ["Bash(ls:*)"]); assert.equal(one.hooks.Stop[0].hooks[0].command, "mine");
  for (const r of ["Edit(/a)", "Edit(/tests/**)", "Edit(/.claude/**)", "Edit(/.team/**)", "Bash(git push:*)", "mcp__t3-code", "Bash(t3:*)", "Bash(openboard:*)", "Read(~/.agent-team/**)", "Edit(~/.agent-team/**)", "Bash(git * --hard*)", "Bash(git clean *)", "Read(/.env)"]) assert.ok(one.permissions.deny.includes(r), r);
  for (const h of ["SessionStart", "PreToolUse", "UserPromptSubmit", "PostToolUse", "PostToolUseFailure"]) assert.match(one.hooks[h][0].hooks[0].command, /team" hook/);
  assert.match(one.hooks.Stop[1].hooks[0].command, /team" hook/); assert.equal(one.hooks.Stop.length, 2);
  assert.deepEqual(withGuardrails(one, ["tests/**"]), one);
});
test("a Claude Code hook is translated to what the core understands", () => {
  assert.deepEqual(readHook({ hook_event_name: "PreToolUse", cwd: "/w", tool_name: "Bash", tool_input: { command: "ls" }, transcript_path: "/t/s.jsonl" }), { event: "PreToolUse", cwd: "/w", tool: "Bash", input: '{"command":"ls"}', prompt: undefined, inner: false, transcript: "/t/s.jsonl", forgot: false });
  assert.equal(readHook({ hook_event_name: "PreToolUse", cwd: "/w", tool_name: "Write", tool_input: { content: "x".repeat(9000) } }).input!.length, 2000);
});
test("a note for the agent goes out in the form Claude Code puts next to the tool's result", () => {
  assert.equal(readHook({ hook_event_name: "PostToolUse", cwd: "/w", tool_name: "Bash", agent_id: "sub1" }).inner, true);
  assert.deepEqual(JSON.parse(hookReply("PostToolUse", "hi")), { hookSpecificOutput: { hookEventName: "PostToolUse", additionalContext: "hi" } });
  assert.equal(hookReply("PostToolUse", ""), "");
});
