import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

/** Ask the program that runs a team for something. `dir` is where that team is kept. */
export async function call(path: string, dir: string, body: object, ms = 60_000): Promise<string> {
  const file = join(dir, "port");
  if (!existsSync(file)) throw new Error("the team is not running here. Run `team up`");
  let r: Response;
  try { r = await fetch(`http://127.0.0.1:${readFileSync(file, "utf8")}${path}`, { method: "POST", headers: { "x-agent-team": "1" }, body: JSON.stringify(body), signal: AbortSignal.timeout(ms) }); }
  catch (e) {
    if ((e as Error).name === "TimeoutError") throw new Error("the team did not answer in time");
    throw new Error(process.env.TEAM_KEY ? "the program that runs the team has stopped. Commit your work and end your turn. Your person has to start it again, and nothing is lost"
      : "the team stopped without being told to. Nothing is lost: run `team up` and it goes on where it was");
  }
  const j = await r.json() as { text?: string; error?: string };
  if (j.error) throw new Error(j.error);
  return j.text ?? "";
}
