import { isAbsolute, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import type { Engine, Messages } from "../core/types.ts";

/** What every connector is given. `dir` is a private folder it may keep logins and data in, and `shared` one for all projects on this computer. */
export type Context = { project: string; repo: string; dir: string; shared: string; options: Record<string, any> };

/** Built-in connectors. To add one, write a file next to these and list it here. */
const messages: Record<string, () => Promise<any>> = { openboard: () => import("./messages/openboard.ts") };
const engine: Record<string, () => Promise<any>> = { t3: () => import("./engine/t3.ts") };

/** `use` is a built-in name, or a path (from the repo) to a file whose default export makes a connector. */
async function load(kind: string, built: Record<string, () => Promise<any>>, ctx: Context) {
  const use = String(ctx.options.use ?? "");
  if (built[use]) return (await built[use]()).default(ctx);
  if (use.startsWith(".") || isAbsolute(use)) return (await import(pathToFileURL(resolve(ctx.repo, use)).href)).default(ctx);
  throw new Error(`there is no ${kind} connector called "${use}". Built in: ${Object.keys(built).join(", ")}`);
}
export const loadMessages = (c: Context): Promise<Messages> => load("messages", messages, c);
export const loadEngine = (c: Context): Promise<Engine> => load("engine", engine, c);
