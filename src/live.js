// BYOK Live AI Mode for the Purchasing & Inventory Control Advisor.
// Visitor's API key is used for a single upstream call and is never stored or logged.
// All free-text focus input is PII-scrubbed first. Deterministic figures remain authoritative;
// the LLM refines the executive headline, summary, and tailored action commentary.

import { scrubPii, totalRedactions } from "./scrub.js";

export class AdvisorError extends Error {
  constructor(code, message, status = 400) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

export const PROVIDERS = ["openai", "anthropic", "xai"];
export const DEFAULT_MODELS = {
  openai: "gpt-4o-mini",
  anthropic: "claude-3-5-haiku-latest",
  xai: "grok-3-mini",
};

const SYSTEM_PROMPT = [
  "You are a veteran heavy-equipment parts department director and inventory controller.",
  "Refine the deterministic Weekly Purchasing & Obsolescence Brief into crisp, executive-ready operator language.",
  "Do NOT invent SKUs, vendors, or dollar figures; stay strictly grounded in the provided JSON.",
  "Return ONLY valid JSON with keys: headline (string), executiveSummary (string), operatorNotes (array of 3 short strings).",
].join(" ");

function extractJson(text) {
  const s = String(text || "").trim();
  const fenced = s.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : s;
  const start = candidate.indexOf("{");
  const end = candidate.lastIndexOf("}");
  if (start === -1 || end === -1) return null;
  try {
    return JSON.parse(candidate.slice(start, end + 1));
  } catch {
    return null;
  }
}

function clip(value, max) {
  if (value.length <= max) return value;
  const cut = value.slice(0, max);
  const last = cut.charCodeAt(cut.length - 1);
  return (last >= 0xd800 && last <= 0xdbff ? cut.slice(0, -1) : cut).trimEnd();
}

export async function runLiveAdvisor({ provider, apiKey, model, baseBrief, focus }, fetchImpl = fetch) {
  if (!PROVIDERS.includes(provider)) {
    throw new AdvisorError("invalid_provider", "provider must be openai, anthropic, or xai.", 400);
  }
  const key = String(apiKey || "").trim();
  if (!key || key.length < 12) {
    throw new AdvisorError("missing_api_key", "Provide a valid API key for Live BYOK mode.", 400);
  }

  const scrubbed = scrubPii(focus || "");
  const chosenModel = String(model || "").trim() || DEFAULT_MODELS[provider];

  const payloadContext = {
    focus: scrubbed.text,
    valuationBasis: baseBrief.valuationBasis,
    headline: baseBrief.headline,
    executiveSummary: baseBrief.executiveSummary,
    stockoutRescues: baseBrief.stockoutRescues.slice(0, 4),
    freightConsolidations: baseBrief.freightConsolidations,
    unusualUsageSaves: baseBrief.unusualUsageSaves,
    obsolescenceActions: baseBrief.obsolescenceActions.slice(0, 5),
    submittedPOs: Array.isArray(baseBrief.submittedPOs) ? baseBrief.submittedPOs.slice(0, 8) : [],
    submittedPoCount: baseBrief.submittedPoCount || 0,
    submittedPoLandedTotal: baseBrief.submittedPoLandedTotal || 0,
  };

  let rawText = "";
  if (provider === "anthropic") {
    const res = await fetchImpl("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-api-key": key,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model: chosenModel,
        max_tokens: 700,
        system: SYSTEM_PROMPT,
        messages: [{ role: "user", content: JSON.stringify(payloadContext) }],
      }),
    });
    if (!res.ok) {
      throw new AdvisorError("upstream_error", `Anthropic returned HTTP ${res.status}.`, 502);
    }
    const data = await res.json();
    rawText = data?.content?.[0]?.text || "";
  } else {
    const endpoint = provider === "xai"
      ? "https://api.x.ai/v1/chat/completions"
      : "https://api.openai.com/v1/chat/completions";
    const res = await fetchImpl(endpoint, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${key}`,
      },
      body: JSON.stringify({
        model: chosenModel,
        temperature: 0.2,
        max_tokens: 700,
        messages: [
          { role: "system", content: SYSTEM_PROMPT },
          { role: "user", content: JSON.stringify(payloadContext) },
        ],
      }),
    });
    if (!res.ok) {
      throw new AdvisorError("upstream_error", `${provider} returned HTTP ${res.status}.`, 502);
    }
    const data = await res.json();
    rawText = data?.choices?.[0]?.message?.content || "";
  }

  const parsed = extractJson(rawText);
  return {
    ...baseBrief,
    mode: "live",
    provider,
    model: chosenModel,
    piiRedactions: scrubbed.redactions,
    piiRedactedCount: totalRedactions(scrubbed.redactions),
    headline: typeof parsed?.headline === "string" && parsed.headline.trim() ? clip(parsed.headline.trim(), 300) : baseBrief.headline,
    executiveSummary: typeof parsed?.executiveSummary === "string" && parsed.executiveSummary.trim()
      ? clip(parsed.executiveSummary.trim(), 1500)
      : baseBrief.executiveSummary,
    operatorNotes: Array.isArray(parsed?.operatorNotes)
      ? parsed.operatorNotes.filter((n) => typeof n === "string").slice(0, 4).map((n) => clip(n.trim(), 700))
      : [],
  };
}
