import { createHash, randomBytes } from "node:crypto";
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

type Access = { token: string; until: number; origin: string };
class NoAccess extends Error {}

/** T3 Code's own tools, for what its command cannot do. The person approves this program once, on a page of T3 itself,
 *  and T3 gives it a key that ends after a while. Without that key nothing here is used. */
export function t3Tools(file: string, url?: string) {
  /** Where T3 listens on this computer. T3 writes that down when it starts. */
  const origin = () => url ?? JSON.parse(readFileSync(join(process.env.T3CODE_HOME || join(homedir(), ".t3"), "userdata/server-runtime.json"), "utf8")).origin as string;
  /** The key, unless it has ended or came from another T3: it must not be shown to anyone else. */
  const access = (): Access | undefined => { try { const a = JSON.parse(readFileSync(file, "utf8")); return a.until > Date.now() && a.origin === origin() ? a : undefined; } catch { return undefined; } };
  const get = (u: string, o: RequestInit = {}) => fetch(u, { ...o, signal: AbortSignal.timeout(30_000) });
  const json = async (what: string, r: Response) => { const j: any = await r.json().catch(() => ({})); if (!r.ok) throw new Error(`T3 did not accept ${what}: ${j.error_description ?? j.error ?? r.status}`); return j; };
  let asked: { state: string; proof: string; client: string; back: string; token: string; origin: string } | undefined;

  /** The page where the person says yes. It leads back to `back`. */
  async function page(back: string) {
    const at = origin(), m = await json("the request", await get(`${at}/.well-known/oauth-authorization-server`));
    const { client_id: client } = await json("this program", await get(m.registration_endpoint, { method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ client_name: "agent-team", redirect_uris: [back], grant_types: ["authorization_code"], response_types: ["code"], token_endpoint_auth_method: "none" }) }));
    const proof = randomBytes(32).toString("base64url"), state = randomBytes(16).toString("base64url");
    asked = { state, proof, client, back, token: m.token_endpoint, origin: at };
    return `${m.authorization_endpoint}?${new URLSearchParams({ response_type: "code", client_id: client, redirect_uri: back, state, resource: `${at}/mcp`, scope: "orchestration:read orchestration:operate",
      code_challenge: createHash("sha256").update(proof).digest("base64url"), code_challenge_method: "S256" })}`;
  }
  /** What the page sent back. Anything that this program did not ask for is refused. */
  async function answered(a: URLSearchParams) {
    const q = asked;
    if (!q || a.get("state") !== q.state) throw new Error("this does not belong to a request from the team. Run `team connect` again");
    asked = undefined;
    if (!a.get("code")) throw new Error(`T3 did not give access: ${a.get("error") ?? "no reason given"}`);
    const r = await json("the answer", await get(q.token, { method: "POST", body: new URLSearchParams({ grant_type: "authorization_code", code: a.get("code")!, redirect_uri: q.back, client_id: q.client, code_verifier: q.proof, resource: `${q.origin}/mcp` }) }));
    writeFileSync(file, JSON.stringify({ token: r.access_token, until: Date.now() + r.expires_in * 1000, origin: q.origin } satisfies Access), { mode: 0o600 });
    session = undefined;
  }

  let session: Promise<string> | undefined, n = 0;
  async function send(a: Access, method: string, params: object, id?: number, sid?: string) {
    const r = await get(`${a.origin}/mcp`, { method: "POST", body: JSON.stringify({ jsonrpc: "2.0", id, method, params }),
      headers: { "content-type": "application/json", accept: "application/json, text/event-stream", authorization: `Bearer ${a.token}`, ...(sid && { "mcp-session-id": sid, "mcp-protocol-version": "2025-06-18" }) } });
    if (r.status === 401) { rmSync(file, { force: true }); session = undefined; throw new NoAccess("T3 no longer accepts this program. Run `team connect` again"); }
    return r;
  }
  const open = async (a: Access) => {
    const r = await send(a, "initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "agent-team", version: "0.1.0" } }, ++n), sid = r.headers.get("mcp-session-id") ?? "";
    await r.text(); await (await send(a, "notifications/initialized", {}, undefined, sid)).text();
    return sid;
  };
  /** Use one of T3's tools. Undefined when the person has not given access, or it has ended. */
  async function call(name: string, args: object, again = true): Promise<any> {
    const a = access(); if (!a) return undefined;
    try {
      const sid = await (session ??= open(a)), id = ++n, r = await send(a, "tools/call", { name, arguments: args }, id, sid);
      if ([400, 404].includes(r.status) && again) { session = undefined; return call(name, args, false); } // T3 was restarted and forgot the session
      const body = await r.text(), all = r.headers.get("content-type")?.includes("event-stream") ? body.split("\n").filter((l) => l.startsWith("data:")).map((l) => JSON.parse(l.slice(5))) : [JSON.parse(body)];
      const m = all.find((x) => x.id === id), said = m?.result?.content?.map((c: any) => c.text ?? "").join(" ");
      if (!m?.result || m.result.isError) throw new Error(`${name}: ${said || m?.error?.message || `T3 answered ${r.status}`}`.slice(0, 400));
      return m.result.structuredContent ?? {};
    } catch (e) { if (e instanceof NoAccess) return undefined; if (!/^t3_/.test((e as Error).message)) session = undefined; throw e; }
  }
  return { page, answered, call, ready: () => !!access() };
}
