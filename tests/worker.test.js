import { test } from "node:test";
import assert from "node:assert/strict";
import { handleRequest } from "../src/api.js";

test("GET /api/health returns service metadata", async () => {
  const res = await handleRequest(new Request("https://example.test/api/health"), {});
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.ok, true);
  assert.equal(body.service, "parts-inventory-control-ai");
  assert.ok(body.skus >= 26);
});

test("GET /api/inventory respects query controls including includeFreightInAvgCost", async () => {
  const resOn = await handleRequest(new Request("https://example.test/api/inventory?includeFreightInAvgCost=true&obsolescenceMonths=12"), {});
  const resOff = await handleRequest(new Request("https://example.test/api/inventory?includeFreightInAvgCost=false&obsolescenceMonths=24"), {});
  assert.equal(resOn.status, 200);
  assert.equal(resOff.status, 200);
  const on = await resOn.json();
  const off = await resOff.json();
  assert.equal(on.controls.includeFreightInAvgCost, true);
  assert.equal(off.controls.includeFreightInAvgCost, false);
  assert.ok(on.summary.totalInventoryValue > off.summary.totalInventoryValue);
  assert.ok(on.summary.obsoleteCount > off.summary.obsoleteCount);
});

test("POST /api/advisor returns $0 Demo Mode brief and scrubs PII in focus", async () => {
  const req = new Request("https://example.test/api/advisor", {
    method: "POST",
    headers: { "content-type": "application/json", origin: "https://inventory.jmottram-ai.com" },
    body: JSON.stringify({
      mode: "demo",
      focus: "Check winter heaters and email ops@demo.org",
      controls: { obsolescenceMonths: 12, includeFreightInAvgCost: true },
    }),
  });
  const res = await handleRequest(req, {});
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.equal(data.mode, "demo");
  assert.equal(data.piiRedactedCount, 1);
  assert.ok(!data.executiveSummary.includes("ops@demo.org"));
  assert.ok(data.stockoutRescues.length > 0);
  assert.ok(data.unusualUsageSaves.length > 0);
  assert.ok(data.obsolescenceActions.length > 0);
});

test("POST /api/advisor supports Live BYOK mode with mocked upstream fetch", async () => {
  let calledUrl = "";
  const mockFetch = async (url) => {
    calledUrl = url;
    return new Response(JSON.stringify({
      choices: [{
        message: {
          content: JSON.stringify({
            headline: "Live Refined Brief",
            executiveSummary: "Refined summary grounded in metrics.",
            operatorNotes: ["Release urgent POs today."],
          }),
        },
      }],
    }), { status: 200, headers: { "content-type": "application/json" } });
  };

  const req = new Request("https://example.test/api/advisor", {
    method: "POST",
    headers: { "content-type": "application/json", origin: "https://inventory.jmottram-ai.com" },
    body: JSON.stringify({
      mode: "live",
      provider: "xai",
      apiKey: "xai-test-key-1234567890",
      focus: "Focus on freight savings",
    }),
  });
  const res = await handleRequest(req, {}, mockFetch);
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.equal(calledUrl, "https://api.x.ai/v1/chat/completions");
  assert.equal(data.mode, "live");
  assert.equal(data.headline, "Live Refined Brief");
});

test("HTTP requests redirect to HTTPS with 301 except localhost", async () => {
  const res = await handleRequest(new Request("http://inventory.jmottram-ai.com/"));
  assert.equal(res.status, 301);
  assert.equal(res.headers.get("location"), "https://inventory.jmottram-ai.com/");
  const local = await handleRequest(new Request("http://localhost:8787/api/health"));
  assert.equal(local.status, 200);
});

test("POST /api/inventory applies onOrderAdjustments and echoes submittedPOs", async () => {
  const baselineRes = await handleRequest(new Request("https://example.test/api/inventory", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ controls: { includeFreightInAvgCost: true } }),
  }), {});
  const baseline = await baselineRes.json();
  const target = baseline.items.find((s) => s.suggestedOrderQty > 0);
  assert.ok(target);

  const res = await handleRequest(new Request("https://example.test/api/inventory", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      controls: { includeFreightInAvgCost: true },
      onOrderAdjustments: { [target.sku]: target.suggestedOrderQty },
      submittedPOs: [{
        poNumber: "PO-2026-1001",
        submittedAt: "2026-12-25T12:00:00.000Z",
        vendorId: target.vendorId,
        vendorName: "Heartland Filter & PM",
        lineCount: 1,
        basePartSubtotal: 100,
        freightCost: 0,
        volumeDiscountAmount: 0,
        netLandedTotal: 100,
      }],
    }),
  }), {});
  assert.equal(res.status, 200);
  const data = await res.json();
  const after = data.items.find((s) => s.sku === target.sku);
  assert.equal(after.onOrder, (target.onOrder || 0) + target.suggestedOrderQty);
  assert.ok(after.suggestedOrderQty < target.suggestedOrderQty);
  assert.equal(data.onOrderAdjustments[target.sku], target.suggestedOrderQty);
  assert.equal(data.submittedPOs[0].poNumber, "PO-2026-1001");
  assert.ok(data.summary.orderLineCount <= baseline.summary.orderLineCount);
});

test("POST /api/advisor reflects onOrderAdjustments and submittedPOs in Demo and Live payloads", async () => {
  const inventory = await (await handleRequest(new Request("https://example.test/api/inventory"), {})).json();
  const target = inventory.items.find((s) => s.suggestedOrderQty > 0);
  const submittedPOs = [{
    poNumber: "PO-2026-1001",
    submittedAt: "2026-12-25T12:00:00.000Z",
    vendorId: target.vendorId,
    vendorName: "Crestline Hydraulic Supply",
    lineCount: 2,
    basePartSubtotal: 800,
    freightCost: 0,
    volumeDiscountAmount: 40,
    netLandedTotal: 760,
  }];

  const demoRes = await handleRequest(new Request("https://example.test/api/advisor", {
    method: "POST",
    headers: { "content-type": "application/json", origin: "https://inventory.jmottram-ai.com" },
    body: JSON.stringify({
      mode: "demo",
      onOrderAdjustments: { [target.sku]: target.suggestedOrderQty },
      submittedPOs,
    }),
  }), {});
  assert.equal(demoRes.status, 200);
  const demo = await demoRes.json();
  assert.equal(demo.submittedPoCount, 1);
  assert.match(demo.executiveSummary, /PO-2026-1001/);
  assert.match(demo.executiveSummary, /on order/i);
  const rescue = demo.stockoutRescues.find((r) => r.sku === target.sku);
  if (rescue) assert.ok(rescue.suggestedOrderQty < target.suggestedOrderQty);

  let livePayload = "";
  const mockFetch = async (_url, init) => {
    livePayload = init.body;
    return new Response(JSON.stringify({
      choices: [{
        message: {
          content: JSON.stringify({
            headline: "Live Refined Brief",
            executiveSummary: "Refined summary grounded in metrics.",
            operatorNotes: ["On-order quantities already cover the placed PO."],
          }),
        },
      }],
    }), { status: 200, headers: { "content-type": "application/json" } });
  };
  const liveRes = await handleRequest(new Request("https://example.test/api/advisor", {
    method: "POST",
    headers: { "content-type": "application/json", origin: "https://inventory.jmottram-ai.com" },
    body: JSON.stringify({
      mode: "live",
      provider: "openai",
      apiKey: "sk-test-key-1234567890",
      onOrderAdjustments: { [target.sku]: target.suggestedOrderQty },
      submittedPOs,
    }),
  }), {}, mockFetch);
  assert.equal(liveRes.status, 200);
  assert.match(livePayload, /PO-2026-1001/);
});

test("GET /sitemap.xml and /robots.txt return 200 with HSTS", async () => {
  const sm = await handleRequest(new Request("https://inventory.jmottram-ai.com/sitemap.xml"));
  assert.equal(sm.status, 200);
  assert.match(sm.headers.get("content-type"), /application\/xml/);
  assert.match(sm.headers.get("strict-transport-security"), /max-age=31536000/);
  assert.match(await sm.text(), /https:\/\/inventory\.jmottram-ai\.com\//);

  const rb = await handleRequest(new Request("https://inventory.jmottram-ai.com/robots.txt"));
  assert.equal(rb.status, 200);
  assert.match(rb.headers.get("content-type"), /text\/plain/);
  assert.match(await rb.text(), /Sitemap: https:\/\/inventory\.jmottram-ai\.com\/sitemap\.xml/);
});
