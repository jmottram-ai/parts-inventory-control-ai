import { test } from "node:test";
import assert from "node:assert/strict";
import { CATALOG, VENDORS } from "../src/catalog.js";
import { evaluateCatalog } from "../src/reorder.js";
import { evaluateVendorPO, evaluateAllVendorPOs, buildDefaultRules } from "../src/freight.js";

test("Free Freight and Volume Discount thresholds calculate savings and exact gap", () => {
  const { items } = evaluateCatalog(CATALOG);
  const vendor = VENDORS.find((v) => v.id === "VND-FLT");

  // Force a threshold higher than current subtotal so Free Freight is NOT unlocked
  const locked = evaluateVendorPO(vendor, items, {
    freeFreightEnabled: true,
    freeFreightAt: 10000,
    standardFreight: 150,
    volumeDiscountEnabled: true,
    volumeDiscountAt: 15000,
    volumeDiscountPct: 5,
    specialAdjustmentEnabled: false,
  });
  assert.equal(locked.freeFreightUnlocked, false);
  assert.equal(locked.freightCost, 150);
  assert.equal(locked.freightSaved, 0);
  assert.ok(locked.toFreeFreight > 0);
  assert.equal(Math.round((locked.basePartSubtotal + locked.toFreeFreight) * 100) / 100, 10000);

  // Lower threshold below current subtotal so both Free Freight & Volume Discount unlock
  const unlocked = evaluateVendorPO(vendor, items, {
    freeFreightEnabled: true,
    freeFreightAt: 500,
    standardFreight: 150,
    volumeDiscountEnabled: true,
    volumeDiscountAt: 500,
    volumeDiscountPct: 10,
    specialAdjustmentEnabled: false,
  });
  assert.equal(unlocked.freeFreightUnlocked, true);
  assert.equal(unlocked.freightCost, 0);
  assert.equal(unlocked.freightSaved, 150);
  assert.equal(unlocked.volumeDiscountUnlocked, true);
  assert.ok(unlocked.volumeDiscountAmount > 0);
  assert.equal(
    Math.round((unlocked.basePartSubtotal - unlocked.volumeDiscountAmount) * 100) / 100,
    unlocked.netLandedTotal
  );
});

test("Special controller adjustments support both flat surcharges and percent rebates", () => {
  const { items } = evaluateCatalog(CATALOG);
  const vendor = VENDORS.find((v) => v.id === "VND-HYD");

  const withFee = evaluateVendorPO(vendor, items, {
    freeFreightEnabled: false,
    standardFreight: 0,
    volumeDiscountEnabled: false,
    specialAdjustmentEnabled: true,
    specialAdjustmentLabel: "Hazmat Fee",
    specialAdjustmentType: "flat",
    specialAdjustmentValue: 125,
  });
  assert.equal(withFee.specialAdjustmentAmount, 125);
  assert.equal(Math.round((withFee.basePartSubtotal + 125) * 100) / 100, withFee.netLandedTotal);

  const withRebate = evaluateVendorPO(vendor, items, {
    freeFreightEnabled: false,
    standardFreight: 0,
    volumeDiscountEnabled: false,
    specialAdjustmentEnabled: true,
    specialAdjustmentLabel: "Early-Pay Rebate",
    specialAdjustmentType: "percent",
    specialAdjustmentValue: -3,
  });
  assert.ok(withRebate.specialAdjustmentAmount < 0);
  assert.ok(withRebate.totalSavings > 0);
});

test("Smart Fill-In Suggestions exclude obsolete SKUs and help unlock Free Freight", () => {
  const { items } = evaluateCatalog(CATALOG);
  const vendor = VENDORS.find((v) => v.id === "VND-FLT");
  const basePO = evaluateVendorPO(vendor, items, {
    freeFreightEnabled: true,
    freeFreightAt: 3000,
    standardFreight: 135,
    volumeDiscountEnabled: false,
    specialAdjustmentEnabled: false,
  });
  assert.ok(basePO.fillInSuggestions.length > 0);
  for (const s of basePO.fillInSuggestions) {
    const skuObj = items.find((i) => i.sku === s.sku);
    assert.equal(skuObj.isObsolete, false);
    assert.ok(skuObj.annualTurns >= 2.5);
  }
});

test("Vendor PO respects includeFreightInAvgCost toggle (capitalized vs expensed freight)", () => {
  const { items } = evaluateCatalog(CATALOG);
  const rules = buildDefaultRules(VENDORS);
  // Set high free-freight thresholds so freight is charged
  for (const k of Object.keys(rules)) rules[k].freeFreightAt = 50000;

  const poOn = evaluateAllVendorPOs(VENDORS, items, rules, {}, true);
  const poOff = evaluateAllVendorPOs(VENDORS, items, rules, {}, false);

  assert.ok(poOn.totals.freightCost > 0);
  assert.equal(poOn.totals.freightCost, poOff.totals.freightCost);
  assert.equal(poOn.totals.expensedFreight, 0);
  assert.equal(poOff.totals.expensedFreight, poOff.totals.freightCost);
  assert.equal(
    Math.round((poOn.totals.capitalizedInventoryCost - poOff.totals.capitalizedInventoryCost) * 100) / 100,
    poOn.totals.freightCost
  );
});
