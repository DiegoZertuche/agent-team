import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { config, project } from "../src/project.ts";

test("a repo's settings are filled in with defaults, and ones that cannot work are refused", () => {
  const repo = mkdtempSync(join(tmpdir(), "team-config-")), with_ = (limits: object) => { writeFileSync(join(repo, ".team/config.json"), JSON.stringify({ limits })); return config(repo); };
  try {
    assert.throws(() => config(repo), /no team yet/); mkdirSync(join(repo, ".team"));
    assert.deepEqual([with_({ max_agents: 5 }).limits.max_agents, with_({}).limits.max_agents, with_({}).limits.max_working], [5, 60, 20]);
    assert.throws(() => with_({ max_agents: 4 }), /at least 5/); for (const n of [0, -1, "many"]) assert.throws(() => with_({ max_working: n }), /max_working must be at least 1/); assert.equal(with_({ seconds_for_checker: 0 }).limits.seconds_for_checker, 0); for (const n of [-1, 241, "long"]) assert.throws(() => with_({ seconds_for_checker: n }), /from 0 to 240/); assert.throws(() => with_({ verifier_from: 3 }), /no limit called "verifier_from"/);
  } finally { rmSync(repo, { recursive: true, force: true }); }
});
test("in a folder without a team, the person hears how to start one, and a repo that git cannot read is not called empty", () => {
  const dir = mkdtempSync(join(tmpdir(), "team-plain-"));
  try { assert.throws(() => project(dir), /no team in this folder[\s\S]*`team up`/); writeFileSync(join(dir, ".git"), "gitdir: gone"); assert.throws(() => project(dir), /git cannot read this repo[\s\S]*fatal: /); }
  finally { rmSync(dir, { recursive: true, force: true }); }
});
