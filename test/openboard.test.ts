import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import openboard, { split } from "../src/connectors/messages/openboard.ts";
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

test("a post that is too long for the board goes in as a message with the rest below it", { skip: missing }, async () => {
  const dir = mkdtempSync(join(tmpdir(), "team-ob-")), b = openboard({ project: "demo", repo: "/repo", dir, shared: dir, options: {} });
  const list = Array.from({ length: 400 }, (_, i) => `- task ${i} was checked by someone who had not seen it`).join("\n");
  try {
    await b.setup(["runner", "ada"]);
    const start = (await b.since(null)).bookmark, p = await b.post("ada", `@you all done\n\n${list}`);
    const { posts } = await b.since(start), all = posts.map((x) => x.text).join("\n");
    assert.ok(posts.length > 1); assert.deepEqual([posts[0].id, posts[0].thread, posts[0].mentions], [p.id, p.thread, ["you"]]);
    assert.ok(posts.every((x) => x.author === "ada" && x.thread === p.thread)); assert.match(posts[0].text, /^@you all done\n/);
    assert.deepEqual(all.match(/- task .*/g), list.split("\n")); // every line, whole and in order

    // The board has a longer name for the person than we do, and it is that one that has to fit.
    const start2 = (await b.since(null)).bookmark, r = await b.post("ada", `@you ${"x".repeat(9990)}`, p.thread), two = (await b.since(start2)).posts;
    assert.equal(r.thread, p.thread); assert.ok(two.length > 1 && two.every((x) => x.thread === p.thread));
    const start3 = (await b.since(null)).bookmark; await b.post("ada", "x".repeat(10_000)); assert.equal((await b.since(start3)).posts.length, 1);
  } finally { await b.close!(); rmSync(dir, { recursive: true, force: true }); }
});

test("a long text is cut where a reader would pause, and nothing gets lost", () => {
  const more = "\n\n(more below)", cut = (s: string, max: number) => split(s, max, more);
  assert.deepEqual(cut("short", 40), ["short"]); assert.deepEqual(cut("x".repeat(40), 40), ["x".repeat(40)]);
  assert.deepEqual(cut("one two\nthree\n\nfour five\nsix\n\nseven eight nine ten", 44), [`one two\nthree\n\nfour five\nsix${more}`, "seven eight nine ten"]); // between paragraphs
  assert.deepEqual(cut("- first line\n- second line\n- third line is here", 40), [`- first line\n- second line${more}`, "- third line is here"]); // between lines
  assert.deepEqual(cut("the plan\n\n1. first\n2. second\n3. third\n4. fourth", 42), [`the plan\n\n1. first\n2. second${more}`, "3. third\n4. fourth"]); // a blank line near the start would leave the first message almost empty
  assert.deepEqual(cut("aaaa bbbb cccc dddd eeee ffff gggg hhhh iiii", 34), [`aaaa bbbb cccc dddd${more}`, "eeee ffff gggg hhhh iiii"]); // between words
  for (const s of ["y".repeat(500), "😀".repeat(250), `x${"😀".repeat(250)}`, `intro\n\n${"z".repeat(300)}\n\nend`]) {
    const l = cut(s, 60); assert.ok(l.every((x) => x.length <= 60 && x.isWellFormed()), "each part fits, and no character is cut in two");
    assert.equal(l.map((x) => x.replace(more, "")).join("").replaceAll("\n", ""), s.replaceAll("\n", ""));
  }
});
