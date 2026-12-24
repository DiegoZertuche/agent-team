/** One goal from the plan to the finished work, as frames for the animation in the README. */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { stage } from "./stage.ts";
import { hikingApp, planned } from "./teams.ts";

const FRAME = 100, SAYS = [
  "You say what you want. The coordinator comes to you with a plan.",
  "You say yes. Every piece of work gets an agent, with a checker beside it.",
  "They tell each other what they find, and ask when they are stuck.",
  "Finished work can go to a verifier that has never seen it before.",
  "The goal is met. The work is ready to merge, and you get a report.",
];

export async function film(dir: string) {
  mkdirSync(dir, { recursive: true });
  const st = await stage({ width: 990, height: 900, scale: 1.25 }), c = hikingApp(st); let n = 0;
  const run = async (ms: number) => { for (let t = 0; t < ms; t += FRAME) { await st.advance(FRAME, FRAME / 2); writeFileSync(join(dir, `${String(n++).padStart(4, "0")}.png`), await st.shot(".stage")); } };
  const say = (i: number) => st.p.js(`document.getElementById("says").innerHTML = ${JSON.stringify(SAYS.map((_, k) => `<i class="${k === i ? "on" : ""}"></i>`).join("") + `<span>${SAYS[i]}</span>`)}`);
  try {
    planned(c); await st.open(); await st.press("#panel", "Go in"); await st.advance(3000);
    // Closer to the room than the page goes, without its button, and with a line below that says what is going on.
    // Around the room it is as dark as the line, because white edges stand out on a dark page.
    await st.p.js(`(() => { const s = new CSSStyleSheet(); s.replaceSync("#back{display:none} .floorwrap{border:0;border-radius:0;overflow:hidden;background:var(--ink)} canvas{width:104.6%;margin:-2.3%;clip-path:inset(31px round 14px)} #says{display:flex;align-items:center;gap:9px;padding:13px 20px 15px;background:var(--ink);color:#fff;font:500 18.5px/1.3 var(--body)} #says i{width:9px;height:9px;border-radius:50%;background:#53618a} #says i.on{background:#ffd9a0} #says span{margin-left:10px}"); document.adoptedStyleSheets = [s]; document.querySelector(".stage").insertAdjacentHTML("beforeend", '<div id="says"></div>'); })()`);
    await st.advance(200); await say(0); await run(2800);

    c.answered(); c.busy("coordinator", "coordinator-checker"); await st.news(); await say(1); await run(700);
    const [r1, e1, e2] = ["researcher-1", "engineer-1", "engineer-2"], first = [r1, e1, e2], more = ["engineer-3", "researcher-2", "engineer-4"];
    c.join(...first); c.busy(...first, `${e1}-checker`, `${r1}-checker`); c.brief("How much map fits on a phone?", r1); const save = c.brief("Save the map of an area for later", e1); c.brief("Show the route without signal", e2); await st.news(); await run(1100);
    c.join(...more); c.busy(...more, "engineer-3-checker"); for (const m of more) c.brief(`More for ${m}`, m); await st.news(); await run(1900);

    await say(2); c.rests(e2); const t = c.post(e2, "question: @engineer-1 is it done?"); await st.news(); await run(2600);
    c.post(e1, "Yes, take it", t); c.busy(e2); await st.news(); await run(2600);
    c.post(r1, "40 MB holds a national park"); await st.news(); await run(3000);

    await say(3); c.join("verifier-1"); c.busy("verifier-1"); c.rests(e1, `${e1}-checker`); c.state(save, "review", "verifier-1"); c.state(1, "done"); await st.news(); await run(2700);
    c.post("verifier-1", "Works in flight mode"); await st.news(); await run(2000);
    c.leave("verifier-1"); c.state(save, "done"); c.s.run("update tasks set state='done' where holder in ('engineer-3','researcher-2')"); c.rests(r1, `${r1}-checker`, "engineer-3", "engineer-3-checker", "researcher-2"); await st.news(); await run(1200);

    await say(4); c.s.run("update tasks set state='done'"); c.rests(e2, "engineer-4", "coordinator", "coordinator-checker"); c.s.log("coordinator", "report", { text: "The map works without signal." }); c.s.set("goal_state", "finished"); await st.news(); await run(3600);
    if (st.p.problems.length) throw new Error(st.p.problems.join("\n"));
    return n;
  } finally { await st.close(); }
}
