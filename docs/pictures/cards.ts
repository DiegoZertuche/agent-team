/** The drawn pictures: the banner, a portrait for each role, and how work moves. The bots are the ones from the office. */
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { browser } from "../../test/browser.ts";

const OFFICE = join(import.meta.dirname, "../../src/office"), source = readFileSync(join(OFFICE, "office.js"), "utf8");
const taken = source.match(/const BODY = [\s\S]*?\n(?=\nfunction bot)/)?.[0]; if (!taken) throw new Error("the bots are not where they were in office.js");
const { BODY, HEADS, YOU } = new Function(`${taken}; return { BODY, HEADS, YOU };`)() as { BODY: string[]; HEADS: { eyes: number[]; rows: string[] }[]; YOU: { body: string[]; head: string[] } };
const INK = "#1f2a44", TONES = ["#ffffff", "#ffd9a0", "#a9c4f5"], BLUE = "#2f5bd0", GREEN = "#1f7a55";
const rect = (x: number, y: number, w: number, h: number, c: string) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${c}"/>`;
const sprite = (rows: string[], p: Record<string, string>, oy: number) => rows.map((r, y) => [...r].map((ch, x) => (ch === "." ? "" : rect(-12 + x * 2, oy + y * 2, 2.1, 2.1, p[ch]))).join("")).join("");

type Role = "coordinator" | "researcher" | "engineer" | "verifier" | "checker" | "you";
const LOOKS: Record<Role, [head: number, tone: number]> = { coordinator: [0, 0], researcher: [2, 2], engineer: [1, 1], verifier: [2, 2], checker: [1, 1], you: [0, 0] };
/** What each role holds. */
const GEAR: Record<Role, string> = {
  coordinator: `<g fill="none" stroke="${INK}" stroke-width="1.7"><path d="M-12.2-16a12.6 12.6 0 0 1 24.4 0"/><path d="M-12.5-8q1.5 4 6.5 3"/></g><rect x="-14.8" y="-15.5" width="4.2" height="7.5" rx="1.5" fill="${INK}"/><g>${rect(9, 1, 9, 11, INK)}${rect(10.5, 2.5, 6, 8, "#fff")}${rect(11.5, 4, 4, 1, INK)}${rect(11.5, 6, 4, 1, INK)}${rect(11.5, 8, 2.5, 1, GREEN)}</g>`,
  researcher: `<g>${rect(-9, 3, 18, 9, INK)}${rect(-7.6, 4.2, 7, 6.6, "#fff")}${rect(0.6, 4.2, 7, 6.6, "#fff")}${rect(-6.4, 5.6, 4.6, 1, INK)}${rect(-6.4, 7.8, 3.4, 1, INK)}${rect(1.8, 5.6, 4.6, 1, BLUE)}${rect(1.8, 7.8, 3.4, 1, INK)}</g>`,
  engineer: `<g>${rect(-9, 1.5, 18, 10.5, INK)}${rect(-7, 3.6, 5, 1.3, "#fff")}${rect(-4.6, 5.8, 8, 1.3, "#7fd1ab")}${rect(-4.6, 8, 5.4, 1.3, "#fff")}${rect(-11, 12, 22, 1.8, INK)}</g>`,
  verifier: `<g stroke="${INK}" stroke-width="1.8"><circle cx="15.5" cy="0" r="5" fill="#fff"/><path d="M12 4l-3.4 4.4"/></g>`,
  checker: `<g fill="none" stroke="${INK}" stroke-width="1.4"><path d="M10 6l6-7"/></g>${rect(15, -4, 3.4, 3.4, GREEN)}`,
  you: "",
};
/** One of the team, 48 wide and 48 high in its own measures. */
export function bot(role: Role, size: number, [head, tone] = LOOKS[role]) {
  const inside = role === "you"
    ? rect(-5, 6, 4, 8, INK) + rect(1, 6, 4, 8, INK) + rect(-11, -3, 3, 8, INK) + rect(8, -3, 3, 8, INK) + [[YOU.body, -4], [YOU.head, -20]].map(([r, y]) => sprite(r as string[], { k: INK, T: BLUE, S: "#f2c9a0", H: "#5a3a22", W: "#fff", A: INK }, y as number)).join("") + rect(-6, -12, 3, 3, "#2a1a10") + rect(3, -12, 3, 3, "#2a1a10")
    : (() => { const h = HEADS[head], [l, r, row, sz] = h.eyes, p = { k: INK, T: TONES[tone], V: INK, A: BLUE }; return rect(-5, 6, 4, 8, INK) + rect(1, 6, 4, 8, INK) + rect(-11, -3, 3, 8, INK) + rect(8, -3, 3, 8, INK) + sprite(BODY, p, -4) + sprite(h.rows, p, -20) + rect(l, -20 + row * 2, sz, sz, "#fff") + rect(r, -20 + row * 2, sz, sz, "#fff"); })();
  return `<svg class="bot" width="${size}" height="${size}" viewBox="-24 -29 48 48" shape-rendering="${role === "coordinator" || role === "verifier" ? "auto" : "crispEdges"}">${inside}${GEAR[role]}</svg>`;
}

const FONTS = readdirSync(join(OFFICE, "fonts")).filter((f) => f.endsWith(".woff2")).map((f) => `@font-face{font-family:"${f.startsWith("b") ? "Bricolage Grotesque" : "IBM Plex Mono"}";font-weight:${f.match(/\d+/)![0]};src:url(data:font/woff2;base64,${readFileSync(join(OFFICE, "fonts", f)).toString("base64")})}`).join("");
const BASE = `${FONTS}*{box-sizing:border-box;margin:0}body{background:transparent;color:${INK};font:400 17px/1.5 "IBM Plex Mono"}h1{font:700 1px/1 "Bricolage Grotesque";letter-spacing:-.02em}.bot{display:block}
.card{position:relative;overflow:hidden;background:#f7f5f0;border:3px solid ${INK};border-radius:22px}.dots{background-image:radial-gradient(#dcd8cc 1.6px,transparent 1.7px);background-size:26px 26px}`;

const LINE = "Give a goal to a team of coding agents.<br>Watch them work, and talk to any of them.";
const crew = (px: number, names: boolean) => ([["you", 1], ["coordinator", 1], ["researcher", 1], ["engineer", 1], ["checker", 0.66], ["verifier", 1]] as [Role, number][])
  .map(([r, s]) => `<div class="one"><div class="shadow" style="width:${px * s * 0.56}px"></div>${bot(r, px * s)}${names ? `<b>${r}</b>` : ""}</div>`).join("");
/** What you type, and what comes back. */
const TERM = `<div class="term"><p><i>$</i> team up</p><p><i>$</i> team goal "Make the map work<br>&nbsp;&nbsp;without signal"</p><p class="back">coordinator: I have a plan<br>with 6 briefs. Shall we start?</p></div>`;
const TERMS = `.term{position:absolute;background:${INK};color:#fff;border-radius:16px;font-weight:500;line-height:1.5}.term i{font-style:normal;color:#8fa0c8}.term .back{color:#ffd9a0;margin-top:.5em}`;
const PHOTO = `.crew{display:flex;align-items:flex-end;justify-content:space-between}.one{position:relative;display:flex;flex-direction:column;align-items:center}.one b{font:500 16px/1 "IBM Plex Mono";margin-top:14px;color:#5f6b85}.one:first-child b{color:${BLUE};font-weight:600}.shadow{position:absolute;bottom:32px;height:16px;border-radius:50%;background:#c6cee3}`;

export const banner = `<style>${BASE}${PHOTO}.card{width:1280px;height:470px}h1{font-size:104px}.t{position:absolute;left:56px;top:44px}.t p{font-size:23px;line-height:1.45;margin-top:18px;color:#3d4966}.floor{position:absolute;left:0;right:0;bottom:0;height:150px;background:#e1e5f0;border-top:3px solid ${INK}}.crew{position:absolute;left:56px;right:56px;bottom:26px}${TERMS}.term{right:52px;top:48px;width:462px;padding:20px 26px 22px;font-size:20px}</style>
<div class="card dots"><div class="floor"></div><div class="t"><h1>agent-team</h1><p>${LINE}</p></div>${TERM}<div class="crew">${crew(168, true)}</div></div>`;

export const social = `<style>${BASE}${PHOTO}.card{width:1280px;height:640px;border:0;border-radius:0}h1{font-size:132px}.t{position:absolute;left:72px;top:68px}.t p{font-size:29px;line-height:1.45;margin-top:24px;color:#3d4966}.floor{position:absolute;left:0;right:0;bottom:0;height:178px;background:#e1e5f0;border-top:4px solid ${INK}}.crew{position:absolute;left:72px;right:72px;bottom:36px}</style>
<div class="card dots"><div class="floor"></div><div class="t"><h1>agent-team</h1><p>${LINE}</p></div><div class="crew">${crew(190, true)}</div></div>`;

export const portrait = (r: Role) => `<style>${BASE}.p{width:96px;height:96px;border-radius:20px;background:#e9ecf5;border:3px solid ${INK};display:grid;place-items:center}</style><div class="card p">${bot(r, r === "checker" ? 66 : 82)}</div>`;

/** How one piece of work moves from a wish to the finished branch. */
export const flow = `<style>${BASE}.card{width:1280px;height:640px}.s{position:absolute;background:#fff;border:2.5px solid ${INK};border-radius:14px;padding:14px 16px}.s h2{font:700 23px/1.1 "Bricolage Grotesque"}.s p{font-size:14.5px;line-height:1.42;color:#4b5775;margin-top:5px}.who{position:absolute}svg.lines{position:absolute;inset:0}.lab{position:absolute;font:600 14px/1.25 "IBM Plex Mono";background:#f7f5f0;padding:2px 7px;border-radius:6px}.board{background:${INK};color:#fff;border-color:${INK}}.board p{color:#c3cbe0}.note{position:absolute;font:500 13px/1.25 "IBM Plex Mono";background:#fff;color:${INK};padding:6px 9px;border-radius:4px}.done{background:#e6f2ec;border-color:${GREEN}}.done h2{color:${GREEN}}</style>
<div class="card dots"><svg class="lines" width="1274" height="634" fill="none" stroke="${INK}" stroke-width="2.6"><defs><marker id="a" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto-start-reverse"><path d="M0 0l10 5-10 5z" fill="${INK}" stroke="none"/></marker></defs>
<path d="M206 158H292" marker-end="url(#a)"/><path d="M292 202H206" marker-end="url(#a)"/>
<path d="M520 150C566 150 560 92 612 92" marker-end="url(#a)"/><path d="M520 180H612" marker-end="url(#a)"/><path d="M520 210C566 210 560 268 612 268" marker-end="url(#a)"/>
<path d="M872 92C930 92 920 164 968 164" marker-end="url(#a)"/><path d="M872 180H968" marker-end="url(#a)"/><path d="M872 268C930 268 920 196 968 196" marker-end="url(#a)"/>
<path d="M1098 262V346" marker-end="url(#a)"/><path d="M968 398H112V262" marker-end="url(#a)"/>
<g stroke="${BLUE}" stroke-dasharray="2 8" stroke-linecap="round"><path d="M406 262V486"/><path d="M742 312V486"/><path d="M60 262V486"/></g></svg>
<div class="who" style="left:36px;top:78px">${bot("you", 150)}</div><div class="lab" style="left:86px;top:232px">you</div>
<div class="lab" style="left:216px;top:124px">goal</div><div class="lab" style="left:216px;top:212px">plan</div>
<div class="s" style="left:298px;top:104px;width:222px;height:152px"><h2>Coordinator</h2><p>Asks what it has to know, plans, and writes a brief for each piece of work.</p></div><div class="who" style="left:436px;top:36px">${bot("coordinator", 84)}</div>
${([["Researcher", "finds things out", 44, "researcher", [2, 2]], ["Engineer", "builds one part", 132, "engineer", [1, 1]], ["Engineer", "builds another", 220, "engineer", [0, 0]]] as [string, string, number, Role, [number, number]][]).map(([h, p, y, r, l]) => `<div class="s" style="left:618px;top:${y}px;width:254px;height:80px;padding:13px 14px 0 82px"><h2>${h}</h2><p>${p}</p></div><div class="who" style="left:618px;top:${y - 2}px">${bot(r, 78, l)}</div><div class="who" style="left:838px;top:${y - 22}px">${bot("checker", 46)}</div>`).join("")}
<div class="lab" style="left:884px;top:38px;font-weight:500;font-size:13px;color:#5f6b85">a checker beside each</div>
<div class="s" style="left:974px;top:104px;width:250px;height:152px"><h2>The check</h2><p>Your own check runs on every version. A fresh verifier can look too.</p></div><div class="who" style="left:1150px;top:34px">${bot("verifier", 84)}</div>
<div class="s done" style="left:974px;top:352px;width:250px;height:100px"><h2>One branch</h2><p><b style="font-weight:600">team/result</b><br>finished and checked</p></div>
<div class="lab" style="left:424px;top:368px">report: you decide if it goes in</div>
<div class="s board" style="left:36px;top:492px;width:1188px;height:112px"><h2>The board</h2><p>Everyone talks here.<br>So can you.</p><div class="note" style="left:300px;top:22px">40 MB holds a national park</div><div class="note" style="left:372px;top:64px">@engineer-1 is it done?</div><div class="note" style="left:596px;top:34px">Yes, take it</div><div class="note" style="left:748px;top:62px">I need tiles.ts too, until noon</div><div class="note" style="left:916px;top:18px">Leave the login alone, please</div></div></div>`;

/** The core and what plugs into it. */
export const parts = `<style>${BASE}.card{width:1280px;height:470px}.s{position:absolute;background:#fff;border:2.5px solid ${INK};border-radius:14px;padding:16px 20px}.s h2{font:700 25px/1.1 "Bricolage Grotesque"}.s p{font-size:15.5px;line-height:1.45;color:#4b5775;margin-top:6px}.core{background:${INK};color:#fff}.core p{color:#c3cbe0}.sock{background:#e1e5f0}.next{position:absolute;border:2.5px dashed #8a93a8;border-radius:14px;padding:14px 18px;color:#5f6b85;font:500 16px/1.3 "IBM Plex Mono";background:#f7f5f0}svg{position:absolute;inset:0}</style>
<div class="card dots"><svg width="1274" height="464" stroke="${INK}" stroke-width="2.6" fill="none"><path d="M640 106V146"/><path d="M388 268H330"/><path d="M886 268H944"/><path d="M190 330V366" stroke-dasharray="2 8" stroke-linecap="round"/><path d="M1084 330V366" stroke-dasharray="2 8" stroke-linecap="round"/></svg>
<div class="s" style="left:388px;top:34px;width:498px;height:74px;text-align:center;padding-top:20px"><p style="margin:0;color:${INK};font-weight:500;font-size:17px;white-space:nowrap">the agents and you use one command: <b style="font-weight:600;color:${BLUE}">team</b></p></div>
<div class="s core" style="left:388px;top:148px;width:498px;height:252px;padding:26px 30px"><h2 style="font-size:32px">The core</h2><p style="font-size:17px;margin-top:12px">Briefs, rules, limits, memory and the log.<br>It decides who gets work, who wakes up and when, and what goes into the branch.</p><p style="font-size:17px;margin-top:12px;color:#ffd9a0">Nothing in it knows what is plugged in.</p></div>
<div class="s sock" style="left:50px;top:206px;width:280px;height:124px"><h2>Messages</h2><p>Openboard</p><p style="margin:0">where the agents talk</p></div><div class="next" style="left:50px;top:372px;width:280px">Slack<br>not built yet</div>
<div class="s sock" style="left:944px;top:206px;width:280px;height:124px"><h2>Engine</h2><p>T3 Code</p><p style="margin:0">runs Claude Code for each</p></div><div class="next" style="left:944px;top:372px;width:280px">Claude Code alone<br>not built yet</div></div>`;

/** Turns a card into a picture, at twice its size. */
export async function draw(cards: Record<string, string>, save: (name: string, png: Buffer) => void, scale = 2) {
  const p = await browser(); try {
    await p.cdp("Emulation.setDeviceMetricsOverride", { width: 1400, height: 900, deviceScaleFactor: scale, mobile: false }); await p.cdp("Emulation.setDefaultBackgroundColorOverride", { color: { r: 0, g: 0, b: 0, a: 0 } });
    for (const [name, html] of Object.entries(cards)) {
      await p.go("about:blank"); await p.js(`document.body.innerHTML = ${JSON.stringify(html)}; document.fonts.ready.then(() => 1)`);
      const clip = await p.js(`(() => { const b = document.querySelector(".card").getBoundingClientRect(); return { x: b.x, y: b.y, width: b.width, height: b.height, scale: 1 }; })()`);
      save(name, Buffer.from((await p.cdp("Page.captureScreenshot", { format: "png", clip })).result.data, "base64"));
    }
  } finally { await p.close(); }
}

/** The office on a computer, with a phone beside it. */
export const devices = (desk: Buffer, phone: Buffer) => `<style>${BASE}.card{width:1280px;height:806px;background:#e1e5f0}.d{position:absolute;left:40px;top:40px;width:1040px;border:3px solid ${INK};border-radius:14px;overflow:hidden;background:#fff}.bar{height:30px;background:${INK};display:flex;gap:8px;align-items:center;padding-left:14px}.bar i{width:10px;height:10px;border-radius:50%;background:#53618a}.d img,.ph img{display:block;width:100%}.ph{position:absolute;right:40px;top:104px;width:312px;border:9px solid ${INK};border-radius:42px;overflow:hidden;background:#fff;box-shadow:0 0 0 5px #e1e5f0}</style>
<div class="card"><div class="d"><div class="bar"><i></i><i></i><i></i></div><img src="data:image/png;base64,${desk.toString("base64")}"></div><div class="ph"><img src="data:image/png;base64,${phone.toString("base64")}"></div></div>`;
