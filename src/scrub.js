// PII scrubbing. Applied to every free-text field before it is sent to a third-party LLM (BYOK mode).
// The synthetic parts catalog contains no PII, but visitors can type a free-text purchasing focus note
// and could paste anything into it, so the Worker redacts first and reports what was removed.

const PATTERNS = [
  { type: "secret", re: /\b(?:sk-[A-Za-z0-9_-]{16,}|sk-ant-[A-Za-z0-9_-]{16,}|xai-[A-Za-z0-9_-]{16,}|Bearer\s+[A-Za-z0-9._~+\/=-]{20,})/g, token: "[REDACTED_SECRET]" },
  { type: "email", re: /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, token: "[REDACTED_EMAIL]" },
  { type: "ssn", re: /\b\d{3}-\d{2}-\d{4}\b/g, token: "[REDACTED_SSN]" },
  { type: "card", re: /\b(?:\d[ -]?){13,16}\b/g, token: "[REDACTED_CARD]" },
  { type: "phone", re: /(?:\+?1[\s.-]?)?(?:\(\d{3}\)|\b\d{3})[\s.-]?\d{3}[\s.-]?\d{4}\b/g, token: "[REDACTED_PHONE]" },
  {
    type: "address",
    re: /\b\d{1,6}\s+(?:[A-Za-z0-9.'-]+\s+){1,4}(?:Street|St|Avenue|Ave|Road|Rd|Boulevard|Blvd|Drive|Dr|Lane|Ln|Court|Ct|Way|Highway|Hwy|Parkway|Pkwy)\b\.?/gi,
    token: "[REDACTED_ADDRESS]",
  },
];

export function scrubPii(input) {
  let text = String(input ?? "");
  const redactions = {};
  for (const { type, re, token } of PATTERNS) {
    text = text.replace(re, () => {
      redactions[type] = (redactions[type] || 0) + 1;
      return token;
    });
  }
  return { text, redactions };
}

export function totalRedactions(redactions) {
  return Object.values(redactions).reduce((s, n) => s + n, 0);
}
