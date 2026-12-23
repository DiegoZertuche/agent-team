import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { git } from "../src/project.ts";
import { repo } from "./repo.ts";

test("a goal gets a new branch at the commit the person has now, and never takes over an old one", () => {
  const r = repo(); try {
    assert.equal(r.code.begin(), "team/result"); assert.equal(r.code.at("team/result"), r.code.at("HEAD", r.main));
    const now = r.put(r.main, "a.txt", "a"); assert.equal(r.code.begin(), "team/result-2"); assert.equal(r.code.at("team/result-2"), now); assert.notEqual(r.code.at("team/result"), now);
    assert.equal(git(r.main, "branch", "--show-current").trim(), "main"); assert.equal(r.code.exists("team/result-2"), true); assert.equal(r.code.exists("team/result-3"), false);
  } finally { r.end(); }
});
test("finished work moves the branch forward, and only from where its author last saw it", () => {
  const r = repo("a", "b"); try {
    const b = r.code.begin(), start = r.code.at(b), one = r.put(r.at("a"), "one.txt", "1"), two = r.put(r.at("b"), "two.txt", "2");
    r.code.land(b, one, start); assert.equal(r.code.at(b), one);
    assert.throws(() => r.code.land(b, two, start)); assert.equal(r.code.at(b), one); // someone else was first
    assert.deepEqual([r.code.has(one, start), r.code.has(two, one)], [true, false]);
  } finally { r.end(); }
});
test("someone who has the branch open sees the new work too, and their own changes stay", () => {
  const r = repo("a", "look"); try {
    const b = r.code.begin(), start = r.code.at(b); git(r.at("look"), "switch", "-q", b);
    const one = r.put(r.at("a"), "one.txt", "1"); r.code.land(b, one, start);
    assert.equal(readFileSync(join(r.at("look"), "one.txt"), "utf8"), "1"); assert.equal(r.code.dirty(r.at("look")), false);
    writeFileSync(join(r.at("look"), "shared.txt"), "mine\n"); const two = r.put(r.at("a"), "shared.txt", "theirs\n");
    assert.throws(() => r.code.land(b, two, one)); assert.equal(r.code.at(b), one); assert.equal(readFileSync(join(r.at("look"), "shared.txt"), "utf8"), "mine\n");
    git(r.at("look"), "switch", "-q", "--detach"); git(r.at("look"), "switch", "-q", b, "--discard-changes"); git(r.at("a"), "switch", "-q", "--detach", start); const apart = r.put(r.at("a"), "three.txt", "3");
    assert.throws(() => r.code.land(b, apart, one)); assert.equal(r.code.at(b), one); // no merge is made in their folder either
  } finally { r.end(); }
});
test("what a commit changes counts both names of a moved file, and names with spaces or accents", () => {
  const r = repo("a"); try {
    const from = r.code.at("HEAD", r.at("a")); r.put(r.at("a"), "un café.txt", "x"); r.g(r.at("a"), "mv", "shared.txt", "moved.txt"); r.g(r.at("a"), "commit", "-qm", "move");
    assert.deepEqual(r.code.changed(from, r.code.at("HEAD", r.at("a"))).sort(), ["moved.txt", "shared.txt", "un café.txt"]);
  } finally { r.end(); }
});
test("an agent's own commits are the ones that nobody handed in", () => {
  const r = repo("a", "b"); try {
    const start = r.code.at("HEAD", r.main), one = r.put(r.at("a"), "one.txt", "1"); r.put(r.at("b"), "two.txt", "2"); r.g(r.at("b"), "merge", "-q", "--no-edit", one);
    const b = r.code.at("HEAD", r.at("b")); assert.deepEqual(r.code.own(b, [start, one]), ["two.txt"]); assert.deepEqual(r.code.own(one, [start, one]), []);
  } finally { r.end(); }
});
