// Pure-JS Simulated Purchase Order exporter. Zero external libraries.
// Produces a valid PDF 1.4 document and, in the browser, a crisp HTML5 canvas PNG preview.

import { PO_WATERMARK, DEALER_HEADER } from "./po.js";

const PAGE_W = 612;
const PAGE_H = 792;
const MARGIN = 40;

function money(n) {
  const v = Number(n) || 0;
  const sign = v < 0 ? "-" : "";
  return sign + "$" + Math.abs(v).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function ascii(value) {
  return String(value ?? "")
    .replace(/[\u00B7\u2022]/g, " - ")
    .replace(/[\u2013\u2014]/g, "-")
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[^\x20-\x7E]/g, "?");
}

function pdfEscape(value) {
  return ascii(value).replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
}

function clip(value, max) {
  const s = ascii(value);
  return s.length <= max ? s : s.slice(0, Math.max(0, max - 1)) + ".";
}

function pdfText(font, size, x, y, text, color = "0 0 0") {
  return `BT /${font} ${size} Tf ${color} rg ${x.toFixed(2)} ${y.toFixed(2)} Td (${pdfEscape(text)}) Tj ET\n`;
}

function pdfLine(x1, y1, x2, y2, width = 0.6, color = "0.15 0.18 0.24") {
  return `${color} RG ${width} w ${x1.toFixed(2)} ${y1.toFixed(2)} m ${x2.toFixed(2)} ${y2.toFixed(2)} l S\n`;
}

function pdfRect(x, y, w, h, fill, stroke) {
  let out = "";
  if (fill) out += `${fill} rg ${x.toFixed(2)} ${y.toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re f\n`;
  if (stroke) out += `${stroke} RG 0.7 w ${x.toFixed(2)} ${y.toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re S\n`;
  return out;
}

function watermarkStream() {
  // Rotate ~32 degrees and stamp a light diagonal banner across the page.
  const c = 0.8480;
  const s = 0.5299;
  return [
    "q",
    `${c} ${s} ${-s} ${c} 78 250 cm`,
    "BT /F2 42 Tf 0.82 0.18 0.18 rg 0 0 Td (SIMULATED DEMO PO) Tj ET",
    "Q\n",
  ].join("\n");
}

function buildPageContent(doc, lines, pageIndex, pageCount) {
  const chunks = [];
  chunks.push(pdfRect(0, 0, PAGE_W, PAGE_H, "1 1 1"));
  chunks.push(watermarkStream());
  chunks.push(pdfRect(0, PAGE_H - 78, PAGE_W, 78, "0.07 0.12 0.22"));
  chunks.push(pdfText("F2", 11, MARGIN, PAGE_H - 28, DEALER_HEADER.replace("·", "-"), "1 1 1"));
  chunks.push(pdfText("F1", 9, MARGIN, PAGE_H - 44, "Aftermarket Parts Purchasing  |  Synthetic Demo Purchase Order", "0.75 0.84 0.95"));
  chunks.push(pdfText("F2", 16, MARGIN, PAGE_H - 66, "SIMULATED PURCHASE ORDER", "1 1 1"));
  chunks.push(pdfText("F2", 12, 390, PAGE_H - 36, doc.poNumber, "1 1 1"));
  chunks.push(pdfText("F1", 9, 390, PAGE_H - 52, "PO Date: " + doc.poDate, "0.85 0.90 0.97"));
  chunks.push(pdfText("F1", 8, 390, PAGE_H - 66, "Page " + (pageIndex + 1) + " of " + pageCount, "0.75 0.84 0.95"));

  let y = PAGE_H - 102;
  chunks.push(pdfText("F2", 10, MARGIN, y, "Supplier: " + clip(doc.vendorName, 48), "0.08 0.12 0.20"));
  chunks.push(pdfText("F1", 9, 340, y, "Valuation: " + clip(doc.valuationBasis, 42), "0.20 0.25 0.34"));
  y -= 16;
  if (doc.specialty) {
    chunks.push(pdfText("F1", 9, MARGIN, y, clip(doc.specialty, 80), "0.30 0.35 0.42"));
    y -= 14;
  }
  chunks.push(pdfText("F1", 8, MARGIN, y, "This document is a simulated demo PO for operator training. It is not a live supplier order.", "0.45 0.22 0.22"));
  y -= 18;

  const cols = [
    { x: MARGIN, label: "SKU", w: 70 },
    { x: 112, label: "Description", w: 230 },
    { x: 348, label: "Qty", w: 40 },
    { x: 392, label: "Unit Base Avg", w: 80 },
    { x: 478, label: "Extended Base", w: 90 },
  ];
  chunks.push(pdfRect(MARGIN, y - 6, PAGE_W - MARGIN * 2, 18, "0.10 0.16 0.28"));
  for (const col of cols) chunks.push(pdfText("F2", 8, col.x, y, col.label, "1 1 1"));
  y -= 20;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (i % 2 === 0) chunks.push(pdfRect(MARGIN, y - 5, PAGE_W - MARGIN * 2, 16, "0.95 0.96 0.98"));
    chunks.push(pdfText("F2", 8, cols[0].x, y, clip(line.sku, 12), "0.08 0.12 0.20"));
    chunks.push(pdfText("F1", 8, cols[1].x, y, clip(line.name, 42), "0.12 0.16 0.22"));
    chunks.push(pdfText("F1", 8, cols[2].x, y, String(line.qty), "0.12 0.16 0.22"));
    chunks.push(pdfText("F1", 8, cols[3].x, y, money(line.baseAvgCost), "0.12 0.16 0.22"));
    chunks.push(pdfText("F1", 8, cols[4].x, y, money(line.lineBaseCost), "0.12 0.16 0.22"));
    y -= 16;
  }

  if (pageIndex === pageCount - 1) {
    y -= 10;
    chunks.push(pdfLine(MARGIN, y + 8, PAGE_W - MARGIN, y + 8, 0.8, "0.15 0.20 0.30"));
    chunks.push(pdfText("F2", 10, MARGIN, y - 8, "Financial Summary", "0.08 0.12 0.20"));
    y -= 26;
    const rows = [
      ["Base Avg Cost Subtotal", money(doc.basePartSubtotal)],
      ["Inbound Freight (separate)", money(doc.freightCost)],
      ["Volume Discount", doc.volumeDiscountAmount > 0 ? "-" + money(doc.volumeDiscountAmount) : money(0)],
    ];
    if (doc.specialAdjustmentAmount) {
      rows.push([
        clip(doc.specialAdjustmentLabel || "Special Adjustment", 32),
        (doc.specialAdjustmentAmount > 0 ? "+" : "-") + money(Math.abs(doc.specialAdjustmentAmount)),
      ]);
    }
    rows.push(["Landed Total", money(doc.netLandedTotal)]);
    for (const [label, value] of rows) {
      const bold = label === "Landed Total";
      chunks.push(pdfText(bold ? "F2" : "F1", bold ? 11 : 9, 320, y, label, "0.12 0.16 0.22"));
      chunks.push(pdfText(bold ? "F2" : "F1", bold ? 11 : 9, 500, y, value, "0.08 0.12 0.20"));
      y -= 16;
    }
    y -= 8;
    chunks.push(pdfText("F1", 8, MARGIN, y, "Valuation Basis: " + doc.valuationBasis, "0.30 0.35 0.42"));
    y -= 12;
    chunks.push(pdfText("F1", 8, MARGIN, y, "Watermark: " + PO_WATERMARK + "  |  " + doc.lineCount + " lines  |  " + doc.totalOrderUnits + " units", "0.30 0.35 0.42"));
  }

  chunks.push(pdfText("F1", 8, MARGIN, 28, DEALER_HEADER.replace("·", "-") + "  |  " + doc.poNumber + "  |  Not a live supplier commitment", "0.40 0.44 0.50"));
  return chunks.join("");
}

function paginateLines(lines) {
  const firstPageCap = 22;
  const laterPageCap = 32;
  if (!lines.length) return [[]];
  const pages = [lines.slice(0, firstPageCap)];
  let rest = lines.slice(firstPageCap);
  while (rest.length) {
    pages.push(rest.slice(0, laterPageCap));
    rest = rest.slice(laterPageCap);
  }
  return pages;
}

function encodePdf(str) {
  const bytes = new Uint8Array(str.length);
  for (let i = 0; i < str.length; i++) bytes[i] = str.charCodeAt(i) & 0xff;
  return bytes;
}

/**
 * Generate a self-contained PDF 1.4 Simulated Purchase Order.
 * Returns a latin-1 PDF string (also usable as bytes via simulatedPoPdfBytes).
 */
export function generateSimulatedPoPdf(doc) {
  const pages = paginateLines(doc.lines || []);
  const pageCount = pages.length;
  const objects = [];

  objects.push("<< /Type /Catalog /Pages 2 0 R >>");

  const pageObjectIds = pages.map((_, i) => 3 + i * 2);
  objects.push(`<< /Type /Pages /Kids [${pageObjectIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${pageCount} >>`);

  pages.forEach((pageLines, i) => {
    const pageId = 3 + i * 2;
    const contentId = pageId + 1;
    const font1 = 3 + pageCount * 2;
    const font2 = font1 + 1;
    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_W} ${PAGE_H}] /Contents ${contentId} 0 R /Resources << /Font << /F1 ${font1} 0 R /F2 ${font2} 0 R >> >> >>`
    );
    const stream = buildPageContent(doc, pageLines, i, pageCount);
    objects.push(`<< /Length ${stream.length} >>\nstream\n${stream}endstream`);
  });

  objects.push("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>");
  objects.push("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>");

  let pdf = "%PDF-1.4\n%\xE2\xE3\xCF\xD3\n";
  const offsets = [0];
  for (let i = 0; i < objects.length; i++) {
    offsets.push(pdf.length);
    pdf += `${i + 1} 0 obj\n${objects[i]}\nendobj\n`;
  }
  const xrefStart = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n`;
  pdf += "0000000000 65535 f \n";
  for (let i = 1; i <= objects.length; i++) {
    pdf += String(offsets[i]).padStart(10, "0") + " 00000 n \n";
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`;
  return pdf;
}

export function simulatedPoPdfBytes(doc) {
  return encodePdf(generateSimulatedPoPdf(doc));
}

function drawWatermark(ctx, width, height) {
  ctx.save();
  ctx.translate(width / 2, height / 2);
  ctx.rotate(-Math.PI / 5.5);
  ctx.font = "700 64px ui-sans-serif, system-ui, sans-serif";
  ctx.fillStyle = "rgba(185, 28, 28, 0.16)";
  ctx.textAlign = "center";
  ctx.fillText(PO_WATERMARK, 0, 0);
  ctx.restore();
}

/**
 * Render a crisp Simulated PO preview onto an HTML5 canvas.
 * Safe to call only in a browser (or any environment that provides CanvasRenderingContext2D).
 */
export function renderSimulatedPoCanvas(doc, canvas, options = {}) {
  const scale = options.scale || 2;
  const width = 816;
  const height = 1056;
  canvas.width = width * scale;
  canvas.height = height * scale;
  canvas.style.width = width + "px";
  canvas.style.height = height + "px";
  const ctx = canvas.getContext("2d");
  ctx.setTransform(scale, 0, 0, scale, 0, 0);

  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, width, height);

  ctx.fillStyle = "#0b1630";
  ctx.fillRect(0, 0, width, 108);
  ctx.fillStyle = "#e7eef9";
  ctx.font = "700 16px ui-sans-serif, system-ui, sans-serif";
  ctx.fillText(doc.dealerHeader || DEALER_HEADER, 36, 34);
  ctx.font = "12px ui-sans-serif, system-ui, sans-serif";
  ctx.fillStyle = "#9fb4d4";
  ctx.fillText("Aftermarket Parts Purchasing  ·  Synthetic Demo Purchase Order", 36, 54);
  ctx.fillStyle = "#ffffff";
  ctx.font = "700 22px ui-sans-serif, system-ui, sans-serif";
  ctx.fillText("SIMULATED PURCHASE ORDER", 36, 86);
  ctx.font = "700 16px ui-sans-serif, system-ui, sans-serif";
  ctx.textAlign = "right";
  ctx.fillText(doc.poNumber, width - 36, 40);
  ctx.font = "12px ui-sans-serif, system-ui, sans-serif";
  ctx.fillStyle = "#c5d3ea";
  ctx.fillText("PO Date: " + doc.poDate, width - 36, 60);
  ctx.fillText(doc.valuationBasis, width - 36, 80);
  ctx.textAlign = "left";

  ctx.fillStyle = "#0f172a";
  ctx.font = "700 14px ui-sans-serif, system-ui, sans-serif";
  ctx.fillText("Supplier: " + doc.vendorName, 36, 138);
  ctx.font = "12px ui-sans-serif, system-ui, sans-serif";
  ctx.fillStyle = "#475569";
  ctx.fillText(doc.specialty || "", 36, 158);
  ctx.fillStyle = "#9f1239";
  ctx.fillText("Simulated demo PO for operator training. Not a live supplier order.", 36, 178);

  const tableTop = 198;
  ctx.fillStyle = "#0f2744";
  ctx.fillRect(36, tableTop, width - 72, 26);
  ctx.fillStyle = "#ffffff";
  ctx.font = "700 11px ui-sans-serif, system-ui, sans-serif";
  ctx.fillText("SKU", 46, tableTop + 17);
  ctx.fillText("Description", 140, tableTop + 17);
  ctx.fillText("Qty", 470, tableTop + 17);
  ctx.fillText("Unit Base Avg", 530, tableTop + 17);
  ctx.fillText("Extended Base", 660, tableTop + 17);

  const lines = doc.lines || [];
  let y = tableTop + 26;
  ctx.font = "12px ui-sans-serif, system-ui, sans-serif";
  lines.slice(0, 24).forEach((line, idx) => {
    ctx.fillStyle = idx % 2 === 0 ? "#f8fafc" : "#ffffff";
    ctx.fillRect(36, y, width - 72, 22);
    ctx.fillStyle = "#0f172a";
    ctx.font = "700 11px ui-monospace, SFMono-Regular, Menlo, monospace";
    ctx.fillText(line.sku, 46, y + 15);
    ctx.font = "12px ui-sans-serif, system-ui, sans-serif";
    ctx.fillText(clip(line.name, 40), 140, y + 15);
    ctx.fillText(String(line.qty), 470, y + 15);
    ctx.fillText(money(line.baseAvgCost), 530, y + 15);
    ctx.fillText(money(line.lineBaseCost), 660, y + 15);
    y += 22;
  });

  y += 18;
  ctx.strokeStyle = "#cbd5e1";
  ctx.beginPath();
  ctx.moveTo(36, y);
  ctx.lineTo(width - 36, y);
  ctx.stroke();
  y += 24;
  ctx.fillStyle = "#0f172a";
  ctx.font = "700 14px ui-sans-serif, system-ui, sans-serif";
  ctx.fillText("Financial Summary", 36, y);
  y += 22;

  const summary = [
    ["Base Avg Cost Subtotal", money(doc.basePartSubtotal)],
    ["Inbound Freight (separate)", money(doc.freightCost)],
    ["Volume Discount", doc.volumeDiscountAmount > 0 ? "-" + money(doc.volumeDiscountAmount) : money(0)],
  ];
  if (doc.specialAdjustmentAmount) {
    summary.push([
      doc.specialAdjustmentLabel || "Special Adjustment",
      (doc.specialAdjustmentAmount > 0 ? "+" : "-") + money(Math.abs(doc.specialAdjustmentAmount)),
    ]);
  }
  summary.push(["Landed Total", money(doc.netLandedTotal)]);

  summary.forEach(([label, value], idx) => {
    const last = idx === summary.length - 1;
    ctx.font = last ? "700 14px ui-sans-serif, system-ui, sans-serif" : "13px ui-sans-serif, system-ui, sans-serif";
    ctx.fillStyle = "#334155";
    ctx.fillText(label, 430, y);
    ctx.fillStyle = "#0f172a";
    ctx.textAlign = "right";
    ctx.fillText(value, width - 46, y);
    ctx.textAlign = "left";
    y += 20;
  });

  y += 10;
  ctx.fillStyle = "#64748b";
  ctx.font = "12px ui-sans-serif, system-ui, sans-serif";
  ctx.fillText("Valuation Basis: " + doc.valuationBasis, 36, y);
  ctx.fillText((doc.dealerHeader || DEALER_HEADER) + "  ·  " + doc.poNumber + "  ·  Not a live supplier commitment", 36, height - 28);

  drawWatermark(ctx, width, height);
  return canvas;
}

export function simulatedPoPngDataUrl(doc, options = {}) {
  if (typeof document === "undefined") {
    throw new Error("PNG export requires a browser canvas.");
  }
  const canvas = document.createElement("canvas");
  renderSimulatedPoCanvas(doc, canvas, options);
  return canvas.toDataURL("image/png");
}

export function downloadSimulatedPoPdf(doc, filename) {
  const bytes = simulatedPoPdfBytes(doc);
  const blob = new Blob([bytes], { type: "application/pdf" });
  triggerDownload(blob, filename || `${doc.poNumber}-simulated.pdf`);
}

export function downloadSimulatedPoPng(doc, filename) {
  const dataUrl = simulatedPoPngDataUrl(doc);
  const a = document.createElement("a");
  a.href = dataUrl;
  a.download = filename || `${doc.poNumber}-simulated.png`;
  a.click();
}

function triggerDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}
