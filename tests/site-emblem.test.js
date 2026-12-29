
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const HTML = readFileSync(new URL("../public/index.html", import.meta.url), "utf8");
const CSS = readFileSync(new URL("../public/styles.css", import.meta.url), "utf8");
const APP = readFileSync(new URL("../public/app.js", import.meta.url), "utf8");
const HEADERS = readFileSync(new URL("../public/_headers", import.meta.url), "utf8");
const MAP = false;

function emblemLink(html) {
  const m = html.match(/<a class="badge-home site-emblem-link"[^>]*>[\s\S]*?<\/a>/);
  assert.ok(m, "site emblem back-home link is present");
  return m[0];
}

test("header back-home button is the site emblem linking to https://jmottram-ai.com in the same tab", () => {
  const a = emblemLink(HTML);
  assert.match(a, /^<a class="badge-home site-emblem-link" href="https:\/\/jmottram-ai\.com">/);
  assert.doesNotMatch(a, /\starget=/);
  assert.doesNotMatch(HTML, /← jmottram-ai\.com/);
  const link = HTML.indexOf(a);
  const how = HTML.indexOf(">How this works<");
  if (MAP) {
    const reset = HTML.indexOf('id="reset-demo-data"');
    assert.ok(reset < link && link < how, "emblem stays between Reset demo data and How this works");
    for (const kept of [">How this works<", ">GitHub<", "Reset demo data", "Demo Mode · $0"]) assert.ok(HTML.includes(kept), kept);
  } else {
    const badges = HTML.indexOf('<div class="badges">');
    const brand = HTML.indexOf('<div class="brand">');
    assert.ok(brand < link && link < badges && badges < how, "emblem follows the brand and precedes the header badges, matching the screen order");
    for (const kept of [">How this works<", ">GitHub Repo<", ">Portfolio<", "$0 Demo Mode"]) assert.ok(HTML.includes(kept), kept);
  }
});

test("site emblem accessible name comes from the image alt, with no aria-label, title, or visible text", () => {
  const a = emblemLink(HTML);
  assert.match(a, /<img class="site-emblem" src="https:\/\/jmottram-ai\.com\/brand\/site-emblem-dark\.svg" alt="Back to jmottram-ai\.com home" width="40" height="40"/);
  assert.doesNotMatch(a, /aria-label=/);
  assert.doesNotMatch(a, /\stitle=/);
  const inner = a.replace(/^<a[^>]*>/, "").replace(/<\/a>$/, "").replace(/<img[^>]*>/, "");
  assert.equal(inner.trim(), "", "no visible text inside the link");
  assert.doesNotMatch(a, /loading="lazy"/);
});

test("site emblem button is a 48px round tap target with hover and focus styles, and a legible fallback", () => {
  const rule = CSS.match(/\.topbar \.badge-home\.site-emblem-link\{[^}]*\}/);
  assert.ok(rule, "button rule exists");
  assert.match(rule[0], /width:48px/);
  assert.match(rule[0], /height:48px/);
  assert.match(rule[0], /border-radius:50%/);
  assert.match(CSS, /\.site-emblem\{display:block;width:40px;height:40px/);
  assert.match(CSS, /\.site-emblem-link:hover\{/);
  assert.match(CSS, /\.site-emblem-link:focus-visible\{outline:3px solid/);
  assert.match(CSS, /\.site-emblem-link\.site-emblem-fallback\{/);
  assert.match(APP, /site-emblem-fallback/);
  assert.doesNotMatch(APP + HTML, /\son[a-z]+=/i);
});

test("header stays in view while scrolling, with a scroll offset reserved", () => {
  assert.match(CSS, /\.topbar\{[^}]*position:sticky;top:0/);
  if (MAP) assert.match(CSS, /\.tabbar\{top:var\(--site-header-h,0px\)\}/);
  assert.match(CSS, /scroll-padding-top:calc\(var\(--site-header-h,0px\)/);
  assert.match(APP, /--site-header-h/);
});

test("CSP allows the site emblem from the hub origin only, and keeps the analytics beacon", () => {
  assert.match(HEADERS, /img-src 'self' data: https:\/\/jmottram-ai\.com;/);
  assert.doesNotMatch(HEADERS, /img-src[^;]*\*/);
  assert.match(HEADERS, /script-src 'self' https:\/\/static\.cloudflareinsights\.com/);
  assert.match(HTML, /cloudflareinsights\.com\/beacon\.min\.js/);
});

test("phones keep only a slim fixed bar with the product name and the emblem", () => {
  assert.match(CSS, /@media \(max-width:820px\)\{[\s\S]*?\.brand-lockup\{[\s\S]*?position:fixed;top:0;left:0;right:0;height:60px/);
  assert.match(CSS, /@media \(max-width:820px\)\{[\s\S]*?\.topbar\{position:relative/);
  assert.match(CSS, /\.topbar \.badge-home\.site-emblem-link\{position:fixed;top:6px;right:12px/);
  assert.match(CSS, /@media \(max-width:820px\)\{\.topbar\{backdrop-filter:none/);
  assert.match(HTML, /<div class="brand-lockup">/);
  assert.equal((HTML.match(/site-emblem-link/g) || []).length, 1, "one emblem link only");
});

test("tablet and desktop put the single site emblem at the far right of the title row", () => {
  const block = CSS.match(/@media \(min-width:821px\)\{\s*\.topbar\{display:grid[\s\S]*?\n\}/);
  assert.ok(block, "tablet and desktop placement rule exists above the 820px phone breakpoint");
  assert.match(block[0], /\.topbar\{display:grid;grid-template-columns:40px minmax\(0,1fr\) auto auto/);
  assert.match(block[0], /\.topbar h1\{grid-column:2 \/ span 2;grid-row:1;[^}]*min-width:0;overflow-wrap:anywhere/);
  assert.match(block[0], /\.topbar > \.badge-home\.site-emblem-link\{grid-column:4;grid-row:1 \/ span 2;align-self:start;justify-self:end/);
  assert.match(block[0], /\.topbar > \.badges\{grid-column:2 \/ span 2;grid-row:3/);
  assert.match(CSS, /@media \(min-width:1181px\)\{\s*\.brand \.sub\{grid-column:2;grid-row:2;align-self:center\}\s*\.topbar > \.badges\{grid-column:3;grid-row:2/);
  const a = emblemLink(HTML);
  assert.equal((HTML.match(/<a class="badge-home site-emblem-link"/g) || []).length, 1);
  assert.match(a, /alt="Back to jmottram-ai\.com home"/);
  assert.doesNotMatch(HTML.slice(HTML.indexOf('<header class="topbar">'), HTML.indexOf("</header>")), /tabindex=/);
});
