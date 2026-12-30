// Home screen icons. The images live only on the hub; this Worker serves them on its own host
// from four fixed hub addresses. Nothing else is fetched.
export const HOME_ICON_SOURCES = new Map([
  ["/apple-touch-icon.png", "/brand/home-icon-180.png"],
  ["/icon-192.png", "/brand/home-icon-192.png"],
  ["/icon-512.png", "/brand/home-icon-512.png"],
  ["/icon-maskable-512.png", "/brand/home-icon-maskable-512.png"],
]);

const HUB_ORIGIN = "https://jmottram-ai.com";
// The hub's icon files go live with the release. Until then, preview hosts read them from the hub preview.
const PRODUCTION_WORKERS_DEV = new Set(["parts-inventory-control-ai.jmottram-ai.workers.dev", "territory-coverage-map-ai.jmottram-ai.workers.dev"]);
const HUB_PREVIEW_ORIGIN = "https://visual-jmottram-ai-hub.jmottram-ai.workers.dev";

export function homeIconOrigin(hostname, override) {
  if (override) return override;
  const h = String(hostname || "").toLowerCase();
  // Every workers.dev host except the Worker's own production workers.dev address is a preview.
  const preview = h === "localhost" || h === "127.0.0.1" || (h.endsWith(".workers.dev") && !PRODUCTION_WORKERS_DEV.has(h));
  return preview ? HUB_PREVIEW_ORIGIN : HUB_ORIGIN;
}

export async function serveHomeIcon(request, url, env, fetchImpl = fetch) {
  const source = HOME_ICON_SOURCES.get(url.pathname);
  if (!source) return null;
  if (request.method !== "GET" && request.method !== "HEAD") {
    return new Response("Method Not Allowed", { status: 405, headers: { allow: "GET, HEAD", "cache-control": "no-store" } });
  }
  let upstream;
  try {
    upstream = await fetchImpl(homeIconOrigin(url.hostname, env && env.HOME_ICON_ORIGIN) + source, { method: "GET" });
  } catch {
    upstream = null;
  }
  const type = upstream && upstream.ok ? upstream.headers.get("content-type") || "" : "";
  if (!upstream || !upstream.ok || !type.startsWith("image/png")) {
    return new Response("Home screen icon unavailable", { status: 502, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" } });
  }
  return new Response(request.method === "HEAD" ? null : upstream.body, {
    status: 200,
    headers: { "content-type": "image/png", "cache-control": "public, max-age=86400", "x-content-type-options": "nosniff" },
  });
}
