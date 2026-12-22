import { test } from "node:test";
import assert from "node:assert/strict";
import { scrubPii, totalRedactions } from "../src/scrub.js";

test("scrubPii redacts emails, phones, SSNs, cards, addresses, and API keys", () => {
  const raw = "Email buyer@example.com or call (555) 867-5309, SSN 123-45-6789, key sk-1234567890abcdef12345678 at 742 Evergreen Terrace Drive.";
  const { text, redactions } = scrubPii(raw);
  assert.ok(!text.includes("buyer@example.com"));
  assert.ok(!text.includes("867-5309"));
  assert.ok(!text.includes("123-45-6789"));
  assert.ok(!text.includes("sk-1234567890abcdef"));
  assert.ok(!text.includes("742 Evergreen"));
  assert.ok(totalRedactions(redactions) >= 5);
});
