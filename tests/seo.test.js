import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { handleRequest } from "../src/api.js";

const mockEnv = {
  ASSETS: {
    async fetch(request) {
      const url = new URL(request.url);
      const p = url.pathname === "/" ? "/index.html" : url.pathname;
      try {
        const body = await readFile(new URL(`../public${p}`, import.meta.url));
        const ct = p.endsWith(".html") ? "text/html; charset=utf-8" : "application/octet-stream";
        return new Response(body, { status: 200, headers: { "content-type": ct } });
      } catch {
        return new Response("Not Found", { status: 404 });
      }
    },
  },
};

test("workers.dev hosts send X-Robots-Tag: noindex on all responses and Link canonical on /", async () => {
  for (const path of ["/", "/robots.txt", "/sitemap.xml", "/favicon.ico", "/api/health", "/api/does-not-exist"]) {
    const res = await handleRequest(
      new Request(`https://seo-basics-parts-inventory-control-ai.jmottram-ai.workers.dev${path}`),
      mockEnv
    );
    assert.match(res.headers.get("x-robots-tag") || "", /noindex/i, `missing noindex on ${path}`);
  }
  const page = await handleRequest(
    new Request("https://seo-basics-parts-inventory-control-ai.jmottram-ai.workers.dev/?sku=HYD-101"),
    mockEnv
  );
  assert.equal(page.headers.get("link"), '<https://inventory.jmottram-ai.com/>; rel="canonical"');
  const prod = await handleRequest(new Request("https://inventory.jmottram-ai.com/"), mockEnv);
  assert.equal(prod.headers.get("x-robots-tag"), null, "custom domain must not send X-Robots-Tag");
});

test("/index.html 301-redirects to / and /favicon.ico returns 200", async () => {
  const redir = await handleRequest(new Request("https://inventory.jmottram-ai.com/index.html"), mockEnv);
  assert.equal(redir.status, 301);
  assert.equal(redir.headers.get("location"), "/");
  const fav = await handleRequest(new Request("https://inventory.jmottram-ai.com/favicon.ico"), mockEnv);
  assert.equal(fav.status, 200);
  assert.match(fav.headers.get("content-type") || "", /image\/(vnd\.microsoft\.icon|x-icon)/);
});

test("canonical has no query string, head tags meet length limits, JSON-LD is valid, and write-up link is present", async () => {
  for (const q of ["", "?sku=HYD-101", "?utm_source=x"]) {
    const res = await handleRequest(new Request(`https://inventory.jmottram-ai.com/${q}`), mockEnv);
    assert.equal(res.status, 200);
    const html = await res.text();
    const m = html.match(/<link rel="canonical" href="([^"]+)" \/>/);
    assert.ok(m, "missing canonical");
    assert.equal(m[1], "https://inventory.jmottram-ai.com/");
    assert.ok(!m[1].includes("?"), "canonical must not contain query string");
  }
  const html = await (await handleRequest(new Request("https://inventory.jmottram-ai.com/"), mockEnv)).text();
  const title = html.match(/<title>([^<]+)<\/title>/)?.[1] || "";
  const desc = html.match(/<meta name="description" content="([^"]+)" \/>/)?.[1] || "";
  assert.ok(title.length <= 60, `title too long: ${title.length}`);
  assert.ok(desc.length <= 155, `desc too long: ${desc.length}`);
  assert.ok(html.includes('href="https://jmottram-ai.com/tools/parts-inventory-reorder/"'), "missing How this works link");
  const ld = JSON.parse(html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)?.[1] || "{}");
  assert.equal(ld["@type"], "SoftwareApplication");
  assert.equal(ld.url, "https://inventory.jmottram-ai.com/");
});
