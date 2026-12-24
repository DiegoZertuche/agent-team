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
test("a team from before its work could go into several branches goes on, and the office can read it meanwhile", () => {
  const dir = mkdtempSync(join(tmpdir(), "team-store-")), file = join(dir, "team.db"); try {
    const s = new Store(file); s.run("insert into tasks(title,role,created_by) values('a','engineer','you')"); s.db.exec("alter table tasks drop column target"); s.close();
    const read = new Store(file, true); assert.equal(read.task(1)!.target, ""); read.close();
    const now = new Store(file); assert.equal(now.task(1)!.target, ""); now.run("update tasks set target='login' where id=1"); now.close(); const again = new Store(file); assert.equal(again.tasks()[0].target, "login"); again.close();
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
