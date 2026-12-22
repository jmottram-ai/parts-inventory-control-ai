import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { CATALOG, VENDORS } from "../src/catalog.js";

// Clean-room personal portfolio project: must never reference any employer, employer product,
// or employer GitHub account. Fragments keep this test file itself clean.
const j = (...p) => p.join("");
const FORBIDDEN = [
  new RegExp(j("\\b", "bb", "s\\b"), "i"),
  new RegExp(j("brook", "s"), "i"),
  new RegExp(j("building ", "solutions"), "i"),
  new RegExp(j("jmottram", "-", "bb", "s"), "i"),
  new RegExp(j("skid", "loaders"), "i"),
  new RegExp(j("\\bsa", "ny\\b"), "i"),
  new RegExp(j("state ", "tractor"), "i"),
  new RegExp(j("w\\.?w\\.? ", "williams"), "i"),
  new RegExp(j("central ", "power"), "i"),
  new RegExp(j("kt", "su"), "i"),
];

const ROOT = new URL("..", import.meta.url).pathname;
const SKIP_DIRS = new Set(["node_modules", ".git", ".wrangler", "dist"]);
const SKIP_FILES = new Set(["package-lock.json", "tests/firewall.test.js"]);
const TEXT = /\.(js|mjs|json|jsonc|md|html|css|yml|yaml|txt)$|^LICENSE$|^_headers$|^\.gitignore$/;

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) {
      if (!SKIP_DIRS.has(name)) walk(p, out);
    } else if (TEXT.test(name) && !SKIP_FILES.has(relative(ROOT, p))) {
      out.push(p);
    }
  }
  return out;
}

test("firewall: zero forbidden employer terms anywhere in repo text files", () => {
  const files = walk(ROOT);
  assert.ok(files.length >= 14, "expected to scan repo files, scanned " + files.length);
  const hits = [];
  for (const f of files) {
    const text = readFileSync(f, "utf8");
    for (const re of FORBIDDEN) {
      if (re.test(text)) hits.push(relative(ROOT, f) + " matches " + re.source);
    }
  }
  assert.deepEqual(hits, []);
});

test("firewall: synthetic catalog & vendors contain no contact info or external links", () => {
  for (const s of CATALOG) {
    const text = [s.sku, s.name, s.notes].join(" ");
    for (const re of FORBIDDEN) assert.ok(!re.test(text), s.sku + " matches " + re.source);
    assert.ok(!/@|https?:\/\//.test(text), s.sku + " must not contain contact details or URLs");
  }
  for (const v of VENDORS) {
    const text = [v.id, v.name, v.specialty].join(" ");
    for (const re of FORBIDDEN) assert.ok(!re.test(text), v.id + " matches " + re.source);
  }
});
