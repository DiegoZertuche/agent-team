import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const ROOT = join(import.meta.dirname, ".."), readme = readFileSync(join(ROOT, "README.md"), "utf8");
test("the install step in the README puts a working `team` command on the path", () => {
  assert.match(readme, /^npm install -g \.$/m);
  const to = mkdtempSync(join(tmpdir(), "team-install-")), at = (cwd: string, cmd: string, ...a: string[]) => execFileSync(cmd, a, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, PATH: `${join(to, "bin")}:${process.env.PATH}` } });
  at(ROOT, "npm", "install", "-g", ".", "--prefix", to, "--offline", "--no-audit", "--no-fund");
  assert.equal(at(tmpdir(), "sh", "-c", "command -v team").trim(), join(to, "bin/team")); assert.match(at(to, "team", "help"), /a coordinator and the agents it briefs/);
});
