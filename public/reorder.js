// Pure reorder & inventory control math shared by the Cloudflare Worker, Node tests, and browser UI.
// Supports all 4 reorder styles (ASQ, 5-High, Seasonality, Unusual Usage) + intelligent Auto-Select,
// editable timing & obsolescence windows, and Average Cost valuation with freight-in-avg-cost toggle.

export const REORDER_METHODS = [
  { id: "auto", label: "Auto-Select", short: "Auto" },
  { id: "asq", label: "ASQ (12-Mo Avg)", short: "ASQ" },
  { id: "five_high", label: "5-High", short: "5-High" },
  { id: "seasonality", label: "Seasonality", short: "Seasonal" },
  { id: "unusual_usage", label: "Unusual Usage", short: "Unusual" },
];

export const DEFAULT_CONTROLS = {
  obsolescenceMonths: 12,
  slowMoverMaxAnnualUnits: 2,
  leadTimeDays: 14,
  reviewCycleDays: 30,
  safetyStockDays: 10,
  planningMonth: 11, // 0=Jan .. 11=Dec
  globalMethod: "auto",
  includeFreightInAvgCost: true, // true = capitalize inbound freight into Avg Cost (Landed Avg Cost); false = Base Avg Cost only (freight expensed separately)
  carryingCostRate: 0.22,
};

export function round2(n) {
  return Math.round((Number(n) || 0) * 100) / 100;
}

export function round1(n) {
  return Math.round((Number(n) || 0) * 10) / 10;
}

function clamp(n, lo, hi) {
  return Math.max(lo, Math.min(hi, n));
}

export function normalizeControls(raw = {}) {
  return {
    obsolescenceMonths: clamp(Math.round(Number(raw.obsolescenceMonths ?? DEFAULT_CONTROLS.obsolescenceMonths) || 12), 3, 36),
    slowMoverMaxAnnualUnits: clamp(Math.round(Number(raw.slowMoverMaxAnnualUnits ?? DEFAULT_CONTROLS.slowMoverMaxAnnualUnits) || 0), 0, 24),
    leadTimeDays: clamp(Math.round(Number(raw.leadTimeDays ?? DEFAULT_CONTROLS.leadTimeDays) || 14), 1, 90),
    reviewCycleDays: clamp(Math.round(Number(raw.reviewCycleDays ?? DEFAULT_CONTROLS.reviewCycleDays) || 30), 7, 90),
    safetyStockDays: clamp(Math.round(Number(raw.safetyStockDays ?? DEFAULT_CONTROLS.safetyStockDays) || 10), 0, 45),
    planningMonth: clamp(Math.round(Number(raw.planningMonth ?? DEFAULT_CONTROLS.planningMonth)), 0, 11),
    globalMethod: ["auto", "asq", "five_high", "seasonality", "unusual_usage"].includes(raw.globalMethod)
      ? raw.globalMethod
      : DEFAULT_CONTROLS.globalMethod,
    includeFreightInAvgCost:
      raw.includeFreightInAvgCost === undefined
        ? DEFAULT_CONTROLS.includeFreightInAvgCost
        : Boolean(raw.includeFreightInAvgCost),
    carryingCostRate: clamp(Number(raw.carryingCostRate ?? DEFAULT_CONTROLS.carryingCostRate) || 0.22, 0.05, 0.5),
  };
}

/** Average Sales Quantity: 12-month rolling average monthly demand. */
export function calcAsq(monthlyUsage) {
  const sum = monthlyUsage.reduce((acc, v) => acc + v, 0);
  return round2(sum / 12);
}

/** 5-High: average of the 5 highest monthly usage figures in the trailing 12 months. */
export function calcFiveHigh(monthlyUsage) {
  const sorted = [...monthlyUsage].sort((a, b) => b - a);
  const top5 = sorted.slice(0, 5);
  return round2(top5.reduce((acc, v) => acc + v, 0) / 5);
}

/** Seasonality: weights demand for the active planning month + next month window. */
export function calcSeasonality(monthlyUsage, planningMonth = 11) {
  const asq = calcAsq(monthlyUsage);
  const m0 = ((planningMonth % 12) + 12) % 12;
  const m1 = (m0 + 1) % 12;
  const windowAvg = (monthlyUsage[m0] + monthlyUsage[m1]) / 2;
  const peak = Math.max(...monthlyUsage);
  const trough = Math.min(...monthlyUsage);
  if (asq <= 0) {
    return { demand: 0, seasonalIndex: 1, windowAvg: 0, peakRatio: 1, peak, trough };
  }
  const seasonalIndex = round2(clamp(windowAvg / asq, 0.45, 2.25));
  const demand = round2(asq * seasonalIndex);
  const peakRatio = round2(peak / asq);
  return { demand, seasonalIndex, windowAvg: round2(windowAvg), peakRatio, peak, trough };
}

/** Unusual Usage: detects single-month/anomalous spikes and dampens them so min/max is not bloated. */
export function calcUnusualUsage(monthlyUsage) {
  const n = monthlyUsage.length || 12;
  const mean = monthlyUsage.reduce((s, v) => s + v, 0) / n;
  const variance = monthlyUsage.reduce((s, v) => s + (v - mean) ** 2, 0) / n;
  const stddev = Math.sqrt(variance);
  const sorted = [...monthlyUsage].sort((a, b) => a - b);
  const median = (sorted[Math.floor((n - 1) / 2)] + sorted[Math.ceil((n - 1) / 2)]) / 2;

  const spikeMonths = [];
  for (let i = 0; i < n; i++) {
    const val = monthlyUsage[i];
    const aboveStd = stddev > 0 && val > mean + 2 * stddev;
    const aboveMedian = median > 0 && val > 2.6 * median;
    if (val >= 5 && ((aboveStd && median > 0 && val > 2.0 * median) || aboveMedian)) {
      spikeMonths.push({ monthIndex: i, value: val });
    }
  }

  if (spikeMonths.length === 0) {
    return {
      demand: round2(mean),
      hasSpike: false,
      spikeMonths: [],
      spikePeak: 0,
      rawAsq: round2(mean),
      dampenedDiff: 0,
      stddev: round2(stddev),
      median: round2(median),
    };
  }

  const spikeSet = new Set(spikeMonths.map((s) => s.monthIndex));
  const normalValues = monthlyUsage.filter((_, i) => !spikeSet.has(i));
  const normalAvg = normalValues.length
    ? normalValues.reduce((s, v) => s + v, 0) / normalValues.length
    : median;
  const demand = round2(normalAvg);
  const spikePeak = Math.max(...spikeMonths.map((s) => s.value));

  return {
    demand,
    hasSpike: true,
    spikeMonths,
    spikePeak,
    rawAsq: round2(mean),
    dampenedDiff: round2(Math.max(0, mean - demand)),
    stddev: round2(stddev),
    median: round2(median),
  };
}

/** Auto-Select recommends the best reorder method based on demand behavior and part criticality. */
export function recommendMethod(sku, methods) {
  if (methods.unusual.hasSpike) {
    return {
      method: "unusual_usage",
      reason: "Anomalous usage spike detected — dampening outlier prevents bloated min/max.",
    };
  }
  if (sku.seasonProfile !== "steady" && methods.seasonality.peakRatio >= 1.5) {
    return {
      method: "seasonality",
      reason: `Strong ${sku.seasonProfile} seasonal curve (${methods.seasonality.peakRatio}x peak vs ASQ).`,
    };
  }
  const cv = methods.asq > 0 ? methods.unusual.stddev / methods.asq : 0;
  if (sku.criticality === "critical" || (cv >= 0.42 && methods.fiveHigh >= methods.asq * 1.25)) {
    return {
      method: "five_high",
      reason: sku.criticality === "critical"
        ? "Critical breakdown part — 5-High protects uptime against lumpy demand."
        : "Lumpy demand variance — 5-High buffers multi-unit shop orders.",
    };
  }
  return {
    method: "asq",
    reason: "Steady recurring usage — 12-month ASQ balances turns and cash.",
  };
}

export function evaluateSku(sku, rawControls = {}, skuMethodOverride = null) {
  const controls = normalizeControls(rawControls);
  const usage = sku.monthlyUsage;
  const annualUnits = usage.reduce((s, v) => s + v, 0);

  const asq = calcAsq(usage);
  const fiveHigh = calcFiveHigh(usage);
  const seasonality = calcSeasonality(usage, controls.planningMonth);
  const unusual = calcUnusualUsage(usage);

  const methodBundle = { asq, fiveHigh, seasonality, unusual };
  const rec = recommendMethod(sku, methodBundle);

  const validOverride = ["asq", "five_high", "seasonality", "unusual_usage"].includes(skuMethodOverride)
    ? skuMethodOverride
    : null;
  const activeMethod = validOverride || (controls.globalMethod !== "auto" ? controls.globalMethod : rec.method);

  const demandByMethod = {
    asq,
    five_high: fiveHigh,
    seasonality: seasonality.demand,
    unusual_usage: unusual.demand,
  };
  const effectiveMonthlyDemand = demandByMethod[activeMethod] ?? asq;
  const dailyDemand = round2(effectiveMonthlyDemand / 30);

  // Average Cost valuation with freight broken out separately and toggleable capitalization
  const baseAvgCost = round2(sku.baseAvgCost);
  const freightPerUnit = round2(sku.freightPerUnit);
  const landedAvgCost = round2(baseAvgCost + freightPerUnit);
  const effectiveAvgCost = controls.includeFreightInAvgCost ? landedAvgCost : baseAvgCost;
  const grossMarginPct = sku.listPrice > 0
    ? round1(((sku.listPrice - effectiveAvgCost) / sku.listPrice) * 100)
    : 0;

  const baseInventoryValue = round2(sku.onHand * baseAvgCost);
  const freightInventoryValue = round2(sku.onHand * freightPerUnit);
  const landedInventoryValue = round2(sku.onHand * landedAvgCost);
  const inventoryValue = controls.includeFreightInAvgCost ? landedInventoryValue : baseInventoryValue;

  // Obsolescence & Slow-Mover controls
  const isObsolete = sku.monthsSinceLastSale >= controls.obsolescenceMonths;
  const isSlowMover = !isObsolete && controls.slowMoverMaxAnnualUnits > 0 && annualUnits <= controls.slowMoverMaxAnnualUnits;

  // Min / Max & Suggested PO Qty
  let reorderPoint = 0;
  let targetStock = 0;
  let suggestedOrderQty = 0;
  const netAvailable = sku.onHand + sku.onOrder;

  if (!isObsolete && effectiveMonthlyDemand > 0) {
    reorderPoint = Math.ceil(dailyDemand * (controls.leadTimeDays + controls.safetyStockDays));
    targetStock = Math.ceil(dailyDemand * (controls.leadTimeDays + controls.reviewCycleDays + controls.safetyStockDays));
    if (netAvailable <= reorderPoint) {
      suggestedOrderQty = Math.max(0, targetStock - netAvailable);
    }
  }

  // What ASQ would have ordered (to quantify Unusual Usage savings!)
  let naiveAsqOrderQty = 0;
  if (!isObsolete && asq > 0) {
    const asqDaily = asq / 30;
    const asqMin = Math.ceil(asqDaily * (controls.leadTimeDays + controls.safetyStockDays));
    const asqMax = Math.ceil(asqDaily * (controls.leadTimeDays + controls.reviewCycleDays + controls.safetyStockDays));
    if (netAvailable <= asqMin) naiveAsqOrderQty = Math.max(0, asqMax - netAvailable);
  }
  const unusualSavingsUnits = activeMethod === "unusual_usage" && unusual.hasSpike
    ? Math.max(0, naiveAsqOrderQty - suggestedOrderQty)
    : 0;
  const unusualSavingsDollars = round2(unusualSavingsUnits * effectiveAvgCost);

  const daysOfSupply = dailyDemand > 0
    ? round1(sku.onHand / dailyDemand)
    : (sku.onHand > 0 ? 999 : 0);

  const annualCogs = round2(annualUnits * effectiveAvgCost);
  const annualTurns = inventoryValue > 0 ? round1(annualCogs / inventoryValue) : 0;

  let stockStatus = "Healthy";
  if (isObsolete) {
    stockStatus = "Obsolete";
  } else if (dailyDemand > 0 && (sku.onHand === 0 || daysOfSupply < controls.leadTimeDays * 0.85)) {
    stockStatus = "Stockout Risk";
  } else if (suggestedOrderQty > 0) {
    stockStatus = "Order Now";
  } else if (targetStock > 0 && sku.onHand > targetStock * 1.45) {
    stockStatus = "Overstock";
  }

  const suggestedOrderBaseCost = round2(suggestedOrderQty * baseAvgCost);
  const suggestedOrderFreightEstimate = round2(suggestedOrderQty * freightPerUnit);
  const suggestedOrderLandedCost = round2(suggestedOrderQty * landedAvgCost);
  const suggestedOrderValue = round2(suggestedOrderQty * effectiveAvgCost);
  const obsoleteValue = isObsolete ? inventoryValue : 0;
  const annualCarryingDrag = isObsolete ? round2(obsoleteValue * controls.carryingCostRate) : 0;

  return {
    ...sku,
    annualUnits,
    baseAvgCost,
    freightPerUnit,
    landedAvgCost,
    effectiveAvgCost,
    grossMarginPct,
    baseInventoryValue,
    freightInventoryValue,
    landedInventoryValue,
    inventoryValue,
    methods: {
      asq,
      fiveHigh,
      seasonality,
      unusual,
    },
    recommendedMethod: rec.method,
    recommendedReason: rec.reason,
    activeMethod,
    isMethodOverridden: Boolean(validOverride),
    effectiveMonthlyDemand,
    dailyDemand,
    netAvailable,
    reorderPoint,
    targetStock,
    suggestedOrderQty,
    suggestedOrderBaseCost,
    suggestedOrderFreightEstimate,
    suggestedOrderLandedCost,
    suggestedOrderValue,
    daysOfSupply,
    annualTurns,
    isObsolete,
    isSlowMover,
    obsoleteValue,
    annualCarryingDrag,
    stockStatus,
    unusualSavingsUnits,
    unusualSavingsDollars,
  };
}

export function evaluateCatalog(catalog, rawControls = {}, methodOverrides = {}) {
  const controls = normalizeControls(rawControls);
  const items = catalog.map((sku) => evaluateSku(sku, controls, methodOverrides[sku.sku] || null));

  const totalBaseInventoryValue = round2(items.reduce((s, x) => s + x.baseInventoryValue, 0));
  const totalFreightInventoryValue = round2(items.reduce((s, x) => s + x.freightInventoryValue, 0));
  const totalInventoryValue = round2(items.reduce((s, x) => s + x.inventoryValue, 0));
  const obsoleteItems = items.filter((x) => x.isObsolete);
  const slowMoverItems = items.filter((x) => x.isSlowMover);
  const stockoutItems = items.filter((x) => x.stockStatus === "Stockout Risk");
  const orderNowItems = items.filter((x) => x.suggestedOrderQty > 0);
  const spikeItems = items.filter((x) => x.methods.unusual.hasSpike);

  const obsoleteValue = round2(obsoleteItems.reduce((s, x) => s + x.obsoleteValue, 0));
  const obsoletePct = totalInventoryValue > 0 ? round1((obsoleteValue / totalInventoryValue) * 100) : 0;
  const annualCarryingDrag = round2(obsoleteItems.reduce((s, x) => s + x.annualCarryingDrag, 0));
  const suggestedPoBaseTotal = round2(items.reduce((s, x) => s + x.suggestedOrderBaseCost, 0));
  const suggestedPoValue = round2(items.reduce((s, x) => s + x.suggestedOrderValue, 0));
  const totalAnnualCogs = round2(items.reduce((s, x) => s + x.annualUnits * x.effectiveAvgCost, 0));
  const blendedTurns = totalInventoryValue > 0 ? round1(totalAnnualCogs / totalInventoryValue) : 0;
  const weightedMarginPct = (() => {
    const rev = items.reduce((s, x) => s + x.annualUnits * x.listPrice, 0);
    return rev > 0 ? round1(((rev - totalAnnualCogs) / rev) * 100) : 0;
  })();

  return {
    controls,
    items,
    summary: {
      skuCount: items.length,
      totalBaseInventoryValue,
      totalFreightInventoryValue,
      totalInventoryValue,
      obsoleteCount: obsoleteItems.length,
      slowMoverCount: slowMoverItems.length,
      obsoleteValue,
      obsoletePct,
      annualCarryingDrag,
      stockoutCount: stockoutItems.length,
      orderLineCount: orderNowItems.length,
      suggestedPoBaseTotal,
      suggestedPoValue,
      spikeSkuCount: spikeItems.length,
      blendedTurns,
      weightedMarginPct,
      valuationLabel: controls.includeFreightInAvgCost ? "Landed Avg Cost (incl. freight)" : "Base Avg Cost (excl. freight)",
    },
  };
}
