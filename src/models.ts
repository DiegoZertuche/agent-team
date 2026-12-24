import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { chosen } from "./core/models.ts";
import type { Choice, Model, Role, Wishes } from "./core/types.ts";

/** What the person set about models, from the "engine" part of the team's settings: `model` and `effort` for everyone,
 *  `models` for one role each, and `coordinator_may_use` for what the coordinator can choose from. */
export function wishesOf(engine: Record<string, any>, all: Model[]): Wishes {
  const no = (why: string): never => { throw new Error(`.team/config.json: ${why}`); }, { model, effort, models = {}, coordinator_may_use: may } = engine;
  const one = (what: string, m: unknown, e?: unknown) => (m === undefined ? no(`${what} needs a model`) : chosen(all, m, e, (why) => no(`${what}: ${why}`)));
  if (!models || typeof models !== "object" || Array.isArray(models)) no('"models" names a model for each role, such as { "checker": "…" }');
  if (may !== undefined && !Array.isArray(may)) no('"coordinator_may_use" is a list of models');
  return {
    ...((model !== undefined || effort !== undefined) && { all: one(model === undefined ? '"effort"' : '"model"', model, effort) }),
    roles: Object.fromEntries(Object.entries<any>(models).map(([role, c]) => [role, c && typeof c === "object" ? one(`"${role}"`, c.model, c.effort) : one(`"${role}"`, c)])),
    ...(may && { may: may.map((m: unknown) => one('"coordinator_may_use"', m).model) }),
  };
}

/** Set what one role runs on in the repo's settings, or take that out. */
export function setWish(repo: string, role: Role, on: Choice | undefined) {
  const file = join(repo, ".team/config.json"), c = JSON.parse(readFileSync(file, "utf8")), { models: was, ...engine } = c.engine ?? {}, { [role]: _, ...models } = was ?? {};
  if (on) models[role] = on.effort ? on : on.model;
  writeFileSync(file, JSON.stringify({ ...c, engine: { ...engine, ...(Object.keys(models).length && { models }) } }, null, 2) + "\n");
}
