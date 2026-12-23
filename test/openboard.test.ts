import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import openboard from "../src/connectors/messages/openboard.ts";
import { signInAsPerson } from "./person.ts";

const missing = (() => { try { execFileSync("openboard", ["--version"], { stdio: "ignore" }); return false; } catch { return "openboard is not installed"; } })();

test("the real Openboard: names, threads, mentions, bookmarks, a person, and a restart", { skip: missing }, async () => {
  const dir = mkdtempSync(join(tmpdir(), "team-ob-"));
  const make = () => openboard({ project: "demo", repo: "/repo", dir, shared: dir, options: {} });
  let b = make();
  try {
    await b.setup(["runner", "ada", "ben"]);
    const start = (await b.since(null)).bookmark;
    const p = await b.post("ada", "- hello @ben and @you");
    assert.equal((await b.post("ben", "got it", p.thread)).thread, p.thread);

    const one = await b.since(start);
    assert.deepEqual(one.posts.map((x) => [x.author, x.person, x.text, x.mentions]), [["ada", false, "- hello @ben and @you", ["ben", "you"]], ["ben", false, "got it", []]]);
    assert.deepEqual((await b.since(one.bookmark)).posts, []);
    assert.deepEqual((await b.read(p.thread)).map((x) => x.text), ["- hello @ben and @you", "got it"]);
    assert.deepEqual((await b.read()).map((x) => x.id), [p.id]);

    const say = await signInAsPerson(await b.signIn!());
    await say("@ada approve", "team/demo", p.thread);
    const two = await b.since(one.bookmark);
    assert.deepEqual(two.posts.map((x) => [x.author, x.person, x.thread, x.mentions]), [["you", true, p.thread, ["ada"]]]);

    await b.close!(); b = make(); await b.setup(["runner", "ada", "ben", "cy"]); // same board, one more agent
    await b.post("cy", "late but here"); assert.deepEqual((await b.since(two.bookmark)).posts.map((x) => x.author), ["cy"]);
  } finally { await b.close!(); rmSync(dir, { recursive: true, force: true }); }
});
