import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseFrom, suiteTopHtml } from "../src/suite.js";

test("suite bar ends with People and Marketing and links back to Marketing", () => {
  const html = readFileSync(new URL("../public/index.html", import.meta.url), "utf8");
  for (const page of [html, suiteTopHtml()]) {
    const bar = page.split('<nav class="suite-bar"')[1].split("</nav>")[0];
    const labels = bar.split("<li>").slice(1).map((s) => s.split(">")[1].split("<")[0]);
    assert.deepEqual(labels, ["Field Sales", "Service Coordinator", "Inventory", "Engagement", "Marketing"]);
    assert.ok(bar.includes('href="https://marketing.jmottram-ai.com/?from=inventory">Marketing<'));
  }
  const from = parseFrom("marketing");
  assert.equal(from.label, "Marketing");
  const banner = suiteTopHtml(from);
  assert.ok(banner.includes("You came here from <strong>Marketing</strong>"));
  assert.ok(banner.includes('href="https://marketing.jmottram-ai.com/">← Back to Marketing'));
});
