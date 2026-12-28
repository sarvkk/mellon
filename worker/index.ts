import { sanitize } from "../src/lib/telemetry-schema";

type Limit = { limit(input: { key: string }): Promise<{ success: boolean }> };
type Env = { POSTHOG_KEY: string; BY_IP: Limit; BY_INSTALL: Limit };

async function read(request: Request) {
  const reader = request.body?.getReader();
  if (!reader) return null;
  const bytes = new Uint8Array(512);
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (size + value.length > bytes.length) {
      void reader.cancel();
      return null;
    }
    bytes.set(value, size);
    size += value.length;
  }
  return sanitize(
    JSON.parse(
      new TextDecoder("utf8", { fatal: true }).decode(bytes.subarray(0, size)),
    ),
  );
}

const reply = (status: number) => new Response(null, { status });
export default {
  async fetch(request: Request, env: Env) {
    try {
      const url = new URL(request.url);
      if (url.pathname !== "/v1/events" || url.search) return reply(404);
      if (request.method !== "POST") return reply(405);
      if (
        request.headers.get("content-type") !== "application/json" ||
        request.headers.has("content-encoding")
      )
        return reply(415);
      if (Number(request.headers.get("content-length")) > 512)
        return reply(413);
      if (!env.POSTHOG_KEY) {
        console.error("POSTHOG_KEY is not configured");
        return reply(503);
      }
      if (
        !(
          await env.BY_IP.limit({
            key: request.headers.get("CF-Connecting-IP") || "unknown",
          })
        ).success
      )
        return reply(429);
      const data = await read(request).catch(() => null);
      if (!data) return reply(400);
      const { event, id, ...fields } = data;
      if (!(await env.BY_INSTALL.limit({ key: id })).success) return reply(429);
      const response = await fetch("https://us.i.posthog.com/i/v0/e/", {
        method: "POST",
        redirect: "error",
        signal: AbortSignal.timeout(3000),
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          api_key: env.POSTHOG_KEY,
          event,
          properties: {
            distinct_id: id,
            ...fields,
            $process_person_profile: false,
            $geoip_disable: true,
          },
        }),
      });
      return reply(response.ok ? 204 : 502);
    } catch (error) {
      console.error("ingest request failed", error);
      return reply(503);
    }
  },
};
