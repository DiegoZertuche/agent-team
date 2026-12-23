/* A QR code for the terminal, so that a phone can open a link without anyone typing it.
   It holds bytes, at error correction level M, in versions 1 to 9: up to 180 of them. The steps are those of ISO/IEC 18004. */

/** For each version: check bytes per block, blocks, data bytes per block, and how many of the blocks hold one byte more. */
const VERSIONS = [[10, 1, 16, 0], [16, 1, 28, 0], [26, 1, 44, 0], [18, 2, 32, 0], [24, 2, 43, 0], [16, 4, 27, 0], [18, 4, 31, 0], [22, 4, 38, 2], [22, 5, 36, 2]];
const MASKS: ((x: number, y: number) => boolean)[] = [(x, y) => (x + y) % 2 === 0, (_, y) => y % 2 === 0, (x) => x % 3 === 0, (x, y) => (x + y) % 3 === 0, (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0, (x, y) => x * y % 2 + x * y % 3 === 0, (x, y) => (x * y % 2 + x * y % 3) % 2 === 0, (x, y) => ((x + y) % 2 + x * y % 3) % 2 === 0];

/** Multiply in the field of 256 numbers that the check bytes are made in. */
const times = (a: number, b: number) => { let r = 0; for (let i = 7; i >= 0; i--) { r = (r << 1) ^ ((r >> 7) * 0x11d); if (b >> i & 1) r ^= a; } return r; };
/** The check bytes for one block: what is left after dividing it by a polynomial with `n` roots. */
function check(data: number[], n: number) {
  const by = Array(n).fill(0); by[n - 1] = 1; for (let i = 0, root = 1; i < n; i++, root = times(root, 2)) for (let j = 0; j < n; j++) by[j] = times(by[j], root) ^ (by[j + 1] ?? 0);
  const rest = Array(n).fill(0); for (const d of data) { const f = d ^ rest.shift(); rest.push(0); by.forEach((c, i) => (rest[i] ^= times(c, f))); }
  return rest as number[];
}
/** All bytes that go in, in the order in which they are drawn: the blocks take turns. */
function bytes(text: Buffer, [each, blocks, size, longer]: number[]) {
  const room = blocks * size + longer, all: number[] = [0x40 | text.length >> 4]; // "bytes follow" and how many, which leaves everything half a byte off
  for (let i = 0, was = text.length; i <= text.length; i++) { const b = text[i] ?? 0; all.push((was & 15) << 4 | b >> 4); was = b; }
  for (let pad = 0xec; all.length < room; pad ^= 0xfd) all.push(pad);
  const parts = Array.from({ length: blocks }, (_, i) => { const from = i * size + Math.max(0, i - (blocks - longer)); return all.slice(from, from + size + (i >= blocks - longer ? 1 : 0)); }), checks = parts.map((p) => check(p, each));
  const turns = (l: number[][]) => Array.from({ length: Math.max(...l.map((p) => p.length)) }, (_, i) => l.flatMap((p) => p[i] ?? [])).flat();
  return [...turns(parts), ...turns(checks)];
}
/** `value`, followed by its check bits. */
const checked = (value: number, bits: number, by: number) => { let r = value << bits; for (let i = 31 - Math.clz32(r); i >= bits; i--) if (r >> i & 1) r ^= by << i - bits; return value << bits | r; };

function dots(text: Buffer, version: number) {
  const n = version * 4 + 17, on = Array.from({ length: n }, () => Array<boolean>(n).fill(false)), fixed = on.map((r) => [...r]);
  const set = (x: number, y: number, v: boolean) => { if (on[y]?.[x] !== undefined) { on[y][x] = v; fixed[y][x] = true; } };
  for (let i = 0; i < n; i++) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0); }
  const last = n - 7, marks = version === 1 ? [] : version < 7 ? [6, last] : [6, (6 + last) / 2, last];
  for (const cy of marks) for (const cx of marks) if (!(cx === 6 && cy === 6) && !(cx === 6 && cy === last) && !(cx === last && cy === 6)) for (let y = -2; y < 3; y++) for (let x = -2; x < 3; x++) set(cx + x, cy + y, Math.max(Math.abs(x), Math.abs(y)) !== 1);
  for (const [cx, cy] of [[3, 3], [n - 4, 3], [3, n - 4]]) for (let y = -4; y < 5; y++) for (let x = -4; x < 5; x++) { const d = Math.max(Math.abs(x), Math.abs(y)); set(cx + x, cy + y, d !== 2 && d !== 4); }
  if (version > 6) { const v = checked(version, 12, 0x1f25); for (let i = 0; i < 18; i++) { const a = n - 11 + i % 3, b = Math.floor(i / 3), bit = !!(v >> i & 1); set(a, b, bit); set(b, a, bit); } }
  const format = (mask: number) => {
    const f = checked(mask, 10, 0x537) ^ 0x5412, bit = (i: number) => !!(f >> i & 1); // level M is 00, so only the mask is in it
    for (let i = 0; i < 15; i++) { if (i < 8) { set(8, i < 6 ? i : i + 1, bit(i)); set(n - 1 - i, 8, bit(i)); } else { set(i === 8 ? 7 : 14 - i, 8, bit(i)); set(8, n - 15 + i, bit(i)); } }
    set(8, n - 8, true);
  };
  format(0);
  // The bytes go up and down in pairs of columns, from the right, around everything that is fixed.
  const all = bytes(text, VERSIONS[version - 1]); let k = 0;
  for (let right = n - 1, up = true; right > 0; right -= right === 8 ? 3 : 2, up = !up) for (let i = 0; i < n; i++) for (const x of [right, right - 1]) { const y = up ? n - 1 - i : i; if (!fixed[y][x]) { on[y][x] = !!((all[k >> 3] ?? 0) >> 7 - (k & 7) & 1); k++; } }
  const flip = (m: number) => { for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (!fixed[y][x] && MASKS[m](x, y)) on[y][x] = !on[y][x]; };
  // Of the eight patterns, the one with the fewest long lines and big spots is the easiest to read.
  const ugly = () => { let s = 0; for (let a = 0; a < n; a++) for (const at of [(b: number) => on[a][b], (b: number) => on[b][a]]) for (let b = 1, run = 1; b <= n; b++) if (b < n && at(b) === at(b - 1)) run++; else { if (run > 4) s += run - 2; run = 1; } for (let y = 1; y < n; y++) for (let x = 1; x < n; x++) if (on[y][x] === on[y - 1][x] && on[y][x] === on[y][x - 1] && on[y][x] === on[y - 1][x - 1]) s += 3; return s; };
  let best = 0, least = Infinity; for (let m = 0; m < 8; m++) { flip(m); format(m); const s = ugly(); flip(m); if (s < least) { least = s; best = m; } }
  flip(best); format(best); return on;
}

/** The code as lines for a terminal, dark on light whatever the terminal looks like. Nothing when the text is too long for it. */
export function qr(text: string): string | undefined {
  const b = Buffer.from(text), v = VERSIONS.findIndex(([, blocks, size, longer]) => blocks * size + longer >= b.length + 2) + 1; if (!v) return undefined;
  const on = dots(b, v), n = on.length, dark = (x: number, y: number) => !!on[y - 4]?.[x - 4], out: string[] = [];
  for (let y = 0; y < n + 8; y += 2) out.push(`\x1b[38;5;16;48;5;231m${Array.from({ length: n + 8 }, (_, x) => " ▀▄█"[(dark(x, y) ? 1 : 0) + (dark(x, y + 1) ? 2 : 0)]).join("")}\x1b[0m`);
  return out.join("\n");
}
