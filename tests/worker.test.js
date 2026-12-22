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
    headers: { "content-type": "application/json" },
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
    headers: { "content-type": "application/json" },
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
