import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { handleRequest } from "../src/api.js";
import { SUITE_APPS, parseFrom, suiteTopHtml } from "../src/suite.js";

const read = (f) => readFileSync(new URL("../public/" + f, import.meta.url), "utf8");
const HTML = read("index.html"), CSS = read("styles.css"), JS = read("suite-bar.js");
const env = { ASSETS: { fetch: async (req) => req.headers.get("if-none-match") ? new Response(null, { status: 304 }) : new Response(HTML, { headers: { "content-type": "text/html", etag: '"x"' } }) } };
const get = async (q, headers) => (await handleRequest(new Request("https://example.test/" + q, { headers }), env)).text();
const banner = (h) => (h.match(/<div class="suite-handoff"[\s\S]*?<\/div>/) || [""])[0];

test("suite bar sits above the header with the three demos in order", () => {
  assert.deepEqual(SUITE_APPS.map((a) => a.label), ["Field Sales", "Service Coordinator", "Inventory"]);
  assert.ok(HTML.includes(suiteTopHtml()));
  assert.ok(HTML.indexOf('id="suiteTop"') < HTML.indexOf("<header"));
  assert.ok(HTML.includes('aria-current="page"'));
  assert.ok(HTML.includes("https://triage.jmottram-ai.com/?from=inventory"));
  assert.match(HTML, /<script src="\/suite-bar.js" defer><\/script>/);
  const css = CSS.slice(CSS.indexOf("/* suite bar */"));
  assert.doesNotMatch(css, /position:\s*(fixed|sticky)/);
  assert.match(css, /min-height:44px;min-width:44px/);
});

test("only known ?from= values show a banner", async () => {
  for (const bad of ["inventory", "evil-value", "<b>x</b>", "constructor", "TRIAGE", ""]) {
    assert.equal(parseFrom(bad), null);
    assert.equal(await get("?from=" + encodeURIComponent(bad)), HTML);
  }
  const b = banner(await get("?from=triage", { "if-none-match": '"x"' }));
  assert.match(b, /You came here from <strong>Service Coordinator<\/strong>/);
  assert.match(b, /href="https:\/\/triage\.jmottram-ai\.com\/">← Back to Service Coordinator/);
  assert.match(b, /aria-label="Dismiss this message"/);
  assert.ok(HTML.includes('href="https://map.jmottram-ai.com/?from=inventory">Field Sales'));
  for (const f of ["field-sales", "map"]) {
    const m = banner(await get("?from=" + f));
    assert.match(m, /You came here from <strong>Field Sales<\/strong>/);
    assert.match(m, /href="https:\/\/map\.jmottram-ai\.com\/">← Back to Field Sales/);
  }
});

test("Inventory ignores ?account= in the way back", async () => {
  assert.doesNotMatch(banner(await get("?account=lone-star-pipeline&from=triage")), /account=/);
});

test("dismissing removes the banner and ?from= and keeps the rest of the address", () => {
  let click, removed = false, url = "", focused = false;
  const els = {
    suiteTop: { querySelector: () => ({ focus: () => (focused = true) }), addEventListener() {}, getAttribute: () => "inventory", contains: () => false },
    suiteHandoff: { remove: () => (removed = true) },
    suiteDismiss: { addEventListener: (_e, f) => (click = f) },
  };
  vm.runInNewContext(JS, {
    document: { getElementById: (id) => els[id] || null, querySelector: () => null },
    location: { search: "?account=abc&from=triage", pathname: "/", hash: "" },
    history: { state: null, replaceState: (_s, _t, u) => (url = u) },
    URLSearchParams, URL,
  });
  click();
  assert.deepEqual([removed, url, focused], [true, "/?account=abc", true]);
});
