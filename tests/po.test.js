import { test } from "node:test";
import assert from "node:assert/strict";
import { CATALOG, VENDORS } from "../src/catalog.js";
import { evaluateCatalog } from "../src/reorder.js";
import { evaluateVendorPO, buildDefaultRules, evaluateAllVendorPOs } from "../src/freight.js";
import {
  applyOnOrderAdjustments,
  addOnOrderAdjustments,
  buildPlaceOrderDraft,
  buildSimulatedPoDocument,
  clearVendorFillIns,
  evaluateSimulatedPO,
  formatPoNumber,
  lineQuantitiesFromDraft,
  nextPoSequence,
  normalizeOnOrderAdjustments,
} from "../src/po.js";

test("Simulated PO sequential numbers start at PO-2026-1001", () => {
  assert.equal(formatPoNumber(1001), "PO-2026-1001");
  assert.equal(formatPoNumber(1002), "PO-2026-1002");
  assert.equal(nextPoSequence([]), 1001);
  assert.equal(nextPoSequence([{}, {}]), 1003);
});

test("Place Order draft includes suggested lines plus active fill-in quantities", () => {
  const { items } = evaluateCatalog(CATALOG);
  const vendor = VENDORS.find((v) => v.id === "VND-FLT");
  const fillIns = { "FLT-1125": 4 };
  const vendorPO = evaluateVendorPO(vendor, items, vendor.defaultRule, fillIns, true);
  const draft = buildPlaceOrderDraft(vendor, items, fillIns, vendorPO);

  assert.ok(draft.lines.length > 0);
  const fillLine = draft.lines.find((l) => l.sku === "FLT-1125");
  assert.ok(fillLine, "healthy fill-in SKU should appear on the draft");
  assert.equal(fillLine.fillInQty, 4);
  assert.equal(fillLine.qty, fillLine.suggestedQty + 4);
  assert.ok(draft.addable.every((row) => row.qty === 0));
});

test("Simulated PO line math recalculates Base Avg Cost, separate Freight, Volume Discount, and Landed Total", () => {
  const { items } = evaluateCatalog(CATALOG);
  const vendor = VENDORS.find((v) => v.id === "VND-FLT");
  const sku = items.find((s) => s.sku === "FLT-1042");
  const rule = {
    freeFreightEnabled: true,
    freeFreightAt: 10000,
    standardFreight: 135,
    volumeDiscountEnabled: true,
    volumeDiscountAt: 10000,
    volumeDiscountPct: 5,
    specialAdjustmentEnabled: false,
  };

  const locked = evaluateSimulatedPO(vendor, items, rule, { "FLT-1042": 10 }, true);
  assert.equal(locked.lineCount, 1);
  assert.equal(locked.lines[0].qty, 10);
  assert.equal(locked.basePartSubtotal, Math.round(10 * sku.baseAvgCost * 100) / 100);
  assert.equal(locked.freightCost, 135);
  assert.equal(locked.volumeDiscountAmount, 0);
  assert.equal(
    Math.round((locked.basePartSubtotal + locked.freightCost) * 100) / 100,
    locked.netLandedTotal
  );

  const discounted = evaluateSimulatedPO(vendor, items, {
    ...rule,
    freeFreightAt: 100,
    volumeDiscountAt: 100,
  }, { "FLT-1042": 10 }, true);
  assert.equal(discounted.freightCost, 0);
  assert.ok(discounted.volumeDiscountAmount > 0);
  assert.equal(
    Math.round((discounted.basePartSubtotal - discounted.volumeDiscountAmount) * 100) / 100,
    discounted.netLandedTotal
  );
});

test("Quantity adjustments including zero-qty exclusion change Simulated PO totals", () => {
  const { items } = evaluateCatalog(CATALOG);
  const vendor = VENDORS.find((v) => v.id === "VND-HYD");
  const base = evaluateSimulatedPO(vendor, items, vendor.defaultRule, {
    "HYD-2010": 4,
    "HYD-2045": 6,
  }, true);
  const reduced = evaluateSimulatedPO(vendor, items, vendor.defaultRule, {
    "HYD-2010": 2,
    "HYD-2045": 0,
  }, true);

  assert.equal(base.lineCount, 2);
  assert.equal(reduced.lineCount, 1);
  assert.equal(reduced.lines[0].sku, "HYD-2010");
  assert.ok(reduced.basePartSubtotal < base.basePartSubtotal);
  assert.equal(lineQuantitiesFromDraft([{ sku: "HYD-2045", qty: 0 }])["HYD-2045"], 0);
});

test("Applying onOrderAdjustments reduces suggested order quantities and recalculates KPIs", () => {
  const baseline = evaluateCatalog(CATALOG);
  const target = baseline.items.find((s) => s.suggestedOrderQty > 0);
  assert.ok(target, "catalog should have at least one suggested order");

  const adjustments = { [target.sku]: target.suggestedOrderQty };
  const adjustedCatalog = applyOnOrderAdjustments(CATALOG, adjustments);
  const adjusted = evaluateCatalog(adjustedCatalog);
  const after = adjusted.items.find((s) => s.sku === target.sku);

  assert.equal(after.onOrder, (target.onOrder || 0) + target.suggestedOrderQty);
  assert.ok(after.suggestedOrderQty < target.suggestedOrderQty);
  assert.ok(adjusted.summary.orderLineCount <= baseline.summary.orderLineCount);

  const rules = buildDefaultRules(VENDORS);
  const poBefore = evaluateAllVendorPOs(VENDORS, baseline.items, rules, {}, true);
  const poAfter = evaluateAllVendorPOs(VENDORS, adjusted.items, rules, {}, true);
  assert.ok(poAfter.totals.basePartSubtotal <= poBefore.totals.basePartSubtotal);
});

test("Submitting a Simulated PO accumulates on-order qty and clears vendor fill-ins", () => {
  const nextAdj = addOnOrderAdjustments({ "FLT-1042": 2 }, [
    { sku: "FLT-1042", qty: 5 },
    { sku: "FLT-1088", qty: 3 },
    { sku: "HYD-2010", qty: 0 },
  ]);
  assert.equal(nextAdj["FLT-1042"], 7);
  assert.equal(nextAdj["FLT-1088"], 3);
  assert.equal(nextAdj["HYD-2010"], undefined);

  const cleared = clearVendorFillIns({ "FLT-1125": 4, "HYD-2188": 2 }, CATALOG, "VND-FLT");
  assert.equal(cleared["FLT-1125"], undefined);
  assert.equal(cleared["HYD-2188"], 2);

  const normalized = normalizeOnOrderAdjustments({ "FLT-1042": 3.6, "NOPE-1": 9, "HYD-2010": -2 }, CATALOG);
  assert.equal(normalized["FLT-1042"], 4);
  assert.equal(normalized["NOPE-1"], undefined);
  assert.equal(normalized["HYD-2010"], undefined);
});

test("Simulated PO document carries dealer header, valuation basis, and financial breakout", () => {
  const { items } = evaluateCatalog(CATALOG);
  const vendor = VENDORS.find((v) => v.id === "VND-UND");
  const po = evaluateSimulatedPO(vendor, items, vendor.defaultRule, { "UND-3015": 2, "UND-3052": 6 }, false);
  const doc = buildSimulatedPoDocument(
    { ...po, poNumber: "PO-2026-1001" },
    { includeFreightInAvgCost: false, submittedAt: "2026-12-25T15:00:00.000Z" }
  );

  assert.equal(doc.watermark, "SIMULATED DEMO PO");
  assert.match(doc.dealerHeader, /Heartland Equipment Parts Co/);
  assert.match(doc.dealerHeader, /Synthetic Demo Branch/);
  assert.equal(doc.vendorName, vendor.name);
  assert.match(doc.valuationBasis, /OFF/);
  assert.equal(doc.poDate, "2026-12-25");
  assert.equal(doc.lines.length, 2);
  assert.equal(doc.basePartSubtotal, po.basePartSubtotal);
  assert.equal(doc.freightCost, po.freightCost);
  assert.equal(doc.volumeDiscountAmount, po.volumeDiscountAmount);
  assert.equal(doc.netLandedTotal, po.netLandedTotal);
});
