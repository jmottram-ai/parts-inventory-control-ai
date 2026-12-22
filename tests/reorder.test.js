import { test } from "node:test";
import assert from "node:assert/strict";
import { CATALOG } from "../src/catalog.js";
import {
  calcAsq,
  calcFiveHigh,
  calcSeasonality,
  calcUnusualUsage,
  evaluateSku,
  evaluateCatalog,
} from "../src/reorder.js";

test("ASQ computes exact 12-month rolling average", () => {
  const usage = [12, 12, 12, 12, 12, 12, 12, 12, 12, 12, 12, 12];
  assert.equal(calcAsq(usage), 12);
  const steadySku = CATALOG.find((s) => s.sku === "FLT-1042");
  assert.equal(calcAsq(steadySku.monthlyUsage), 32.75);
});

test("5-High averages the 5 highest months in trailing 12 months", () => {
  const usage = [1, 10, 2, 12, 3, 14, 1, 16, 2, 8, 1, 10];
  // Top 5: 16, 14, 12, 10, 10 => sum 62 / 5 = 12.4
  assert.equal(calcFiveHigh(usage), 12.4);
});

test("Seasonality shifts demand between winter and summer planning months", () => {
  const heater = CATALOG.find((s) => s.sku === "ELC-4058"); // winter peak
  const dec = calcSeasonality(heater.monthlyUsage, 11); // Dec + Jan window
  const jun = calcSeasonality(heater.monthlyUsage, 5);  // Jun + Jul window
  assert.ok(dec.demand > jun.demand * 3, "Winter demand should vastly exceed summer demand");
  assert.ok(dec.seasonalIndex > 1.5);
  assert.ok(jun.seasonalIndex <= 0.6);
});

test("Unusual Usage detects one-off overhaul spike and dampens demand", () => {
  const pump = CATALOG.find((s) => s.sku === "HYD-2092"); // June spike = 9, normal 1-2
  const res = calcUnusualUsage(pump.monthlyUsage);
  assert.equal(res.hasSpike, true);
  assert.equal(res.spikeMonths.length, 1);
  assert.equal(res.spikeMonths[0].monthIndex, 5); // June
  assert.ok(res.demand < res.rawAsq, "Dampened demand must be lower than raw ASQ");

  const evaluated = evaluateSku(pump, { globalMethod: "auto" });
  assert.equal(evaluated.activeMethod, "unusual_usage");
});

test("Auto-Select recommends all 4 methods appropriately across synthetic catalog", () => {
  const res = evaluateCatalog(CATALOG, { globalMethod: "auto", planningMonth: 11 });
  const methods = new Set(res.items.map((x) => x.recommendedMethod));
  assert.ok(methods.has("asq"));
  assert.ok(methods.has("five_high"));
  assert.ok(methods.has("seasonality"));
  assert.ok(methods.has("unusual_usage"));
});

test("Editable obsolescence window dynamically shifts obsolete count and dollar risk", () => {
  const win6 = evaluateCatalog(CATALOG, { obsolescenceMonths: 6 });
  const win12 = evaluateCatalog(CATALOG, { obsolescenceMonths: 12 });
  const win24 = evaluateCatalog(CATALOG, { obsolescenceMonths: 24 });
  const win36 = evaluateCatalog(CATALOG, { obsolescenceMonths: 36 });

  assert.ok(win6.summary.obsoleteCount > win12.summary.obsoleteCount);
  assert.ok(win12.summary.obsoleteCount > win24.summary.obsoleteCount);
  assert.ok(win24.summary.obsoleteCount > win36.summary.obsoleteCount);
  assert.equal(win36.summary.obsoleteCount, 0);
  assert.ok(win12.summary.obsoleteValue > win24.summary.obsoleteValue);
});

test("Editable ordering controls (lead time, review cycle, safety stock) recalculate Min/Max and Order Qty", () => {
  const sku = CATALOG.find((s) => s.sku === "FLT-1042");
  const tight = evaluateSku(sku, { leadTimeDays: 7, reviewCycleDays: 14, safetyStockDays: 3 });
  const wide = evaluateSku(sku, { leadTimeDays: 28, reviewCycleDays: 45, safetyStockDays: 15 });

  assert.ok(wide.reorderPoint > tight.reorderPoint);
  assert.ok(wide.targetStock > tight.targetStock);
  assert.ok(wide.suggestedOrderQty > tight.suggestedOrderQty);
});

test("Average Cost valuation: Include Freight in Avg Cost toggle ON vs OFF updates cost, inventory value, obsolescence, and margin", () => {
  const sku = CATALOG.find((s) => s.sku === "UND-3015"); // baseAvgCost 1620, freightPerUnit 96
  const withFreight = evaluateSku(sku, { includeFreightInAvgCost: true });
  const withoutFreight = evaluateSku(sku, { includeFreightInAvgCost: false });

  assert.equal(withFreight.baseAvgCost, 1620);
  assert.equal(withFreight.freightPerUnit, 96);
  assert.equal(withFreight.landedAvgCost, 1716);
  assert.equal(withFreight.effectiveAvgCost, 1716);
  assert.equal(withoutFreight.effectiveAvgCost, 1620);
  assert.equal(withoutFreight.freightPerUnit, 96); // freight still broken out separately
  assert.ok(withoutFreight.grossMarginPct > withFreight.grossMarginPct);

  const catOn = evaluateCatalog(CATALOG, { includeFreightInAvgCost: true, obsolescenceMonths: 12 });
  const catOff = evaluateCatalog(CATALOG, { includeFreightInAvgCost: false, obsolescenceMonths: 12 });

  assert.ok(catOn.summary.totalInventoryValue > catOff.summary.totalInventoryValue);
  assert.equal(
    Math.round((catOn.summary.totalInventoryValue - catOff.summary.totalInventoryValue) * 100) / 100,
    catOn.summary.totalFreightInventoryValue
  );
  assert.ok(catOn.summary.obsoleteValue > catOff.summary.obsoleteValue);
  assert.ok(catOff.summary.weightedMarginPct > catOn.summary.weightedMarginPct);
});
