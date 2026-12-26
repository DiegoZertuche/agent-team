/* The page of the office. The top half draws the floor, and the bottom half is the panel, the lists and what the person clicks.
   All of it comes from /state, which says where everyone is. Nothing here is made up, except for how they walk and fidget. */
import { calls, highOf, place, rests, rowsOf, says as inWords, TALL, WIDE, worker } from "./places.js";
const $ = (id) => document.getElementById(id), cv = $("floor"), ctx = cv.getContext("2d");
const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches, narrow = matchMedia("(max-width:700px)"), touch = matchMedia("(pointer: coarse)").matches;
const afar = !/^(127\.0\.0\.1|localhost)$/.test(location.hostname), OPEN = `team office${afar ? " --phone" : ""}`; // on a phone, which came here through Tailscale
const MONO = '"IBM Plex Mono",monospace', DISP = '"Bricolage Grotesque",sans-serif', TAU = Math.PI * 2;
const C = Object.fromEntries(["bg", "surface", "ink", "muted", "line", "floor", "rug", "desk", "t0", "t1", "t2", "visor", "eye", "work", "post", "review", "alert", "idle", "accent"].map((k) => [k, getComputedStyle(document.documentElement).getPropertyValue("--" + k).trim()]));
const RING = { working: C.work, "asking-lead": C.post, review: C.review, "awaiting-fix": C.idle, "broke-off": C.idle, waiting: C.idle, asking: C.alert, stuck: C.alert, reporting: C.work, idle: C.idle, arriving: C.idle };
const rnd = (a, b) => a + Math.random() * (b - a), clip = (s, n) => (s.length > n ? s.slice(0, n - 1) + "…" : s);

/* ---------- who is where ---------- */
// A computer shows the whole floor, two rooms in a row, and moves closer to a room. A phone shows the front office or one room at a time.
let L = WIDE, W = 1200, EDGE = 10;
const front = { id: "front", x: 10, y: 10, w: 1180, h: 170 }, tall = () => L === TALL;
let H = 940, rooms = [], free = { id: "free", x: 0, y: 0, w: L.w, h: WIDE.h }, loaded = false;
const agents = new Map(), known = new Map(); // rooms and agents that were here a moment ago, so that they move instead of jump
let view = null, sel = { kind: "front" }, hover = null, here = "front", cameAt = -9999;
const cam = { x: 0, y: 0, s: 1, h: H }, camTo = { ...cam }, // h is how high the picture is, so that a room always fills the width
   mouse = { x: -999, y: -999, on: false };

const crew = (r) => [...agents.values()].filter((a) => a.room === r && !a.leaving), leadOf = (r) => crew(r).find((a) => a.role === "coordinator");
const outFront = (a) => a.role === "coordinator" && calls(a) && view !== a.room.id;
const seat = (r) => (tall() ? { x: 52, y: front.y + 212 + r.nr * 150 } : { x: 290 + (r.nr % 3) * 307, y: front.y + 98 + Math.floor(r.nr / 3) * 150 });
const card = (r) => { const p = seat(r); return { x: p.x + 58, y: p.y - 78, w: tall() ? 280 : 208, h: 130 }; }; // what the front office says about a team
const inRoom = (r, [x, y]) => ({ x: r.x + x, y: r.y + y });
const youAt = (r) => inRoom(r, r === front ? [90, tall() ? 70 : 84] : L.you), leadDesk = (r) => inRoom(r, L.lead), tableAt = (r) => inRoom(r, L.table), coffeeAt = (r) => inRoom(r, L.coffee(rowsOf(crew(r)))), door = (r) => ({ x: r.x + L.door, y: r.y + r.h - 8 }), deskAt = (r, slot) => inRoom(r, L.desk(slot));
const lounges = (a) => /^(lounge|below)/.test(a.spot ?? "");

function target(a) {
  const r = a.room, p = inRoom(r, a.at);
  if (a.leaving) return door(r);
  if (outFront(a)) return seat(r);
  if (!lounges(a)) return p;
  return performance.now() < r.coffeeUntil ? { x: coffeeAt(r).x - rnd(26, 80), y: coffeeAt(r).y + rnd(6, 40) } : { x: p.x + rnd(-1.5, 1.5), y: p.y + rnd(-1.5, 1.5) };
}
const go = (a) => { const t = target(a); a.tx = t.x; a.ty = t.y; a.wanderAt = performance.now() + rnd(2500, 6000); if (reduce) { a.x = a.tx; a.y = a.ty; } };
/** Give everyone in a room their place again, and send those there who had another one. */
function settle(r) { const all = crew(r), was = all.map((a) => String(a.at)); place(all, L); all.forEach((a, i) => { if (String(a.at) !== was[i]) go(a); }); }

/** Take in what /state says, and set everyone in motion who has somewhere else to be. */
function apply(state) {
  const now = performance.now();
  rooms = state.rooms.map((d, nr) => { const r = known.get(d.id) ?? { id: d.id, coffeeUntil: 0, seen: null }; known.set(d.id, r); return Object.assign(r, { nr, d, name: d.name }); });
  for (const r of rooms) {
    const names = new Set(r.d.agents.map((a) => a.name));
    for (const a of agents.values()) if (a.room === r && !names.has(a.name) && !a.leaving) { a.leaving = true; go(a); }
    r.d.agents.forEach((d, i) => {
      const id = `${r.id}/${d.name}`; let a = agents.get(id);
      if (!a || a.leaving) { a = { id, room: r, isNew: true, idx: i, phase: Math.random() * 6, hopAt: -9999, head: i % 3, tone: i % 3, boardUntil: 0, bubbleUntil: 0, bubble: "", x: 0, y: 0 }; agents.set(id, a); }
      Object.assign(a, d);
    });
  }
  for (const a of agents.values()) if (!rooms.includes(a.room)) agents.delete(a.id);
  for (const r of rooms) {
    // Only what was said since the last look is news. At the first look nobody runs to the board.
    const lines = [...r.d.posts.map((p) => ({ ...p, key: p.id })), ...r.d.notes.map((n) => ({ ...n, key: "note" + n.id, author: n.by, text: `to ${n.to}: ${n.text}`, note: true }))];
    for (const p of r.seen ? lines.filter((p) => !r.seen.has(p.key)) : []) {
      const a = agents.get(`${r.id}/${p.author}`); if (!a) continue;
      a.bubble = p.text.replace(/\s+/g, " "); a.bubbleUntil = now + 6500; if (!p.note && !calls(a)) a.boardUntil = now + 4000;
    }
    r.seen = new Set(lines.map((p) => p.key)); settle(r);
  }
  const moved = layout();
  for (const a of agents.values()) if (moved || a.isNew) { if (a.isNew) Object.assign(a, loaded ? door(a.room) : target(a), { isNew: false }); go(a); }
  if (view !== null && view !== "free" && !rooms.some((r) => r.id === view)) goFront();
  loaded = true;
}
/** Two rooms in a row, one free, and higher ones when a team has more desks. On a phone they are below each other. True when anything moved. */
function layout() {
  const was = JSON.stringify([H, front.h, rooms.map((r) => [r.x, r.y, r.h])]), all = [...rooms, free];
  Object.assign(front, { x: EDGE, y: EDGE, w: W - 2 * EDGE, h: tall() ? 135 + Math.max(rooms.length * 150, 60) : 170 + Math.floor(Math.max(rooms.length - 1, 0) / 3) * 150 });
  const across = tall() ? 1 : 2, gap = tall() ? 30 : EDGE; let y = front.y + front.h + gap; // a phone shows one of them, without the edge of the next
  for (let i = 0; i < all.length; i += across) {
    const row = all.slice(i, i + across), h = Math.max(...row.map((r) => (r === free ? WIDE.h : highOf(crew(r), L))));
    row.forEach((r, k) => Object.assign(r, { x: EDGE + k * (L.w + EDGE), y, w: L.w, h })); y += h + gap;
  }
  H = y; const changed = was !== JSON.stringify([H, front.h, rooms.map((r) => [r.x, r.y, r.h])]); if (changed) aim(); return changed;
}
function aim() {
  const r = view === "free" ? free : rooms.find((x) => x.id === view), m = tall() ? EDGE : 20, s = r ? W / (r.w + 2 * m) : 1;
  Object.assign(camTo, r ? { s, x: r.x - m, y: r.y - m, h: (r.h + 2 * m) * s } : { s, x: 0, y: 0, h: tall() ? front.h + 2 * EDGE : H }); if (!loaded) Object.assign(cam, camTo);
}
function zoomTo(id) {
  view = id; aim(); if (reduce) Object.assign(cam, camTo);
  const place = id === null || id === "free" ? "front" : id; if (here !== place) { here = place; cameAt = performance.now(); }
  for (const a of agents.values()) if (a.role === "coordinator") go(a);
}
/** The screen became narrow or wide: other places for everyone, and they are there at once. */
function fit() {
  L = narrow.matches ? TALL : WIDE; W = tall() ? 412 : 1200; EDGE = tall() ? 6 : 10; document.body.classList.toggle("tall", tall());
  for (const r of rooms) place(crew(r), L); layout(); aim(); Object.assign(cam, camTo); for (const a of agents.values()) { go(a); a.x = a.tx; a.y = a.ty; }
}

/* ---------- drawing ---------- */
function rr(x, y, w, h, r) { ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath(); }
const box = (x, y, w, h, r, fill, line = C.ink, lw = 1.5) => { rr(x, y, w, h, r); ctx.fillStyle = fill; ctx.fill(); if (line) { ctx.lineWidth = lw; ctx.strokeStyle = line; ctx.stroke(); } };
const write = (t, x, y, font, col = C.ink, align = "left") => { ctx.font = font; ctx.fillStyle = col; ctx.textAlign = align; ctx.fillText(t, x, y); };
const oval = (x, y, a, b) => { ctx.beginPath(); ctx.ellipse(x, y, a, b, 0, 0, TAU); };
function lines(t, max) { const out = [], words = t.split(" "); let l = ""; for (const w of words) if (l && (l + " " + w).length > max) { out.push(l); l = w; } else l = l ? l + " " + w : w; return [...out, l]; }
const steam = (x, y, now, up) => { if (reduce) return; ctx.strokeStyle = C.muted; ctx.lineWidth = 1.1; ctx.beginPath(); for (let q = 0; q <= up; q += 1.5) ctx.lineTo(x + Math.sin(now / 200 + q / 2) * 1.8, y - q); ctx.stroke(); };

/* 12 columns on a 2px grid. k ink, T the agent's colour, S skin, H hair, W white, V dark, A accent */
const spr = (rows, p, oy) => rows.forEach((row, y) => { for (let x = 0; x < 12; x++) if (row[x] !== ".") { ctx.fillStyle = p[row[x]]; ctx.fillRect(-12 + x * 2, oy + y * 2, 2.2, 2.2); } });
const BODY = ["....kkkk....", "..kkkkkkkk..", "..kTTAATTk..", "..kTTTTTTk..", "..kkkkkkkk.."], HEADS = [
  { eyes: [-6, 3, 4, 3], t: 0, rows: [".....AA.....", ".....kk.....", ".kkkkkkkkkk.", ".kTTTTTTTTk.", ".kVVVVVVVVk.", ".kVVVVVVVVk.", ".kTTTTTTTTk.", ".kkkkkkkkkk."] },
  { eyes: [-5, 2, 4, 3], t: 2, rows: ["............", "............", "..kkkkkkkk..", "kkkTTTTTTkkk", "kAkVVVVVVkAk", "kkkVVVVVVkkk", "..kTTkkTTk..", "..kkkkkkkk.."] },
  { eyes: [-6, 3, 4, 3], t: 0, rows: ["....kkkk....", "...kTTTTk...", "..kTTTTTTk..", ".kTTTTTTTTk.", ".kVVVVVVVVk.", ".kVVVVVVVVk.", ".kTTTAATTTk.", ".kkkkkkkkkk."] }];
const YOU = { body: ["...kkkkkk...", "..kTWAAWTk..", "..kTTAATTk..", "..kTTAATTk..", "..kkkkkkkk.."], head: ["............", "..kkkkkkkk..", ".kHHHHHHHHk.", ".kHHSSSSHHk.", ".kSSSSSSSSk.", ".kSSSSSSSSk.", ".kSSSkkSSSk.", "..kkkkkkkk.."] };

function bot(a, f) {
  const v = HEADS[a.head], ph = a.phase, on = f.typing && Math.sin(f.now / 90 + ph) > 0 ? 1 : 0, s = f.moving && !reduce && Math.sin(f.now / 90 + ph) > 0 ? 2 : 0;
  ctx.fillStyle = C.ink; ctx.fillRect(-5, 6, 4, 8 - s); ctx.fillRect(1, 6, 4, 6 + s);
  ctx.fillRect(-11, -3, 3, f.typing ? 5 + on : 8); if (!f.wave) ctx.fillRect(8, -3, 3, f.typing ? 6 - on : 8);
  const p = { k: C.ink, T: [C.t0, C.t1, C.t2][a.tone], V: C.visor, A: C.accent }; spr(BODY, p, -4); spr(v.rows, p, -20);
  const [l, r, row, sz] = v.eyes, ey = -20 + row * 2, shut = f.asleep || (!reduce && (f.now + ph * 900) % 4200 < 120); ctx.fillStyle = C.eye;
  for (const x of [l, r]) if (shut) ctx.fillRect(x - 0.5, ey + sz / 2 - 0.7, sz + 1, 1.4); else ctx.fillRect(x + Math.round(f.gx * 0.6), ey + Math.round(f.gy * 0.6), sz, sz);
  return -22 + v.t * 2; // the top of its head
}
/** What shows someone's role: a headset, a magnifying glass, or a reader's glasses. */
function gear(a) {
  ctx.strokeStyle = C.ink; ctx.fillStyle = C.ink; ctx.lineWidth = 1.6;
  if (a.role === "coordinator") { ctx.beginPath(); ctx.arc(0, -13, 12.5, Math.PI * 1.08, Math.PI * 1.92); ctx.stroke(); rr(-14.5, -15, 4, 7, 1.5); ctx.fill(); ctx.beginPath(); ctx.moveTo(-12.5, -8); ctx.quadraticCurveTo(-11, -4, -6, -5); ctx.stroke(); }
  if (a.role === "verifier") { oval(15, 2, 4.5, 4.5); ctx.fillStyle = C.surface; ctx.fill(); ctx.stroke(); ctx.beginPath(); ctx.moveTo(12, 6); ctx.lineTo(9, 10); ctx.stroke(); }
}
function drawAgent(a, now) {
  const moving = Math.abs(a.x - a.tx) + Math.abs(a.y - a.ty) > 1.5, over = hover === a.id, chosen = sel.kind === "agent" && sel.id === a.id, small = a.role === "checker";
  const off = !a.room.d.up, st = off ? "idle" : a.doing, asleep = off || (!moving && !over && (st === "arriving" || (rests(a) && a.role !== "coordinator"))), red = calls(a) || st === "stuck", ph = a.phase, col = RING[st], x = a.x, gy = a.y + 15;
  let up = reduce ? 0 : moving ? Math.sin(now / 70 + ph) * 1.6 : Math.sin(now / 600 + ph) * 0.7;
  if (!reduce && red && !off && !moving) up -= Math.abs(Math.sin(now / 260 + ph)) * 3;
  const hop = (now - a.hopAt) / 520; if (!reduce && hop >= 0 && hop < 1) up -= Math.abs(Math.sin(hop * TAU)) * 9 * (1 - hop);
  ctx.save(); if (off) ctx.globalAlpha = 0.45;
  if (small) { ctx.translate(x, a.y + 12); ctx.scale(0.62, 0.62); ctx.translate(-x, -a.y - 12); }
  // the ring on the ground says how it is doing
  ctx.lineWidth = rests(a) || st === "arriving" ? 1 : 2.4; ctx.strokeStyle = ctx.fillStyle = col; if (st === "review") ctx.setLineDash([4, 3]); oval(x, gy, 15, 5.5); if (st === "reporting") ctx.fill(); else ctx.stroke(); ctx.setLineDash([]);
  if (red && st !== "reporting" && !off) { const p = reduce ? 0 : (now / 900) % 1; ctx.lineWidth = 1.5; ctx.save(); ctx.globalAlpha *= 1 - p; oval(x, gy, 20 + p * 8, 8 + p * 3); ctx.stroke(); ctx.restore(); }
  if (chosen || over) { ctx.lineWidth = 1.5; ctx.strokeStyle = C.ink; ctx.setLineDash([3, 3]); oval(x, a.y - 3, 24, 24); ctx.stroke(); ctx.setLineDash([]); }
  const r = outFront(a) ? front : a.room, inside = mouse.on && mouse.x >= r.x && mouse.x <= r.x + r.w && mouse.y >= r.y && mouse.y <= r.y + r.h, d = Math.hypot(mouse.x - x, mouse.y - a.y) || 1;
  const [gx, gyy] = inside ? [(mouse.x - x) / d * 1.6, (mouse.y - a.y) / d * 1.2] : red ? [Math.sign(youAt(r).x - x) * 1.2, -1.1] : moving ? [Math.sign(a.tx - x) * 1.4, 0] : st === "asking-lead" ? [-1.6, 0] : st === "working" ? [1.7, -0.4] : [0, 0];
  ctx.translate(x, a.y + up); ctx.strokeStyle = C.ink; ctx.lineWidth = 1.6; ctx.lineJoin = "round";
  const wave = !reduce && !asleep && (over || (red && !moving)), top = bot(a, { now, moving, asleep, wave, gx, gy: gyy, typing: !moving && st === "working" && a.role !== "verifier" && !reduce });
  gear(a);
  if (wave) { ctx.strokeStyle = C.ink; ctx.lineWidth = 1.6; ctx.beginPath(); ctx.moveTo(8, 3); ctx.lineTo(14 + Math.sin(now / 110 + ph) * 2.5, -8); ctx.stroke(); }
  if (!off && (red || st === "asking-lead")) {
    const by = top - 13 - (red && !reduce ? Math.abs(Math.sin(now / 220 + ph)) * 4 : 0), c = red ? (st === "reporting" ? C.work : C.alert) : C.post;
    ctx.fillStyle = c; ctx.beginPath(); ctx.moveTo(-4, by + 7); ctx.lineTo(0, by + 13); ctx.lineTo(4, by + 7); ctx.fill(); oval(0, by, 9, 9); ctx.fill(); write(red ? (st === "reporting" ? "✓" : "!") : "?", 0, by + 4.5, "700 13px " + MONO, "#fff", "center");
  } else if (asleep && !reduce && !off) { const z = (now / 1400 + ph) % 1; ctx.globalAlpha = 1 - z; write("z", 13, top + 6 - z * 8, "500 9px " + MONO, C.muted); }
  ctx.restore();
}
function label(a) {
  const strong = hover === a.id || (sel.kind === "agent" && sel.id === a.id); if (a.role === "checker" && !strong) return; // the one beside it already has its name
  write(a.name, a.x, a.y + 31, `${strong ? 600 : 500} ${L.type[0]}px ${MONO}`, C.ink, "center");
  if ((tall() || cam.s > 1.35) && a.role !== "checker") write(clip(L.short[a.doing] && a.room.d.up ? L.short[a.doing] : says(a), 26), a.x, a.y + 40, `400 ${L.type[1]}px ${MONO}`, C.muted, "center");
}
function bubble(a, now) {
  if (now > a.bubbleUntil || !a.bubble || outFront(a)) return;
  const board = !!a.spot?.startsWith("board"), t = clip(a.bubble, board ? 34 : 40), r = a.room, font = `400 ${L.type[2]}px ${MONO}`; ctx.font = font; const w = ctx.measureText(t).width + 14, x = board && !tall() ? a.x + 16 : Math.max(r.x + 6, Math.min(a.x - w / 2, r.x + r.w - w - 6)), y = board ? a.y - 12 : Math.max(r.y + 4, a.y - 50);
  box(x, y, w, 18, 6, C.surface, C.ink, 1); write(t, x + 7, y + 12.5, font);
}

/* a desk with a computer. The screen is on while someone works there */
const CODE = ["{ }", "</>", "ok", "++", "fn"], WORDS = ["?", "[1]", "“ ”", "abc", "!"];
const chair = (p) => box(p.x - 13, p.y - 15, 26, 30, 6, C.rug);
function desk(a, p, now) {
  const { x, y } = p, on = a.room.d.up && a.doing === "working" && Math.hypot(a.x - x, a.y - y) < 3, ph = a.phase, reads = a.role === "researcher";
  if (on) { ctx.globalAlpha = reduce ? 0.12 : 0.11 + 0.05 * Math.sin(now / 400 + ph); ctx.fillStyle = C.work; oval(x + 29, y - 9, 27, 21); ctx.fill(); ctx.globalAlpha = 1; }
  box(x - 42, y + 3, 90, 20, 4, C.desk); box(x - 38, y + 18.5, 82, 2.6, 1.3, on ? C.work : C.line, null);
  ctx.fillStyle = C.ink; ctx.fillRect(x + 27, y, 4, 6); ctx.fillRect(x + 21, y + 5, 16, 2.5); box(x + 14, y - 22, 30, 22, 3, C.visor);
  if (on) {
    ctx.save(); ctx.beginPath(); ctx.rect(x + 16, y - 20, 26, 18); ctx.clip(); const sc = reduce ? 0 : now / 300 + ph * 10, base = Math.floor(sc);
    for (let i = 0; i < 6; i++) { const n = base + i, ind = reads ? 0 : (n * 7) % 3 * 3; ctx.fillStyle = n % 3 ? C.eye : C.work; ctx.fillRect(x + 17.5 + ind, y - 19 + (i - sc + base) * 3.6, Math.min((reads ? 15 : 7) + (n * 13 + a.idx * 5) % 5 * 3.4, 23 - ind), 1.8); }
    ctx.restore();
  } else { ctx.fillStyle = C.muted; ctx.fillRect(x + 28, y - 12, 2, 2); }
  box(x - 13, y + 7, 26, 9, 2, C.surface, C.ink, 1); const tick = Math.floor(now / 110);
  for (let kx = 0; kx < 7; kx++) for (let ky = 0; ky < 2; ky++) { ctx.fillStyle = on && !reduce && (tick * (ky + 2) + kx * 3 + a.idx) % 7 === 0 ? C.work : C.line; ctx.fillRect(x - 11.2 + kx * 3.3, y + 8.8 + ky * 3.2, 2.4, 2.2); }
  if (reads) for (const [i, c] of [C.t2, C.t1, C.surface].entries()) box(x - 37 + i, y + 13 - i * 3.4, 15, 3.4, 0.6, c, C.ink, 1); // books
  else if (a.role === "coordinator") { box(x - 36, y + 9, 10, 7, 2, C.surface, C.ink, 1.2); ctx.strokeStyle = C.work; ctx.lineWidth = 1.6; for (const n of [-0.7, 0, 0.7]) { ctx.beginPath(); ctx.moveTo(x - 31, y + 9); ctx.quadraticCurveTo(x - 31 + n * 5, y + 2, x - 31 + n * 9, y - 1 + Math.abs(n) * 3); ctx.stroke(); } }
  else { box(x - 35, y + 7, 8, 9, 2, C.surface, C.ink, 1.2); if (on) steam(x - 31, y + 5, now, 8); }
  if (on && !reduce) for (let i = 0; i < 2; i++) { const tt = now / 2000 + ph + i * 0.5, t = tt % 1; ctx.globalAlpha = (1 - t) * 0.9; write((reads ? WORDS : CODE)[(Math.floor(tt) + i * 2 + a.idx) % 5], x + 29 + Math.sin(t * 5 + i) * 5, y - 26 - t * 18, "600 8px " + MONO, C.work, "center"); ctx.globalAlpha = 1; }
}
function drawYou(r, now) {
  const { x, y } = youAt(r), at = here === r.id, dy = y + 14; box(x - 13, y - 22, 26, 30, 7, C.desk);
  if (at) {
    const pop = reduce ? 1 : Math.min(1, (now - cameAt) / 350), s = pop < 1 ? 0.6 + 0.4 * pop + Math.sin(pop * Math.PI) * 0.15 : 1, sip = !reduce && (now / 1000) % 9 > 7.6, tb = !reduce && Math.sin(now / 95) > 0 ? 1 : 0;
    ctx.save(); ctx.translate(x, y + (reduce ? 0 : Math.sin(now / 700) * 0.6)); ctx.scale(s, s); ctx.translate(0, 7); ctx.fillStyle = C.ink; ctx.fillRect(-11, -3, 3, 6 + tb);
    if (sip) { ctx.fillRect(8, -9, 3, 8); box(4, -15, 7, 6, 1.5, C.surface); } else ctx.fillRect(8, -3, 3, 7 - tb);
    const p = { k: C.ink, T: C.accent, S: "#f2c9a0", H: "#5a3a22", W: C.surface, A: C.ink }; spr(YOU.body, p, -4); spr(YOU.head, p, -20);
    ctx.fillStyle = "#2a1a10"; const blink = !reduce && now % 3700 < 110; for (const e of [-6, 3]) ctx.fillRect(e, blink ? -10.7 : -12, 3, blink ? 1.4 : 3); ctx.restore();
  }
  box(x - 40, dy, 80, 22, 5, C.desk); box(x - 12, dy - 5, 24, 12, 2.5, C.visor, null); if (at) { ctx.fillStyle = C.eye; for (const l of [0, 1]) ctx.fillRect(x - 9, dy - 2 + l * 4, reduce ? 12 : 6 + ((Math.sin(now / 240 + l * 2) + 1) / 2) * 12, 1.6); }
  box(x + 22, dy + 5, 8, 9, 2, C.surface); if (at) steam(x + 26, dy + 3, now, 9);
  box(x - 36, dy + 6, 24, 11, 2, C.accent, null); write("YOU", x - 24, dy + 14.5, "700 7.5px " + MONO, "#fff", "center"); write(at ? "YOUR DESK" : "YOUR DESK · AWAY", x, r === front ? dy + 36 : r.y + 15, "500 10px " + MONO, C.muted, "center");
}
function drawFront(now) {
  const r = front; box(r.x, r.y, r.w, r.h, 10, C.rug, C.ink, 2.5); write("Front office", r.x + 14, r.y + 28, "700 16px " + DISP); drawYou(r, now);
  const how = "Go to a folder in your terminal and run `team up`. The team gets a room here.", n = rooms.reduce((s, t) => s + t.d.asks.length, 0);
  if (loaded && !rooms.length) { const [x, y] = tall() ? [r.x + 14, r.y + 146] : [300, r.y + 70]; write("No team is running.", x, y, "700 18px " + DISP); lines(how, tall() ? 46 : 99).forEach((l, i) => write(l, x, y + 26 + i * 18, "500 13px " + MONO, C.muted)); }
  else if (loaded && tall()) write(n ? `${n} ${n === 1 ? "thing waits" : "things wait"} for you` : "Nothing waits for you", 158, r.y + 80, "500 13px " + MONO, n ? C.alert : C.muted);
  for (const t of rooms) {
    const a = leadOf(t), p = seat(t), { x, y, w, h } = card(t), wide = tall() ? 34 : 24, out = a && outFront(a), ask = a?.doing === "asking", d = t.d; chair(p);
    box(x, y, w, h, 8, C.surface, ask ? C.alert : C.ink, ask ? 3 : 1.2);
    if (out) { ctx.fillStyle = C.surface; ctx.beginPath(); ctx.moveTo(x + 2, y + 42); ctx.lineTo(x - 10, y + 50); ctx.lineTo(x + 2, y + 58); ctx.fill(); ctx.beginPath(); ctx.moveTo(x, y + 42); ctx.lineTo(x - 10, y + 50); ctx.lineTo(x, y + 58); ctx.stroke(); }
    write(clip(t.name, wide - 3), x + 12, y + 23, "700 15px " + DISP); const small = "500 12px " + MONO, stuck = d.asks.length;
    if (ask) { const mine = d.asks.filter((q) => q.who === a.name); write(mine.length > 1 ? `Has ${mine.length} things for you:` : "Asks you:", x + 12, y + 42, small, C.alert); lines(mine.at(-1).short, wide).slice(0, 4).forEach((l, i, all) => write(i === 3 && lines(mine.at(-1).short, wide).length > 4 ? clip(l + " …", wide) : l, x + 12, y + 61 + i * 17, "500 12.5px " + MONO)); continue; }
    const busy = d.agents.filter((q) => q.doing === "working" && q.role !== "checker").length;
    write(!d.up ? "Its program has stopped" : d.goal_state === "finished" ? "The goal is met" : d.paused ? "Paused" : d.goal ? `${busy} at work` : "No goal yet", x + 12, y + 42, small, d.up ? C.muted : C.alert);
    write(d.total ? `${d.done}/${d.total} briefs done` : d.goal ? "no briefs yet" : "it waits for one from you", x + 12, y + 62, small, C.muted); box(x + 12, y + 71, w - 24, 7, 3.5, C.line, null); if (d.done) box(x + 12, y + 71, Math.max(8, (w - 24) * d.done / d.total), 7, 3.5, C.work, null);
    write(stuck ? "Someone needs you" : d.goal_state === "finished" ? "read its report" : "nothing for you", x + 12, y + 102, small, stuck ? C.alert : C.muted);
    if (tall() && !stuck) write("go in ›", x + w - 12, y + 116, small, C.accent, "right");
  }
}
function drawRoom(r, now) {
  const over = view === null && mouse.on && roomAt(mouse) === r; ctx.save(); rr(r.x, r.y, r.w, r.h, 10); ctx.fillStyle = C.floor; ctx.fill();
  if (r === free) {
    ctx.setLineDash([8, 7]); ctx.lineWidth = over ? 3 : 2; ctx.strokeStyle = over ? C.ink : C.muted; ctx.stroke(); ctx.restore();
    write("+", r.x + r.w / 2, r.y + r.h / 2, "700 46px " + DISP, C.muted, "center"); return write("Free room. This is how you start a team here", r.x + r.w / 2, r.y + r.h / 2 + 34, "500 13px " + MONO, C.muted, "center");
  }
  ctx.clip(); ctx.fillStyle = C.line; for (let x = r.x + 22; x < r.x + r.w; x += 30) for (let y = r.y + 22; y < r.y + r.h; y += 30) ctx.fillRect(x, y, 1.5, 1.5); ctx.restore();
  rr(r.x, r.y, r.w, r.h, 10); ctx.lineWidth = view === r.id || over ? 4 : 2.5; ctx.strokeStyle = C.ink; ctx.stroke();
  const small = "500 10px " + MONO, c = coffeeAt(r), t = tableAt(r), [lx, ly, lw] = L.lounge(rowsOf(crew(r))), bx = r.x + L.board[0], by = r.y + L.board[1], bw = L.board[2];
  box(r.x + lx, r.y + ly, lw, r.h - ly - (tall() ? 8 : 10), 14, C.rug, null); write("LOUNGE", r.x + lx + 10, r.y + ly + 12, small, C.muted);
  box(c.x - 11, c.y - 14, 22, 26, 4, C.desk); box(c.x - 6, c.y - 9, 12, 7, 2, C.visor, null); box(c.x - 4, c.y + 3, 8, 6, 1.5, C.surface); if (now < r.coffeeUntil) for (const k of [-5, 0, 5]) steam(c.x + k, c.y - 16, now, 14);
  box(bx, by, bw, 22, 4, C.visor, C.post, 1); ctx.fillStyle = C.eye; for (let n = 0; n < Math.min(r.d.posts.length, 8); n++) ctx.fillRect(bx + 8 + n * 20, by + 5 + n % 2 * 3, 13, 9); write("BOARD", bx + bw / 2, by + 35, small, C.muted, "center");
  oval(t.x, t.y, 28, 17); ctx.fillStyle = C.desk; ctx.fill(); ctx.lineWidth = 1.5; ctx.strokeStyle = C.ink; ctx.stroke(); write("REVIEW", t.x, t.y + 3, "500 8px " + MONO, C.muted, "center"); r.d.tasks.filter((q) => q.state === "review").slice(0, 4).forEach((_, i) => box(t.x - 20 + i * 9, t.y - 13 + i % 2 * 2, 8, 10, 0.5, C.surface, C.ink, 1));
  drawYou(r, now); chair(leadDesk(r)); for (const a of crew(r)) if (worker(a)) chair(deskAt(r, a.slot));
  const l = leadOf(r); if (l && outFront(l)) write("out front, for you", leadDesk(r).x + 4, leadDesk(r).y + 37, small, C.muted, "center");
  write(clip(r.name, 24), r.x + 14, r.y + 28, "700 16px " + DISP); write(clip(r.d.goal ?? "no goal yet", 32), r.x + 14, r.y + 43, "400 10.5px " + MONO, C.muted); write(!r.d.up ? "stopped" : `${r.d.done}/${r.d.total} briefs${r.d.paused ? " · paused" : ""}`, r.x + 14, r.y + 56, "400 10.5px " + MONO, r.d.up ? C.muted : C.alert);
}
function badge(r, now) {
  const n = r.d.asks.length; if (view === r.id || !n) return; const x = r.x + r.w - 20, y = r.y + 20 - (reduce ? 0 : Math.abs(Math.sin(now / 300)) * 3);
  box(x - 22, y - 13, 44, 26, 13, C.alert, C.surface, 2); write("! " + n, x, y + 5, "700 14px " + MONO, "#fff", "center");
}
let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000), cssW = cv.clientWidth, need = Math.round(cssW * (devicePixelRatio || 1)), k = reduce ? 1 : 1 - Math.exp(-dt * 7); last = now;
  for (const p of ["x", "y", "s", "h"]) cam[p] = Math.abs(camTo[p] - cam[p]) < 0.001 ? camTo[p] : cam[p] + (camTo[p] - cam[p]) * k;
  const high = Math.round(need * cam.h / W);
  if (cv.width !== need || cv.height !== high) { cv.width = need; cv.height = high; cv.style.height = cssW * cam.h / W + "px"; }
  const b = cv.width / W;
  ctx.setTransform(b, 0, 0, b, 0, 0); ctx.fillStyle = C.surface; ctx.fillRect(0, 0, W, cam.h); ctx.setTransform(b * cam.s, 0, 0, b * cam.s, -cam.x * b * cam.s, -cam.y * b * cam.s);
  drawFront(now); for (const r of [...rooms, free]) drawRoom(r, now);
  for (const a of agents.values()) {
    if (a.boardUntil && now > a.boardUntil) { a.boardUntil = 0; settle(a.room); }
    if (!reduce && lounges(a) && !a.leaving && a.room.d.up && now > a.wanderAt) go(a);
    const dx = a.tx - a.x, dy = a.ty - a.y, d = Math.hypot(dx, dy), step = (a.role === "coordinator" && d > 160 ? 1100 : rests(a) ? 60 : 130) * dt;
    if (d > step && !reduce) { a.x += dx / d * step; a.y += dy / d * step; } else { a.x = a.tx; a.y = a.ty; if (a.leaving) agents.delete(a.id); }
  }
  const all = [...agents.values()], things = all.map((a) => [a.y, () => drawAgent(a, now)]);
  for (const a of all) { if (worker(a) && !a.leaving) { const p = deskAt(a.room, a.slot); things.push([p.y + 0.5, () => desk(a, p, now)]); } if (a.role === "coordinator") for (const p of [leadDesk(a.room), seat(a.room)]) things.push([p.y + 0.5, () => desk(a, p, now)]); }
  things.sort((p, q) => p[0] - q[0]).forEach((t) => t[1]()); all.forEach(label); all.forEach((a) => bubble(a, now)); rooms.forEach((r) => badge(r, now));
  requestAnimationFrame(frame);
}

/* ---------- the panel and the lists ---------- */
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
/** Text that agents wrote. Everything is escaped first, and then only bold, code and web addresses get a tag. */
const rich = (s) => `<div class="text">${esc(s).replace(/`([^`\n]+)`/g, "<code>$1</code>").replace(/\*\*([^*\n]+)\*\*/g, "<b>$1</b>").replace(/_\((.+?)\)_/g, "($1)").replace(/\bhttps?:\/\/(?:(?!&#(?:34|39|60|62);)[^\s<`])+/g, (u) => { const end = u.match(/[.,;:)]*$/)[0]; const a = end ? u.slice(0, -end.length) : u; return `<a href="${a}" target="_blank" rel="noopener noreferrer">${a}</a>${end}`; })}</div>`;
const clock = (at) => { const d = new Date(at), t = d.toTimeString().slice(0, 5); return d.toDateString() === new Date().toDateString() ? t : `${d.toLocaleDateString([], { month: "short", day: "numeric" })} ${t}`; };
const button = (text, act, room, more = {}, main = false) => `<button type="button"${main ? ' class="primary"' : ""} data-act="${act}" data-room="${esc(room)}"${Object.entries(more).map(([k, v]) => ` data-${k}="${esc(v)}"`).join("")}>${text}</button>`;
const form = (key, act, room, more, hint, text) => `<form data-act="${act}" data-room="${esc(room)}" data-key="${esc(key)}"${Object.entries(more).map(([k, v]) => ` data-${k}="${esc(v)}"`).join("")}><textarea name="text" aria-label="${esc(hint)}" placeholder="${esc(hint)}"></textarea><div class="actions"><button${act === "answer" && more.kind !== "question" ? "" : ' class="primary"'}>${text}</button></div></form>`;
/** Where the person writes to an agent. It stays in view while they read on. */
const talk = (r, a, key) => `<div class="talk">${form(key, "tell", r.id, { agent: a.name }, r.d.asks.some((q) => q.who === a.name) ? `Say something else to ${a.name}` : `Message ${a.name}`, "Send")}${told(key)}</div>`;
const talkTo = (r) => (r.d.up && r.d.agents.some((a) => a.role === "coordinator" && a.doing !== "arriving") ? `<button type="button" data-talk="${esc(r.id)}">Talk to the coordinator</button>` : "");
/** What an agent posted, and what the person told it. An answer to them is shown in full. */
function talked(r, a) {
  const start = `your person told ${a.name}: `, mine = new Set(r.d.posts.filter((p) => p.author === "runner" && p.text.startsWith(start)).map((p) => p.thread));
  return r.d.posts.filter((p) => p.author === a.name || (p.author === "runner" && p.text.startsWith(start))).slice(-6).reverse().map((p) => (p.author === "runner" ? `<time>${clock(p.at)} you</time>${rich(p.text.slice(start.length))}` : `<time>${clock(p.at)} ${esc(a.name)}</time>${rich(mine.has(p.thread) ? p.text : clip(p.text, 600))}`));
}
const list = (items) => (items.length ? `<ul class="list">${items.map((i) => `<li>${i}</li>`).join("")}</ul>` : '<p class="where">nothing yet</p>');
const said = new Map(), told = (key) => (said.has(key) ? `<p class="said${said.get(key).bad ? " bad" : ""}" role="status">${esc(said.get(key).text)}</p>` : "");

/** One thing that waits for the person, with what they can do about it. */
function askCard(r, q) {
  const key = `${r.id}/ask${q.id}`, more = { id: q.id, kind: q.kind }, how = {
    plan: () => `<div class="actions">${button("Approve", "answer", r.id, { ...more, text: "approve", key }, true)}</div>${form(key, "answer", r.id, more, "Or say what to change", "Send back")}`,
    question: () => form(key, "answer", r.id, more, "Your answer", "Answer"),
    session: () => `<div class="actions">${button("Open its session", "open", r.id, { agent: q.who, key }, true)}</div>`,
    restart: () => `<div class="actions">${button("Start it again", "retry", r.id, { agent: q.who, key }, true)}</div>`,
    resume: () => `<div class="actions">${button("Let them go on", "resume", r.id, { key }, true)}</div>`,
    board: () => '<p class="where">Write in that thread on the board. `team board` opens it.</p>',
  };
  return `<section class="ask">${rich(q.text)}${(how[q.kind === "review" ? "plan" : q.kind] ?? how.question)()}${told(key)}</section>`;
}
const says = (a) => (!a.room.d.up ? "stopped" : a.waits && a.doing === "waiting" ? `waiting until ${new Date(a.waits.until).toTimeString().slice(0, 5)}` : inWords(a.doing, WIDE));
const pill = (a) => `<span class="pill ${a.room.d.up ? a.doing : "idle"}">${says(a)}</span>`;
const goalForm = (r) => (r.d.up && (r.d.goal_state !== "active") ? form(`${r.id}/goal`, "goal", r.id, {}, "What do you want done? Say why, how you will know it is done, and what to leave alone", r.d.goal ? "Set the next goal" : "Set the goal") + told(`${r.id}/goal`) : told(`${r.id}/goal`));
const down = (r) => (r.d.up ? "" : '<p class="said bad">The program that runs this team has stopped. Nothing is lost: run <code>team up</code> in its folder.</p>');
const post = (p) => `<time>${clock(p.at)} ${esc(p.author)}</time>${rich(clip(p.text, 1200))}`;

function panel() {
  if (sel.kind === "agent") {
    const a = agents.get(sel.id); if (!a || a.leaving) { sel = view && view !== "free" ? { kind: "room", id: view } : { kind: "front" }; return panel(); }
    const r = a.room, asks = r.d.asks.filter((q) => q.who === a.name), checker = r.d.agents.find((x) => x.watches === a.name), notes = r.d.notes.filter((n) => n.to === a.name || n.by === a.name), key = `${r.id}/${a.name}`;
    return `<h2>${esc(a.name)}</h2><p class="where">${a.role}${a.watches ? `, follows ${esc(a.watches)}` : ""} in ${esc(r.name)}</p>${pill(a)}${down(r)}${asks.map((q) => askCard(r, q)).join("")}${!r.d.up ? "" : a.role === "checker" || a.doing === "arriving" ? told(key) : talk(r, a, key)}
      ${a.doing === "reporting" ? `<h3>Its report</h3>${rich(r.d.report)}` : ""}${a.doing === "waiting" && a.waits ? `<h3>Waiting for</h3>${rich(a.waits.why)}` : ""}${a.question ? `<h3>${a.task?.state === "blocked" ? "Blocked, because" : "Asked"}</h3>${rich(a.question)}` : ""}
      ${worker(a) || a.role === "verifier" ? `<h3>Current brief</h3>${a.task ? `<b>${esc(a.task.title)}</b>${a.task.body ? `<details data-open="${esc(key)}/brief"><summary>What was asked</summary>${rich(a.task.body)}</details>` : ""}` : '<p class="where">none</p>'}` : ""}
      ${a.role === "checker" ? "" : `<h3>Latest posts</h3>${list(talked(r, a))}`}
      <h3>Latest steps</h3>${list([...a.steps].reverse().map((s) => `<time>${clock(s.at)}</time>${esc(s.text)}`))}
      ${checker || a.role === "checker" ? `<h3>Notes from ${a.role === "checker" ? "it" : "its checker"}</h3>${list([...notes].reverse().map((n) => `<time>${clock(n.at)}</time>${rich(n.text)}`))}` : ""}
      ${r.d.up ? `<h3>Everything it did</h3><div class="actions">${button("Open its session", "open", r.id, { agent: a.name, key })}</div>` : ""}`;
  }
  if (sel.kind === "free") return `<h2>Free room</h2><p>In your terminal, go to a folder, new or existing, and start a team:</p><pre>mkdir my-project &amp;&amp; cd my-project\nteam up</pre><p>Its room shows up here by itself. Then go in and say what you want done.</p>`;
  const r = rooms.find((x) => x.id === sel.id);
  if (sel.kind === "board" && r) return `<h2>Board</h2><p class="where">${esc(r.name)}, newest first. <code>team board</code> opens the board itself, with its threads.</p>${list([...r.d.posts].reverse().map(post))}`;
  if ((sel.kind === "room" || sel.kind === "you") && r) {
    const d = r.d;
    return `<h2>${esc(r.name)}</h2>${down(r)}${d.asks.length ? `<p class="where">${d.asks.length === 1 ? "One thing waits" : `${d.asks.length} things wait`} for you</p>${d.asks.map((q) => askCard(r, q)).join("")}` : '<p class="where">Nothing waits for you</p>'}${talkTo(r) && `<div class="actions">${talkTo(r)}</div>`}
      ${d.problems.length ? `<h3>Problems</h3>${list(d.problems.map(esc))}` : ""}${d.report ? `<h3>Report</h3>${rich(d.report)}` : ""}${goalForm(r)}
      ${d.goal ? `<h3>Goal${d.goal_state === "finished" ? ", met" : ""}</h3>${d.goal.length > 260 ? `<details data-open="${esc(r.id)}/goal"><summary>${esc(clip(d.goal.replace(/\s+/g, " "), 200))}</summary>${rich(d.goal)}</details>` : rich(d.goal)}` : ""}
      <h3>Briefs, ${d.done} of ${d.total} done</h3><progress max="${d.total || 1}" value="${d.done}"></progress>${d.tasks.length ? list(d.tasks.map((t) => `${t.state === "done" ? "✓" : t.id + "."} ${esc(t.title)}<br><time>${{ ready: "waiting", working: "being done", blocked: "blocked", review: "being checked", done: "done" }[t.state]}${t.holder ? `, ${esc(t.holder)}` : `, for ${/^[aeiou]/.test(t.role) ? "an" : "a"} ${t.role}`}</time>`)) : ""}
      ${d.up && d.goal_state === "active" ? `<h3>All of them at once</h3><div class="actions">${d.paused ? button("Let them go on", "resume", r.id, { key: r.id }, true) : button("Pause the team", "pause", r.id, { key: r.id })}</div>${told(r.id)}` : ""}`;
  }
  sel = { kind: "front" }; const n = rooms.reduce((s, x) => s + x.d.asks.length, 0);
  return `<h2>Front office</h2><p class="where">${n ? `${n} ${n === 1 ? "thing waits" : "things wait"} for you` : "Nothing waits for you"}</p>${rooms.map((x) => `${x.d.asks.map((q) => `<h3>${esc(x.name)}, ${esc(q.who)}</h3>${askCard(x, q)}`).join("")}`).join("")}<h3>Teams</h3>${list(rooms.map((x) => `<b>${esc(x.name)}</b><br>${x.d.up ? `${x.d.done} of ${x.d.total} briefs done${x.d.goal_state === "finished" ? ", the goal is met" : ""}` : "stopped"}<div class="actions"><button type="button" data-go="${esc(x.id)}">Go in</button>${talkTo(x)}</div>`))}`;
}

/** Change a part of the page only when it is different, and keep what the person is typing, where they are, and what they opened. */
const shown = new Map(), drafts = new Map(), opened = new Set();
function put(id, html) {
  if (shown.get(id) === html) return;
  const el = $(id), at = document.activeElement, inside = el.contains(at), key = inside && at.closest("[data-key]")?.dataset.key, typing = at.tagName === "TEXTAREA" && [at.selectionStart, at.selectionEnd]; if (touch && inside && typing) return; // a phone closes its keyboard when the field goes, so the news waits until they are done
  shown.set(id, html); const which = inside && at.dataset.id, top = el.scrollTop;
  el.innerHTML = html; el.scrollTop = top;
  for (const f of el.querySelectorAll("form[data-key]")) f.elements.text.value = drafts.get(f.dataset.key) ?? "";
  for (const d of el.querySelectorAll("details[data-open]")) d.open = opened.has(d.dataset.open);
  if (typing && key) { const t = [...el.querySelectorAll("form[data-key]")].find((f) => f.dataset.key === key)?.elements.text; t?.focus(); t?.setSelectionRange(...typing); }
  else if (which) [...el.querySelectorAll("[data-id]")].find((b) => b.dataset.id === which)?.focus();
}
function refresh() {
  const deep = tall() && view !== null && sel.kind !== "room", all = rooms.filter((r) => r.d.up).flatMap((r) => r.d.agents), n = rooms.reduce((s, r) => s + r.d.asks.length, 0), stat = (v, t) => `<div class="stat"><b>${v}</b>${t}</div>`;
  put("stats", stat(rooms.length, rooms.length === 1 ? "team" : "teams") + stat(all.filter((a) => a.doing === "working").length, "at work") + stat(all.filter((a) => a.doing === "idle").length, "resting") + (n ? `<button type="button" class="stat alert"><b>${n}</b>waiting for you</button>` : stat(n, "waiting for you")));
  $("back").hidden = view === null && !(tall() && sel.kind !== "front"); $("back").textContent = `Back to the ${deep ? "room" : "front office"}`;
  keep(); document.title = `${n ? `(${n}) ` : ""}Agent office`; put("panel", panel());
  put("roster", rooms.map((r) => `<div class="row"><span class="rn">${esc(r.name)}</span>${crew(r).map((a) => `<button type="button" data-id="${esc(a.id)}" aria-pressed="${sel.kind === "agent" && sel.id === a.id}"><i class="g ${r.d.up ? a.doing : "idle"}"></i>${esc(a.name)}</button>`).join("")}</div>`).join("") || '<p class="where">nobody</p>');
  const posts = rooms.flatMap((r) => r.d.posts.map((p) => ({ ...p, room: r.name }))).sort((p, q) => q.at - p.at).slice(0, 14);
  put("feed", posts.map((p) => `<li><span class="who${p.author === "you" ? " you" : ""}">${clock(p.at)} ${esc(p.author)}</span>${rich(clip(p.text, 320))}<span class="rm">${esc(p.room)}</span></li>`).join("") || "<li>Nothing yet</li>");
}

/* ---------- talking to the program ---------- */
let key = null; try { key = localStorage.getItem("office-key"); } catch { /* this browser keeps nothing, so the link is needed each time */ }
const notice = (t) => { $("notice").textContent = t; $("notice").hidden = !t; };
async function ask(path, body = {}) {
  const r = await fetch(path, { method: "POST", headers: key ? { "x-office-key": key } : {}, body: JSON.stringify(body), signal: path === "/state" ? AbortSignal.timeout(15000) : undefined }), j = await r.json();
  if (!r.ok) throw Object.assign(new Error(j.error), { status: r.status }); return j;
}
async function signIn() {
  const code = location.hash.slice(1); if (!code) return; history.replaceState(null, "", "/");
  try { key = (await ask("/sign-in", { code })).key; try { localStorage.setItem("office-key", key); } catch { /* as above */ } } catch (e) { if (!key) notice(`That did not work: ${e.message}.`); }
}
let timer;
async function update() {
  clearTimeout(timer);
  try { apply(await ask("/state")); notice(""); refresh(); }
  catch (e) { notice(e.status === 401 ? `This ${afar ? "device" : "browser"} is not signed in to the office. Run \`${OPEN}\` in your terminal and ${afar ? `scan the code or open the link that it shows${standalone ? ", then put the page on your home screen again" : ""}` : "open the link it prints"}.` : e.status ? `The office could not look at your teams: ${e.message}` : afar ? "This device cannot reach the office. Is your computer awake, and is Tailscale on, here and there? If the office was closed, run `team office` to open it again." : "The office has closed. Your teams go on without it. Run `team office` to open it again."); }
  timer = setTimeout(update, document.hidden ? 8000 : afar ? 3000 : 1500);
}
document.addEventListener("visibilitychange", () => { if (!document.hidden) update(); });
/** An iPhone keeps what a page on the home screen knows apart from the browser, so that page has to sign in by itself. It opens at the address that this page has now, so that gets a new code. */
const standalone = navigator.standalone === true; let coded = false;
function keep() { put("keep", !afar || standalone || navigator.standalone === undefined || !key ? "" : coded ? "<p>Now choose Share, and then Add to Home Screen. Open it from there within five minutes, and it stays signed in.</p>" : '<button type="button">Put this on your home screen</button>'); }
$("keep").addEventListener("click", async (e) => { if (!e.target.closest("button")) return; try { history.replaceState(null, "", `/#${(await ask("/code")).code}`); coded = true; keep(); } catch (x) { notice(`That did not work: ${x.message}.`); } });
/** Something the person clicked or wrote. What the team says to it is shown next to where they did it. */
async function act(el, args) {
  const { act: cmd, room, key: at } = el.dataset, buttons = el.tagName === "FORM" ? [...el.querySelectorAll("button")] : [el]; buttons.forEach((b) => (b.disabled = true));
  const tab = cmd === "open" ? window.open("about:blank", "_blank") : null; // opened at once, because a browser blocks what comes later
  try {
    const { text } = await ask("/do", { room, cmd, args });
    if (cmd === "open") { if (!/^https?:\/\//.test(text)) { tab?.close(); said.set(at, { text: `Its session: ${text}` }); } else if (tab) { tab.opener = null; tab.location = text; } else said.set(at, { text: `Your browser blocked the page: ${text}` }); }
    else { drafts.delete(at); said.set(at, { text }); }
  } catch (e) { tab?.close(); said.set(at, { text: e.message, bad: true }); }
  buttons.forEach((b) => (b.disabled = false)); done(); shown.delete("panel"); refresh(); update();
}
$("panel").addEventListener("input", (e) => { const f = e.target.closest("form[data-key]"); if (f) drafts.set(f.dataset.key, e.target.value); });
$("panel").addEventListener("toggle", (e) => { const k = e.target.dataset?.open; if (k) opened[e.target.open ? "add" : "delete"](k); }, true);
/** Enter sends a message, as in any chat. On a phone it starts a new line, because the button is right there. */
$("panel").addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing && !touch && e.target.closest(".talk form")) { e.preventDefault(); e.target.form.requestSubmit(); } });
const given = (d) => ({ id: Number(d.id) || undefined, agent: d.agent, text: d.text });
$("panel").addEventListener("submit", (e) => { e.preventDefault(); const f = e.target, text = f.elements.text.value.trim(); if (text) act(f, { ...given(f.dataset), text }); else f.elements.text.focus(); });
$("panel").addEventListener("click", (e) => { const g = e.target.closest("[data-go]"), t = e.target.closest("[data-talk]"), b = e.target.closest("button[data-act]"); if (g) goIn(g.dataset.go); else if (t) talkWith(t.dataset.talk); else if (b) act(b, given(b.dataset)); });

/* ---------- moving around ---------- */
/** On a phone the keyboard goes when they are done with a field, and what they asked for is brought into view. */
const done = () => { if (touch && document.activeElement?.tagName === "TEXTAREA") document.activeElement.blur(); };
const bring = (el) => { if (tall()) el.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" }); }, stage = document.querySelector(".stage");
const choose = (s) => { done(); sel = s; $("panel").scrollTop = 0; refresh(); if (s.kind === "agent" || s.kind === "board") bring($("panel")); };
const talkWith = (id) => { const a = crew(rooms.find((r) => r.id === id)).find((x) => x.role === "coordinator"); if (!a) return; if (view !== id) zoomTo(id); choose({ kind: "agent", id: a.id }); $("panel").querySelector(".talk textarea")?.focus({ preventScroll: true }); };
const goFront = () => { zoomTo(null); choose({ kind: "front" }); }, goIn = (id) => { zoomTo(id); choose({ kind: "room", id }); bring(stage); };
narrow.addEventListener("change", () => { fit(); refresh(); });
const within = (p, r) => p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h, roomAt = (p) => [...rooms, free].find((r) => within(p, r));
const world = (e) => { const b = cv.getBoundingClientRect(); return { x: (e.clientX - b.left) * W / b.width / cam.s + cam.x, y: (e.clientY - b.top) * cam.h / b.height / cam.s + cam.y }; };
function agentAt(p) { let hit = null, best = 1; for (const a of agents.values()) { const small = a.role === "checker", d = Math.hypot(a.x - p.x, a.y + (small ? 2 : -4) - p.y) / ((small ? 11 : 22) * (tall() ? 1.4 : 1)); if (d < best) { best = d; hit = a; } } return hit; }
if (!touch) cv.addEventListener("mousemove", (e) => { Object.assign(mouse, world(e), { on: true }); hover = agentAt(mouse)?.id ?? null; cv.style.cursor = hover || roomAt(mouse) || (view === null && within(mouse, front)) ? "pointer" : "default"; });
cv.addEventListener("mouseleave", () => { mouse.on = false; hover = null; });
cv.addEventListener("click", (e) => {
  const p = world(e), a = agentAt(p), r = roomAt(p); if (a) { a.hopAt = performance.now(); if (view !== a.room.id && !outFront(a)) zoomTo(a.room.id); return choose({ kind: "agent", id: a.id }); }
  if (view === null && within(p, front)) { const t = rooms.find((x) => within(p, card(x))); if (tall()) { if (t && !t.d.asks.length) goIn(t.id); else bring($("panel")); return; } return choose(t ? { kind: "room", id: t.id } : { kind: "front" }); }
  if (!r) return goFront(); if (view !== r.id) { zoomTo(r.id); return choose(r === free ? { kind: "free" } : { kind: "room", id: r.id }); } if (r === free) return;
  const c = coffeeAt(r), [bx, by, bw] = L.board;
  if (Math.abs(p.x - c.x) < 18 && Math.abs(p.y - c.y) < 22) { r.coffeeUntil = performance.now() + 7000; for (const x of crew(r)) if (lounges(x)) go(x); }
  choose({ kind: within(p, { x: r.x + bx - 10, y: r.y + by - 7, w: bw + 20, h: 48 }) ? "board" : "room", id: r.id });
});
$("back").addEventListener("click", () => { if (tall() && view !== null && sel.kind !== "room") choose({ kind: "room", id: view }); else goFront(); bring(stage); });
$("stats").addEventListener("click", (e) => { if (e.target.closest("button")) { goFront(); bring($("panel")); } });
addEventListener("keydown", (e) => { if (e.key === "Escape") { if (document.activeElement?.tagName === "TEXTAREA") document.activeElement.blur(); else goFront(); } });
$("roster").addEventListener("click", (e) => { const a = agents.get(e.target.closest("button")?.dataset.id); if (!a) return; a.hopAt = performance.now(); zoomTo(a.room.id); choose({ kind: "agent", id: a.id }); });
addEventListener("hashchange", async () => { await signIn(); update(); });

fit(); requestAnimationFrame(frame); await signIn(); update();
