const CSV_URL =
  "https://docs.google.com/spreadsheets/d/e/2PACX-1vRcG4vwMfzcXx-L1BubkjtLJbJZUcygBLJd_TNseTX-M0s9oK522gWuLf3_flyydwb6ySFgnlUozBSG/pub?output=csv";

const MONTH_PATTERN = /^(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\s+\d{4}$/;
const MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const ACCENT = "#2563eb";
const NEUTRAL = "#94a3b8";

const state = {
  longData: [],
  monthColumns: [],
  availableDates: [],
  regions: [],
  categories: [],
  subcategoriesByCategory: new Map(),
  filters: {
    fromDate: "",
    toDate: "",
    regions: [],
    category: "",
    subcategory: "",
    trendGranularity: "monthly",
    focusedRegion: null,
    breakdownMode: "category",
    drilledCategory: null,
  },
};

const els = {
  statusBanner: document.getElementById("statusBanner"),
  dashboard: document.getElementById("dashboard"),
  coverageText: document.getElementById("coverageText"),
  fromDateSelect: document.getElementById("fromDateSelect"),
  toDateSelect: document.getElementById("toDateSelect"),
  regionSelect: document.getElementById("regionSelect"),
  categorySelect: document.getElementById("categorySelect"),
  subcategorySelect: document.getElementById("subcategorySelect"),
  resetFiltersBtn: document.getElementById("resetFiltersBtn"),
  activeFilterPills: document.getElementById("activeFilterPills"),
  totalIncidentsKpi: document.getElementById("totalIncidentsKpi"),
  totalIncidentsMeta: document.getElementById("totalIncidentsMeta"),
  topRegionKpi: document.getElementById("topRegionKpi"),
  topRegionMeta: document.getElementById("topRegionMeta"),
  topCategoryKpi: document.getElementById("topCategoryKpi"),
  topCategoryMeta: document.getElementById("topCategoryMeta"),
  regionChart: document.getElementById("regionChart"),
  trendChart: document.getElementById("trendChart"),
  breakdownChart: document.getElementById("breakdownChart"),
  clearRegionFocusBtn: document.getElementById("clearRegionFocusBtn"),
  breakdownBackBtn: document.getElementById("breakdownBackBtn"),
  breakdownTitle: document.getElementById("breakdownTitle"),
  trendGranularityToggle: document.getElementById("trendGranularityToggle"),
};

document.addEventListener("DOMContentLoaded", init);

async function init() {
  bindEvents();
  showLoading();

  try {
    const rows = await fetchCsvRows(CSV_URL);
    const transformed = transformWideToLong(rows);

    if (!transformed.longData.length) {
      throw new Error("The CSV loaded successfully but did not contain usable data rows.");
    }

    hydrateState(transformed);
    populateControls();
    renderDashboard();
    showDashboard();
  } catch (error) {
    showError(error.message || "Unable to load the crime dataset.");
  }
}

function bindEvents() {
  els.fromDateSelect.addEventListener("change", () => {
    state.filters.fromDate = els.fromDateSelect.value;
    if (state.filters.toDate < state.filters.fromDate) {
      state.filters.toDate = state.filters.fromDate;
      els.toDateSelect.value = state.filters.toDate;
    }
    renderDashboard();
  });

  els.toDateSelect.addEventListener("change", () => {
    state.filters.toDate = els.toDateSelect.value;
    if (state.filters.fromDate > state.filters.toDate) {
      state.filters.fromDate = state.filters.toDate;
      els.fromDateSelect.value = state.filters.fromDate;
    }
    renderDashboard();
  });

  els.regionSelect.addEventListener("change", () => {
    state.filters.regions = Array.from(els.regionSelect.selectedOptions).map((option) => option.value);
    renderDashboard();
  });

  els.categorySelect.addEventListener("change", () => {
    state.filters.category = els.categorySelect.value;
    state.filters.subcategory = "";
    state.filters.breakdownMode = "category";
    state.filters.drilledCategory = null;
    populateSubcategories();
    renderDashboard();
  });

  els.subcategorySelect.addEventListener("change", () => {
    state.filters.subcategory = els.subcategorySelect.value;
    renderDashboard();
  });

  els.resetFiltersBtn.addEventListener("click", resetAllFilters);
  els.clearRegionFocusBtn.addEventListener("click", () => {
    state.filters.focusedRegion = null;
    renderDashboard();
  });
  els.breakdownBackBtn.addEventListener("click", () => {
    state.filters.breakdownMode = "category";
    state.filters.drilledCategory = null;
    renderDashboard();
  });

  els.trendGranularityToggle.addEventListener("click", (event) => {
    const button = event.target.closest("button[data-granularity]");
    if (!button) return;
    state.filters.trendGranularity = button.dataset.granularity;
    updateGranularityButtons();
    renderDashboard();
  });

  window.addEventListener("resize", debounce(() => {
    Plotly.Plots.resize(els.regionChart);
    Plotly.Plots.resize(els.trendChart);
    Plotly.Plots.resize(els.breakdownChart);
  }, 120));
}

async function fetchCsvRows(url) {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`Data request failed with status ${response.status}.`);
  }
  const csvText = await response.text();
  const parsed = Papa.parse(csvText, {
    header: true,
    skipEmptyLines: true,
    transformHeader: (header) => header.trim(),
  });

  if (parsed.errors?.length && !parsed.data?.length) {
    throw new Error("The CSV could not be parsed.");
  }

  return parsed.data || [];
}

function transformWideToLong(rows) {
  const longData = [];
  let monthColumns = [];

  for (const row of rows) {
    if (!monthColumns.length) {
      monthColumns = Object.keys(row).filter((key) => MONTH_PATTERN.test((key || "").trim()));
    }

    const rawKeys = Object.keys(row);
    const region = getField(row, rawKeys, [/statistical area/i, /^sa4$/i, /region/i]);
    const category = getField(row, rawKeys, [/offence category/i, /^category$/i]);
    const subcategory = getField(row, rawKeys, [/subcategory/i, /sub-category/i]);

    if (!region || !category || !subcategory) {
      continue;
    }

    for (const monthKey of monthColumns) {
      const date = parseMonthYear(monthKey);
      if (!date) continue;

      const count = toInteger(row[monthKey]);
      longData.push({
        Region: region,
        OffenceCategory: category,
        Subcategory: subcategory,
        Date: date,
        DateKey: formatMonthKey(date),
        IncidentCount: count,
      });
    }
  }

  return { longData, monthColumns };
}

function getField(row, keys, patterns) {
  const match = keys.find((key) => patterns.some((pattern) => pattern.test(key || "")));
  return cleanText(match ? row[match] : "");
}

function hydrateState({ longData, monthColumns }) {
  state.longData = longData;
  state.monthColumns = monthColumns;

  const dateMap = new Map();
  const regionSet = new Set();
  const categorySet = new Set();
  const subcategoriesByCategory = new Map();

  for (const item of longData) {
    dateMap.set(item.DateKey, item.Date);
    regionSet.add(item.Region);
    categorySet.add(item.OffenceCategory);
    if (!subcategoriesByCategory.has(item.OffenceCategory)) {
      subcategoriesByCategory.set(item.OffenceCategory, new Set());
    }
    subcategoriesByCategory.get(item.OffenceCategory).add(item.Subcategory);
  }

  state.availableDates = Array.from(dateMap.entries())
    .sort((a, b) => a[1] - b[1])
    .map(([key, date]) => ({ key, date }));
  state.regions = Array.from(regionSet).sort();
  state.categories = Array.from(categorySet).sort();
  state.subcategoriesByCategory = new Map(
    Array.from(subcategoriesByCategory.entries()).map(([category, values]) => [category, Array.from(values).sort()])
  );

  state.filters.fromDate = state.availableDates[0]?.key || "";
  state.filters.toDate = state.availableDates[state.availableDates.length - 1]?.key || "";
}

function populateControls() {
  populateDateSelect(els.fromDateSelect, state.availableDates);
  populateDateSelect(els.toDateSelect, state.availableDates);
  els.fromDateSelect.value = state.filters.fromDate;
  els.toDateSelect.value = state.filters.toDate;

  els.regionSelect.innerHTML = state.regions
    .map((region) => `<option value="${escapeHtml(region)}">${escapeHtml(region)}</option>`)
    .join("");

  els.categorySelect.innerHTML = [
    '<option value="">All categories</option>',
    ...state.categories.map((category) => `<option value="${escapeHtml(category)}">${escapeHtml(category)}</option>`),
  ].join("");

  populateSubcategories();
  updateGranularityButtons();

  const start = formatMonthLabel(state.availableDates[0]?.date);
  const end = formatMonthLabel(state.availableDates[state.availableDates.length - 1]?.date);
  els.coverageText.textContent = start && end ? `${start} to ${end}` : "Coverage unavailable";
}

function populateDateSelect(select, dates) {
  select.innerHTML = dates
    .map(({ key, date }) => `<option value="${key}">${formatMonthLabel(date)}</option>`)
    .join("");
}

function populateSubcategories() {
  const category = state.filters.category;
  const options = category ? state.subcategoriesByCategory.get(category) || [] : [];
  els.subcategorySelect.innerHTML = ['<option value="">All subcategories</option>']
    .concat(options.map((subcategory) => `<option value="${escapeHtml(subcategory)}">${escapeHtml(subcategory)}</option>`))
    .join("");
  els.subcategorySelect.disabled = !category;
  els.subcategorySelect.value = state.filters.subcategory;
}

function renderDashboard() {
  const filtered = getFilteredData();
  renderActiveFilterPills(filtered);
  renderKpis(filtered);
  renderRegionChart(filtered.baseData);
  renderTrendChart(filtered.scopedData);
  renderBreakdownChart(filtered.scopedData);
}

function getFilteredData() {
  const { fromDate, toDate, regions, category, subcategory, focusedRegion } = state.filters;
  const regionSet = new Set(regions);

  const baseData = state.longData.filter((item) => {
    if (fromDate && item.DateKey < fromDate) return false;
    if (toDate && item.DateKey > toDate) return false;
    if (regionSet.size && !regionSet.has(item.Region)) return false;
    if (category && item.OffenceCategory !== category) return false;
    if (subcategory && item.Subcategory !== subcategory) return false;
    return true;
  });

  const scopedData = focusedRegion ? baseData.filter((item) => item.Region === focusedRegion) : baseData;
  return { baseData, scopedData };
}

function renderActiveFilterPills({ baseData }) {
  const pills = [];
  pills.push(`${formatMonthLabel(parseDateKey(state.filters.fromDate))} to ${formatMonthLabel(parseDateKey(state.filters.toDate))}`);
  if (state.filters.regions.length) pills.push(`${state.filters.regions.length} region${state.filters.regions.length > 1 ? "s" : ""} selected`);
  if (state.filters.category) pills.push(state.filters.category);
  if (state.filters.subcategory) pills.push(state.filters.subcategory);
  if (state.filters.focusedRegion) pills.push(`Focused region: ${state.filters.focusedRegion}`);
  if (!baseData.length) pills.push("No matching records");

  els.activeFilterPills.innerHTML = pills.map((pill) => `<span class="pill">${escapeHtml(pill)}</span>`).join("");
}

function renderKpis({ scopedData }) {
  const totalIncidents = scopedData.reduce((sum, item) => sum + item.IncidentCount, 0);
  const regionTotals = aggregateBy(scopedData, (item) => item.Region);
  const categoryTotals = aggregateBy(scopedData, (item) => item.OffenceCategory);

  const topRegion = getTopEntry(regionTotals);
  const topCategory = getTopEntry(categoryTotals);

  els.totalIncidentsKpi.textContent = formatNumber(totalIncidents);
  els.totalIncidentsMeta.textContent = scopedData.length
    ? `${formatNumber(scopedData.length)} long-format records in view`
    : "No data in current view";
  els.topRegionKpi.textContent = topRegion?.label || "-";
  els.topRegionMeta.textContent = topRegion ? `${formatNumber(topRegion.value)} incidents` : "No data in current view";
  els.topCategoryKpi.textContent = topCategory?.label || "-";
  els.topCategoryMeta.textContent = topCategory ? `${formatNumber(topCategory.value)} incidents` : "No data in current view";
}

function renderRegionChart(data) {
  const totals = Array.from(aggregateBy(data, (item) => item.Region).entries())
    .map(([label, value]) => ({ label, value }))
    .sort((a, b) => b.value - a.value)
    .slice(0, 15);

  const hoverText = totals.map(({ label }) => buildTopOffencesHover(data, label));
  const markerColors = totals.map(({ label }) => (label === state.filters.focusedRegion ? ACCENT : NEUTRAL));

  Plotly.react(
    els.regionChart,
    [
      {
        type: "bar",
        orientation: "h",
        x: totals.map((item) => item.value),
        y: totals.map((item) => item.label),
        marker: { color: markerColors, line: { width: 0 } },
        customdata: totals.map((item) => item.label),
        hovertemplate: "%{y}<br>Total incidents: %{x:,}<br>%{text}<extra></extra>",
        text: hoverText,
      },
    ],
    {
      margin: { l: 120, r: 20, t: 10, b: 40 },
      paper_bgcolor: "transparent",
      plot_bgcolor: "transparent",
      xaxis: { title: "Incident count", gridcolor: "rgba(148,163,184,0.18)", zeroline: false },
      yaxis: { automargin: true, autorange: "reversed" },
      showlegend: false,
    },
    { responsive: true, displayModeBar: false }
  );

  els.regionChart.removeAllListeners?.("plotly_click");
  els.regionChart.on("plotly_click", (event) => {
    const region = event.points?.[0]?.customdata;
    if (!region) return;
    state.filters.focusedRegion = state.filters.focusedRegion === region ? null : region;
    renderDashboard();
  });

  els.clearRegionFocusBtn.classList.toggle("hidden", !state.filters.focusedRegion);
}

function renderTrendChart(data) {
  const granularity = state.filters.trendGranularity;
  const totals = new Map();

  for (const item of data) {
    const key = granularity === "yearly" ? String(item.Date.getFullYear()) : item.DateKey;
    totals.set(key, (totals.get(key) || 0) + item.IncidentCount);
  }

  const entries = Array.from(totals.entries()).sort((a, b) => a[0].localeCompare(b[0]));
  const xValues = entries.map(([key]) => (granularity === "yearly" ? key : parseDateKey(key)));
  const yValues = entries.map(([, value]) => value);

  Plotly.react(
    els.trendChart,
    [
      {
        type: "scatter",
        mode: "lines",
        x: xValues,
        y: yValues,
        line: { color: ACCENT, width: 3 },
        fill: "tozeroy",
        fillcolor: "rgba(37, 99, 235, 0.10)",
        hovertemplate:
          granularity === "yearly"
            ? "Year %{x}<br>Incidents: %{y:,}<extra></extra>"
            : "%{x|%b %Y}<br>Incidents: %{y:,}<extra></extra>",
      },
    ],
    {
      margin: { l: 50, r: 20, t: 10, b: 40 },
      paper_bgcolor: "transparent",
      plot_bgcolor: "transparent",
      xaxis: {
        type: granularity === "yearly" ? "category" : "date",
        gridcolor: "rgba(148,163,184,0.18)",
      },
      yaxis: { title: "Incident count", gridcolor: "rgba(148,163,184,0.18)", zeroline: false },
      showlegend: false,
    },
    { responsive: true, displayModeBar: false }
  );
}

function renderBreakdownChart(data) {
  const mode = state.filters.breakdownMode;
  const category = state.filters.drilledCategory;
  let entries;

  if (mode === "subcategory" && category) {
    entries = Array.from(
      aggregateBy(
        data.filter((item) => item.OffenceCategory === category),
        (item) => item.Subcategory
      ).entries()
    )
      .map(([label, value]) => ({ label, value }))
      .sort((a, b) => b.value - a.value);
    els.breakdownTitle.textContent = `${category} subcategories`;
  } else {
    entries = Array.from(aggregateBy(data, (item) => item.OffenceCategory).entries())
      .map(([label, value]) => ({ label, value }))
      .sort((a, b) => b.value - a.value);
    els.breakdownTitle.textContent = "Offence category mix";
  }

  Plotly.react(
    els.breakdownChart,
    [
      {
        type: "treemap",
        labels: entries.map((item) => item.label),
        parents: entries.map(() => ""),
        values: entries.map((item) => item.value),
        textinfo: "label+value",
        marker: {
          colors: entries.map((_, index) => `rgba(37, 99, 235, ${Math.max(0.35, 0.92 - index * 0.05)})`),
        },
        customdata: entries.map((item) => item.label),
        hovertemplate: "%{label}<br>Incidents: %{value:,}<extra></extra>",
        pathbar: { visible: false },
      },
    ],
    {
      margin: { l: 10, r: 10, t: 10, b: 10 },
      paper_bgcolor: "transparent",
    },
    { responsive: true, displayModeBar: false }
  );

  els.breakdownChart.removeAllListeners?.("plotly_click");
  els.breakdownChart.on("plotly_click", (event) => {
    if (state.filters.breakdownMode === "subcategory") return;
    const clickedCategory = event.points?.[0]?.customdata;
    if (!clickedCategory) return;
    state.filters.breakdownMode = "subcategory";
    state.filters.drilledCategory = clickedCategory;
    renderDashboard();
  });

  els.breakdownBackBtn.classList.toggle("hidden", state.filters.breakdownMode !== "subcategory");
}

function aggregateBy(data, keyFn) {
  const totals = new Map();
  for (const item of data) {
    const key = keyFn(item);
    totals.set(key, (totals.get(key) || 0) + item.IncidentCount);
  }
  return totals;
}

function getTopEntry(map) {
  let top = null;
  for (const [label, value] of map.entries()) {
    if (!top || value > top.value) top = { label, value };
  }
  return top;
}

function buildTopOffencesHover(data, region) {
  const offences = Array.from(
    aggregateBy(
      data.filter((item) => item.Region === region),
      (item) => item.OffenceCategory
    ).entries()
  )
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([label, value]) => `${label}: ${formatNumber(value)}`);

  return offences.length ? `Top offences<br>${offences.join("<br>")}` : "No offence detail";
}

function resetAllFilters() {
  state.filters.fromDate = state.availableDates[0]?.key || "";
  state.filters.toDate = state.availableDates[state.availableDates.length - 1]?.key || "";
  state.filters.regions = [];
  state.filters.category = "";
  state.filters.subcategory = "";
  state.filters.focusedRegion = null;
  state.filters.breakdownMode = "category";
  state.filters.drilledCategory = null;
  state.filters.trendGranularity = "monthly";

  els.fromDateSelect.value = state.filters.fromDate;
  els.toDateSelect.value = state.filters.toDate;
  Array.from(els.regionSelect.options).forEach((option) => {
    option.selected = false;
  });
  els.categorySelect.value = "";
  populateSubcategories();
  updateGranularityButtons();
  renderDashboard();
}

function updateGranularityButtons() {
  const buttons = els.trendGranularityToggle.querySelectorAll("button[data-granularity]");
  buttons.forEach((button) => {
    button.classList.toggle("active", button.dataset.granularity === state.filters.trendGranularity);
  });
}

function showLoading() {
  els.statusBanner.className = "status-banner loading";
  els.statusBanner.textContent = "Loading and transforming the published Google Sheet CSV...";
  els.dashboard.classList.add("hidden");
}

function showDashboard() {
  els.statusBanner.classList.add("hidden");
  els.dashboard.classList.remove("hidden");
}

function showError(message) {
  els.statusBanner.className = "status-banner error";
  els.statusBanner.textContent = message;
  els.dashboard.classList.add("hidden");
}

function cleanText(value) {
  return String(value ?? "").trim();
}

function toInteger(value) {
  const cleaned = cleanText(value).replace(/,/g, "");
  if (!cleaned) return 0;
  const parsed = Number.parseInt(cleaned, 10);
  return Number.isFinite(parsed) ? parsed : 0;
}

function parseMonthYear(value) {
  const trimmed = cleanText(value);
  if (!MONTH_PATTERN.test(trimmed)) return null;
  const [monthName, yearText] = trimmed.split(/\s+/);
  const monthIndex = MONTH_NAMES.indexOf(monthName);
  const year = Number.parseInt(yearText, 10);
  if (monthIndex < 0 || !Number.isFinite(year)) return null;
  return new Date(Date.UTC(year, monthIndex, 1));
}

function formatMonthKey(date) {
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
}

function parseDateKey(key) {
  if (!key) return null;
  const [year, month] = key.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, 1));
}

function formatMonthLabel(date) {
  if (!date || Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("en-AU", { month: "short", year: "numeric", timeZone: "UTC" }).format(date);
}

function formatNumber(value) {
  return new Intl.NumberFormat("en-AU").format(value || 0);
}

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/\"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function debounce(fn, wait) {
  let timeoutId;
  return (...args) => {
    window.clearTimeout(timeoutId);
    timeoutId = window.setTimeout(() => fn(...args), wait);
  };
}
