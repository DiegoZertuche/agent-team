/* Where everyone stands in a room, measured from its corner. The page draws from this, and a test checks that nobody stands on someone else.
   A figure takes up 24 above its place and 41 below, with its name and what it is doing. So these places are that far apart, or further. */
export const RW = 585, RH = 388; // a room. It is higher when a team has more desks
export const YOUR_DESK = [503, 46], LEAD = [70, 128], TABLE = [491, 204], COFFEE = [553, 248], DOOR = 363;
export const SAYS = { working: "working", "asking-lead": "waiting for a colleague", review: "being checked", "awaiting-fix": "waiting for a fix", "broke-off": "will try again soon", waiting: "waiting", asking: "needs you", stuck: "needs you", reporting: "the goal is met", idle: "resting", arriving: "starting" };

export const worker = (a) => a.role === "researcher" || a.role === "engineer";
export const calls = (a) => a.doing === "asking" || a.doing === "reporting"; // a coordinator that has something for the person walks to them
export const rests = (a) => a.doing === "idle" || a.doing === "awaiting-fix";
export const deskAt = (slot) => [70 + (slot % 3) * 134.5, 226 + Math.floor(slot / 3) * 80];

const seat = (n) => [n % 2 ? 524 : 444, 268 + Math.floor(n / 2) * 68];
const PLACES = {
  you: [[427, 62]], board: [[234, 62], [338, 62]], asks: [[176, 140], [280, 140]],
  checks: [[552, 193], [550, 128], [474, 128]], checked: [[422, 193], [400, 128]], // at the review table: who looks at the work, and whose work it is
  lounge: [0, 1, 2, 3].map(seat), below: Array.from({ length: 60 }, (_, n) => seat(n + 4)),
};
/** Where someone would like to be, best first. Without a place there they are at their own desk. Verifiers have no desk, so for them the lounge goes on below. */
function wants(a) {
  if (a.role === "coordinator" && calls(a)) return ["you"];
  if (a.role === "verifier") return rests(a) && a.task?.state !== "review" ? ["lounge", "below"] : ["checks", "lounge", "below"];
  return [...(a.boardUntil ? ["board"] : []), ...(!worker(a) ? [] : a.doing === "asking-lead" ? ["asks"] : a.doing === "review" ? ["checked"] : rests(a) ? ["lounge"] : [])];
}
/** Give everyone in a room a place of their own: `spot` is its name, `at` is where it is. Whoever is where they want to be stays there when others come and go. */
export function place(crew) {
  const held = new Set(crew.map((a) => a.spot)), taken = new Set(), stays = (a) => !!a.spot && a.spot.split(":")[0] === wants(a)[0], rank = (a) => (a.role === "verifier" ? 0 : 2) + (stays(a) ? 0 : 1);
  for (const a of [...crew].sort((p, q) => rank(p) - rank(q))) {
    if (worker(a) && a.slot === undefined) { a.slot = 0; while (crew.some((x) => x !== a && x.slot === a.slot)) a.slot++; }
    const free = wants(a).map((k) => PLACES[k].map((_, n) => `${k}:${n}`).filter((s) => !taken.has(s))).find((l) => l.length) ?? [];
    a.spot = stays(a) && !taken.has(a.spot) ? a.spot : free.find((s) => !held.has(s)) ?? free[0] ?? "desk"; taken.add(a.spot);
    const [k, n] = a.spot.split(":"); a.at = n ? PLACES[k][n] : worker(a) ? deskAt(a.slot) : LEAD;
  }
  for (const a of crew) if (a.role === "checker") { const w = crew.find((x) => x.name === a.watches), [x, y] = w && worker(w) ? deskAt(w.slot) : LEAD; a.at = [x - 31, y - 5]; }
}
/** How high a room has to be for everyone in it. */
export const highOf = (crew) => Math.max(RH, ...crew.map((a) => (worker(a) ? deskAt(a.slot)[1] + 82 : 0)), ...crew.map((a) => a.at[1] + 52));
