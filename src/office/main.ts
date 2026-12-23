import { randomBytes } from "node:crypto";
import type { AddressInfo } from "node:net";
import { build } from "./open.ts";
import { keep, record } from "./record.ts";
import { office } from "./server.ts";

// The key and the port stay the same from one start to the next, so a browser that is signed in can keep the page open or bookmark it.
const was = record(), key = was.key || randomBytes(24).toString("base64url"), stop = () => { server.close(); server.closeAllConnections(); process.exit(0); };
const server = office({ key, build: build(), stop: () => setTimeout(stop, 50), phone: () => record().phone?.host });
process.on("SIGTERM", stop); process.on("SIGINT", stop);
server.on("listening", () => keep({ key, port: (server.address() as AddressInfo).port }));
server.once("error", (e: NodeJS.ErrnoException) => { if (e.code !== "EADDRINUSE") throw e; server.listen(0, "127.0.0.1"); });
server.listen(was.port || 4870, "127.0.0.1");
