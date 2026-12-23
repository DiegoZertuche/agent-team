import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Store } from "../src/core/store.ts";

test("a project keeps its data over a restart, and data from an earlier version is refused by name", () => {
  const dir = mkdtempSync(join(tmpdir(), "team-store-")), now = join(dir, "now.db"), old = join(dir, "old.db");
  try {
    const a = new Store(now); a.set("goal", "ship it"); a.close(); const b = new Store(now); assert.equal(b.get("goal"), "ship it"); b.close();
    const o = new DatabaseSync(old); o.exec("create table agents(name text)"); o.close();
    assert.throws(() => new Store(old), /old\.db is from an earlier version/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
