// Simulated Place Order workflow math shared by the Worker, Node tests, and browser UI.
// Applies session on-order adjustments, builds review drafts from Vendor PO Optimizer lines,
// and recalculates Base Avg Cost, separate inbound freight, volume discount, and landed total.

import { round2 } from "./reorder.js";
import { evaluateVendorPO } from "./freight.js";

export const DEALER_NAME = "Heartland Equipment Parts Co.";
export const DEALER_BRANCH = "Synthetic Demo Branch";
export const DEALER_HEADER = `${DEALER_NAME} · ${DEALER_BRANCH}`;
export const PO_WATERMARK = "SIMULATED DEMO PO";
export const PO_YEAR = 2026;
export const PO_SEQ_START = 1001;
export const MAX_LINE_QTY = 9999;
export const MAX_SUBMITTED_POS = 40;

export function formatPoNumber(seq) {
  const n = Math.max(PO_SEQ_START, Math.round(Number(seq) || PO_SEQ_START));
  return `PO-${PO_YEAR}-${n}`;
}

export function nextPoSequence(submittedPOs = []) {
  return PO_SEQ_START + (Array.isArray(submittedPOs) ? submittedPOs.length : 0);
}

export function sanitizePoNumber(raw, fallbackSeq = PO_SEQ_START) {
  const text = String(raw ?? "").trim().slice(0, 32);
  if (/^[A-Za-z0-9][A-Za-z0-9._-]{1,31}$/.test(text)) return text;
  return formatPoNumber(fallbackSeq);
}

export function clampQty(value) {
  const n = Math.round(Number(value) || 0);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.min(MAX_LINE_QTY, n);
}

export function normalizeOnOrderAdjustments(raw = {}, catalog = []) {
  const allowed = new Set((catalog || []).map((s) => s.sku));
  const out = {};
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return out;
  for (const [sku, qty] of Object.entries(raw)) {
    if (allowed.size && !allowed.has(sku)) continue;
    const n = clampQty(qty);
    if (n > 0) out[sku] = n;
  }
  return out;
}

export function applyOnOrderAdjustments(catalog, adjustments = {}) {
  const adj = normalizeOnOrderAdjustments(adjustments, catalog);
  return (catalog || []).map((sku) => {
    const extra = adj[sku.sku] || 0;
    if (!extra) return sku;
    return { ...sku, onOrder: (Number(sku.onOrder) || 0) + extra };
  });
}

export function addOnOrderAdjustments(current = {}, lines = []) {
  const next = { ...(current || {}) };
  for (const line of lines || []) {
    const qty = clampQty(line.qty);
    if (!line?.sku || qty <= 0) continue;
    next[line.sku] = clampQty((next[line.sku] || 0) + qty);
  }
  return next;
}

export function clearVendorFillIns(fillInQuantities = {}, catalog = [], vendorId) {
  const next = { ...(fillInQuantities || {}) };
  for (const sku of catalog || []) {
    if (sku.vendorId === vendorId) delete next[sku.sku];
  }
  return next;
}

export function normalizeSubmittedPOs(raw) {
  if (!Array.isArray(raw)) return [];
  return raw.slice(0, MAX_SUBMITTED_POS).map((po, idx) => {
    const src = po && typeof po === "object" ? po : {};
    return {
      poNumber: sanitizePoNumber(src.poNumber, PO_SEQ_START + idx),
      submittedAt: typeof src.submittedAt === "string" ? src.submittedAt.slice(0, 40) : "",
      vendorId: String(src.vendorId || "").slice(0, 24),
      vendorName: String(src.vendorName || src.supplier || "").slice(0, 80),
      lineCount: Math.max(0, Math.round(Number(src.lineCount) || 0)),
      totalOrderUnits: Math.max(0, Math.round(Number(src.totalOrderUnits) || 0)),
      basePartSubtotal: round2(src.basePartSubtotal),
      freightCost: round2(src.freightCost),
      volumeDiscountAmount: round2(src.volumeDiscountAmount ?? src.volumeDiscount),
      netLandedTotal: round2(src.netLandedTotal ?? src.landedTotal),
      includeFreightInAvgCost: src.includeFreightInAvgCost !== false,
    };
  });
}

export function lineQuantitiesFromDraft(lines = []) {
  const qty = {};
  for (const line of lines || []) {
    if (!line?.sku) continue;
    qty[line.sku] = clampQty(line.qty);
  }
  return qty;
}

/**
 * Build an operator review draft from the vendor's current suggested lines plus fill-ins.
 * Remaining non-obsolete vendor SKUs are listed so the operator can add fill-in items.
 */
export function buildPlaceOrderDraft(vendor, evaluatedSkus, fillInQuantities = {}, vendorPO = null) {
  const vendorSkus = (evaluatedSkus || []).filter((s) => s.vendorId === vendor.id);
  const suggestedBySku = new Map((vendorPO?.lines || []).map((l) => [l.sku, l]));
  const lines = [];
  const addable = [];

  for (const sku of vendorSkus) {
    const fillInQty = clampQty(fillInQuantities[sku.sku] || 0);
    const suggestedQty = Math.max(0, Math.round(Number(sku.suggestedOrderQty) || 0));
    const existing = suggestedBySku.get(sku.sku);
    const qty = existing ? clampQty(existing.qty) : suggestedQty + fillInQty;
    const row = {
      sku: sku.sku,
      name: sku.name,
      suggestedQty,
      fillInQty,
      qty,
      baseAvgCost: round2(sku.baseAvgCost),
      stockStatus: sku.stockStatus,
      isObsolete: Boolean(sku.isObsolete),
    };
    if (qty > 0) lines.push(row);
    else if (!sku.isObsolete) addable.push(row);
  }

  return { lines, addable };
}

export function evaluateSimulatedPO(vendor, evaluatedSkus, rawRule, lineQuantities, includeFreightInAvgCost = true) {
  return evaluateVendorPO(
    vendor,
    evaluatedSkus,
    rawRule,
    {},
    includeFreightInAvgCost,
    lineQuantities || {}
  );
}

export function summarizeSubmittedPO(po, extras = {}) {
  return {
    poNumber: po.poNumber,
    submittedAt: po.submittedAt,
    vendorId: po.vendorId,
    vendorName: po.vendorName,
    lineCount: po.lineCount,
    totalOrderUnits: po.totalOrderUnits,
    basePartSubtotal: po.basePartSubtotal,
    freightCost: po.freightCost,
    volumeDiscountAmount: po.volumeDiscountAmount,
    specialAdjustmentAmount: po.specialAdjustmentAmount || 0,
    netLandedTotal: po.netLandedTotal,
    includeFreightInAvgCost: po.includeFreightInAvgCost,
    ...extras,
  };
}

export function valuationBasisLabel(includeFreightInAvgCost) {
  return includeFreightInAvgCost
    ? "Freight in Avg Cost ON (Landed Avg Cost)"
    : "Freight in Avg Cost OFF (Base Avg Cost)";
}

export function formatPoDate(value = new Date()) {
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return formatPoDate(new Date());
  const yyyy = d.getUTCFullYear();
  const mm = String(d.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(d.getUTCDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

export function formatPoDateTime(value = new Date()) {
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return formatPoDateTime(new Date());
  return d.toISOString().replace("T", " ").replace(/\.\d+Z$/, " UTC");
}

/**
 * Structured Simulated PO document used by the PDF/PNG exporters and the review UI.
 */
export function buildSimulatedPoDocument(po, options = {}) {
  const includeFreight = options.includeFreightInAvgCost ?? po.includeFreightInAvgCost ?? true;
  const submittedAt = options.submittedAt || po.submittedAt || new Date().toISOString();
  const lines = (po.lines || [])
    .filter((l) => clampQty(l.qty) > 0)
    .map((l) => {
      const qty = clampQty(l.qty);
      const unit = round2(l.baseAvgCost);
      return {
        sku: l.sku,
        name: l.name,
        qty,
        baseAvgCost: unit,
        lineBaseCost: round2(qty * unit),
      };
    });

  return {
    watermark: PO_WATERMARK,
    dealerName: DEALER_NAME,
    dealerBranch: DEALER_BRANCH,
    dealerHeader: DEALER_HEADER,
    poNumber: sanitizePoNumber(po.poNumber, options.fallbackSeq || PO_SEQ_START),
    poDate: formatPoDate(options.poDate || submittedAt),
    submittedAt,
    submittedAtLabel: formatPoDateTime(submittedAt),
    valuationBasis: valuationBasisLabel(includeFreight),
    includeFreightInAvgCost: Boolean(includeFreight),
    vendorId: po.vendorId,
    vendorName: po.vendorName,
    specialty: po.specialty || "",
    lines,
    lineCount: lines.length,
    totalOrderUnits: lines.reduce((s, l) => s + l.qty, 0),
    basePartSubtotal: round2(po.basePartSubtotal),
    freightCost: round2(po.freightCost),
    volumeDiscountAmount: round2(po.volumeDiscountAmount),
    specialAdjustmentAmount: round2(po.specialAdjustmentAmount || 0),
    specialAdjustmentLabel: po.rule?.specialAdjustmentLabel || po.specialAdjustmentLabel || "Special Adjustment",
    netLandedTotal: round2(po.netLandedTotal),
    freightSaved: round2(po.freightSaved || 0),
  };
}

export function submittedPoSummaryFromDocument(doc) {
  return {
    poNumber: doc.poNumber,
    submittedAt: doc.submittedAt,
    vendorId: doc.vendorId,
    vendorName: doc.vendorName,
    lineCount: doc.lineCount,
    totalOrderUnits: doc.totalOrderUnits,
    basePartSubtotal: doc.basePartSubtotal,
    freightCost: doc.freightCost,
    volumeDiscountAmount: doc.volumeDiscountAmount,
    netLandedTotal: doc.netLandedTotal,
    includeFreightInAvgCost: doc.includeFreightInAvgCost,
  };
}
