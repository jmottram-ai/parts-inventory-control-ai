// Deterministic $0 Demo Mode AI Purchasing & Inventory Control Brief.
// Produces a concrete, branch-manager-ready Weekly Purchasing & Obsolescence Brief
// grounded 100% in the active reorder controls, Average Cost basis, and controller freight rules.

import { MONTHS, VENDOR_BY_ID } from "./catalog.js";
import { round2 } from "./reorder.js";

const METHOD_NAMES = {
  asq: "ASQ (12-Mo Avg)",
  five_high: "5-High",
  seasonality: "Seasonality",
  unusual_usage: "Unusual Usage (Spike Dampened)",
};

const fmtMoney = (n) => "$" + Math.round(Number(n) || 0).toLocaleString("en-US");

export function buildPurchasingBrief(evaluation, vendorPOs, focus = "", submittedPOs = []) {
  const { controls, items, summary } = evaluation;
  const monthLabel = MONTHS[controls.planningMonth] || "Dec";
  const placedPOs = Array.isArray(submittedPOs) ? submittedPOs : [];

  // 1. Top Stockout Rescues
  const stockoutRescues = items
    .filter((s) => s.stockStatus === "Stockout Risk" || (s.criticality === "critical" && s.suggestedOrderQty > 0))
    .sort((a, b) => a.daysOfSupply - b.daysOfSupply || b.suggestedOrderValue - a.suggestedOrderValue)
    .slice(0, 5)
    .map((s) => ({
      sku: s.sku,
      name: s.name,
      vendor: VENDOR_BY_ID[s.vendorId]?.name || s.vendorId,
      daysOfSupply: s.daysOfSupply,
      onHand: s.onHand,
      suggestedOrderQty: s.suggestedOrderQty,
      orderValue: s.suggestedOrderValue,
      activeMethod: METHOD_NAMES[s.activeMethod] || s.activeMethod,
      action: `Release ${s.suggestedOrderQty} units (${fmtMoney(s.suggestedOrderValue)}) via ${METHOD_NAMES[s.activeMethod]} — only ${s.daysOfSupply} days of supply left vs ${controls.leadTimeDays}d lead time.`,
    }));

  // 2. Freight & Volume-Discount Consolidations
  const freightConsolidations = vendorPOs.vendors
    .filter((v) => v.basePartSubtotal > 0)
    .sort((a, b) => (a.nextBreakTarget?.gap ?? 999999) - (b.nextBreakTarget?.gap ?? 999999))
    .map((v) => {
      const topFill = v.fillInSuggestions[0];
      if (v.nextBreakTarget) {
        return {
          vendorId: v.vendorId,
          vendorName: v.vendorName,
          basePartSubtotal: v.basePartSubtotal,
          freightCost: v.freightCost,
          status: "Near Break",
          gap: v.nextBreakTarget.gap,
          targetLabel: v.nextBreakTarget.label,
          recommendation: topFill
            ? `Add ${fmtMoney(v.nextBreakTarget.gap)} to unlock ${v.nextBreakTarget.label} (saves ${fmtMoney(v.nextBreakTarget.reward)}). Suggested safe fill-in: ${topFill.pullQty}x ${topFill.sku} (${topFill.name}, ${topFill.annualTurns}x turns).`
            : `Add ${fmtMoney(v.nextBreakTarget.gap)} to unlock ${v.nextBreakTarget.label} (saves ${fmtMoney(v.nextBreakTarget.reward)}).`,
        };
      }
      return {
        vendorId: v.vendorId,
        vendorName: v.vendorName,
        basePartSubtotal: v.basePartSubtotal,
        freightCost: v.freightCost,
        status: "Optimized",
        gap: 0,
        targetLabel: v.volumeDiscountUnlocked ? `${v.rule.volumeDiscountPct}% Volume Discount + Free Freight` : "Free Freight Unlocked",
        recommendation: `PO of ${fmtMoney(v.basePartSubtotal)} already unlocks ${fmtMoney(v.totalSavings)} in freight/pricing savings (Net Landed: ${fmtMoney(v.netLandedTotal)}).`,
      };
    });

  // 3. Unusual-Usage Overrides That Prevented Over-Ordering
  const unusualUsageSaves = items
    .filter((s) => s.methods.unusual.hasSpike)
    .sort((a, b) => b.unusualSavingsDollars - a.unusualSavingsDollars)
    .map((s) => {
      const spikeLabels = s.methods.unusual.spikeMonths
        .map((m) => `${MONTHS[m.monthIndex]} (${m.value} units)`)
        .join(", ");
      const isActive = s.activeMethod === "unusual_usage";
      return {
        sku: s.sku,
        name: s.name,
        spikeMonths: spikeLabels,
        rawAsq: s.methods.unusual.rawAsq,
        dampenedDemand: s.methods.unusual.demand,
        savingsUnits: s.unusualSavingsUnits,
        savingsDollars: s.unusualSavingsDollars,
        active: isActive,
        note: isActive
          ? `Spike in ${spikeLabels} excluded: monthly run-rate held at ${s.methods.unusual.demand} vs naive ASQ ${s.methods.unusual.rawAsq}${s.unusualSavingsUnits > 0 ? `, preventing ${s.unusualSavingsUnits} excess units (${fmtMoney(s.unusualSavingsDollars)})` : ""}.`
          : `Spike in ${spikeLabels} detected (raw ASQ ${s.methods.unusual.rawAsq} vs normal ${s.methods.unusual.demand}). Switch to Auto or Unusual Usage to prevent bloated min/max.`,
      };
    });

  // 4. Obsolete Stock Liquidation Actions
  const obsolescenceActions = items
    .filter((s) => s.isObsolete)
    .sort((a, b) => b.obsoleteValue - a.obsoleteValue)
    .map((s) => {
      const actionType = s.monthsSinceLastSale >= 24
        ? "Liquidate / Broker Clearance (25-40% recovery)"
        : s.monthsSinceLastSale >= 15
          ? "Request Vendor Stock-Return Credit or Sister-Branch Transfer"
          : "Place on Parts-Counter Promo / Freeze Reorders";
      return {
        sku: s.sku,
        name: s.name,
        vendor: VENDOR_BY_ID[s.vendorId]?.name || s.vendorId,
        monthsSinceLastSale: s.monthsSinceLastSale,
        onHand: s.onHand,
        obsoleteValue: s.obsoleteValue,
        annualCarryingDrag: s.annualCarryingDrag,
        action: `${s.monthsSinceLastSale} mo idle · ${s.onHand} units (${fmtMoney(s.obsoleteValue)} at ${controls.includeFreightInAvgCost ? "Landed" : "Base"} Avg Cost, ${fmtMoney(s.annualCarryingDrag)}/yr drag) → ${actionType}.`,
      };
    });

  const totalUnusualSavings = round2(unusualUsageSaves.reduce((s, x) => s + x.savingsDollars, 0));
  const valuationNote = controls.includeFreightInAvgCost
    ? "Landed Average Cost (inbound freight capitalized into Avg Cost, shown separately on PO lines)"
    : "Base Average Cost (inbound freight expensed separately outside part Avg Cost)";

  const placedLanded = round2(placedPOs.reduce((s, p) => s + (Number(p.netLandedTotal) || 0), 0));
  const onOrderSkuCount = items.filter((s) => (Number(s.onOrder) || 0) > 0).length;
  const placedNote = placedPOs.length
    ? ` Session simulated POs already placed: ${placedPOs.map((p) => `${p.poNumber} to ${p.vendorName} (${p.lineCount} lines, ${fmtMoney(p.netLandedTotal)} landed)`).join("; ")}. Those quantities are now on order, covering ${onOrderSkuCount} SKUs.`
    : "";

  const headline = `${monthLabel} Purchasing Brief: ${stockoutRescues.length} urgent stockout rescues · ${fmtMoney(vendorPOs.totals.netLandedTotal)} net landed POs · ${fmtMoney(summary.obsoleteValue)} obsolete (${controls.obsolescenceMonths}-mo window)`;

  const focusNote = focus && focus.trim()
    ? ` Focus applied: "${focus.trim()}".`
    : "";

  const executiveSummary =
    `Under ${monthLabel} planning controls (${controls.leadTimeDays}d lead / ${controls.reviewCycleDays}d review / ${controls.safetyStockDays}d safety) valued on ${valuationNote}, ` +
    `recommended POs total ${fmtMoney(vendorPOs.totals.basePartSubtotal)} in base parts plus ${fmtMoney(vendorPOs.totals.freightCost)} freight (${fmtMoney(vendorPOs.totals.totalSavings)} in active freight & volume savings). ` +
    `Outlier dampening flagged ${unusualUsageSaves.length} spike SKUs${totalUnusualSavings > 0 ? ` (avoiding ${fmtMoney(totalUnusualSavings)} in excess stock)` : ""}, while ${summary.obsoleteCount} SKUs exceed the ${controls.obsolescenceMonths}-month obsolescence cutoff (${fmtMoney(summary.annualCarryingDrag)}/yr carrying drag).${placedNote}${focusNote}`;

  return {
    mode: "demo",
    generatedAt: new Date().toISOString(),
    headline,
    executiveSummary,
    valuationBasis: summary.valuationLabel,
    stockoutRescues,
    freightConsolidations,
    unusualUsageSaves,
    obsolescenceActions,
    submittedPOs: placedPOs,
    submittedPoCount: placedPOs.length,
    submittedPoLandedTotal: placedLanded,
  };
}
