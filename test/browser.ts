import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export const CHROME = ["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/Applications/Chromium.app/Contents/MacOS/Chromium"].find((f) => existsSync(f));
/** A hidden browser with one page. `problems` has every error that the page ran into. With `phone` it is as small as one, is touched instead of clicked, and finds that name on this computer. */
export async function browser({ phone, lasts = 50_000 }: { phone?: string; lasts?: number } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "team-browser-")), p = spawn(CHROME!, ["--headless=new", "--remote-debugging-port=0", "--no-first-run", `--user-data-dir=${dir}`, "--window-size=1440,1300", ...(phone ? [`--host-resolver-rules=MAP ${phone} 127.0.0.1`] : []), "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });
  const at = await new Promise<string>((ok, bad) => { let s = ""; p.stderr.on("data", (d) => { s += d; const m = s.match(/ws:\/\/(\S+?)\//); if (m) ok(m[1]); }); p.once("exit", () => bad(new Error(`the browser did not start: ${s}`))); });
  const late = setTimeout(() => p.kill("SIGKILL"), lasts); // one that got stuck would keep the tests from ever ending
  const tab = (await (await fetch(`http://${at}/json`)).json() as any[]).find((t) => t.type === "page"), ws = new WebSocket(tab.webSocketDebuggerUrl); await new Promise((ok) => (ws.onopen = ok));
  const waits = new Map<number, (r: any) => void>(), problems: string[] = []; let n = 0;
  ws.onmessage = (m) => { const d = JSON.parse(String(m.data)); if (d.id) waits.get(d.id)?.(d); else if (d.method === "Runtime.exceptionThrown") problems.push(d.params.exceptionDetails.exception?.description ?? d.params.exceptionDetails.text); };
  const gone = { result: { exceptionDetails: { text: "the browser is gone" } } }; ws.onclose = () => { waits.forEach((w) => w(gone)); waits.clear(); };
  const cdp = (method: string, params: object = {}) => new Promise<any>((ok) => { if (ws.readyState !== 1) return ok(gone); waits.set(++n, ok); ws.send(JSON.stringify({ id: n, method, params })); });
  await cdp("Runtime.enable"); await cdp("Page.enable");
  if (phone) { await cdp("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 3, mobile: true }); await cdp("Emulation.setTouchEmulationEnabled", { enabled: true }); await cdp("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] }); }
  const js = async (code: string) => { const { result: r } = await cdp("Runtime.evaluate", { expression: code, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text); return r.result.value; };
  return {
    js, cdp, problems, go: (url: string) => cdp("Page.navigate", { url }), type: (text: string) => cdp("Input.insertText", { text }), key: async (key: string) => { for (const type of ["keyDown", "keyUp"]) await cdp("Input.dispatchKeyEvent", { type, key }); },
    click: async (x: number, y: number) => { for (const type of ["mouseMoved", "mousePressed", "mouseReleased"]) await cdp("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 }); },
    tap: async (x: number, y: number) => { await cdp("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] }); await cdp("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] }); },
    /** Run this in every page before the page itself does anything. */
    first: (source: string) => cdp("Page.addScriptToEvaluateOnNewDocument", { source }),
    /** Wait until this is true in the page. */
    until: async (code: string) => { for (const end = Date.now() + 8000; Date.now() < end;) { if (await js(`!!(${code})`).catch(() => false)) return; await new Promise((r) => setTimeout(r, 50)); } throw new Error(`this never became true in the page: ${code}\n${await js("document.body.innerText")}\n${problems.join("\n")}`); },
    close: async () => { clearTimeout(late); ws.close(); if (p.exitCode === null && !p.signalCode) { const left = new Promise((ok) => p.once("exit", ok)), force = setTimeout(() => p.kill("SIGKILL"), 3000); p.kill(); await left; clearTimeout(force); } try { rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); } catch { /* one of its helpers is still writing there. The system clears this folder */ } },
  };
}
