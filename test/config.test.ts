import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { config } from "../src/project.ts";

test("a repo's settings are filled in with defaults, and ones that cannot work are refused", () => {
  const repo = mkdtempSync(join(tmpdir(), "team-config-")), with_ = (limits: object) => { writeFileSync(join(repo, ".team/config.json"), JSON.stringify({ limits })); return config(repo); };
  try {
    assert.throws(() => config(repo), /no team yet/); mkdirSync(join(repo, ".team"));
    assert.deepEqual([with_({ max_agents: 5 }).limits.max_agents, with_({}).limits.max_agents], [5, 10]);
    assert.throws(() => with_({ max_agents: 4 }), /at least 5/); assert.throws(() => with_({ verifier_from: 3 }), /no limit called "verifier_from"/);
  } finally { rmSync(repo, { recursive: true, force: true }); }
});
