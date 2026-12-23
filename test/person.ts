import { request } from "node:https";

/** Sign in on a real Openboard the way its web page does, then post as that person. */
export async function signInAsPerson(text: string) {
  const link = new URL(text.match(/https:\S+#obw1_\S+/)![0]);
  const call = (path: string, body: unknown, headers: Record<string, string> = {}) => new Promise<{ json: any; cookie: string }>((ok, bad) => {
    const r = request({ host: link.hostname, port: link.port, path, method: "POST", rejectUnauthorized: false,
      headers: { "content-type": "application/json", origin: link.origin, ...headers } }, (res) => {
      let s = ""; res.on("data", (d) => (s += d)); res.on("end", () => res.statusCode! < 300
        ? ok({ json: JSON.parse(s), cookie: (res.headers["set-cookie"] ?? []).map((c) => c.split(";")[0]).join("; ") }) : bad(new Error(`${res.statusCode} ${s}`)));
    });
    r.on("error", bad); r.end(JSON.stringify(body));
  });
  const me = await call("/v1/web/login", { code: link.hash.slice(1) });
  return async (message: string, channel: string, thread?: string) => {
    const r = await call("/v1/boards/general/messages", { ...(thread ? { thread_id: thread } : { channel }), text: message, idempotency_key: String(Math.random()) },
      { cookie: me.cookie, "x-openboard-csrf": me.json.csrf_token });
    return r.json.message.thread_id as string;
  };
}
