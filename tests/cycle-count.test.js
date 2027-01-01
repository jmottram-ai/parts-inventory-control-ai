import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { CATALOG } from "../public/catalog.js";
import { evaluateCatalog, DEFAULT_CONTROLS } from "../public/reorder.js";
import { buildCycleCountReview, seedCycleCounts, skuHash } from "../public/cycle-count.js";

const costs = Object.fromEntries(evaluateCatalog(CATALOG, DEFAULT_CONTROLS, {}).items.map((s) => [s.sku, s.effectiveAvgCost]));

test("cycle counts are deterministic and cover every catalog SKU", () => {
  const a = seedCycleCounts(CATALOG);
  const b = seedCycleCounts(CATALOG);
  assert.deepEqual(a, b);
  assert.equal(a.length, CATALOG.length);
  assert.deepEqual(a.map((r) => r.sku), CATALOG.map((s) => s.sku));
  assert.equal(skuHash("FLT-1042"), skuHash("FLT-1042"));
  const short = a.filter((r) => r.unitVariance < 0);
  const over = a.filter((r) => r.unitVariance > 0);
  const match = a.filter((r) => r.unitVariance === 0);
  assert.ok(match.length > short.length + over.length);
  assert.ok(short.length >= 2 && short.length <= 4);
  assert.ok(over.length >= 2 && over.length <= 4);
  for (const row of a) {
    assert.equal(row.unitVariance, row.counted - row.systemOnHand);
    assert.ok(row.counted >= 0);
    const src = CATALOG.find((s) => s.sku === row.sku);
    assert.equal(row.systemOnHand, src.onHand);
  }
});

test("raising the tolerance reclassifies alerts", () => {
  const tight = buildCycleCountReview(CATALOG, costs, { mode: "units", value: 0 }, "all");
  const loose = buildCycleCountReview(CATALOG, costs, { mode: "units", value: 99 }, "all");
  assert.ok(tight.summary.skusOutsideTolerance > 0);
  assert.equal(loose.summary.skusOutsideTolerance, 0);
  assert.equal(tight.summary.skusCounted, CATALOG.length);
  const pct = buildCycleCountReview(CATALOG, costs, { mode: "percent", value: 0 }, "all");
  assert.equal(pct.summary.skusOutsideTolerance, tight.summary.skusOutsideTolerance);
  const widePct = buildCycleCountReview(CATALOG, costs, { mode: "percent", value: 100 }, "all");
  assert.ok(widePct.summary.skusOutsideTolerance < tight.summary.skusOutsideTolerance);
});

test("alerts filter shows only lines outside tolerance", () => {
  const all = buildCycleCountReview(CATALOG, costs, { mode: "units", value: 0 }, "all");
  const alerts = buildCycleCountReview(CATALOG, costs, { mode: "units", value: 0 }, "alerts");
  assert.equal(all.visible.length, all.lines.length);
  assert.ok(alerts.visible.length > 0);
  assert.ok(alerts.visible.every((line) => line.alert));
  assert.equal(alerts.visible.length, all.summary.skusOutsideTolerance);
  assert.equal(alerts.summary.skusCounted, all.summary.skusCounted);
});

test("cycle count review does not change catalog on-hand or on-order", () => {
  const before = CATALOG.map((s) => ({ sku: s.sku, onHand: s.onHand, onOrder: s.onOrder }));
  buildCycleCountReview(CATALOG, costs, { mode: "units", value: 0 }, "alerts");
  buildCycleCountReview(CATALOG, costs, { mode: "percent", value: 5 }, "all");
  assert.deepEqual(CATALOG.map((s) => ({ sku: s.sku, onHand: s.onHand, onOrder: s.onOrder })), before);
});

test("cycle count panel is placed before the submitted PO log and labels the cost basis", () => {
  const html = readFileSync(new URL("../public/index.html", import.meta.url), "utf8");
  const panel = html.indexOf('id="cycle-count-section"');
  const catalog = html.indexOf("Parts Catalog");
  const log = html.indexOf('id="submitted-po-section"');
  assert.ok(catalog > 0 && panel > catalog && log > panel);
  assert.ok(html.includes("Valued at average cost shown."));
  assert.ok(html.includes("Updated Jan 1"));
  const css = readFileSync(new URL("../public/styles.css", import.meta.url), "utf8");
  assert.match(css, /#submitted-po-log\{[^}]*overflow-x:auto/);
});

test("narrow screens use stacked cycle-count cards and alert lines show an Outside tolerance chip", () => {
  const html = readFileSync(new URL("../public/index.html", import.meta.url), "utf8");
  const app = readFileSync(new URL("../public/app.js", import.meta.url), "utf8");
  const css = readFileSync(new URL("../public/styles.css", import.meta.url), "utf8");
  assert.ok(html.includes('id="cycle-cards"'));
  assert.ok(app.includes("Outside tolerance"));
  assert.ok(app.includes("Unit variance"));
  assert.match(css, /@media \(max-width:480px\)[\s\S]*\.cycle-table\{display:none/);
  assert.match(css, /\.cycle-cards\{display:none\}/);
  assert.match(css, /\.cycle-var-short\{color:#fca5a5/);
  assert.match(css, /\.cycle-var-over\{color:#fcd34d/);
  assert.match(css, /\.cycle-var-match\{color:var\(--muted\)\}/);
  assert.match(css, /\.cycle-card \.sku-cell\{[^}]*min-width:0/);
  assert.match(css, /\.cycle-card-top\{[^}]*flex-wrap:wrap/);
});
