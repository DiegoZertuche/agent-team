import { test } from "node:test";
import assert from "node:assert/strict";
import { COFFEE, highOf, place, RW, SAYS, TABLE, YOUR_DESK } from "../src/office/places.js";

type Someone = { name: string; role: string; doing: string; watches?: string; task?: { state: string }; boardUntil?: number; at?: number[]; spot?: string };
type Box = [left: number, top: number, right: number, bottom: number];
const one = (name: string, doing: string, more = {}): Someone => ({ name, role: name.split("-")[0], doing, ...more });
/** How much of the floor someone takes: the figure, and below it the name and what it is doing, in letters 6 and 4.5 wide. */
const figure = ({ at: [x, y] }: any): Box => [x - 14, y - 24, x + 14, y + 20];
const words = ({ at: [x, y], name, doing }: any): Box => { const w = Math.max(name.length * 3, SAYS[doing as keyof typeof SAYS].length * 2.25); return [x - w, y + 21, x + w, y + 41]; };
const touch = (a: Someone, on: Box[]) => [figure(a), words(a)].some((p) => on.some((q) => p[0] < q[2] && q[0] < p[2] && p[1] < q[3] && q[1] < p[3]));
const THINGS: [string, Box][] = [["the coffee machine", [COFFEE[0] - 11, COFFEE[1] - 14, COFFEE[0] + 11, COFFEE[1] + 12]], ["the review table", [TABLE[0] - 28, TABLE[1] - 17, TABLE[0] + 28, TABLE[1] + 17]], ["the person's desk", [YOUR_DESK[0] - 40, YOUR_DESK[1] - 24, YOUR_DESK[0] + 40, YOUR_DESK[1] + 36]]];
/** Give everyone a place, and say who stands on whom. A checker is small and stands next to the one it follows. */
function crowded(crew: Someone[]) {
  place(crew); const all = crew.filter((a) => a.role !== "checker"), high = highOf(crew);
  const walls: Box[] = [[-99, -99, 0, 9999], [RW, -99, 9999, 9999], [-99, high, 9999, 9999]];
  return all.flatMap((a, i) => [
    ...all.slice(i + 1).filter((b) => touch(a, [figure(b), words(b)])).map((b) => `${a.name} (${a.doing}) and ${b.name} (${b.doing})`),
    ...THINGS.filter(([, t]) => touch(a, [t])).map(([n]) => `${a.name} (${a.doing}) and ${n}`), ...(touch(a, walls) ? [`${a.name} (${a.doing}) and the wall`] : []),
  ]);
}

test("two verifiers that wait for a fix do not stand on each other", () => {
  assert.deepEqual(crowded([one("coordinator", "idle"), one("researcher-1", "idle"), one("researcher-2", "working"), one("verifier-3", "awaiting-fix", { task: { state: "working" } }), one("verifier-4", "awaiting-fix", { task: { state: "working" } })]), []);
});
test("nobody stands on someone else, whoever comes, goes, works, rests or checks", () => {
  let seed = 7; const pick = <T>(l: T[]) => l[(seed = (seed * 48271) % 2147483647) % l.length];
  const does: Record<string, string[]> = { coordinator: ["idle", "working", "asking", "reporting"], researcher: ["idle", "working", "review", "asking-lead", "stuck", "arriving"], engineer: ["idle", "working", "review", "asking-lead", "waiting", "stuck", "arriving"], verifier: ["idle", "working", "awaiting-fix", "stuck", "arriving"] };
  for (let team = 0; team < 60; team++) {
    let crew = [one("coordinator", "idle")], n = 0; const most = pick([4, 7, 12, 20]);
    for (let step = 0; step < 120; step++) {
      const a = pick(crew), role = pick(["researcher", "engineer", "verifier"]);
      if (crew.length < most && pick([0, 1, 2]) === 0) crew.push(one(`${role}-${(n++ % 9) + 1}`, "arriving"));
      else if (a.role !== "coordinator" && pick([0, 1, 2, 3, 4, 5]) === 0) crew = crew.filter((x) => x !== a);
      else { a.doing = pick(does[a.role]); a.task = a.role === "verifier" ? { state: a.doing === "awaiting-fix" ? "working" : "review" } : undefined; a.boardUntil = pick([0, 0, 0, 1]); if (a.doing === "asking" || a.doing === "reporting") a.boardUntil = 0; }
      assert.deepEqual(crowded(crew), [], `team ${team}, step ${step}`);
    }
  }
});
/** Where everyone is after they were given a place, by the name of that place. */
const spots = (crew: Someone[]) => { place(crew); return Object.fromEntries(crew.map((a) => [a.name, a.spot!.split(":")[0]])); };
const waits = { task: { state: "working" } }, checks = { task: { state: "review" } };

test("a verifier is at the review table only while there is something to check", () => {
  const v = one("verifier-1", "working", checks), e = one("engineer-1", "review"), crew = [one("coordinator", "idle"), e, v]; assert.deepEqual(spots(crew), { coordinator: "desk", "engineer-1": "checked", "verifier-1": "checks" });
  v.doing = "idle"; assert.equal(spots(crew)["verifier-1"], "checks"); // between two turns
  v.doing = "awaiting-fix"; v.task = waits.task; e.doing = "working"; assert.deepEqual(spots(crew), { coordinator: "desk", "engineer-1": "desk", "verifier-1": "lounge" });
  v.doing = "working"; v.task = checks.task; assert.equal(spots(crew)["verifier-1"], "checks");
});
test("whoever stays keeps their place when others come and go", () => {
  const crew = [one("engineer-1", "idle"), one("engineer-2", "idle"), one("verifier-1", "awaiting-fix", waits), one("verifier-2", "awaiting-fix", waits)]; place(crew); const [, two, , four] = crew.map((a) => a.spot);
  const left = [crew[1], crew[3]]; place(left); assert.deepEqual(left.map((a) => a.spot), [two, four]);
  const more = [one("engineer-3", "idle"), one("verifier-3", "awaiting-fix", waits), ...left]; place(more); assert.deepEqual(left.map((a) => a.spot), [two, four]); assert.equal(new Set(more.map((a) => a.spot)).size, 4);
  const sat = [one("engineer-1", "idle"), one("engineer-2", "idle")]; place(sat); const were = sat.map((a) => a.spot); place([...sat, one("verifier-1", "awaiting-fix", waits)]); assert.deepEqual(sat.map((a) => a.spot), were); // a verifier takes a seat of someone only when none is free
});
test("when a place is full, whoever has a desk goes there, and verifiers still find a seat", () => {
  const crew = [1, 2, 3, 4, 5].map((n) => one(`engineer-${n}`, "idle")); assert.deepEqual(Object.values(spots(crew)), ["lounge", "lounge", "lounge", "lounge", "desk"]); assert.equal(highOf(crew), 388);
  const v = one("verifier-1", "awaiting-fix", waits); assert.equal(spots([...crew, v])["verifier-1"], "lounge"); assert.equal(crew.filter((a) => a.spot === "desk").length, 2);
  crew[4].doing = "working"; assert.equal(highOf(crew), 388); assert.deepEqual(crew.map((a: any) => a.slot), [0, 1, 2, 3, 4]);
  const many = [1, 2, 3, 4, 5].map((n) => one(`verifier-${n}`, "awaiting-fix", waits)); assert.deepEqual(crowded(many), []); assert.ok(highOf(many) > 388);
  const seven = [1, 2, 3, 4, 5, 6, 7].map((n) => one(`engineer-${n}`, "idle")); place(seven); seven[6].doing = "review"; place(seven); assert.equal(highOf(seven), 468); // the desk stays when nobody sits there
});
test("a checker is next to the desk of the one it follows", () => {
  const crew = [one("coordinator", "idle"), one("coordinator-checker", "idle", { role: "checker", watches: "coordinator" }), one("engineer-1", "idle"), one("engineer-2", "idle"), one("engineer-2-checker", "idle", { role: "checker", watches: "engineer-2" })];
  place(crew); assert.deepEqual([crew[1].at, crew[4].at], [[39, 123], [173.5, 221]]);
});
