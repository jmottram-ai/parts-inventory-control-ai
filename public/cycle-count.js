// Deterministic cycle-count review for the synthetic catalog.
// Counts are derived from each SKU, so the same catalog always produces the same counts.

export function skuHash(sku) {
  let h = 2166136261;
  const text = String(sku || "");
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function round2(n) {
  return Math.round((Number(n) || 0) * 100) / 100;
}

export function seedCycleCounts(catalog) {
  const rows = (catalog || []).map((sku) => ({
    sku: sku.sku,
    name: sku.name,
    systemOnHand: Number(sku.onHand) || 0,
    hash: skuHash(sku.sku),
  }));
  const ranked = rows.slice().sort((a, b) => a.hash - b.hash || a.sku.localeCompare(b.sku));
  const shortSkus = new Set(ranked.slice(0, 3).map((r) => r.sku));
  const overSkus = new Set(ranked.slice(3, 6).map((r) => r.sku));

  return rows.map((row) => {
    let counted = row.systemOnHand;
    if (shortSkus.has(row.sku)) {
      const delta = Math.min(row.systemOnHand, 1 + (row.hash % 2));
      counted = row.systemOnHand - delta;
    } else if (overSkus.has(row.sku)) {
      counted = row.systemOnHand + 1 + (row.hash % 3);
    }
    return {
      sku: row.sku,
      name: row.name,
      systemOnHand: row.systemOnHand,
      counted,
      unitVariance: counted - row.systemOnHand,
    };
  });
}

export function toleranceLimit(systemOnHand, tolerance) {
  const value = Math.max(0, Number(tolerance?.value) || 0);
  if (tolerance?.mode === "percent") return (Math.max(0, Number(systemOnHand) || 0) * value) / 100;
  return value;
}

export function isCycleAlert(line, tolerance) {
  return Math.abs(Number(line.unitVariance) || 0) > toleranceLimit(line.systemOnHand, tolerance);
}

export function buildCycleCountReview(catalog, costBySku, tolerance, filter) {
  const lines = seedCycleCounts(catalog).map((line) => {
    const avgCost = Number(costBySku?.[line.sku]) || 0;
    const alert = isCycleAlert(line, tolerance);
    return {
      ...line,
      avgCost,
      dollarVariance: round2(line.unitVariance * avgCost),
      alert,
    };
  });
  const visible = filter === "alerts" ? lines.filter((line) => line.alert) : lines;
  const summary = {
    skusCounted: lines.length,
    skusOutsideTolerance: lines.filter((line) => line.alert).length,
    netUnitVariance: lines.reduce((sum, line) => sum + line.unitVariance, 0),
    absoluteDollarVariance: round2(lines.reduce((sum, line) => sum + Math.abs(line.dollarVariance), 0)),
  };
  return { lines, visible, summary };
}
