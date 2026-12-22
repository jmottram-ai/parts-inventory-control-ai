# Parts Inventory & Controls AI

**Live Demo:** [https://parts-inventory-control-ai.apexridepartners.workers.dev](https://parts-inventory-control-ai.apexridepartners.workers.dev) · **$0 Demo Mode (no API key required)** · Optional BYOK Live AI (OpenAI, Anthropic, xAI)

An executive-grade **Aftermarket Parts Inventory Management & Controls** workbench built for heavy-equipment parts departments and controllers. Part of my **3-Pillar Aftermarket Revenue Generation Suite** ([jmottram-ai](https://github.com/jmottram-ai)).

![Parts Inventory & Controls Dashboard](docs/preview-dashboard.png)

## Why I Built This

Parts managers and controllers constantly balance three competing pressures: keeping uptime-critical wear parts on the shelf, preventing one-off rebuild spikes or slow-moving stock from tying up working capital, and capturing supplier freight and volume breaks without bloating inventory. This tool models all three in one live, zero-dependency Cloudflare Worker using 100% synthetic aftermarket parts data.

## Key Capabilities

### 1. Intelligent 4-Style Reorder Engine (`src/reorder.js`)
Switch globally between **Auto-Select** or any individual method, or click to override per SKU:
- **ASQ (Average Sales Quantity):** 12-month rolling average monthly demand — ideal for steady PM staples.
- **5-High:** Average of the 5 highest months in the trailing 12 months — protects machine uptime on lumpy/critical breakdown parts.
- **Seasonality:** Weights demand to the active planning month + upcoming month window (e.g., winter block heaters & cold-crank batteries vs. summer radiators & outer air cleaners).
- **Unusual Usage (Outlier Detection & Dampening):** Automatically detects single-month fleet overhaul / retrofit spikes and dampens the outlier so a one-off event doesn't bloat Min/Max or over-order parts.

### 2. Average Cost Valuation with Landed Freight Toggle
- Built on **weighted moving Average Cost** (the modern aftermarket parts accounting standard).
- Explicitly breaks out **Base Avg Part Cost**, **Inbound Freight / Unit** (shown separately outside base part cost), and **Landed Avg Cost** (base + freight).
- Includes a live **"Include Freight in Avg Cost: ON / OFF"** toggle so different businesses can model either capitalizing inbound freight into inventory Average Cost or expensing freight separately — recalculating Inventory Value, Obsolescence $, Gross Margin %, and Vendor PO accounting live.

### 3. Editable Obsolescence & Ordering Controls
- **Obsolescence Window (6–36 months)** + **Slow-Mover Cutoff (≤ units/yr):** Slide the cutoff live to see Obsolete SKU count, Obsolete $ at Risk, and Annual Carrying-Cost Drag (22%) recalculate immediately.
- **Ordering Controls:** Editable **Lead Time (days)**, **Review Cycle (days)**, **Safety Stock Buffer (days)**, and **Planning Month** recalculate Min (Reorder Point), Max (Target Stock), Suggested PO Qty, and Days of Supply live.

### 4. Controller Freight & Pricing Rules · Vendor PO Optimizer (`src/freight.js`)
![Controller Freight & Pricing Rules](docs/preview-controller.png)
- Configure supplier freight and volume-discount thresholds per vendor: **"Free Freight at $X"** (vs. standard freight charge), **"Volume Discount Y% at $Z"**, and optional **Special Controller Adjustments** (flat liftgate/hazmat fees or early-pay % rebates).
- Shows live progress bars, exact dollars needed to unlock the next break, and **Smart Fill-In Suggestions** — healthy, fast-turning SKUs from the same vendor you can pull forward to unlock Free Freight or Volume Discounts with zero obsolescence risk.

### 5. AI Purchasing & Inventory Control Advisor (`src/advisor.js`, `src/live.js`, `src/scrub.js`)
- **$0 Demo Mode:** Generates a deterministic, branch-manager-ready Weekly Purchasing & Obsolescence Brief (Stockout Rescues, Freight Consolidations, Unusual-Usage Spike Saves, and Obsolete Liquidation Actions).
- **BYOK Live AI Mode:** Optionally supply an OpenAI, Anthropic, or xAI key for a single PII-scrubbed call; keys are never stored or logged.

## Formulas

| Metric | Formula |
|---|---|
| **ASQ** | `sum(monthlyUsage[0..11]) / 12` |
| **5-High** | `sum(top5(monthlyUsage)) / 5` |
| **Seasonality** | `ASQ × clamp(avg(usage[m], usage[(m+1)%12]) / ASQ, 0.45, 2.25)` |
| **Unusual Usage** | Flags spike months (`val ≥ 5` and `val > 2.6×median` or `val > mean + 2σ & > 2×median`) and averages normal months |
| **Landed Avg Cost** | `baseAvgCost + freightPerUnit` (active when *Include Freight in Avg Cost* is ON; `baseAvgCost` when OFF) |
| **Reorder Point (Min)** | `ceil(dailyDemand × (leadTimeDays + safetyStockDays))` |
| **Target Stock (Max)** | `ceil(dailyDemand × (leadTimeDays + reviewCycleDays + safetyStockDays))` |

## Architecture & Local Development

- **Runtime:** Cloudflare Workers + Static Assets (`wrangler.jsonc`), zero production npm dependencies.
- **API:** `GET /api/health`, `GET|POST /api/inventory`, `POST /api/advisor`.
- **Tests:** 19 automated `node:test` unit, Worker integration, PII-scrubbing, and clean-room firewall tests.

```bash
npm install
npm test
npm run dev
npm run deploy
```

---

*100% synthetic heavy-equipment aftermarket parts catalog and fictional suppliers. MIT License.*
