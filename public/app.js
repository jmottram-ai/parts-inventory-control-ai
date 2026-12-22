import { CATALOG, VENDORS, VENDOR_BY_ID, CATEGORIES, MONTHS } from "./catalog.js";
import { DEFAULT_CONTROLS, REORDER_METHODS, evaluateCatalog } from "./reorder.js";
import { buildDefaultRules, evaluateAllVendorPOs } from "./freight.js";

const METHOD_SHORT = {
  asq: "ASQ",
  five_high: "5-High",
  seasonality: "Seasonal",
  unusual_usage: "Unusual",
};

const state = {
  controls: { ...DEFAULT_CONTROLS },
  methodOverrides: {},
  vendorRules: buildDefaultRules(VENDORS),
  fillInQuantities: {},
  selectedSku: "HYD-2092",
  filters: { category: "all", vendor: "all", status: "all", search: "", spikesOnly: false },
  sort: { key: "suggestedOrderQty", dir: "desc" },
  advisorMode: "demo",
  openRuleEditors: {},
};

const $ = (id) => document.getElementById(id);
const fmt$ = (n) => "$" + Math.round(Number(n) || 0).toLocaleString("en-US");
const fmt$2 = (n) => "$" + (Number(n) || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const statusSlug = (s) => String(s || "").toLowerCase().replace(/\s+/g, "-");
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

function initStaticControls() {
  // Method segmented buttons
  $("method-seg").innerHTML = REORDER_METHODS.map((m) =>
    `<button type="button" data-method="${m.id}" class="${state.controls.globalMethod === m.id ? "active" : ""}">${esc(m.label)}</button>`
  ).join("");

  $("method-seg").addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-method]");
    if (!btn) return;
    state.controls.globalMethod = btn.dataset.method;
    renderAll();
  });

  // Planning month
  $("ctrl-planning-month").innerHTML = MONTHS.map((m, idx) =>
    `<option value="${idx}" ${idx === state.controls.planningMonth ? "selected" : ""}>${m}</option>`
  ).join("");
  $("ctrl-planning-month").addEventListener("change", (e) => {
    state.controls.planningMonth = Number(e.target.value);
    renderAll();
  });

  // Freight-in-avg-cost toggle
  $("freight-toggle-btn").addEventListener("click", () => {
    state.controls.includeFreightInAvgCost = !state.controls.includeFreightInAvgCost;
    renderAll();
  });

  // Obsolescence slider & timing inputs
  $("ctrl-obs-months").addEventListener("input", (e) => {
    state.controls.obsolescenceMonths = Number(e.target.value);
    renderAll();
  });
  $("ctrl-slow-units").addEventListener("input", (e) => {
    state.controls.slowMoverMaxAnnualUnits = Math.max(0, Number(e.target.value) || 0);
    renderAll();
  });
  $("ctrl-lead-days").addEventListener("input", (e) => {
    state.controls.leadTimeDays = Math.max(1, Number(e.target.value) || 14);
    renderAll();
  });
  $("ctrl-review-days").addEventListener("input", (e) => {
    state.controls.reviewCycleDays = Math.max(7, Number(e.target.value) || 30);
    renderAll();
  });
  $("ctrl-safety-days").addEventListener("input", (e) => {
    state.controls.safetyStockDays = Math.max(0, Number(e.target.value) || 0);
    renderAll();
  });

  $("btn-reset-controls").addEventListener("click", () => {
    state.controls = { ...DEFAULT_CONTROLS };
    state.methodOverrides = {};
    state.vendorRules = buildDefaultRules(VENDORS);
    state.fillInQuantities = {};
    syncControlInputs();
    renderAll();
  });

  // Table filters
  $("flt-category").innerHTML = `<option value="all">All Categories</option>` +
    CATEGORIES.map((c) => `<option value="${esc(c)}">${esc(c)}</option>`).join("");
  $("flt-vendor").innerHTML = `<option value="all">All Suppliers</option>` +
    VENDORS.map((v) => `<option value="${esc(v.id)}">${esc(v.name)}</option>`).join("");

  $("flt-category").addEventListener("change", (e) => { state.filters.category = e.target.value; renderAll(); });
  $("flt-vendor").addEventListener("change", (e) => { state.filters.vendor = e.target.value; renderAll(); });
  $("flt-status").addEventListener("change", (e) => { state.filters.status = e.target.value; renderAll(); });
  $("flt-search").addEventListener("input", (e) => { state.filters.search = e.target.value.trim().toLowerCase(); renderAll(); });
  $("flt-spikes-btn").addEventListener("click", () => {
    state.filters.spikesOnly = !state.filters.spikesOnly;
    $("flt-spikes-btn").classList.toggle("active-filter", state.filters.spikesOnly);
    $("flt-spikes-btn").setAttribute("aria-pressed", String(state.filters.spikesOnly));
    renderAll();
  });

  // Column sorting
  document.querySelectorAll("th[data-sort]").forEach((th) => {
    th.addEventListener("click", () => {
      const k = th.dataset.sort;
      if (state.sort.key === k) {
        state.sort.dir = state.sort.dir === "asc" ? "desc" : "asc";
      } else {
        state.sort = { key: k, dir: typeof k === "string" && ["sku", "activeMethod", "stockStatus"].includes(k) ? "asc" : "desc" };
      }
      renderAll();
    });
  });

  // Advisor mode toggle
  $("advisor-mode-seg").addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-mode]");
    if (!btn) return;
    state.advisorMode = btn.dataset.mode;
    $("advisor-mode-seg").querySelectorAll("button").forEach((b) => b.classList.toggle("active", b.dataset.mode === state.advisorMode));
    $("byok-row").classList.toggle("hidden", state.advisorMode !== "live");
  });

  $("btn-run-advisor").addEventListener("click", runAdvisor);
}

function syncControlInputs() {
  $("ctrl-obs-months").value = state.controls.obsolescenceMonths;
  $("val-obs-months").textContent = `${state.controls.obsolescenceMonths} mo`;
  $("ctrl-slow-units").value = state.controls.slowMoverMaxAnnualUnits;
  $("ctrl-lead-days").value = state.controls.leadTimeDays;
  $("ctrl-review-days").value = state.controls.reviewCycleDays;
  $("ctrl-safety-days").value = state.controls.safetyStockDays;
  $("ctrl-planning-month").value = state.controls.planningMonth;

  $("method-seg").querySelectorAll("button").forEach((b) =>
    b.classList.toggle("active", b.dataset.method === state.controls.globalMethod)
  );

  const on = state.controls.includeFreightInAvgCost;
  $("freight-toggle-btn").classList.toggle("active", on);
  $("freight-toggle-btn").setAttribute("aria-pressed", String(on));
  $("freight-toggle-text").textContent = on
    ? "Include Freight in Avg Cost: ON (Landed)"
    : "Include Freight in Avg Cost: OFF (Base Only)";
  $("th-avg-cost").textContent = on ? "Landed Avg Cost" : "Base Avg Cost";
}

function renderKpis(summary, vendorPOs) {
  const on = state.controls.includeFreightInAvgCost;
  const freightSub = on
    ? `Base ${fmt$(summary.totalBaseInventoryValue)} + Freight ${fmt$(summary.totalFreightInventoryValue)}`
    : `Base only · ${fmt$(summary.totalFreightInventoryValue)} freight expensed separately`;

  $("kpi-strip").innerHTML = `
    <div class="kpi">
      <div class="label">Inventory Value (${on ? "Landed Avg" : "Base Avg"})</div>
      <div class="value">${fmt$(summary.totalInventoryValue)}</div>
      <div class="sub2">${freightSub}</div>
    </div>
    <div class="kpi k-obs">
      <div class="label">Obsolete $ (${state.controls.obsolescenceMonths}-Mo Window)</div>
      <div class="value">${fmt$(summary.obsoleteValue)}</div>
      <div class="sub2">${summary.obsoleteCount} SKUs (${summary.obsoletePct}%) · ${fmt$(summary.annualCarryingDrag)}/yr drag</div>
    </div>
    <div class="kpi k-risk">
      <div class="label">Stockout Risk &amp; Spikes</div>
      <div class="value">${summary.stockoutCount} urgent</div>
      <div class="sub2">${summary.orderLineCount} lines to order · ${summary.spikeSkuCount} usage spikes flagged</div>
    </div>
    <div class="kpi k-po">
      <div class="label">Net Landed PO Total</div>
      <div class="value">${fmt$(vendorPOs.totals.netLandedTotal)}</div>
      <div class="sub2">Parts ${fmt$(vendorPOs.totals.basePartSubtotal)} + Freight ${fmt$(vendorPOs.totals.freightCost)} · -${fmt$(vendorPOs.totals.totalSavings)} saved</div>
    </div>
    <div class="kpi k-turns">
      <div class="label">Blended Turns &amp; Margin</div>
      <div class="value">${summary.blendedTurns}x</div>
      <div class="sub2">${summary.weightedMarginPct}% gross margin (${on ? "Landed" : "Base"} Avg Cost)</div>
    </div>
  `;
}

function renderTable(items) {
  const f = state.filters;
  let filtered = items.filter((s) => {
    if (f.category !== "all" && s.category !== f.category) return false;
    if (f.vendor !== "all" && s.vendorId !== f.vendor) return false;
    if (f.status !== "all" && s.stockStatus !== f.status) return false;
    if (f.spikesOnly && !s.methods.unusual.hasSpike) return false;
    if (f.search && !(`${s.sku} ${s.name} ${s.category}`.toLowerCase().includes(f.search))) return false;
    return true;
  });

  const { key, dir } = state.sort;
  filtered.sort((a, b) => {
    const va = a[key];
    const vb = b[key];
    const cmp = typeof va === "string" ? va.localeCompare(vb) : (Number(va) || 0) - (Number(vb) || 0);
    return dir === "asc" ? cmp : -cmp;
  });

  document.querySelectorAll("th[data-sort]").forEach((th) => {
    th.classList.toggle("sorted", th.dataset.sort === key);
  });

  $("table-hint").textContent = `Showing ${filtered.length} of ${items.length} SKUs · Valuation: ${state.controls.includeFreightInAvgCost ? "Landed Avg Cost (freight rolled in)" : "Base Avg Cost (freight expensed separately)"}`;

  if (!filtered.length) {
    $("sku-tbody").innerHTML = `<tr><td colspan="8" class="l" style="color:var(--muted);padding:18px">No SKUs match the active filters.</td></tr>`;
    return;
  }

  $("sku-tbody").innerHTML = filtered.map((s) => {
    const sel = s.sku === state.selectedSku ? "selected" : "";
    const spikeTag = s.methods.unusual.hasSpike ? `<span class="mini-tag tag-spike">⚡ Spike</span>` : "";
    const seasonTag = s.seasonProfile !== "steady"
      ? `<span class="mini-tag tag-season">${s.seasonProfile === "winter" ? "❄ Winter" : "☀ Summer"}</span>`
      : "";
    const freightLine = state.controls.includeFreightInAvgCost
      ? `Base ${fmt$2(s.baseAvgCost)} + ${fmt$2(s.freightPerUnit)} frt`
      : `+${fmt$2(s.freightPerUnit)} frt separate`;

    return `
      <tr class="${sel}" data-sku="${esc(s.sku)}">
        <td class="l">
          <div class="sku-cell">
            <span class="sku-code">${esc(s.sku)} ${spikeTag} ${seasonTag}</span>
            <span class="sku-name">${esc(s.name)}</span>
          </div>
        </td>
        <td class="l"><span class="pill m-${esc(s.activeMethod)}">${esc(METHOD_SHORT[s.activeMethod] || s.activeMethod)}${s.isMethodOverridden ? "*" : ""}</span></td>
        <td>
          <strong>${fmt$2(s.effectiveAvgCost)}</strong>
          <span class="sub-cost">${freightLine}</span>
        </td>
        <td>${s.onHand}${s.onOrder ? ` <span class="sub-cost">+${s.onOrder} OO</span>` : ""}</td>
        <td>${s.reorderPoint} / ${s.targetStock}</td>
        <td class="${s.suggestedOrderQty > 0 ? "qty-order" : ""}">${s.suggestedOrderQty > 0 ? s.suggestedOrderQty : "—"}</td>
        <td>${s.daysOfSupply >= 999 ? "Idle" : s.daysOfSupply + "d"}</td>
        <td class="l"><span class="pill st-${statusSlug(s.stockStatus)}">${esc(s.stockStatus)}</span></td>
      </tr>
    `;
  }).join("");

  $("sku-tbody").querySelectorAll("tr[data-sku]").forEach((tr) => {
    tr.addEventListener("click", () => {
      state.selectedSku = tr.dataset.sku;
      renderAll();
    });
  });
}

function renderDetail(items) {
  const sku = items.find((s) => s.sku === state.selectedSku) || items[0];
  if (!sku) return;
  const vendor = VENDOR_BY_ID[sku.vendorId];
  const on = state.controls.includeFreightInAvgCost;

  const maxUsage = Math.max(1, ...sku.monthlyUsage);
  const spikeSet = new Set(sku.methods.unusual.spikeMonths.map((m) => m.monthIndex));

  const barsHtml = sku.monthlyUsage.map((v, idx) => {
    const h = Math.max(4, Math.round((v / maxUsage) * 66));
    const isPlan = idx === state.controls.planningMonth;
    const isSpike = spikeSet.has(idx);
    const cls = isSpike ? "spike" : (isPlan ? "plan" : "");
    return `
      <div class="bar-col" title="${MONTHS[idx]}: ${v} units">
        <span class="bar-val">${v}</span>
        <div class="bar-fill ${cls}" style="height:${h}px"></div>
        <span class="bar-lbl ${isPlan ? "plan" : ""}">${MONTHS[idx].slice(0, 1)}</span>
      </div>
    `;
  }).join("");

  const spikeNote = sku.methods.unusual.hasSpike
    ? `<div class="spike-callout">⚡ <strong>Unusual Usage Detected:</strong> ${sku.methods.unusual.spikeMonths.map((m) => `${MONTHS[m.monthIndex]} (${m.value} units)`).join(", ")} exceeded normal run-rate. Dampened demand is <strong>${sku.methods.unusual.demand}/mo</strong> vs naive ASQ <strong>${sku.methods.unusual.rawAsq}/mo</strong>${sku.unusualSavingsUnits > 0 ? ` — preventing <strong>${sku.unusualSavingsUnits} excess units (${fmt$(sku.unusualSavingsDollars)})</strong>` : ""}.</div>`
    : "";

  const methodCards = [
    { id: "asq", label: "ASQ (12-Mo Avg)", val: sku.methods.asq, sub: "Rolling 12-mo mean" },
    { id: "five_high", label: "5-High", val: sku.methods.fiveHigh, sub: "Avg of top 5 months" },
    { id: "seasonality", label: "Seasonality", val: sku.methods.seasonality.demand, sub: `${MONTHS[state.controls.planningMonth]} index: ${sku.methods.seasonality.seasonalIndex}x` },
    { id: "unusual_usage", label: "Unusual Usage", val: sku.methods.unusual.demand, sub: sku.methods.unusual.hasSpike ? "Outlier dampened" : "No spike detected" },
  ];

  $("sku-detail").innerHTML = `
    <div class="detail-top">
      <div>
        <div class="detail-sku">${esc(sku.sku)} · ${esc(sku.category)}</div>
        <div class="detail-title">${esc(sku.name)}</div>
        <div class="detail-meta">${esc(vendor?.name || sku.vendorId)} · ${sku.annualUnits} units/yr · ${sku.annualTurns}x turns · ${sku.monthsSinceLastSale === 0 ? "Active this month" : sku.monthsSinceLastSale + " mo since last sale"}</div>
      </div>
      <span class="pill st-${statusSlug(sku.stockStatus)}">${esc(sku.stockStatus)}</span>
    </div>

    <div class="detail-note">${esc(sku.notes)}</div>

    <div class="val-box">
      <h3>
        <span>Average Cost &amp; Landed Freight</span>
        <span style="color:var(--accent);text-transform:none">${on ? "Freight Capitalized" : "Freight Expensed Separately"}</span>
      </h3>
      <div class="val-grid">
        <div class="val-cell ${!on ? "active-basis" : ""}">
          <div class="vk">Base Avg Cost</div>
          <div class="vv">${fmt$2(sku.baseAvgCost)}</div>
          <div class="vs">${!on ? "Active basis" : "Excl. freight"}</div>
        </div>
        <div class="val-cell">
          <div class="vk">Freight / Unit</div>
          <div class="vv">${fmt$2(sku.freightPerUnit)}</div>
          <div class="vs">Shown separately</div>
        </div>
        <div class="val-cell ${on ? "active-basis" : ""}">
          <div class="vk">Landed Avg Cost</div>
          <div class="vv">${fmt$2(sku.landedAvgCost)}</div>
          <div class="vs">${on ? "Active basis" : "Base + Freight"}</div>
        </div>
      </div>
      <div class="val-foot">
        <span>List: <strong>${fmt$2(sku.listPrice)}</strong> · Margin: <strong>${sku.grossMarginPct}%</strong></span>
        <span>On-Hand: <strong>${fmt$(sku.inventoryValue)}</strong> (${sku.onHand} u)</span>
      </div>
    </div>

    <div class="chart-box">
      <div class="chart-head">
        <h3>12-Month Usage Curve (${MONTHS[state.controls.planningMonth]} Planning)</h3>
        <span class="hint">Min ${sku.reorderPoint} · Max ${sku.targetStock} · Order ${sku.suggestedOrderQty}</span>
      </div>
      <div class="bars">${barsHtml}</div>
      ${spikeNote}
    </div>

    <div>
      <div class="chart-head" style="margin-bottom:6px">
        <h3 style="font-size:11.5px;text-transform:uppercase;letter-spacing:.05em;color:var(--muted)">Reorder Method Comparison (Click to Override SKU)</h3>
        ${sku.isMethodOverridden ? `<button type="button" class="clear-fillins" id="btn-clear-override">Reset to Auto</button>` : `<span class="hint">Rec: ${METHOD_SHORT[sku.recommendedMethod]}</span>`}
      </div>
      <div class="methods-grid">
        ${methodCards.map((m) => `
          <div class="m-card ${sku.activeMethod === m.id ? "selected" : ""}" data-override="${m.id}">
            <div class="mk"><span>${m.label}</span>${sku.recommendedMethod === m.id ? "<span style='color:#86efac'>★</span>" : ""}</div>
            <div class="mv">${m.val} <span style="font-size:11px;font-weight:400;color:var(--muted)">/mo</span></div>
            <div class="ms">${m.sub}</div>
          </div>
        `).join("")}
      </div>
      <p class="hint" style="margin-top:6px">${esc(sku.recommendedReason)}</p>
    </div>
  `;

  $("sku-detail").querySelectorAll(".m-card[data-override]").forEach((card) => {
    card.addEventListener("click", () => {
      state.methodOverrides[sku.sku] = card.dataset.override;
      renderAll();
    });
  });
  const clr = $("btn-clear-override");
  if (clr) {
    clr.addEventListener("click", () => {
      delete state.methodOverrides[sku.sku];
      renderAll();
    });
  }
}

function renderControllerPOs(vendorPOs) {
  const t = vendorPOs.totals;
  const on = state.controls.includeFreightInAvgCost;
  $("po-totals-banner").innerHTML = `
    <span>Base Parts: <strong>${fmt$(t.basePartSubtotal)}</strong></span>
    <span>Inbound Freight: <strong>${fmt$(t.freightCost)}</strong></span>
    <span class="save">Savings: <strong>-${fmt$(t.totalSavings)}</strong></span>
    <span>Net Landed PO: <strong>${fmt$(t.netLandedTotal)}</strong></span>
    <span style="color:var(--muted)">(${on ? "Freight capitalized in Avg Cost" : `${fmt$(t.expensedFreight)} freight expensed separately`})</span>
  `;

  $("vendor-grid").innerHTML = vendorPOs.vendors.map((v) => {
    const r = v.rule;
    const isOpen = Boolean(state.openRuleEditors[v.vendorId]);
    const hasFillIns = v.lines.some((l) => l.fillInQty > 0);

    const ffLabel = !r.freeFreightEnabled
      ? "Free Freight Rule Disabled"
      : v.freeFreightUnlocked
        ? `✓ Free Freight Unlocked (saved ${fmt$(v.freightSaved)})`
        : `${fmt$(v.toFreeFreight)} away from Free Freight at ${fmt$(r.freeFreightAt)} (save ${fmt$(r.standardFreight)})`;

    const vdLabel = !r.volumeDiscountEnabled
      ? "Volume Discount Disabled"
      : v.volumeDiscountUnlocked
        ? `✓ ${r.volumeDiscountPct}% Volume Discount Unlocked (-${fmt$(v.volumeDiscountAmount)})`
        : `${fmt$(v.toVolumeDiscount)} away from ${r.volumeDiscountPct}% off at ${fmt$(r.volumeDiscountAt)}`;

    const fillInsHtml = v.fillInSuggestions.length
      ? `
        <div class="fillins">
          <div class="fillins-title">
            <span>Smart Fill-In Suggestions → ${esc(v.nextBreakTarget.label)}</span>
            ${hasFillIns ? `<button type="button" class="clear-fillins" data-clear-vendor="${esc(v.vendorId)}">Clear Fill-Ins</button>` : ""}
          </div>
          ${v.fillInSuggestions.slice(0, 2).map((s) => `
            <div class="fillin-row">
              <span><strong>${esc(s.sku)}</strong> ${esc(s.name)} <span style="color:var(--muted)">(${s.annualTurns}x turns)</span></span>
              <button type="button" class="fillin-btn" data-fill-sku="${esc(s.sku)}" data-fill-qty="${s.pullQty}">+${s.pullQty} (${fmt$(s.pullCost)})</button>
            </div>
          `).join("")}
        </div>
      `
      : (hasFillIns
        ? `<div class="fillins"><div class="fillins-title"><span>✓ Break Unlocked with Pull-Forward Fill-Ins</span><button type="button" class="clear-fillins" data-clear-vendor="${esc(v.vendorId)}">Clear Fill-Ins</button></div></div>`
        : "");

    return `
      <div class="v-card" data-vendor="${esc(v.vendorId)}">
        <div class="v-head">
          <div>
            <h3>${esc(v.vendorName)}</h3>
            <div class="v-sub">${esc(v.specialty)} · ${v.lineCount} PO lines · ${v.totalOrderUnits} units</div>
          </div>
          <span class="pill ${v.freeFreightUnlocked ? "st-healthy" : "st-order-now"}">${v.freeFreightUnlocked ? "Free Freight" : "Standard Frt"}</span>
        </div>

        <div class="v-breakdown">
          <div class="v-line"><span>Base Part Subtotal</span><strong>${fmt$2(v.basePartSubtotal)}</strong></div>
          <div class="v-line"><span>Inbound Freight (separate)</span><span class="${v.freightCost === 0 && v.basePartSubtotal > 0 ? "v-green" : "v-amber"}">${v.freightCost === 0 && v.basePartSubtotal > 0 ? "$0.00 (Free)" : fmt$2(v.freightCost)}</span></div>
          <div class="v-line"><span>Volume Discount (${r.volumeDiscountPct}%)</span><span class="${v.volumeDiscountAmount > 0 ? "v-green" : ""}">${v.volumeDiscountAmount > 0 ? "-" + fmt$2(v.volumeDiscountAmount) : "$0.00"}</span></div>
          <div class="v-line"><span>${esc(r.specialAdjustmentEnabled ? r.specialAdjustmentLabel : "Special Adjustment")}</span><span>${v.specialAdjustmentAmount === 0 ? "$0.00" : (v.specialAdjustmentAmount > 0 ? "+" : "-") + fmt$2(Math.abs(v.specialAdjustmentAmount))}</span></div>
          <div class="v-line total">
            <span>Net Landed PO Total ${on ? "(Capitalized)" : `(Cap ${fmt$2(v.capitalizedInventoryCost)} + Frt ${fmt$2(v.expensedFreight)})`}</span>
            <strong>${fmt$2(v.netLandedTotal)}</strong>
          </div>
        </div>

        <div class="prog-wrap">
          <div class="prog-item">
            <div class="prog-top"><span>${ffLabel}</span><strong>${v.freeFreightProgressPct}%</strong></div>
            <div class="prog-track"><div class="prog-fill ${v.freeFreightUnlocked ? "done" : ""}" style="width:${v.freeFreightProgressPct}%"></div></div>
          </div>
          <div class="prog-item">
            <div class="prog-top"><span>${vdLabel}</span><strong>${v.volumeDiscountProgressPct}%</strong></div>
            <div class="prog-track"><div class="prog-fill vol ${v.volumeDiscountUnlocked ? "done" : ""}" style="width:${v.volumeDiscountProgressPct}%"></div></div>
          </div>
        </div>

        ${fillInsHtml}

        <details class="rule-editor" ${isOpen ? "open" : ""} data-rule-details="${esc(v.vendorId)}">
          <summary>Edit Controller Freight &amp; Pricing Rules</summary>
          <div class="rule-form">
            <label class="chk-inline"><input type="checkbox" data-rk="freeFreightEnabled" ${r.freeFreightEnabled ? "checked" : ""} /> Enable Free Freight Threshold</label>
            <label>Free Freight At ($) <input type="number" step="100" data-rk="freeFreightAt" value="${r.freeFreightAt}" /></label>
            <label>Standard Freight ($) <input type="number" step="10" data-rk="standardFreight" value="${r.standardFreight}" /></label>

            <label class="chk-inline"><input type="checkbox" data-rk="volumeDiscountEnabled" ${r.volumeDiscountEnabled ? "checked" : ""} /> Enable Volume Discount</label>
            <label>Volume Break At ($) <input type="number" step="250" data-rk="volumeDiscountAt" value="${r.volumeDiscountAt}" /></label>
            <label>Volume Discount (%) <input type="number" step="0.5" min="0" max="40" data-rk="volumeDiscountPct" value="${r.volumeDiscountPct}" /></label>

            <label class="chk-inline"><input type="checkbox" data-rk="specialAdjustmentEnabled" ${r.specialAdjustmentEnabled ? "checked" : ""} /> Enable Special Promo / Surcharge</label>
            <label>Adjustment Label <input type="text" data-rk="specialAdjustmentLabel" value="${esc(r.specialAdjustmentLabel)}" /></label>
            <label>Type
              <select data-rk="specialAdjustmentType">
                <option value="flat" ${r.specialAdjustmentType === "flat" ? "selected" : ""}>Flat ($)</option>
                <option value="percent" ${r.specialAdjustmentType === "percent" ? "selected" : ""}>Percent (%)</option>
              </select>
            </label>
            <label>Value (- rebate / + fee) <input type="number" step="5" data-rk="specialAdjustmentValue" value="${r.specialAdjustmentValue}" /></label>
          </div>
        </details>
      </div>
    `;
  }).join("");

  // Bind Fill-In buttons
  $("vendor-grid").querySelectorAll("button[data-fill-sku]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const sku = btn.dataset.fillSku;
      const add = Number(btn.dataset.fillQty) || 1;
      state.fillInQuantities[sku] = (state.fillInQuantities[sku] || 0) + add;
      renderAll();
    });
  });

  $("vendor-grid").querySelectorAll("button[data-clear-vendor]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const vid = btn.dataset.clearVendor;
      for (const s of CATALOG) {
        if (s.vendorId === vid) delete state.fillInQuantities[s.sku];
      }
      renderAll();
    });
  });

  // Bind Controller Rule Editors
  $("vendor-grid").querySelectorAll("details[data-rule-details]").forEach((det) => {
    const vid = det.dataset.ruleDetails;
    det.addEventListener("toggle", () => {
      state.openRuleEditors[vid] = det.open;
    });
    det.querySelectorAll("[data-rk]").forEach((inp) => {
      inp.addEventListener("change", () => {
        const key = inp.dataset.rk;
        const val = inp.type === "checkbox"
          ? inp.checked
          : (inp.type === "number" ? Number(inp.value) : inp.value);
        state.vendorRules[vid] = { ...state.vendorRules[vid], [key]: val };
        renderAll();
      });
    });
  });
}

async function runAdvisor() {
  const btn = $("btn-run-advisor");
  btn.disabled = true;
  btn.textContent = "Generating Brief...";
  $("advisor-output").innerHTML = "";

  const payload = {
    mode: state.advisorMode,
    controls: state.controls,
    methodOverrides: state.methodOverrides,
    vendorRules: state.vendorRules,
    fillInQuantities: state.fillInQuantities,
    focus: $("advisor-focus").value.trim(),
  };

  if (state.advisorMode === "live") {
    payload.provider = $("byok-provider").value;
    payload.apiKey = $("byok-key").value.trim();
    payload.model = $("byok-model").value.trim();
  }

  try {
    const res = await fetch("/api/advisor", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) {
      $("advisor-output").innerHTML = `<div class="error-box">${esc(data?.error?.message || "Advisor request failed.")}</div>`;
      return;
    }

    const piiBadge = data.piiRedactedCount > 0
      ? ` <span class="pill m-unusual_usage">PII Scrubbed: ${data.piiRedactedCount}</span>`
      : "";

    $("advisor-output").innerHTML = `
      <div class="brief-banner">
        <h3>${esc(data.headline)} ${piiBadge}</h3>
        <p>${esc(data.executiveSummary)}</p>
      </div>
      <div class="brief-grid">
        <div class="b-panel">
          <h4>1. Top Stockout Rescues (${data.stockoutRescues.length})</h4>
          <ul class="b-list">
            ${data.stockoutRescues.map((r) => `<li><b>${esc(r.sku)} · ${esc(r.name)}</b> — ${esc(r.action)}</li>`).join("") || "<li>No urgent stockout rescues under current controls.</li>"}
          </ul>
        </div>
        <div class="b-panel">
          <h4>2. Freight &amp; Volume-Discount Consolidations</h4>
          <ul class="b-list">
            ${data.freightConsolidations.map((f) => `<li><b>${esc(f.vendorName)}</b> — ${esc(f.recommendation)}</li>`).join("") || "<li>No active POs to consolidate.</li>"}
          </ul>
        </div>
        <div class="b-panel">
          <h4>3. Unusual-Usage Spike Dampening (${data.unusualUsageSaves.length})</h4>
          <ul class="b-list">
            ${data.unusualUsageSaves.map((u) => `<li><b>${esc(u.sku)} · ${esc(u.name)}</b> — ${esc(u.note)}</li>`).join("")}
          </ul>
        </div>
        <div class="b-panel">
          <h4>4. Obsolete Stock Liquidation (${data.obsolescenceActions.length})</h4>
          <ul class="b-list">
            ${data.obsolescenceActions.map((o) => `<li><b>${esc(o.sku)} · ${esc(o.name)}</b> — ${esc(o.action)}</li>`).join("") || "<li>No SKUs exceed the current obsolescence window.</li>"}
          </ul>
        </div>
      </div>
    `;
  } catch (err) {
    $("advisor-output").innerHTML = `<div class="error-box">Network error: ${esc(err.message)}</div>`;
  } finally {
    btn.disabled = false;
    btn.textContent = "Generate Purchasing Brief";
  }
}

function renderAll() {
  syncControlInputs();
  const evaluation = evaluateCatalog(CATALOG, state.controls, state.methodOverrides);
  const vendorPOs = evaluateAllVendorPOs(
    VENDORS,
    evaluation.items,
    state.vendorRules,
    state.fillInQuantities,
    state.controls.includeFreightInAvgCost
  );
  renderKpis(evaluation.summary, vendorPOs);
  renderTable(evaluation.items);
  renderDetail(evaluation.items);
  renderControllerPOs(vendorPOs);
}

initStaticControls();
renderAll();
runAdvisor();
