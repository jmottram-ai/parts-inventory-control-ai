import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PEOPLE_LIVE, parseFrom, suiteTopHtml } from "../src/suite.js";

test("People stays hidden while the launch flag is disabled", () => {
  assert.equal(suiteTopHtml(null, null, false).includes("people.jmottram-ai.com"), false);
  assert.equal(parseFrom("people", false), null);
  const html = readFileSync(new URL("../public/index.html", import.meta.url), "utf8");
  assert.equal(html.includes("people.jmottram-ai.com"), PEOPLE_LIVE);
  assert.equal(suiteTopHtml().includes("people.jmottram-ai.com"), PEOPLE_LIVE);
});

test("enabling People adds its link after Inventory and supports the return banner", () => {
  const html = suiteTopHtml(null, null, true);
  assert.match(html, /https:\/\/people\.jmottram-ai\.com\/\?from=[a-z-]+"[^>]*>Engagement</);
  assert.ok(html.indexOf('data-app="people"') > html.indexOf('data-app="inventory"'));
  const from = parseFrom("people", true);
  assert.equal(from.label, "Engagement");
  assert.match(suiteTopHtml(from, null, true), /Back to Employee Engagement/);
  assert.match(suiteTopHtml(from, null, true), /You came here from <strong>Employee Engagement<\/strong>/);
});
