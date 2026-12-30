// Origins allowed to POST to this app's analysis endpoint.
const PRODUCTION_ORIGINS = new Set(["https://inventory.jmottram-ai.com"]);
const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);
const PREVIEW_HOST = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.jmottram-ai\.workers\.dev$/;

export function isAllowedOrigin(request) {
  const origin = request.headers.get("origin");
  if (!origin) return false;
  if (PRODUCTION_ORIGINS.has(origin)) return true;
  let parsed;
  try { parsed = new URL(origin); } catch { return false; }
  if (parsed.origin !== origin) return false;
  if (parsed.protocol === "https:" && !parsed.port && PREVIEW_HOST.test(parsed.hostname)) return true;
  return (parsed.protocol === "http:" || parsed.protocol === "https:") && LOCAL_HOSTS.has(parsed.hostname);
}
