/* Where everyone stands in a room, measured from its corner. The page draws from this, and a test checks that nobody stands on someone else.
   A figure takes up 24 above its place and 41 below, with its name and what it is doing. So these places are that far apart, or further. */
export const SAYS = { working: "working", "asking-lead": "waiting for a colleague", review: "being checked", "awaiting-fix": "waiting for a fix", "broke-off": "will try again", waiting: "waiting", asking: "needs you", stuck: "needs you", reporting: "the goal is met", idle: "resting", arriving: "starting" };

/** The room as a computer shows it. `rows` is how many rows of desks there are, and `type` is how high the letters below a figure are. */
export const WIDE = {
  w: 585, h: 388, you: [503, 46], lead: [70, 128], table: [491, 204], door: 363, board: [216, 7, 176], type: [10, 7.5, 9.5], short: {},
  desk: (slot) => [70 + (slot % 3) * 134.5, 226 + Math.floor(slot / 3) * 80],
  coffee: (_rows) => [553, 248], lounge: (_rows) => [404, 230, 164], seat: (n, _rows) => [n % 2 ? 524 : 444, 268 + Math.floor(n / 2) * 68],
  spots: {
    you: [[427, 62]], board: [[234, 62], [338, 62]], asks: [[176, 140], [280, 140]],
    checks: [[552, 193], [550, 128], [474, 128]], checked: [[422, 193], [400, 128]], // at the review table: who looks at the work, and whose work it is
  },
};
/** The same room for a phone: narrow, with bigger letters, and the lounge below the desks. */
export const TALL = {
  w: 400, h: 0, you: [345, 46], lead: [62, 140], table: [306, 234], door: 200, board: [14, 206, 176], type: [11, 8.5, 10.5], short: { "asking-lead": "needs a colleague" },
  desk: (slot) => [68 + (slot % 3) * 132, 372 + Math.floor(slot / 3) * 80],
  coffee: (rows) => [381, 376 + rows * 80], lounge: (rows) => [8, 342 + rows * 80, 384], seat: (n, rows) => [50 + (n % 4) * 90, 382 + rows * 80 + Math.floor(n / 4) * 68],
  spots: { you: [[262, 62]], board: [[56, 268], [156, 268]], asks: [[170, 140], [290, 140]], checks: [[350, 231], [350, 300], [250, 300]], checked: [[246, 231]] },
};
const LOUNGE = 4, BELOW = 60; // seats. Verifiers have no desk, so for them the lounge goes on below

export const says = (doing, plan) => plan.short[doing] ?? SAYS[doing];
export const worker = (a) => !["coordinator", "verifier", "checker"].includes(a.role); // also with a role that was made for the project
export const calls = (a) => a.doing === "asking" || a.doing === "reporting"; // a coordinator that has something for the person walks to them
export const rests = (a) => a.doing === "idle" || a.doing === "awaiting-fix";

/** Where someone would like to be, best first. Without a place there they are at their own desk. */
function wants(a) {
  if (a.role === "coordinator" && calls(a)) return ["you"];
  if (a.role === "verifier") return rests(a) && a.task?.state !== "review" ? ["lounge", "below"] : ["checks", "lounge", "below"];
  return [...(a.boardUntil ? ["board"] : []), ...(!worker(a) ? [] : a.doing === "asking-lead" ? ["asks"] : a.doing === "review" ? ["checked"] : rests(a) ? ["lounge"] : [])];
}
/** How many rows of desks there are. A desk stays where it is when nobody sits there. */
export const rowsOf = (crew) => Math.max(1, ...crew.filter(worker).map((a) => Math.floor((a.slot ?? 0) / 3) + 1));
/** Give everyone in a room a place of their own: `spot` is its name, `at` is where it is. Whoever is where they want to be stays there when others come and go. */
export function place(crew, plan = WIDE) {
  const count = (k) => (k === "lounge" ? LOUNGE : k === "below" ? BELOW : plan.spots[k].length), names = (k) => Array.from({ length: count(k) }, (_, n) => `${k}:${n}`);
  const there = (spot) => { const [k, n] = (spot ?? "").split(":"); return !!n && Number(n) < count(k); };
  const held = new Set(crew.map((a) => a.spot)), taken = new Set(), stays = (a) => there(a.spot) && a.spot.split(":")[0] === wants(a)[0], rank = (a) => (a.role === "verifier" ? 0 : 2) + (stays(a) ? 0 : 1);
  for (const a of [...crew].sort((p, q) => rank(p) - rank(q))) {
    if (worker(a) && a.slot === undefined) { a.slot = 0; while (crew.some((x) => x !== a && x.slot === a.slot)) a.slot++; }
    const free = wants(a).map((k) => names(k).filter((s) => !taken.has(s))).find((l) => l.length) ?? [];
    a.spot = stays(a) && !taken.has(a.spot) ? a.spot : free.find((s) => !held.has(s)) ?? free[0] ?? "desk"; taken.add(a.spot);
  }
  const rows = rowsOf(crew);
  for (const a of crew) {
    const [k, n] = a.spot?.split(":") ?? [], w = a.role === "checker" && crew.find((x) => x.name === a.watches);
    if (a.role === "checker") { const [x, y] = w && worker(w) ? plan.desk(w.slot) : plan.lead; a.at = [x - 31, y - 5]; }
    else a.at = !n ? (worker(a) ? plan.desk(a.slot) : plan.lead) : k === "lounge" || k === "below" ? plan.seat(Number(n) + (k === "below" ? LOUNGE : 0), rows) : plan.spots[k][n];
  }
}
/** How high a room has to be for everyone in it. */
export const highOf = (crew, plan = WIDE) => Math.max(plan.h, plan.seat(0, rowsOf(crew))[1] + 52, ...crew.map((a) => (worker(a) ? plan.desk(a.slot)[1] + 82 : 0)), ...crew.map((a) => a.at[1] + 52));
