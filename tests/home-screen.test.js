import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { handleRequest } from "../src/api.js";
import { homeIconOrigin } from "../src/home-icons.js";

const HTML = readFileSync(new URL("../public/index.html", import.meta.url), "utf8");
const MANIFEST = readFileSync(new URL("../public/manifest.webmanifest", import.meta.url), "utf8");
const NAME = "Inventory";
const MANIFEST_NAME = "Parts Inventory & Controls";

const ICONS = [
  ["/apple-touch-icon.png", "/brand/home-icon-180.png"],
  ["/icon-192.png", "/brand/home-icon-192.png"],
  ["/icon-512.png", "/brand/home-icon-512.png"],
  ["/icon-maskable-512.png", "/brand/home-icon-maskable-512.png"],
];

function hub(status = 200, type = "image/png") {
  const calls = [];
  const impl = async (url) => {
    calls.push(String(url));
    return new Response(status === 200 ? new Uint8Array([137, 80, 78, 71]) : "missing", { status, headers: { "content-type": status === 200 ? type : "text/plain" } });
  };
  return { calls, impl };
}

test("head tags match the hub: theme color, apple touch icon, manifest and home screen name", () => {
  assert.ok(HTML.includes('<meta name="theme-color" content="#0a1120" />'));
  assert.ok(HTML.includes('<link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png?v=f2f521a1c406" />'));
  assert.ok(HTML.includes('<link rel="manifest" href="/manifest.webmanifest?v=4057e03583f6" />'));
  assert.ok(HTML.includes('<meta name="apple-mobile-web-app-title" content="' + NAME + '" />'));
  assert.doesNotMatch(HTML, /apple-mobile-web-app-capable/);
  const tabIcons = [...HTML.matchAll(/<link rel="icon"[^>]*>/g)].map((m) => m[0]);
  assert.deepEqual(tabIcons, [
    '<link rel="icon" href="/favicon.ico?v=4275a831330a" sizes="16x16 32x32 48x48 64x64" />',
    '<link rel="icon" type="image/svg+xml" href="/favicon.svg?v=96f3561a6133" />',
    '<link rel="icon" type="image/png" sizes="16x16" href="/favicon-16x16.png?v=c231551b8683" />',
    '<link rel="icon" type="image/png" sizes="32x32" href="/favicon-32x32.png?v=4be16716f181" />',
  ], "browser tab icons match the Service Coordinator emblem");
  assert.ok(!HTML.includes('rel="icon" href="data:'), "old inline tab icon removed");
});

test("manifest matches the hub, with this demo's name", () => {
  const m = JSON.parse(MANIFEST);
  assert.equal(m.name, MANIFEST_NAME);
  assert.equal(m.short_name, NAME);
  assert.equal(m.start_url, "/");
  assert.equal(m.scope, "/");
  assert.equal(m.display, "browser");
  assert.equal(m.theme_color, "#0a1120");
  assert.equal(m.background_color, "#0a1120");
  assert.deepEqual(m.icons, [
    { src: "/icon-192.png?v=ae618ac2fb01", sizes: "192x192", type: "image/png", purpose: "any" },
    { src: "/icon-512.png?v=b567028a37b0", sizes: "512x512", type: "image/png", purpose: "any" },
    { src: "/icon-maskable-512.png?v=dda8edbd80b0", sizes: "512x512", type: "image/png", purpose: "maskable" },
  ]);
});

test("no icon images are committed to this public repo", () => {
  const files = readdirSync(new URL("../public/", import.meta.url));
  for (const f of ["apple-touch-icon.png", "icon-192.png", "icon-512.png", "icon-maskable-512.png"]) assert.ok(!files.includes(f), f);
});

test("production hosts read icons from jmottram-ai.com; preview hosts read the hub preview", () => {
  for (const h of ["inventory.jmottram-ai.com", "map.jmottram-ai.com", "crm.jmottram-ai.com", "parts-inventory-control-ai.jmottram-ai.workers.dev", "territory-coverage-map-ai.jmottram-ai.workers.dev"]) {
    assert.equal(homeIconOrigin(h), "https://jmottram-ai.com", h);
  }
  for (const h of ["visual-parts-inventory-control-ai.jmottram-ai.workers.dev", "visual-territory-coverage-map-ai.jmottram-ai.workers.dev", "0d3042c4-territory-coverage-map-ai.jmottram-ai.workers.dev", "127.0.0.1", "localhost"]) {
    assert.equal(homeIconOrigin(h), "https://visual-jmottram-ai-hub.jmottram-ai.workers.dev", h);
  }
});

test("each icon path serves the matching hub file as PNG with a day's caching", async () => {
  for (const [path, source] of ICONS) {
    const { calls, impl } = hub();
    const res = await handleRequest(new Request("https://inventory.jmottram-ai.com".replace("inventory", "inventory") + path), {}, impl);
    assert.equal(res.status, 200, path);
    assert.equal(res.headers.get("content-type"), "image/png");
    assert.equal(res.headers.get("cache-control"), "public, max-age=86400");
    assert.deepEqual(calls, ["https://jmottram-ai.com" + source]);
    assert.equal((await res.arrayBuffer()).byteLength, 4);
  }
});

test("preview host fetches the hub preview, and HEAD returns no body", async () => {
  const { calls, impl } = hub();
  const host = "https://visual-parts-inventory-control-ai.jmottram-ai.workers.dev";
  const res = await handleRequest(new Request(host + "/icon-512.png", { method: "HEAD" }), {}, impl);
  assert.equal(res.status, 200);
  assert.equal((await res.arrayBuffer()).byteLength, 0);
  assert.deepEqual(calls, ["https://visual-jmottram-ai-hub.jmottram-ai.workers.dev/brand/home-icon-512.png"]);
});

test("if the hub fails, the icon returns a plain 502 that is not cached", async () => {
  for (const impl of [hub(404).impl, hub(200, "text/html").impl, async () => { throw new Error("network"); }]) {
    const res = await handleRequest(new Request("https://example.test/apple-touch-icon.png"), {}, impl);
    assert.equal(res.status, 502);
    assert.match(res.headers.get("content-type"), /^text\/plain/);
    assert.equal(res.headers.get("cache-control"), "no-store");
  }
});

test("only the four fixed icon addresses are served", async () => {
  const { calls, impl } = hub();
  const env = { ASSETS: { fetch: async () => new Response("asset", { status: 404 }) } };
  const res = await handleRequest(new Request("https://example.test/brand/home-icon-180.png"), env, impl);
  assert.notEqual(res.headers.get("cache-control"), "public, max-age=86400");
  assert.equal(calls.length, 0);
});
