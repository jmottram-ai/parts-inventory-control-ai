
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
  assert.match(a, /^<a class="badge-home site-emblem-link" href="https:\/\/jmottram-ai\.com" title="Back to jmottram-ai\.com home">/);
  assert.doesNotMatch(a, /\starget=/);
  assert.doesNotMatch(HTML, /← jmottram-ai\.com/);
  const link = HTML.indexOf(a);
  const how = HTML.indexOf(">How this works<");
  if (MAP) {
    const reset = HTML.indexOf('id="reset-demo-data"');
    assert.ok(reset < link && link < how, "emblem stays between Reset demo data and How this works");
    for (const kept of [">How this works<", ">GitHub<", "Reset demo data", "Demo Mode · $0"]) assert.ok(HTML.includes(kept), kept);
  } else {
    const lockup = HTML.indexOf('<div class="brand-lockup">');
    const h1 = HTML.indexOf("<h1>");
    const badges = HTML.indexOf('<div class="badges">');
    assert.ok(lockup < link && link < h1 && h1 < badges && badges < how, "emblem sits left of the title inside the brand lockup");
    assert.doesNotMatch(HTML, /class="logo"/, "the small icon is replaced by the emblem");
    for (const kept of [">How this works<", ">GitHub<", "Demo Mode · $0"]) assert.ok(HTML.includes(kept), kept);
    const header = HTML.slice(HTML.indexOf('<header class="topbar">'), HTML.indexOf("</header>"));
    for (const gone of [">GitHub Repo<", ">Portfolio<", "$0 Demo Mode"]) assert.ok(!header.includes(gone), gone + " removed from the header");
    const order = ["Updated Dec 25", ">How this works<", "Demo Mode · $0", ">GitHub<"].map(t => HTML.indexOf(t, HTML.indexOf('<div class="badges">')));
    assert.ok(order.every((v, i) => v > 0 && (i === 0 || v > order[i - 1])), "header order is Updated, How this works, Demo Mode, GitHub");
  }
});

test("site emblem accessible name comes from the image alt, the same words show on hover, and there is no visible text", () => {
  const a = emblemLink(HTML);
  assert.match(a, /<img class="site-emblem" src="https:\/\/jmottram-ai\.com\/brand\/site-emblem-dark\.svg" alt="Back to jmottram-ai\.com home" width="40" height="40"/);
  assert.doesNotMatch(a, /aria-label=/);
  assert.match(a, /\stitle="Back to jmottram-ai\.com home">/, "hover shows the same words as the screen-reader label");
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
  assert.match(CSS, /\.brand-lockup > \.badge-home\.site-emblem-link\{position:static;flex:none;margin:-4px\}/);
  assert.match(CSS, /\.brand-lockup\{gap:12px;padding:6px 14px 6px 14px\}/);
  assert.doesNotMatch(CSS, /site-emblem-link\{position:fixed/, "emblem is no longer pinned to the right");
  assert.match(CSS, /@media \(max-width:820px\)\{\.topbar\{backdrop-filter:none/);
  assert.match(HTML, /<div class="brand-lockup">/);
  assert.equal((HTML.match(/site-emblem-link/g) || []).length, 1, "one emblem link only");
});

test("tablet and desktop put the single site emblem left of the title, where the small icon was", () => {
  assert.match(CSS, /\.topbar \.brand-lockup > \.badge-home\.site-emblem-link\{grid-column:1;grid-row:1 \/ span 2;justify-self:center;align-self:center;margin:-4px\}/);
  assert.match(CSS, /@media \(min-width:821px\)\{\s*\.topbar\{grid-template-columns:40px minmax\(0,1fr\) auto\}/);
  assert.doesNotMatch(CSS, /\.topbar > \.badge-home\.site-emblem-link\{grid-column:4/, "no emblem column on the right");
  const lockup = HTML.indexOf('<div class="brand-lockup">');
  const link = HTML.indexOf('<a class="badge-home site-emblem-link"');
  assert.ok(lockup < link && link < HTML.indexOf("<h1>"), "emblem precedes the title in DOM and tab order");
  assert.equal((HTML.match(/<a class="badge-home site-emblem-link"/g) || []).length, 1);
  assert.match(emblemLink(HTML), /alt="Back to jmottram-ai\.com home"/);
  assert.doesNotMatch(HTML.slice(HTML.indexOf('<header class="topbar">'), HTML.indexOf("</header>")), /tabindex=/);
});
