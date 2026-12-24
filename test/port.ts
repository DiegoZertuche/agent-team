import { createServer } from "node:net";

/** A port that is still free after a test has let it go. The system hands out higher ones for `listen(0)`, so another test can have those a moment later. */
export async function ownPort(): Promise<number> {
  for (let port = 20_000 + (process.pid % 10_000); ; port++) {
    const free = await new Promise<boolean>((ok) => { const s = createServer(); s.once("error", () => ok(false)); s.listen(port, "127.0.0.1", () => s.close(() => ok(true))); });
    if (free) return port;
  }
}
