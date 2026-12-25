import { test } from "node:test";
import assert from "node:assert/strict";
import { CATALOG, VENDORS } from "../src/catalog.js";
import { evaluateCatalog } from "../src/reorder.js";
import { evaluateSimulatedPO, buildSimulatedPoDocument } from "../src/po.js";
import { generateSimulatedPoPdf, simulatedPoPdfBytes } from "../src/po-export.js";

function sampleDoc() {
  const { items } = evaluateCatalog(CATALOG);
  const vendor = VENDORS.find((v) => v.id === "VND-FLT");
  const po = evaluateSimulatedPO(
    vendor,
    items,
    {
      freeFreightEnabled: true,
      freeFreightAt: 10000,
      standardFreight: 135,
      volumeDiscountEnabled: true,
      volumeDiscountAt: 100,
      volumeDiscountPct: 5,
      specialAdjustmentEnabled: false,
    },
    { "FLT-1042": 8, "FLT-1088": 4 },
    true
  );
  return buildSimulatedPoDocument(
    { ...po, poNumber: "PO-2026-1001" },
    { includeFreightInAvgCost: true, submittedAt: "2026-12-25T12:00:00.000Z" }
  );
}

test("Pure-JS PDF generator emits a valid PDF 1.4 Simulated PO", () => {
  const doc = sampleDoc();
  const pdf = generateSimulatedPoPdf(doc);
  const bytes = simulatedPoPdfBytes(doc);

  assert.equal(typeof pdf, "string");
  assert.ok(pdf.startsWith("%PDF-1.4"));
  assert.ok(pdf.includes("%%EOF"));
  assert.ok(pdf.trimEnd().endsWith("%%EOF"));
  assert.equal(bytes[0], 0x25); // %
  assert.ok(bytes.length > 800);

  assert.ok(pdf.includes("PO-2026-1001"));
  assert.ok(pdf.includes("SIMULATED DEMO PO"));
  assert.ok(pdf.includes("Heartland Equipment Parts Co"));
  assert.ok(pdf.includes("Synthetic Demo Branch"));
  assert.ok(pdf.includes("Heartland Filter"));
  assert.ok(pdf.includes("FLT-1042"));
  assert.ok(pdf.includes("FLT-1088"));
  assert.ok(pdf.includes("Base Avg Cost Subtotal"));
  assert.ok(pdf.includes("Inbound Freight"));
  assert.ok(pdf.includes("Volume Discount"));
  assert.ok(pdf.includes("Landed Total"));
  assert.ok(pdf.includes("Freight in Avg Cost ON"));
  assert.ok(pdf.includes("/WinAnsiEncoding"));
  assert.match(pdf, /\/Type \/Catalog/);
  assert.match(pdf, /startxref/);
});

test("PDF xref offsets point at object headers", () => {
  const pdf = generateSimulatedPoPdf(sampleDoc());
  const xrefAt = pdf.lastIndexOf("\nxref\n") + 1;
  assert.ok(xrefAt > 0);
  const startxref = Number(pdf.slice(pdf.lastIndexOf("startxref")).split(/\s+/)[1]);
  assert.equal(startxref, xrefAt);

  const lines = pdf.slice(xrefAt).split("\n");
  const offsets = lines.filter((l) => / n $/.test(l)).map((l) => Number(l.slice(0, 10)));
  offsets.forEach((off, idx) => {
    const header = `${idx + 1} 0 obj`;
    assert.equal(pdf.slice(off, off + header.length), header);
  });
});
