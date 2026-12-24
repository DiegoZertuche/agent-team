import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { quote, type Team } from "./core/team.ts";
import type { Agent } from "./core/types.ts";

const PAGES = resolve(import.meta.dirname, "../playbook");

/** What an agent is told when it starts: pages of plain text. A repo can replace any of them by keeping its own copy in .team/playbook.
 *  `command` is the path of the `team` command that belongs to one agent. */
export const playbook = (team: Team, repo: string, command: (agent: string) => string) => (a: Agent): string => {
  const page = (p: string) => { const own = join(repo, ".team/playbook", p); return readFileSync(existsSync(own) ? own : join(PAGES, p), "utf8"); };
  const made = team.job(a.role), roles = team.anyMade() ? `\n\nThese roles were made for this project. A brief can go to one of them as well, and \`team role NAME\` shows all of what one does:\n\n${team.roles()}` : "";
  const fill: Record<string, string> = {
    name: a.name, role: a.role, team: command(a.name), watches: a.watches ?? "nobody", goal: team.store.get("goal") ?? "none yet", memory: team.memory(a.name), branch: team.branch(),
    check: team.check || "not set, so use whatever this project tests itself with", max_working: String(team.most), roles, job: quote(made?.text ?? ""), maker: made?.by === "you" ? "Your person" : "The coordinator",
  };
  // In one go, so that nothing in what an agent or the person wrote is taken for a gap to fill.
  return (a.role === "checker" ? ["roles/checker.md"] : ["PROTOCOL.md", `roles/${made ? "made" : a.role}.md`]).map(page).join("\n\n").replace(/\{\{(\w+)\}\}/g, (gap, k) => fill[k] ?? gap);
};
