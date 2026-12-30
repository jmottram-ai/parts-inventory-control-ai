// Suite bar and ?from= handoff banner, filled in by the Worker so the page never shifts.
// The default markup lives in public/index.html; behavior is in public/suite-bar.js.

export const SUITE_APPS = [
  { id: "field-sales", label: "Field Sales", url: "https://map.jmottram-ai.com/" },
  { id: "triage", label: "Service Coordinator", url: "https://triage.jmottram-ai.com/" },
  { id: "inventory", label: "Inventory", fullName: "Parts Inventory & Controls", url: "https://inventory.jmottram-ai.com/" },
];
// Set to true only after people.jmottram-ai.com passes its live check.
export const PEOPLE_LIVE = true;
const PEOPLE = { id: "people", label: "Engagement", fullName: "Employee Engagement", url: "https://people.jmottram-ai.com/" };

const MARKETING = { id: "marketing", label: "Marketing", url: "https://marketing.jmottram-ai.com/" };

export function visibleSuiteApps(peopleLive = PEOPLE_LIVE) {
  return [...SUITE_APPS, ...(peopleLive ? [PEOPLE] : []), MARKETING];
}

const CURRENT = "inventory";
const START = '<div class="suite-top" id="suiteTop"';
const END = "</ul></nav></div>";

const esc = (s) => s.replace(/&/g, "&amp;");
const withParam = (url, k, v) => url + "?" + k + "=" + encodeURIComponent(v);

/** Only exact ids of another demo are accepted. "map" is an older name for Field Sales. */
export function parseFrom(raw, peopleLive = PEOPLE_LIVE) {
  const id = raw === "map" ? "field-sales" : raw;
  return visibleSuiteApps(peopleLive).find((a) => a.id === id && a.id !== CURRENT) || null;
}

const nameAttrs = (a) => "fullName" in a && a.fullName ? ' title="' + esc(a.fullName) + '" aria-label="' + esc(a.fullName) + '"' : "";

export function suiteTopHtml(from = null, accountId = null, peopleLive = PEOPLE_LIVE) {
  const items = visibleSuiteApps(peopleLive).map((a) => a.id === CURRENT
    ? '<li><span class="suite-item suite-current" data-app="' + a.id + '" aria-current="page"' + nameAttrs(a) + '>' + a.label + "</span></li>"
    : '<li><a class="suite-item" data-app="' + a.id + '" href="' + esc(withParam(a.url, "from", CURRENT)) + '"' + nameAttrs(a) + '>' + a.label + "</a></li>").join("");
  let banner = "";
  if (from) {
    const fromName = "fullName" in from && from.fullName ? from.fullName : from.label;
    const back = accountId && from.id === "triage" ? withParam(from.url, "account", accountId) : from.url;
    banner = '<div class="suite-handoff" id="suiteHandoff" role="region" aria-label="Handoff" data-from="' + from.id + '">' +
      '<span class="suite-handoff-text">You came here from <strong>' + fromName + "</strong></span>" +
      '<a class="suite-back" href="' + esc(back) + '">← Back to ' + fromName + "</a>" +
      '<button type="button" class="suite-dismiss" id="suiteDismiss" aria-label="Dismiss this message">×</button></div>';
  }
  return START + ' data-current="' + CURRENT + '"><nav class="suite-bar" aria-label="Demo suite"><span class="suite-name">Demo suite</span><ul>' + items + "</ul></nav>" + banner + "</div>";
}

/** Serves the home page. Untouched unless ?from= calls for a banner. */
export async function serveHome(request, env, url) {
  const from = parseFrom(url.searchParams.get("from"));
  if (request.method !== "GET" || (!from && !PEOPLE_LIVE)) return env.ASSETS.fetch(request);
  const headers = new Headers(request.headers);
  headers.delete("if-none-match");
  headers.delete("if-modified-since");
  const res = await env.ASSETS.fetch(new Request(request.url, { method: "GET", headers }));
  if (res.status !== 200 || !(res.headers.get("content-type") || "").includes("text/html")) return res;
  const html = await res.text();
  const i = html.indexOf(START), j = i < 0 ? -1 : html.indexOf(END, i);
  const out = new Headers(res.headers);
  out.delete("etag");
  out.delete("content-length");
  const account = null;
  const body = j < 0 ? html : html.slice(0, i) + suiteTopHtml(from, account) + html.slice(j + END.length);
  return new Response(body, { status: 200, headers: out });
}
