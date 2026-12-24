import type { Cast, Stage } from "./stage.ts";

const PLAN = `here is the plan. Reply "approve" in this thread, or say what to change.

1. **researcher**: How much map fits on a phone? Done when: a size for each zoom level, measured
2. **engineer**: Save the map of an area for later. Done when: a saved area opens with the network off _(src/tiles.ts)_
3. **engineer**: Show the route without signal, after 1. Done when: a test walks a route offline _(src/route.ts)_ **A verifier checks this one.**

This starts 2 agents. The rest follows when these are done.`;

export const hikingApp = (st: Stage) => st.team("hiking-app", "Make the map work without signal, so that hikers never lose their route. Done when a saved area opens in flight mode and a test proves it. Leave the login alone.");
export const planned = (c: Cast) => c.ask("plan", PLAN);

/** A team in the middle of its work. */
export function atWork(c: Cast) {
  c.join("researcher-1", "engineer-1", "engineer-2", "engineer-3", "verifier-1"); c.busy("coordinator", "researcher-1", "engineer-1", "verifier-1", "coordinator-checker", "engineer-1-checker", "researcher-1-checker");
  c.brief("How much map fits on a phone?", "researcher-1");
  c.brief("Save the map of an area for later", "engineer-1", { body: "Someone picks an area at home and opens it on the mountain, with no signal.\n\n**Done when** a saved area opens with the network off, and a test shows it.\n\nLeave the login alone.", files: ["src/tiles.ts", "test/tiles.test.ts"] });
  c.brief("Show the route without signal", "engineer-2"); c.state(c.brief("Say how big a download is", "engineer-3", { files: ["src/download.ts"] }), "review", "verifier-1"); c.brief("Which map formats work offline?", null, { state: "done" });
  c.step("engineer-1", "Read", { file_path: "/w/src/tiles.ts" }); c.step("engineer-1", "Bash", { command: "npm test", description: "Runs the tests for saved areas" }); c.step("engineer-1", "Edit", { file_path: "/w/src/tiles.ts" }); c.step("engineer-1", "Edit", { file_path: "/w/test/tiles.test.ts" });
  c.post("researcher-1", "Vector tiles are the smallest: about **40 MB** for a national park, down to every path. Images need 600 MB for the same area.");
  const t = c.post("engineer-2", "question: @engineer-1 I need `openArea()` for the route. Is its name settled?"); c.rests("engineer-2");
  return t;
}
/** Two more teams, so that the floor is a floor. */
export function neighbours(st: Stage) {
  const r = st.team("recipe-box", "Let people add a recipe by taking a photo of it."); r.join("engineer-1", "engineer-2", "researcher-1"); r.busy("engineer-1", "researcher-1", "engineer-1-checker"); r.brief("Read the text in a photo", "engineer-1"); r.brief("Which recipes go wrong, and why?", "researcher-1"); r.brief("A page to correct what was read", "engineer-2", { state: "done" }); r.ask("question", "Some photos show two recipes. Should we save both, or ask the person which one they want?");
  const w = st.team("weather-cli", "Move the forecast to the new API."); w.join("engineer-1", "engineer-2"); w.brief("Move the forecast", "engineer-1", { state: "done" }); w.brief("Tests with recorded answers", "engineer-2", { state: "done" }); w.s.log("coordinator", "report", { text: "The forecast uses the new API, and nothing calls the old one any more." }); w.s.set("goal_state", "finished");
  return { r, w };
}
