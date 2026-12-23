import { closeSync, existsSync, fstatSync, openSync, readSync } from "node:fs";
import type { Follow } from "../core/runner.ts";
import { STAMP } from "../core/runner.ts";

/** One look never brings more than about this much, so a checker that fell behind catches up in parts. */
const LOOK = 60_000;
const clip = (s: string, head: number, tail = 0) => (s.length <= head + tail + 20 ? s : `${s.slice(0, head)} […] ${tail ? s.slice(-tail) : ""}`.trim());
const words = (c: unknown): string => (typeof c === "string" ? c : Array.isArray(c) ? c.filter((b) => b.type === "text").map((b) => b.text).join("\n") : "");

/** What one line of a Claude Code session file says, in words a checker can read. */
function entry(o: any): { text: string[]; steps: number } {
  const text: string[] = []; let steps = 0;
  if (o.isSidechain || o.isMeta) return { text, steps }; // a helper of the agent, or text the program added
  const told = (s: string) => text.push(`IS TOLD: ${clip(s, 400, 5000)}`), c = o.message?.content;
  if (o.type === "attachment") { // a note that reached it between two steps
    const a = o.attachment, s = a?.type === "hook_additional_context" && /^PostToolUse/.test(a.hookEvent) ? [a.content].flat().join("\n") : "";
    if (s.startsWith(STAMP)) told(s);
  }
  if (o.type === "user" && typeof c === "string") told(c);
  for (const b of Array.isArray(c) ? c : []) {
    if (o.type === "user" && b.type === "text") told(b.text);
    if (b.type === "tool_result") text.push(`${b.is_error ? "GETS AN ERROR" : "GETS"}: ${clip(words(b.content), 700, 500)}`);
    if (o.type !== "assistant") continue;
    if (b.type === "thinking" && b.thinking) text.push(`THINKS: ${clip(b.thinking, 4000)}`);
    if (b.type === "text") text.push(`SAYS: ${clip(b.text, 4000)}`);
    if (b.type === "tool_use") { steps++; text.push(`DOES: ${b.name} ${clip(JSON.stringify(b.input), 1500, 300)}`); }
  }
  return { text, steps };
}

/** Read a Claude Code session file from a byte position on. Works for any engine that runs Claude Code on this computer. */
export const follow: Follow = (session, from) => {
  const out: string[] = []; let steps = 0, next = from, size = 0;
  if (!session.endsWith(".jsonl") || !existsSync(session)) return { text: "", steps, next };
  const f = openSync(session, "r");
  let data: Buffer;
  try { data = Buffer.alloc(Math.max(0, fstatSync(f).size - from)); data = data.subarray(0, readSync(f, data, 0, data.length, from)); } finally { closeSync(f); }
  for (let at = 0, end; size < LOOK && (end = data.indexOf(10, at)) >= 0; at = end + 1) { // the last line may still be on its way
    next = from + end + 1;
    let e; try { e = entry(JSON.parse(data.toString("utf8", at, end))); } catch { continue; }
    out.push(...e.text); steps += e.steps; size += e.text.join("\n").length;
  }
  return { text: out.join("\n"), steps, next };
};
