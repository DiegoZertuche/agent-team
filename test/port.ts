import { createServer } from "node:net";

/** A port that is still free after a test has let it go. The system hands out higher ones for `listen(0)`, so another test can have those a moment later. */
export async function ownPort(): Promise<number> {
  for (let port = 20_000 + (process.pid % 10_000); ; port++) {
    const free = await new Promise<boolean>((ok) => { const s = createServer(); s.once("error", () => ok(false)); s.listen(port, "127.0.0.1", () => s.close(() => ok(true))); });
    if (free) return port;
  }
}

/** Wait until nobody listens at a port any more. A request that is cut off is not enough: a program that stops ends its connections a moment before it lets go of the port. */
export async function letGo(port: number) {
  for (const end = Date.now() + 20_000; Date.now() < end; await new Promise((r) => setTimeout(r, 50)))
    if (await fetch(`http://127.0.0.1:${port}/`).then(() => false, (e) => e.cause?.code === "ECONNREFUSED")) return;
  throw new Error(`something still listens at port ${port}`);
}
