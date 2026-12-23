import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { qr } from "../src/office/qr.ts";

/** What someone sees who looks at the terminal: true where it is dark. Each letter is two dots high. */
const seen = (text: string) => text.replace(/\x1b\[[\d;]*m/g, "").split("\n").flatMap((l) => [[..." ▄"], [..." ▀"]].map((light) => [...l].map((c) => !light.includes(c))));
/** A picture of these dots, each of them 6 wide. */
function bmp(dots: boolean[][]) {
  const k = 6, w = dots[0].length * k, h = dots.length * k, b = Buffer.alloc(54 + w * h * 4, 255); b.write("BM"); b.writeUInt32LE(b.length, 2); b.writeUInt32LE(0, 6); b.writeUInt32LE(54, 10); b.writeUInt32LE(40, 14); b.writeInt32LE(w, 18); b.writeInt32LE(-h, 22); b.writeUInt16LE(1, 26); b.writeUInt16LE(32, 28); b.fill(0, 30, 54);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (dots[Math.floor(y / k)][Math.floor(x / k)]) b.fill(0, 54 + (y * w + x) * 4, 54 + (y * w + x) * 4 + 3);
  return b;
}
/** Reads the codes with what the Mac has for that, which is also in the camera of an iPhone. */
const READ = `ObjC.import("CoreImage"); function run(files) { const d = $.CIDetector.detectorOfTypeContextOptions("CIDetectorTypeQRCode", $(), $({ CIDetectorAccuracy: "CIDetectorAccuracyHigh" })); return JSON.stringify(files.map((f) => d.featuresInImage($.CIImage.imageWithContentsOfURL($.NSURL.fileURLWithPath(f))).js.map((x) => x.messageString.js).join("|"))); }`;

test("a phone reads the code in the terminal, however long the link is", { skip: process.platform !== "darwin" && "only a Mac can read it back", timeout: 60_000 }, () => {
  const dir = mkdtempSync(join(tmpdir(), "team-qr-")), link = (n: number) => ("https://my-mac.tail1234.ts.net:4870/#" + "aZ09-_kQ".repeat(30)).slice(0, n), links = [9, 14, 26, 42, 62, 80, 84, 100, 106, 120, 122, 150, 152, 178, 180].map(link);
  try {
    const files = links.map((l, i) => { const f = join(dir, `${i}.bmp`), dots = seen(qr(l)!); assert.equal(new Set(dots.map((d) => d.length)).size, 1); writeFileSync(f, bmp(dots)); return f; });
    assert.deepEqual(JSON.parse(execFileSync("osascript", ["-l", "JavaScript", "-e", READ, ...files], { encoding: "utf8" })), links);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
test("the code has a light edge and its own colours, so it can also be read on a dark terminal", () => {
  const text = qr("https://a.b/#c")!, dots = seen(text); for (const edge of [dots.slice(0, 4), dots.slice(-4), dots.map((d) => d.slice(0, 4)), dots.map((d) => d.slice(-4))]) assert.ok(edge.flat().every((d) => !d));
  for (const l of text.split("\n")) assert.match(l, /^\x1b\[38;5;16;48;5;231m.*\x1b\[0m$/);
});
test("a link that is too long for a code gets none", () => { assert.equal(qr("x".repeat(181)), undefined); });
