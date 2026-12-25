// Controller Freight & Volume-Discount Rule Engine.
// Models supplier freight and volume-discount thresholds ("Free Freight at $X", "Volume Discount Y% at $Z",
// plus optional controller flat/percent adjustments), tracks base part subtotal and freight
// separately, and recommends safe fast-moving fill-in SKUs to unlock freight/pricing breaks.

import { round2, round1 } from "./reorder.js";

export function normalizeRule(raw = {}, fallback = {}) {
  const num = (v, d) => {
    const n = Number(v);
    return Number.isFinite(n) ? n : d;
  };
  return {
    freeFreightEnabled: raw.freeFreightEnabled !== undefined ? Boolean(raw.freeFreightEnabled) : Boolean(fallback.freeFreightEnabled),
    freeFreightAt: Math.max(0, round2(num(raw.freeFreightAt, fallback.freeFreightAt ?? 2500))),
    standardFreight: Math.max(0, round2(num(raw.standardFreight, fallback.standardFreight ?? 175))),
    volumeDiscountEnabled: raw.volumeDiscountEnabled !== undefined ? Boolean(raw.volumeDiscountEnabled) : Boolean(fallback.volumeDiscountEnabled),
    volumeDiscountAt: Math.max(0, round2(num(raw.volumeDiscountAt, fallback.volumeDiscountAt ?? 5000))),
    volumeDiscountPct: Math.max(0, Math.min(40, round2(num(raw.volumeDiscountPct, fallback.volumeDiscountPct ?? 5)))),
    specialAdjustmentEnabled: raw.specialAdjustmentEnabled !== undefined ? Boolean(raw.specialAdjustmentEnabled) : Boolean(fallback.specialAdjustmentEnabled),
    specialAdjustmentLabel: String(raw.specialAdjustmentLabel ?? fallback.specialAdjustmentLabel ?? "Controller Promo").slice(0, 60),
    specialAdjustmentType: ["percent", "flat", "none"].includes(raw.specialAdjustmentType)
      ? raw.specialAdjustmentType
      : (fallback.specialAdjustmentType || "flat"),
    specialAdjustmentValue: round2(num(raw.specialAdjustmentValue, fallback.specialAdjustmentValue ?? 0)),
  };
}

export function buildDefaultRules(vendors) {
  const rules = {};
  for (const v of vendors) {
    rules[v.id] = normalizeRule(v.defaultRule, v.defaultRule);
  }
  return rules;
}

/**
 * Evaluates a single vendor's PO cart given evaluated SKUs, controller rule,
 * optional fill-in quantities ({ [sku]: extraQty }), and includeFreightInAvgCost flag.
 * Pass `orderQuantities` ({ [sku]: qty }) to evaluate an operator-adjusted Simulated PO.
 */
export function evaluateVendorPO(
  vendor,
  allEvaluatedSkus,
  rawRule,
  fillInQuantities = {},
  includeFreightInAvgCost = true,
  orderQuantities = null
) {
  const rule = normalizeRule(rawRule, vendor.defaultRule);
  const vendorSkus = allEvaluatedSkus.filter((s) => s.vendorId === vendor.id);
  const explicitQty = orderQuantities && typeof orderQuantities === "object" && !Array.isArray(orderQuantities);

  const lines = [];
  let basePartSubtotal = 0;
  let totalOrderUnits = 0;

  for (const sku of vendorSkus) {
    const extraQty = Math.max(0, Math.round(Number(fillInQuantities[sku.sku] || 0)));
    const qty = explicitQty
      ? Math.max(0, Math.round(Number(orderQuantities[sku.sku] || 0)))
      : sku.suggestedOrderQty + extraQty;
    if (qty > 0) {
      const lineBaseCost = round2(qty * sku.baseAvgCost);
      basePartSubtotal = round2(basePartSubtotal + lineBaseCost);
      totalOrderUnits += qty;
      lines.push({
        sku: sku.sku,
        name: sku.name,
        suggestedQty: sku.suggestedOrderQty,
        fillInQty: explicitQty ? Math.max(0, qty - sku.suggestedOrderQty) : extraQty,
        qty,
        baseAvgCost: sku.baseAvgCost,
        lineBaseCost,
        stockStatus: sku.stockStatus,
      });
    }
  }

  const hasOrder = basePartSubtotal > 0;
  const freeFreightUnlocked = hasOrder && rule.freeFreightEnabled && basePartSubtotal >= rule.freeFreightAt;
  const freightCost = !hasOrder ? 0 : (freeFreightUnlocked ? 0 : rule.standardFreight);
  const freightSaved = freeFreightUnlocked ? rule.standardFreight : 0;
  const toFreeFreight = hasOrder && rule.freeFreightEnabled && !freeFreightUnlocked
    ? round2(Math.max(0, rule.freeFreightAt - basePartSubtotal))
    : 0;
  const freeFreightProgressPct = rule.freeFreightEnabled && rule.freeFreightAt > 0
    ? Math.min(100, Math.round((basePartSubtotal / rule.freeFreightAt) * 100))
    : 0;

  const volumeDiscountUnlocked = hasOrder && rule.volumeDiscountEnabled && basePartSubtotal >= rule.volumeDiscountAt;
  const volumeDiscountAmount = volumeDiscountUnlocked
    ? round2(basePartSubtotal * (rule.volumeDiscountPct / 100))
    : 0;
  const toVolumeDiscount = hasOrder && rule.volumeDiscountEnabled && !volumeDiscountUnlocked
    ? round2(Math.max(0, rule.volumeDiscountAt - basePartSubtotal))
    : 0;
  const volumeDiscountProgressPct = rule.volumeDiscountEnabled && rule.volumeDiscountAt > 0
    ? Math.min(100, Math.round((basePartSubtotal / rule.volumeDiscountAt) * 100))
    : 0;

  let specialAdjustmentAmount = 0;
  if (hasOrder && rule.specialAdjustmentEnabled && rule.specialAdjustmentType !== "none") {
    if (rule.specialAdjustmentType === "percent") {
      specialAdjustmentAmount = round2(basePartSubtotal * (rule.specialAdjustmentValue / 100));
    } else if (rule.specialAdjustmentType === "flat") {
      specialAdjustmentAmount = round2(rule.specialAdjustmentValue);
    }
  }

  const netPartsAfterDiscounts = round2(basePartSubtotal - volumeDiscountAmount + (specialAdjustmentAmount < 0 ? specialAdjustmentAmount : 0));
  const netSurcharges = specialAdjustmentAmount > 0 ? specialAdjustmentAmount : 0;
  const netLandedTotal = round2(basePartSubtotal + freightCost - volumeDiscountAmount + specialAdjustmentAmount);
  // Accounting valuation total respects includeFreightInAvgCost toggle while keeping freight visible separately
  const capitalizedInventoryCost = includeFreightInAvgCost
    ? netLandedTotal
    : round2(basePartSubtotal - volumeDiscountAmount + specialAdjustmentAmount);
  const expensedFreight = includeFreightInAvgCost ? 0 : freightCost;

  const freightPctOfOrder = basePartSubtotal > 0 ? round1((freightCost / basePartSubtotal) * 100) : 0;
  const effectiveLandedMultiplier = basePartSubtotal > 0 ? round2(capitalizedInventoryCost / basePartSubtotal) : 1;
  const totalSavings = round2(
    freightSaved +
    volumeDiscountAmount +
    (specialAdjustmentAmount < 0 ? Math.abs(specialAdjustmentAmount) : 0)
  );

  // Fill-in suggestions: healthy fast movers from this vendor that safely bridge the next break
  const nextBreakTarget = toFreeFreight > 0
    ? { type: "free_freight", label: "Free Freight", gap: toFreeFreight, reward: rule.standardFreight }
    : (toVolumeDiscount > 0
      ? {
          type: "volume_discount",
          label: `${rule.volumeDiscountPct}% Volume Discount`,
          gap: toVolumeDiscount,
          reward: round2((basePartSubtotal + toVolumeDiscount) * (rule.volumeDiscountPct / 100)),
        }
      : null);

  const fillInSuggestions = [];
  if (hasOrder && nextBreakTarget) {
    const candidates = vendorSkus
      .filter((s) =>
        !s.isObsolete &&
        !s.isSlowMover &&
        s.stockStatus !== "Overstock" &&
        s.effectiveMonthlyDemand >= 3 &&
        s.annualTurns >= 2.5
      )
      .sort((a, b) => b.annualTurns - a.annualTurns);

    for (const c of candidates.slice(0, 3)) {
      const alreadyPulled = Math.max(0, Math.round(Number(fillInQuantities[c.sku] || 0)));
      const maxSafePull = Math.max(1, Math.round(c.effectiveMonthlyDemand));
      const remainingSafe = Math.max(0, maxSafePull - alreadyPulled);
      if (remainingSafe <= 0) continue;
      const neededQty = Math.ceil(nextBreakTarget.gap / c.baseAvgCost);
      const pullQty = Math.max(1, Math.min(remainingSafe, neededQty));
      const pullCost = round2(pullQty * c.baseAvgCost);
      fillInSuggestions.push({
        sku: c.sku,
        name: c.name,
        pullQty,
        baseAvgCost: c.baseAvgCost,
        pullCost,
        annualTurns: c.annualTurns,
        why: `${c.annualTurns}x turns · adds $${pullCost.toLocaleString()} toward ${nextBreakTarget.label} with zero obsolescence risk.`,
      });
    }
  }

  return {
    vendorId: vendor.id,
    vendorName: vendor.name,
    specialty: vendor.specialty,
    rule,
    lines,
    lineCount: lines.length,
    totalOrderUnits,
    basePartSubtotal,
    freightCost,
    freightSaved,
    freightPctOfOrder,
    freeFreightUnlocked,
    toFreeFreight,
    freeFreightProgressPct,
    volumeDiscountUnlocked,
    volumeDiscountAmount,
    toVolumeDiscount,
    volumeDiscountProgressPct,
    specialAdjustmentAmount,
    netPartsAfterDiscounts,
    netSurcharges,
    netLandedTotal,
    capitalizedInventoryCost,
    expensedFreight,
    includeFreightInAvgCost,
    effectiveLandedMultiplier,
    totalSavings,
    nextBreakTarget,
    fillInSuggestions,
  };
}

export function evaluateAllVendorPOs(vendors, evaluatedSkus, rulesByVendor = {}, fillInQuantities = {}, includeFreightInAvgCost = true) {
  const pos = vendors.map((v) =>
    evaluateVendorPO(v, evaluatedSkus, rulesByVendor[v.id] || v.defaultRule, fillInQuantities, includeFreightInAvgCost)
  );
  const totals = {
    basePartSubtotal: round2(pos.reduce((s, p) => s + p.basePartSubtotal, 0)),
    freightCost: round2(pos.reduce((s, p) => s + p.freightCost, 0)),
    freightSaved: round2(pos.reduce((s, p) => s + p.freightSaved, 0)),
    volumeDiscountAmount: round2(pos.reduce((s, p) => s + p.volumeDiscountAmount, 0)),
    specialAdjustmentAmount: round2(pos.reduce((s, p) => s + p.specialAdjustmentAmount, 0)),
    netLandedTotal: round2(pos.reduce((s, p) => s + p.netLandedTotal, 0)),
    capitalizedInventoryCost: round2(pos.reduce((s, p) => s + p.capitalizedInventoryCost, 0)),
    expensedFreight: round2(pos.reduce((s, p) => s + p.expensedFreight, 0)),
    totalSavings: round2(pos.reduce((s, p) => s + p.totalSavings, 0)),
  };
  return { vendors: pos, totals };
}
