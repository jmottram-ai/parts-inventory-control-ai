import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

// Update these together with the #whatsNew block in public/index.html.
const EXPECTED_DATE = "Jan 1";
const EXPECTED_NOTES = [
  "Review cycle count variance against system on-hand, and set a tolerance to see which SKUs need a look.",
  "Filter the count to alerts only. Reviewing a count does not change stock, orders, or the PO log.",
  "Place Order still submits a simulated PO, moves units to On Order, and keeps the downloadable PDF and PNG."
];

const read = (f) => readFileSync(new URL("../public/" + f, import.meta.url), "utf8");
const HTML = read("index.html");
const CSS = read("styles.css");
const JS = read("whats-new.js");
const BLOCK = HTML.match(/<!-- whats-new:start[\s\S]*?<!-- whats-new:end -->/)?.[0] ?? "";

test("what's new block holds the release date and notes", () => {
  assert.ok(BLOCK, "block present");
  assert.ok(BLOCK.includes('<button type="button" class="whats-new-btn" id="whatsNewBtn" aria-expanded="false" aria-controls="whatsNewPanel">Updated ' + EXPECTED_DATE + "</button>"));
  assert.deepEqual([...BLOCK.matchAll(/<li>([^<]*)<\/li>/g)].map((m) => m[1]), EXPECTED_NOTES);
  assert.match(BLOCK, /id="whatsNewPanel"[^>]* hidden>/);
  assert.ok(BLOCK.includes('<a class="whats-new-history" id="whatsNewHistory" href="https://jmottram-ai.com/#roadmap">See full history</a>'));
  assert.match(HTML, /<!-- whats-new:end -->\s*<a class="badge badge-link"[^>]*>How this works<\/a>/);
  assert.match(HTML, /<script src="\/whats-new\.js" defer><\/script>/);
  assert.match(CSS, /@media \(max-width:820px\)\{\s*\.whats-new-btn\{min-height:44px/);
});

function setup() {
  const doc = { activeElement: null, documentElement: { clientWidth: 1280 } };
  const el = (parent) => {
    const e = { parent, attrs: {}, on: {}, style: {}, offsetHeight: 250, offsetWidth: 340, classes: new Set() };
    e.classList = { toggle: (c, v) => (v ? e.classes.add(c) : e.classes.delete(c)) };
    e.addEventListener = (t, f) => (e.on[t] = f);
    e.setAttribute = (k, v) => (e.attrs[k] = v);
    e.contains = (n) => !!n && (n === e || e.contains(n.parent));
    e.closest = () => header;
    e.focus = () => (doc.activeElement = e);
    e.getBoundingClientRect = () => ({ top: 20, bottom: 48, left: 1200 });
    return e;
  };
  const header = el(null), root = el(header), btn = el(root), panel = el(root), link = el(panel), outside = el(null);
  header.getBoundingClientRect = () => ({ top: 0, left: 0 });
  panel.offsetParent = header;
  panel.hidden = false; // the script must force it closed
  const ids = { whatsNew: root, whatsNewBtn: btn, whatsNewPanel: panel };
  const win = el(null);
  Object.assign(win, { innerWidth: 1280, innerHeight: 800, scrollBy() {} });
  Object.assign(doc, { on: {}, getElementById: (id) => ids[id], addEventListener: (t, f) => (doc.on[t] = f) });
  vm.runInNewContext(JS, { document: doc, window: win, getComputedStyle: () => ({ getPropertyValue: () => "" }) });
  const click = (t) => { doc.on.click({ target: t }); t.on.click?.({ target: t }); };
  const key = (k) => { let stopped = false; win.on.keydown({ key: k, stopImmediatePropagation: () => (stopped = true) }); return stopped; };
  return { doc, header, root, btn, panel, link, outside, click, key };
}

test("what's new starts closed and toggles on press", () => {
  const s = setup();
  assert.equal(s.panel.hidden, true);
  assert.equal(s.btn.attrs["aria-expanded"], "false");
  s.click(s.btn);
  assert.equal(s.panel.hidden, false);
  assert.equal(s.btn.attrs["aria-expanded"], "true");
  assert.equal(s.panel.style.left, "928px", "panel is kept inside the viewport");
  assert.ok(s.header.classes.has("whats-new-open"));
  s.click(s.btn);
  assert.equal(s.panel.hidden, true);
  assert.ok(!s.header.classes.has("whats-new-open"));
});

test("Escape closes what's new, returns focus, and does not reach other handlers", () => {
  const s = setup();
  assert.equal(s.key("Escape"), false, "Escape passes through when closed");
  s.click(s.btn);
  s.link.focus();
  assert.equal(s.key("Escape"), true);
  assert.equal(s.panel.hidden, true);
  assert.equal(s.doc.activeElement, s.btn);
});

test("an outside press closes what's new without moving focus", () => {
  const s = setup();
  s.click(s.btn);
  s.click(s.link);
  assert.equal(s.panel.hidden, false);
  s.outside.focus();
  s.click(s.outside);
  assert.equal(s.panel.hidden, true);
  assert.equal(s.doc.activeElement, s.outside);
  s.click(s.btn);
  s.root.on.focusout({ relatedTarget: s.outside });
  assert.equal(s.panel.hidden, true);
});
