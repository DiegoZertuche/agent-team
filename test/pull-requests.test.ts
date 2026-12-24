import { test } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { command } from "../src/core/commands.ts";
import { git } from "../src/project.ts";
import { openPr } from "../src/pr.ts";
import { as, e1, lead, team, v1, you } from "./helpers.ts";
import { repo } from "./repo.ts";

/** A repo with a remote, a branch of the team, and a stand-in for `gh` that keeps what it is told. */
function online() {
  const r = repo(), root = join(r.main, ".."), bare = join(root, "remote.git"), bin = join(root, "gh"), log = join(root, "gh-calls"); git(root, "init", "-q", "--bare", "remote.git"); git(r.main, "remote", "add", "origin", bare); git(r.main, "push", "-q", "origin", "main");
  git(r.main, "switch", "-q", "-c", "login"); r.put(r.main, "login.txt", "1"); git(r.main, "switch", "-q", "main");
  writeFileSync(bin, `#!/bin/sh\necho "$@" >> '${log}'\ncase "$1 $2" in\n"pr list") cat '${root}/open' 2>/dev/null || echo '[]' ;;\n"pr create") if [ -f '${root}/broken' ]; then echo "no permission" >&2; exit 1; fi; cat > '${root}/body'; echo "Warning: 1 uncommitted change" >&2; echo https://example.com/pull/7 ;;\n"pr edit") cat > '${root}/body' ;;\nesac\n`); chmodSync(bin, 0o755);
  return { ...r, root, bin, calls: () => (existsSync(log) ? readFileSync(log, "utf8") : ""), body: () => readFileSync(join(root, "body"), "utf8"), there: () => git(bare, "for-each-ref", "--format=%(refname:short) %(objectname)", "refs/heads").trim().split("\n") };
}

test("a pull request puts only that branch online, and a second time it brings the open one up to date", () => {
  const o = online(); try {
    git(o.main, "branch", "secret"); assert.equal(openPr(o.main, { branch: "login", title: "Log in; $(x) \"y\"", body: "What and why\n", gh: o.bin }), "https://example.com/pull/7");
    assert.deepEqual(o.there(), [`login ${o.code.at("login")}`, `main ${o.code.at("main")}`]); assert.match(o.calls(), /^pr create --head login --title Log in; \$\(x\) "y" --body-file -$/m); assert.equal(o.body(), "What and why\n");
    git(o.main, "switch", "-q", "login"); const more = o.put(o.main, "more.txt", "2"); writeFileSync(join(o.root, "open"), '[{"number":7,"url":"https://example.com/pull/7"}]');
    assert.equal(openPr(o.main, { branch: "login", title: "Log in", body: "Better", base: "dev", gh: o.bin }), "https://example.com/pull/7"); assert.ok(o.there().includes(`login ${more}`)); assert.match(o.calls(), /^pr edit 7 --title Log in --body-file - --base dev$/m); assert.equal(o.calls().match(/pr create/g)!.length, 1); assert.equal(o.body(), "Better");
  } finally { o.end(); }
});
test("what someone else put online is never overwritten, and what is missing is said in plain words", () => {
  const o = online(); try {
    const other = o.code.at("main"); git(o.main, "push", "-q", "origin", "main:login"); git(o.main, "switch", "-q", "--orphan", "x"); o.put(o.main, "theirs.txt", "t"); git(o.main, "push", "-q", "--force", "origin", "x:login"); const theirs = o.there();
    assert.throws(() => openPr(o.main, { branch: "login", title: "t", body: "", gh: o.bin }), /`login` could not be put online[\s\S]*rejected/); assert.deepEqual(o.there(), theirs); assert.doesNotMatch(o.calls(), /create|edit/); assert.ok(other);
    assert.throws(() => openPr(o.main, { branch: "login", title: "t", body: "", gh: join(o.root, "nothing") }), /cli\.github\.com/); git(o.main, "push", "-q", "origin", ":login"); writeFileSync(join(o.root, "broken"), "");
    assert.throws(() => openPr(o.main, { branch: "login", title: "t", body: "", gh: o.bin }), /`login` is online, but[\s\S]*no permission/); git(o.main, "remote", "remove", "origin"); assert.throws(() => openPr(o.main, { branch: "login", title: "t", body: "", gh: o.bin }), /no remote/);
  } finally { o.end(); }
});
test("the team opens pull requests only when its person allowed that, and only for its own finished work", async () => {
  const r = repo("engineer-1"), x = await team({}, ["engineer-1", "verifier-1"]); const { t } = x; t.code = r.code; try {
    x.store.run("update agents set state='active', workdir=? where name='engineer-1'", r.at("engineer-1")); t.setGoal(you, "ship it"); t.brief(lead, { to: "engineer", title: "login", done: "ok", files: ["login.txt"], branch: "login" }); t.dispatch(); git(r.at("engineer-1"), "switch", "-q", "-c", "team/task-1", "login");
    const pr = (by = e1, name = "login", more = {}) => command(t, by, "pr", { name, title: "Log in", ...more });
    await assert.rejects(pr(), /has not allowed[\s\S]*`team prs on`/); t.mayOpen = () => true; await assert.rejects(pr(), /nothing in `login` yet/); r.put(r.at("engineer-1"), "login.txt", "1"); await t.done(e1, 1, "ok");
    await assert.rejects(pr(e1, "main"), /not a branch of the team/); await assert.rejects(pr(v1), /whoever did the work/); await assert.rejects(pr(as("engineer-1-checker")), /only reads/); await assert.rejects(pr(e1, "login", { title: " " }), /title/); assert.equal(await pr(), "login"); assert.equal(x.board.posts.some((p) => /pull request/.test(p.text)), false);
    await pr(e1, "login", { url: "https://example.com/pull/7" }); assert.match(x.board.posts.at(-1)!.text, /pull request for `login`: Log in\nhttps:\/\/example\.com\/pull\/7/); assert.match(t.branches(), /^`login`: login \(task 1\)\. Pull request: https:\/\/example\.com\/pull\/7$/);
    await t.report(lead, "done"); assert.match(x.board.posts.at(-1)!.text, /Everything is in the branch `login`, with a pull request: https:\/\/example\.com\/pull\/7\. Merging it is up to you\./);
  } finally { r.end(); }
});
