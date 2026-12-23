import { randomBytes } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { home } from "../project.ts";
import { build, officeFile } from "./open.ts";
import { office } from "./server.ts";

// The key and the port stay the same from one start to the next, so a browser that is signed in can keep the page open or bookmark it.
let was: { key?: string; port?: number } = {}; try { was = JSON.parse(readFileSync(officeFile(), "utf8")); } catch { /* the first time */ }
const key = was.key || randomBytes(24).toString("base64url"), stop = () => { server.close(); server.closeAllConnections(); process.exit(0); };
const server = office({ key, build: build(), stop: () => setTimeout(stop, 50) });
process.on("SIGTERM", stop); process.on("SIGINT", stop);
server.on("listening", () => { mkdirSync(home(), { recursive: true, mode: 0o700 }); writeFileSync(officeFile(), JSON.stringify({ key, port: (server.address() as AddressInfo).port }), { mode: 0o600 }); });
server.once("error", (e: NodeJS.ErrnoException) => { if (e.code !== "EADDRINUSE") throw e; server.listen(0, "127.0.0.1"); });
server.listen(was.port || 4870, "127.0.0.1");
