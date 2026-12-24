/** Makes the pictures in docs/images again: `node docs/pictures/make.ts`, or only some of them: `… cards office film`.
 *  Needs Google Chrome, and for the film also `img2webp` (brew install webp). */
import { execFileSync } from "node:child_process";
import { mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { banner, devices, draw, flow, parts, portrait, social } from "./cards.ts";
import { film } from "./film.ts";
import { stage } from "./stage.ts";
import { atWork, hikingApp, neighbours, planned } from "./teams.ts";

const OUT = join(import.meta.dirname, "../images");
const save = (name: string, png: Buffer) => { writeFileSync(join(OUT, `${name}.png`), png); console.log(`${name}.png  ${Math.round(png.length / 1024)} KB`); };

async function cards() {
  const roles = (["coordinator", "researcher", "engineer", "verifier", "checker"] as const).map((r) => [`role-${r}`, portrait(r)]);
  await draw({ banner, flow, parts, ...Object.fromEntries(roles) }, save); await draw({ social }, save, 1); // GitHub wants this one small
}
async function onComputer(): Promise<Buffer> {
  const st = await stage({ width: 1440, height: 1000 }); try {
    const c = hikingApp(st), t = atWork(c); neighbours(st); await st.open(); const floor = await st.shot();
    await st.press("#roster", "engineer-1"); await st.advance(3000); c.post("engineer-1", "Yes, it is in my branch", t); c.busy("engineer-2"); await st.news(); await st.advance(2600); save("room", await st.shot()); return floor;
  } finally { await st.close(); }
}
async function onPhone(): Promise<Buffer> {
  const st = await stage({ phone: true }); try { planned(hikingApp(st)); await st.open(); return await st.shot(); } finally { await st.close(); }
}
const makes: Record<string, () => Promise<void>> = {
  cards,
  office: async () => { const desk = await onComputer(); await draw({ office: devices(desk, await onPhone()) }, save); },
  film: async () => {
    const dir = mkdtempSync(join(tmpdir(), "team-film-")), out = join(OUT, "team-at-work.webp");
    try { await film(dir); execFileSync("img2webp", ["-loop", "0", "-d", "100", "-lossy", "-q", "65", "-m", "4", ...readdirSync(dir).sort().map((f) => join(dir, f)), "-o", out], { stdio: "ignore" }); console.log(`team-at-work.webp  ${Math.round(statSync(out).size / 1024)} KB`); }
    finally { rmSync(dir, { recursive: true, force: true }); }
  },
};
const asked = process.argv.slice(2), odd = asked.find((a) => !makes[a]); if (odd) throw new Error(`there is no "${odd}". There is: ${Object.keys(makes).join(", ")}`);
for (const m of asked.length ? asked : Object.keys(makes)) await makes[m](); // one at a time, because AGENT_TEAM_HOME is for the whole program
