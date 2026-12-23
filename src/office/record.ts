import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { home } from "../project.ts";

/** The address that a phone uses: `host` is what it asks for, `port` is Tailscale's, and `to` is the port of the office that it leads to. */
export type Phone = { host: string; port: number; to: number };
type Record = { key?: string; port?: number; phone?: Phone };

/** Where the office keeps its key, its port and the phone's address. Only this user can read it. */
export const officeFile = () => join(home(), "office.json");
export const record = (): Record => { try { return JSON.parse(readFileSync(officeFile(), "utf8")); } catch { return {}; } };
/** Written next to it and then put in its place, because the office may read it at any moment. */
export function keep(more: Record) {
  mkdirSync(home(), { recursive: true, mode: 0o700 }); const next = `${officeFile()}.${process.pid}`;
  writeFileSync(next, JSON.stringify({ ...record(), ...more }), { mode: 0o600 }); renameSync(next, officeFile());
}
