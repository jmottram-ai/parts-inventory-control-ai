import { isAllowedOrigin } from "./origin.js";
import { HOME_ICON_SOURCES, serveHomeIcon } from "./home-icons.js";
/**
 * Cloudflare Worker: JSON API for Parts Inventory Management & Controls AI.
 * Static UI and shared pure calculation modules are served by the Assets binding (./public).
 *
 *   GET  /api/health
 *   GET  /api/inventory?obsolescenceMonths=&leadTimeDays=&reviewCycleDays=&safetyStockDays=&planningMonth=&globalMethod=&includeFreightInAvgCost=
 *   POST /api/inventory   { controls?, methodOverrides?, vendorRules?, fillInQuantities?, onOrderAdjustments?, submittedPOs? }
 *   POST /api/advisor     { mode?: "demo"|"live", provider?, apiKey?, model?, controls?, methodOverrides?, vendorRules?, fillInQuantities?, onOrderAdjustments?, submittedPOs?, focus? }
 */
import { serveHome } from "./suite.js";
import { CATALOG, VENDORS, CATEGORIES, MONTHS } from "./catalog.js";
import { evaluateCatalog, normalizeControls, REORDER_METHODS } from "./reorder.js";
import { buildDefaultRules, evaluateAllVendorPOs } from "./freight.js";
import { applyOnOrderAdjustments, normalizeOnOrderAdjustments, normalizeSubmittedPOs } from "./po.js";
import { buildPurchasingBrief } from "./advisor.js";
import { runLiveAdvisor, AdvisorError, PROVIDERS, DEFAULT_MODELS } from "./live.js";
import { scrubPii, totalRedactions } from "./scrub.js";

export const MAX_BODY_BYTES = 32000;
export const MAX_FOCUS_CHARS = 500;


const HSTS_HEADER = "max-age=31536000; includeSubDomains";

const SITEMAP_XML = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url>
    <loc>https://inventory.jmottram-ai.com/</loc>
  </url>
</urlset>
`;

const ROBOTS_TXT = `User-agent: *
Allow: /
Sitemap: https://inventory.jmottram-ai.com/sitemap.xml
`;

function isLocalhost(hostname) {
  return hostname === "localhost" || hostname === "127.0.0.1" || hostname === "[::1]";
}

const SECURITY_HEADERS = {
  "x-content-type-options": "nosniff",
  "referrer-policy": "strict-origin-when-cross-origin",
  "cache-control": "no-store",
  "strict-transport-security": HSTS_HEADER,
};

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", ...SECURITY_HEADERS },
  });
}
const fail = (code, message, status = 400) => json({ error: { code, message } }, status);

async function parseJsonBody(request) {
  const declared = Number(request.headers.get("content-length") || 0);
  if (declared > MAX_BODY_BYTES) return { error: fail("body_too_large", "Request body is too large.", 413) };
  try {
    const raw = await request.text();
    if (raw.length > MAX_BODY_BYTES) return { error: fail("body_too_large", "Request body is too large.", 413) };
    if (!raw.trim()) return { body: {} };
    const body = JSON.parse(raw);
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return { error: fail("invalid_json", "Request body must be a JSON object.") };
    }
    return { body };
  } catch {
    return { error: fail("invalid_json", "Request body must be valid JSON.") };
  }
}

function controlsFromUrl(url) {
  const sp = url.searchParams;
  const raw = {};
  for (const key of [
    "obsolescenceMonths",
    "slowMoverMaxAnnualUnits",
    "leadTimeDays",
    "reviewCycleDays",
    "safetyStockDays",
    "planningMonth",
    "globalMethod",
    "carryingCostRate",
  ]) {
    if (sp.has(key)) raw[key] = sp.get(key);
  }
  if (sp.has("includeFreightInAvgCost")) {
    const v = sp.get("includeFreightInAvgCost").toLowerCase();
    raw.includeFreightInAvgCost = !(v === "false" || v === "0" || v === "off");
  }
  return normalizeControls(raw);
}

function sessionStateFromBody(body = {}) {
  return {
    onOrderAdjustments: normalizeOnOrderAdjustments(body.onOrderAdjustments || {}, CATALOG),
    submittedPOs: normalizeSubmittedPOs(body.submittedPOs),
  };
}

function buildInventoryPayload(
  controls,
  methodOverrides = {},
  vendorRules = {},
  fillInQuantities = {},
  onOrderAdjustments = {},
  submittedPOs = []
) {
  const catalog = applyOnOrderAdjustments(CATALOG, onOrderAdjustments);
  const evaluation = evaluateCatalog(catalog, controls, methodOverrides);
  const rules = { ...buildDefaultRules(VENDORS), ...(vendorRules || {}) };
  const vendorPOs = evaluateAllVendorPOs(
    VENDORS,
    evaluation.items,
    rules,
    fillInQuantities || {},
    evaluation.controls.includeFreightInAvgCost
  );
  return {
    controls: evaluation.controls,
    summary: evaluation.summary,
    items: evaluation.items,
    vendorPOs,
    onOrderAdjustments: normalizeOnOrderAdjustments(onOrderAdjustments, CATALOG),
    submittedPOs: normalizeSubmittedPOs(submittedPOs),
    facets: {
      categories: CATEGORIES,
      vendors: VENDORS,
      months: MONTHS,
      methods: REORDER_METHODS,
    },
  };
}

export async function handleAdvisor(request, fetchImpl = fetch) {
  if (!isAllowedOrigin(request)) return fail("origin_not_allowed", "This request did not come from an allowed site.", 403);
  const parsed = await parseJsonBody(request);
  if (parsed.error) return parsed.error;
  const body = parsed.body;

  const mode = body.mode === undefined ? "demo" : body.mode;
  if (mode !== "demo" && mode !== "live") {
    return fail("invalid_mode", "mode must be 'demo' or 'live'.");
  }

  let focus = "";
  if (body.focus !== undefined && body.focus !== null) {
    if (typeof body.focus !== "string") return fail("invalid_focus", "focus must be a string.");
    if (body.focus.length > MAX_FOCUS_CHARS) {
      return fail("focus_too_long", `focus must be ${MAX_FOCUS_CHARS} characters or fewer.`);
    }
    focus = body.focus;
  }

  const controls = normalizeControls(body.controls || {});
  const methodOverrides = body.methodOverrides && typeof body.methodOverrides === "object" ? body.methodOverrides : {};
  const vendorRules = body.vendorRules && typeof body.vendorRules === "object" ? body.vendorRules : {};
  const fillInQuantities = body.fillInQuantities && typeof body.fillInQuantities === "object" ? body.fillInQuantities : {};
  const { onOrderAdjustments, submittedPOs } = sessionStateFromBody(body);

  const catalog = applyOnOrderAdjustments(CATALOG, onOrderAdjustments);
  const evaluation = evaluateCatalog(catalog, controls, methodOverrides);
  const rules = { ...buildDefaultRules(VENDORS), ...vendorRules };
  const vendorPOs = evaluateAllVendorPOs(
    VENDORS,
    evaluation.items,
    rules,
    fillInQuantities,
    evaluation.controls.includeFreightInAvgCost
  );

  const scrubbed = scrubPii(focus);
  const baseBrief = buildPurchasingBrief(evaluation, vendorPOs, scrubbed.text, submittedPOs);

  if (mode === "demo") {
    return json({
      ...baseBrief,
      piiRedactions: scrubbed.redactions,
      piiRedactedCount: totalRedactions(scrubbed.redactions),
    });
  }

  try {
    const live = await runLiveAdvisor(
      {
        provider: body.provider || "openai",
        apiKey: body.apiKey,
        model: body.model,
        baseBrief,
        focus,
      },
      fetchImpl
    );
    return json(live);
  } catch (err) {
    if (err instanceof AdvisorError) return fail(err.code, err.message, err.status);
    return fail("advisor_failed", "Live AI advisor request failed.", 502);
  }
}

export function isWorkersDevHost(hostname) {
  return hostname.toLowerCase().endsWith(".workers.dev");
}

const FAVICON_SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M12 2L3 7v10l9 5 9-5V7l-9-5Z" fill="#0b1630" stroke="#38bdf8" stroke-width="2"/><circle cx="12" cy="7" r="2.5" fill="#22c55e"/></svg>';

function decorateResponse(res, url, isMainPage = false) {
  if (!isWorkersDevHost(url.hostname)) return res;
  const headers = new Headers(res.headers);
  headers.set("x-robots-tag", "noindex, follow");
  if (isMainPage) {
    headers.set("link", '<https://inventory.jmottram-ai.com/>; rel="canonical"');
  }
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
}

export async function handleRequest(request, env, fetchImpl = fetch) {
  {
    const iconUrl = new URL(request.url);
    if (HOME_ICON_SOURCES.has(iconUrl.pathname)) return serveHomeIcon(request, iconUrl, env, fetchImpl || fetch);
  }
  const url = new URL(request.url);
  if (url.protocol === "http:" && !isLocalhost(url.hostname)) {
    const target = new URL(request.url);
    target.protocol = "https:";
    return decorateResponse(
      new Response(null, {
        status: 301,
        headers: {
          location: target.toString(),
          "strict-transport-security": HSTS_HEADER,
          "x-content-type-options": "nosniff",
        },
      }),
      url
    );
  }
  const path = url.pathname;
  if (path === "/index.html" && (request.method === "GET" || request.method === "HEAD")) {
    return decorateResponse(
      new Response(null, {
        status: 301,
        headers: {
          location: "/",
          "cache-control": "public, max-age=3600",
          "strict-transport-security": HSTS_HEADER,
          "x-content-type-options": "nosniff",
          "referrer-policy": "strict-origin-when-cross-origin",
        },
      }),
      url,
      true
    );
  }
  if (path === "/favicon.ico" && (request.method === "GET" || request.method === "HEAD")) {
    return decorateResponse(
      new Response(request.method === "HEAD" ? null : FAVICON_SVG, {
        status: 200,
        headers: {
          "content-type": "image/svg+xml; charset=utf-8",
          "cache-control": "public, max-age=86400",
          "strict-transport-security": HSTS_HEADER,
          "x-content-type-options": "nosniff",
        },
      }),
      url
    );
  }
  if (path === "/sitemap.xml" && (request.method === "GET" || request.method === "HEAD")) {
    return decorateResponse(
      new Response(request.method === "HEAD" ? null : SITEMAP_XML, {
        status: 200,
        headers: {
          "content-type": "application/xml; charset=utf-8",
          "cache-control": "public, max-age=3600",
          "strict-transport-security": HSTS_HEADER,
          "x-content-type-options": "nosniff",
        },
      }),
      url
    );
  }
  if (path === "/robots.txt" && (request.method === "GET" || request.method === "HEAD")) {
    return decorateResponse(
      new Response(request.method === "HEAD" ? null : ROBOTS_TXT, {
        status: 200,
        headers: {
          "content-type": "text/plain; charset=utf-8",
          "cache-control": "public, max-age=3600",
          "strict-transport-security": HSTS_HEADER,
          "x-content-type-options": "nosniff",
        },
      }),
      url
    );
  }

  if (path === "/api/health" && request.method === "GET") {
    return decorateResponse(
      json({
        ok: true,
        service: "parts-inventory-control-ai",
        skus: CATALOG.length,
        vendors: VENDORS.length,
        providers: PROVIDERS,
        defaultModels: DEFAULT_MODELS,
      }),
      url
    );
  }

  if (path === "/api/inventory" && request.method === "GET") {
    const controls = controlsFromUrl(url);
    return decorateResponse(json(buildInventoryPayload(controls)), url);
  }

  if (path === "/api/inventory" && request.method === "POST") {
    const parsed = await parseJsonBody(request);
    if (parsed.error) return decorateResponse(parsed.error, url);
    const b = parsed.body;
    const controls = normalizeControls(b.controls || {});
    const { onOrderAdjustments, submittedPOs } = sessionStateFromBody(b);
    return decorateResponse(
      json(buildInventoryPayload(
        controls,
        b.methodOverrides,
        b.vendorRules,
        b.fillInQuantities,
        onOrderAdjustments,
        submittedPOs
      )),
      url
    );
  }

  if (path === "/api/advisor" && request.method === "POST") {
    return decorateResponse(await handleAdvisor(request, fetchImpl), url);
  }

  if (path.startsWith("/api/")) {
    return decorateResponse(fail("not_found", "API endpoint not found.", 404), url);
  }

  if (env?.ASSETS?.fetch) {
    const assetRes = path === "/" ? await serveHome(request, env, url) : await env.ASSETS.fetch(request);
    return decorateResponse(assetRes, url, path === "/");
  }
  return decorateResponse(new Response("Not Found", { status: 404 }), url);
}
