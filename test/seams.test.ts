import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

test("the core never names a product, so any socket can be swapped", () => {
  const dir = join(import.meta.dirname, "../src/core");
  for (const f of readdirSync(dir)) {
    const code = readFileSync(join(dir, f), "utf8").replace(/^\s*\/\/.*$/gm, "");
    assert.doesNotMatch(code, /openboard|slack|\bt3\b|claude/i, f);
    assert.doesNotMatch(code, /connectors\//, `${f} imports a connector`);
  }
});
