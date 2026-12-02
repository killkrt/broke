// broke mockups. Illustrative data only; numbers are plausible, not computed by the real engine.
// Routes: #/totale, #/portafoglio/<id>, #/movimenti, #/nuovo?tipo=<buy|sell|dividend|coupon|split|tax>&titolo=<id>
"use strict";

/* ---------- Theme ---------- */

const params = new URLSearchParams(location.search);
const theme =
  params.get("theme") ?? (matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark");
document.documentElement.dataset.theme = theme;

/* ---------- Formatting (Italian) ---------- */

const nf = (min, max) =>
  new Intl.NumberFormat("it-IT", {
    minimumFractionDigits: min,
    maximumFractionDigits: max,
    useGrouping: "always",
  });
const n2 = nf(2, 2);
const n0 = nf(0, 0);
const eur = (v) => `${n2.format(v)} €`;
const eur0 = (v) => `${n0.format(v)} €`;
const signed = (v, f = eur) => `${v > 0 ? "+" : v < 0 ? "−" : ""}${f(Math.abs(v))}`;
const pct = (v) => `${v > 0 ? "+" : v < 0 ? "−" : ""}${n2.format(Math.abs(v))}%`;
const qty = (v) => nf(0, 4).format(v);
const dLong = new Intl.DateTimeFormat("it-IT", { day: "numeric", month: "long", year: "numeric" });
const dShort = new Intl.DateTimeFormat("it-IT", { day: "numeric", month: "short" });
const dMonth = new Intl.DateTimeFormat("it-IT", { month: "short" });
const dMonthYear = new Intl.DateTimeFormat("it-IT", { month: "short", year: "2-digit" });
const dDay = new Intl.DateTimeFormat("it-IT", { weekday: "short", day: "numeric", month: "short" });
const dTime = new Intl.DateTimeFormat("it-IT", { hour: "2-digit", minute: "2-digit" });

function bigValue(v) {
  const [int, dec] = n2.format(v).split(",");
  return `<span class="value-big num">${int}<span class="dec">,${dec} €</span></span>`;
}

function deltaHtml(v, p, suffix = "") {
  const cls = v >= 0 ? "gain" : "loss";
  return `<span class="delta ${cls} num">${icon(v >= 0 ? "up" : "down")}${signed(v)} (${pct(p)})${suffix}</span>`;
}

/* ---------- Icons ---------- */

const ICONS = {
  overview:
    '<path d="M3 3v18h18"/><path d="m7 15 4-4 3 3 5-6"/>',
  wallet:
    '<rect x="3" y="6" width="18" height="14" rx="3"/><path d="M3 10h18"/><path d="M16 15h2"/>',
  list: '<path d="M8 6h13M8 12h13M8 18h13"/><circle cx="4" cy="6" r="1"/><circle cx="4" cy="12" r="1"/><circle cx="4" cy="18" r="1"/>',
  pie: '<path d="M21 12A9 9 0 1 1 12 3v9z"/><path d="M15 3.5A9 9 0 0 1 20.5 9H15z"/>',
  calendar:
    '<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M3 10h18M8 3v4M16 3v4"/>',
  upload: '<path d="M12 16V4m0 0-4 4m4-4 4 4"/><path d="M4 16v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3"/>',
  settings:
    '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  up: '<path d="M7 17 17 7M9 7h8v8"/>',
  down: '<path d="M7 7l10 10M17 9v8H9"/>',
  refresh: '<path d="M21 12a9 9 0 0 1-15.5 6.2L3 16"/><path d="M3 12a9 9 0 0 1 15.5-6.2L21 8"/><path d="M21 3v5h-5M3 21v-5h5"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.5"/>',
  check: '<path d="m5 12 5 5L20 7"/>',
  chevron: '<path d="m9 6 6 6-6 6"/>',
  chevronDown: '<path d="m6 9 6 6 6-6"/>',
  move: '<path d="M5 12h14m-4-4 4 4-4 4"/>',
  trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',
  bench: '<path d="M4 18 10 12l4 4 6-8"/><path d="M4 8h4"/>',
  more: '<circle cx="12" cy="5" r="1.4"/><circle cx="12" cy="12" r="1.4"/><circle cx="12" cy="19" r="1.4"/>',
  close: '<path d="M6 6l12 12M18 6 6 18"/>',
};

function icon(name) {
  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name]}</svg>`;
}

/* ---------- Data ---------- */

const NOW = new Date(2026, 10, 27, 17, 35); // last session: Friday 27 Nov 2026, 17:35 (delayed)

const ASSETS = {
  swda: { name: "iShares Core MSCI World UCITS ETF", ticker: "SWDA", isin: "IE00B4L5Y983", type: "ETF", ccy: "EUR", price: 127.17, logo: "#1f6feb", label: "iS" },
  vwce: { name: "Vanguard FTSE All-World UCITS ETF Acc", ticker: "VWCE", isin: "IE00BK5BQT80", type: "ETF", ccy: "EUR", price: 141.08, logo: "#b3123b", label: "V" },
  sgld: { name: "Invesco Physical Gold ETC", ticker: "SGLD", isin: "IE00B579F325", type: "ETC", ccy: "EUR", price: 318.4, logo: "#c48a00", label: "Au" },
  eni: { name: "Eni", ticker: "ENI", isin: "IT0003132476", type: "Azione", ccy: "EUR", price: 14.12, logo: "#e2b100", label: "ENI" },
  btp31: { name: "BTP 0,60% 01/08/2031", ticker: "BTP 31", isin: "IT0005436693", type: "Obbligazione", ccy: "EUR", price: 86.74, bond: true, logo: "#0b7a3e", label: "IT" },
  btp46: { name: "BTP 3,25% 01/09/2046", ticker: "BTP 46", isin: "IT0005083057", type: "Obbligazione", ccy: "EUR", price: 81.54, bond: true, logo: "#0b7a3e", label: "IT" },
  aapl: { name: "Apple Inc.", ticker: "AAPL", isin: "US0378331005", type: "Azione", ccy: "USD", price: 241.3, logo: "#555555", label: "A" },
  xeon: { name: "Xtrackers II EUR Overnight Rate Swap", ticker: "XEON", isin: "LU0290358497", type: "ETF", ccy: "EUR", price: 150.97, logo: "#e8582a", label: "X" },
};

const PORTFOLIOS = [
  {
    id: "lungo",
    name: "Lungo periodo",
    positions: [
      { a: "swda", q: 352, avg: 96.4 },
      { a: "vwce", q: 120, avg: 112.3 },
      { a: "sgld", q: 40, avg: 182.5 },
      { a: "eni", q: 500, avg: 14.8 },
    ],
    day: 0.0041,
    income: 590.22,
    twr: { "1A": 14.21 },
    xirr: 9.84,
  },
  {
    id: "reddito",
    name: "Reddito",
    positions: [
      { a: "btp31", q: 20000, avg: 84.1 },
      { a: "btp46", q: 10000, avg: 85.2 },
      { a: "xeon", q: 60, avg: 146.12 },
    ],
    day: 0.0012,
    income: 694.38,
    twr: { "1A": 4.02 },
    xirr: 1.12,
  },
];

for (const p of PORTFOLIOS) {
  for (const pos of p.positions) {
    const a = ASSETS[pos.a];
    const f = a.bond ? 0.01 : 1;
    pos.value = pos.q * a.price * f;
    pos.cost = pos.q * pos.avg * f;
    pos.pl = pos.value - pos.cost;
    pos.plPct = (pos.pl / pos.cost) * 100;
  }
  p.value = p.positions.reduce((s, x) => s + x.value, 0);
  p.cost = p.positions.reduce((s, x) => s + x.cost, 0);
}

function totalPortfolio() {
  const byAsset = new Map();
  for (const p of PORTFOLIOS) {
    for (const pos of p.positions) {
      const prev = byAsset.get(pos.a);
      if (prev) {
        prev.q += pos.q;
        prev.value += pos.value;
        prev.cost += pos.cost;
      } else byAsset.set(pos.a, { ...pos });
    }
  }
  const positions = [...byAsset.values()].map((x) => ({
    ...x,
    avg: x.cost / x.q / (ASSETS[x.a].bond ? 0.01 : 1),
    pl: x.value - x.cost,
    plPct: ((x.value - x.cost) / x.cost) * 100,
  }));
  return {
    id: "totale",
    name: "Totale",
    positions,
    value: PORTFOLIOS.reduce((s, p) => s + p.value, 0),
    cost: PORTFOLIOS.reduce((s, p) => s + p.cost, 0),
    day: 0.0031,
    income: 1284.6,
    xirr: 6.71,
  };
}

/* Deterministic pseudo-random series so every reload looks the same. */
function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function walk(seed, n, drift, vol, end) {
  const r = rng(seed);
  const out = [0];
  for (let i = 1; i < n; i++) {
    const g = (r() + r() + r() - 1.5) * 2;
    out.push(out[i - 1] + drift + vol * g);
  }
  const last = out[n - 1];
  return out.map((x) => end * Math.exp(x - last));
}

const DAYS = 4 * 365;
function dailyDates(n) {
  const out = [];
  for (let i = n - 1; i >= 0; i--) {
    const d = new Date(NOW);
    d.setHours(0, 0, 0, 0);
    d.setDate(d.getDate() - i);
    out.push(d);
  }
  return out;
}
const DATES = dailyDates(DAYS);

/*
 * Coherent illustrative history per portfolio: a price index (noise + trend fitted to the 1-year TWR),
 * monthly deposits buying "units" of that index, value = units × index. The Total sums values and
 * deposits; TWR is then computed with the domain.md formula, so value, deposits and returns agree.
 */
const HIST = new Map();

function history(pf) {
  if (HIST.has(pf.id)) return HIST.get(pf.id);
  let h;
  if (pf.id === "totale") {
    const parts = PORTFOLIOS.map(history);
    const V = DATES.map((_, i) => parts.reduce((s, x) => s + x.V[i], 0));
    const B = DATES.map((_, i) => parts.reduce((s, x) => s + x.B[i], 0));
    h = { V, B };
  } else {
    const r = rng(pf.id.length * 7919);
    const noise = [0];
    for (let i = 1; i < DAYS; i++) noise.push(noise[i - 1] + (r() + r() + r() - 1.5) * 2 * 0.005);
    const end = DAYS - 1;
    const cut = end - 365;
    // Last year: trend fitted to the stated 1-year TWR.
    const slope2 = (Math.log(1 + pf.twr["1A"] / 100) - (noise[end] - noise[cut])) / 365;
    // Net deposits = invested capital − income received, so that "change since start" = gain + income.
    const D = pf.cost - pf.income;
    const months = DATES.filter((d, i) => i > 0 && d.getDate() === 1).length;
    const A = DATES.map((d, i) => (i === 0 ? D * 0.5 : d.getDate() === 1 ? (D * 0.5) / months : 0));
    const build = (slope1) => {
      const lg = noise.map((x, i) => x + (i <= cut ? slope1 * (i - cut) : slope2 * (i - cut)));
      const idx = lg.map((x) => Math.exp(x - lg[end]));
      let units = 0;
      const V = idx.map((x, i) => (units += A[i] / x) * x);
      return V;
    };
    // Earlier trend found by bisection so the final value matches the positions' value.
    let lo = -0.003;
    let hi = 0.004;
    for (let k = 0; k < 60; k++) {
      const mid = (lo + hi) / 2;
      build(mid).at(-1) > pf.value ? (hi = mid) : (lo = mid);
    }
    const V = build((lo + hi) / 2);
    const B = A;
    h = { V, B };
  }
  // TWR (domain.md): r_d = (V_d − B_d − V_{d−1}) / (V_{d−1} + B_d), chained.
  const T = [1];
  for (let i = 1; i < DAYS; i++) {
    const den = h.V[i - 1] + h.B[i];
    T.push(T[i - 1] * (1 + (den ? (h.V[i] - h.B[i] - h.V[i - 1]) / den : 0)));
  }
  h.T = T;
  h.deposits = h.B.reduce((s, x) => s + x, 0);
  HIST.set(pf.id, h);
  return h;
}

function seriesFor(pf, mode) {
  const h = history(pf);
  if (mode === "value") return h.V;
  if (mode === "twr") return h.T;
  // Benchmark: tracks the portfolio's TWR with a small independent drift and noise.
  const r = rng(424242);
  let e = 0;
  return h.T.map((t) => t * Math.exp((e += (r() + r() + r() - 1.5) * 2 * 0.0018 - 0.00004)));
}

function intraday(pf) {
  const start = new Date(NOW);
  start.setHours(9, 0, 0, 0);
  const n = Math.floor((NOW - start) / 300000) + 1;
  const prevClose = pf.value / (1 + pf.day);
  const w = walk(pf.id.length * 13, n, 0, 0.0009, pf.value);
  // Bridge: starts at the previous close, ends exactly at the current value.
  const pts = w.map((x, i) => {
    const f = i / (n - 1);
    return { d: new Date(start.getTime() + i * 300000), v: prevClose + (x - w[0]) - (w[n - 1] - w[0]) * f + (pf.value - prevClose) * f };
  });
  return { pts, prevClose };
}

const HORIZONS = [
  ["1G", 1],
  ["1S", 7],
  ["1M", 30],
  ["YTD", null],
  ["1A", 365],
  ["Max", DAYS],
];

function sliceDays(h) {
  if (h === "YTD") {
    const jan1 = new Date(NOW.getFullYear(), 0, 1);
    return Math.round((NOW - jan1) / 86400000) + 1;
  }
  return HORIZONS.find((x) => x[0] === h)[1];
}

/* ---------- Charts ---------- */

function niceTicks(min, max, count = 4) {
  const span = max - min || 1;
  const step0 = span / count;
  const mag = 10 ** Math.floor(Math.log10(step0));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= step0);
  const lo = Math.floor(min / step) * step;
  const out = [];
  for (let v = lo; v <= max + step * 0.01; v += step) if (v >= min - step * 0.01) out.push(v);
  return out;
}

function lineChart(el, { points, base, format, xFormat, bench, color = "var(--chart-line)" }) {
  const W = el.clientWidth || 800;
  const H = el.clientHeight || 280;
  const padR = 64;
  const padB = 26;
  const padT = 16;
  const vals = points.map((p) => p.v).concat(bench ? bench.map((p) => p.v) : []);
  if (base !== undefined) vals.push(base);
  let min = Math.min(...vals);
  let max = Math.max(...vals);
  const m = (max - min) * 0.08 || 1;
  min -= m;
  max += m;
  const x = (i) => 16 + (i / (points.length - 1)) * (W - padR - 16);
  const y = (v) => padT + (1 - (v - min) / (max - min)) * (H - padT - padB);
  const path = (pts) => pts.map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(p.v).toFixed(1)}`).join("");
  const ticks = niceTicks(min, max);
  const gid = `g${Math.random().toString(36).slice(2)}`;
  const xt = [0, 0.25, 0.5, 0.75, 1].map((f) => Math.round(f * (points.length - 1)));
  el.innerHTML = `
  <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Grafico">
    <defs><linearGradient id="${gid}" x1="0" x2="0" y1="0" y2="1">
      <stop offset="0" stop-color="var(--chart-fill-top)"/><stop offset="1" stop-color="var(--chart-fill-top)" stop-opacity="0"/>
    </linearGradient></defs>
    ${ticks.map((t) => `<line x1="16" x2="${W - padR}" y1="${y(t)}" y2="${y(t)}" stroke="var(--chart-grid)"/><text x="${W - padR + 10}" y="${y(t) + 4}" font-size="11" fill="var(--text-3)" class="num">${format(t, true)}</text>`).join("")}
    ${base !== undefined ? `<line x1="16" x2="${W - padR}" y1="${y(base)}" y2="${y(base)}" stroke="var(--text-3)" stroke-dasharray="2 4"/>` : ""}
    <path d="${path(points)}L${x(points.length - 1)},${H - padB}L16,${H - padB}Z" fill="url(#${gid})"/>
    ${bench ? `<path d="${path(bench)}" fill="none" stroke="var(--bench)" stroke-width="1.6" stroke-dasharray="5 4"/>` : ""}
    <path d="${path(points)}" fill="none" stroke="${color}" stroke-width="2" stroke-linejoin="round"/>
    ${xt.map((i) => `<text x="${x(i)}" y="${H - 6}" font-size="11" fill="var(--text-3)" text-anchor="${i === 0 ? "start" : i === points.length - 1 ? "end" : "middle"}">${xFormat(points[i].d)}</text>`).join("")}
    <g class="cross" opacity="0"><line y1="${padT}" y2="${H - padB}" stroke="var(--text-3)"/><circle r="4.5" fill="${color}" stroke="var(--surface)" stroke-width="2"/></g>
    <circle cx="${x(points.length - 1)}" cy="${y(points.at(-1).v)}" r="4" fill="${color}"/>
  </svg>
  <div class="chart-tip num"></div>`;
  const svg = el.querySelector("svg");
  const cross = svg.querySelector(".cross");
  const tip = el.querySelector(".chart-tip");
  const move = (clientX) => {
    const r = svg.getBoundingClientRect();
    const px = ((clientX - r.left) / r.width) * W;
    const i = Math.max(0, Math.min(points.length - 1, Math.round(((px - 16) / (W - padR - 16)) * (points.length - 1))));
    const p = points[i];
    cross.setAttribute("opacity", "1");
    cross.querySelector("line").setAttribute("x1", x(i));
    cross.querySelector("line").setAttribute("x2", x(i));
    cross.querySelector("circle").setAttribute("cx", x(i));
    cross.querySelector("circle").setAttribute("cy", y(p.v));
    tip.style.left = `${(x(i) / W) * 100}%`;
    tip.style.opacity = "1";
    tip.innerHTML = `<b>${format(p.v)}</b>${bench ? ` · <span style="color:var(--bench)">${format(bench[i].v)}</span>` : ""}<br><span class="faint">${xFormat(p.d, true)}</span>`;
  };
  svg.addEventListener("pointermove", (e) => move(e.clientX));
  svg.addEventListener("pointerleave", () => {
    cross.setAttribute("opacity", "0");
    tip.style.opacity = "0";
  });
}

function barChart(el, { bars, xFormat }) {
  const W = el.clientWidth || 800;
  const H = el.clientHeight || 280;
  const padR = 64;
  const padB = 26;
  const padT = 16;
  const vals = bars.map((b) => b.v);
  const min = Math.min(0, ...vals) * 1.1;
  const max = Math.max(0, ...vals) * 1.1;
  const y = (v) => padT + (1 - (v - min) / (max - min)) * (H - padT - padB);
  const bw = (W - padR - 16) / bars.length;
  const ticks = niceTicks(min, max);
  el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Variazioni per periodo">
    ${ticks.map((t) => `<line x1="16" x2="${W - padR}" y1="${y(t)}" y2="${y(t)}" stroke="var(--chart-grid)"/><text x="${W - padR + 10}" y="${y(t) + 4}" font-size="11" fill="var(--text-3)">${signed(t, (v) => `${n0.format(v)} €`)}</text>`).join("")}
    <line x1="16" x2="${W - padR}" y1="${y(0)}" y2="${y(0)}" stroke="var(--text-3)"/>
    ${bars.map((b, i) => `<rect x="${16 + i * bw + bw * 0.18}" width="${bw * 0.64}" y="${Math.min(y(0), y(b.v))}" height="${Math.max(1, Math.abs(y(b.v) - y(0)))}" rx="3" fill="${b.v >= 0 ? "var(--gain)" : "var(--loss)"}"><title>${xFormat(b.d)}: ${signed(b.v)}</title></rect>`).join("")}
    ${bars.map((b, i) => (i % Math.ceil(bars.length / 6) === 0 ? `<text x="${16 + i * bw + bw / 2}" y="${H - 6}" font-size="11" fill="var(--text-3)" text-anchor="middle">${xFormat(b.d)}</text>` : "")).join("")}
  </svg>`;
}

function donut(segments, size = 180) {
  const r = size / 2 - 12;
  const c = 2 * Math.PI * r;
  let off = 0;
  const total = segments.reduce((s, x) => s + x.v, 0);
  const gap = 4;
  const arcs = segments
    .map((s, i) => {
      const len = (s.v / total) * c;
      const a = `<circle r="${r}" cx="${size / 2}" cy="${size / 2}" fill="none" stroke="var(--series-${(i % 6) + 1})" stroke-width="14" stroke-linecap="round" stroke-dasharray="${Math.max(0.1, len - gap)} ${c}" stroke-dashoffset="${-off}" transform="rotate(-90 ${size / 2} ${size / 2})"/>`;
      off += len;
      return a;
    })
    .join("");
  return `<svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" aria-hidden="true">${arcs}</svg>`;
}

/* ---------- Shell ---------- */

function navLinks(route) {
  const pfLinks = PORTFOLIOS.map(
    (p) =>
      `<a class="nav-item nav-sub" href="#/portafoglio/${p.id}" ${route === `pf:${p.id}` ? 'aria-current="page"' : ""}>${p.name}</a>`,
  ).join("");
  const item = (href, ic, label, key) =>
    `<a class="nav-item" href="${href}" ${route === key ? 'aria-current="page"' : ""}>${icon(ic)}${label}</a>`;
  return `
    <div class="logo">broke</div>
    ${item("#/totale", "overview", "Totale", "totale")}
    ${item("#/portafoglio/lungo", "wallet", "Portafogli", "pf")}
    ${pfLinks}
    ${item("#/movimenti", "list", "Movimenti", "movimenti")}
    ${item("#/totale", "pie", "Allocazione", "alloc")}
    ${item("#/totale", "calendar", "Calendario", "cal")}
    <div class="nav-section">Strumenti</div>
    ${item("#/movimenti", "upload", "Importa CSV", "import")}
    <div class="sidebar-foot">${item("#/totale", "settings", "Impostazioni", "settings")}</div>`;
}

function tabbar(route) {
  const t = (href, ic, label, keys) =>
    `<a href="${href}" ${keys.includes(route.split(":")[0]) ? 'aria-current="page"' : ""}>${icon(ic)}<span>${label}</span></a>`;
  return `
    ${t("#/totale", "overview", "Portafogli", ["totale", "pf"])}
    ${t("#/movimenti", "list", "Movimenti", ["movimenti", "nuovo"])}
    ${t("#/totale", "pie", "Analisi", ["alloc"])}
    ${t("#/totale", "settings", "Impostazioni", ["settings"])}`;
}

function shell(route, title, actions, body) {
  return `
  <div class="shell">
    <nav class="sidebar" aria-label="Navigazione">${navLinks(route)}</nav>
    <div class="main">
      <header class="topbar">
        <h1>${title}</h1>
        <div class="spacer"></div>
        <div class="search">${icon("search")}<span>Cerca titolo, ISIN…</span></div>
        ${actions}
      </header>
      ${body}
    </div>
    <nav class="tabbar" aria-label="Navigazione">${tabbar(route)}</nav>
    ${route.startsWith("nuovo") ? "" : `<button class="fab" aria-label="Nuovo movimento" onclick="location.hash='#/nuovo?tipo=buy'">${icon("plus")}</button>`}
  </div>`;
}

/* ---------- Portfolio / Total view ---------- */

const state = { horizon: "1A", chart: "value", alloc: "type" };

function portfolioTabs(current) {
  const tabs = [{ id: "totale", name: "Totale" }, ...PORTFOLIOS];
  return `<nav class="tabs" aria-label="Portafogli">${tabs
    .map(
      (p) =>
        `<a href="${p.id === "totale" ? "#/totale" : `#/portafoglio/${p.id}`}" ${p.id === current ? 'aria-current="page"' : ""}>${p.name}</a>`,
    )
    .join("")}</nav>`;
}

function horizonChange(pf, h) {
  if (h === "1G") return { v: pf.value - pf.value / (1 + pf.day), p: pf.day * 100, twr: pf.day * 100, label: "ultima seduta" };
  const label = { "1S": "settimana", "1M": "mese", YTD: "da inizio anno", "1A": "ultimo anno", Max: "dall'inizio" }[h];
  const { V, B, T } = history(pf);
  const n = Math.min(sliceDays(h), DAYS - 1);
  const s0 = h === "Max" ? 0 : DAYS - 1 - n;
  // Change per period (domain.md): V_e − V_s − deposits in (s, e]; Max starts before the first deposit.
  const deposits = B.slice(h === "Max" ? 0 : s0 + 1).reduce((s, x) => s + x, 0);
  const v = V.at(-1) - (h === "Max" ? 0 : V[s0]) - deposits;
  const twr = (T.at(-1) / T[s0] - 1) * 100;
  return { v, p: twr, twr, label };
}

function viewPortfolio(pf, route) {
  const gain = pf.value - pf.cost;
  const gainPct = (gain / pf.cost) * 100;
  const ch = horizonChange(pf, state.horizon);
  const twr = ch.twr;
  const xirrShown = state.horizon === "1A" || state.horizon === "Max";
  const isTotal = pf.id === "totale";
  const latentTax = pf.positions.reduce((s, x) => s + Math.max(0, x.pl) * (ASSETS[x.a].bond ? 0.125 : 0.26), 0);

  const head = `
  <section class="card" aria-label="Valore">
    <div class="headline">
      <div>
        <div class="muted" style="margin-bottom:8px">Valore attuale</div>
        ${bigValue(pf.value)}
        <div style="margin-top:10px">${deltaHtml(ch.v, ch.p, ` <span class="faint">· ${ch.label}</span>`)}</div>
        <div class="faint" style="font-size:12px;margin-top:4px">Variazione al netto dei depositi</div>
      </div>
      <div>
        <div class="muted" style="margin-bottom:8px">Capitale investito</div>
        <div class="num" style="font-size:28px;font-weight:500;letter-spacing:-0.02em">${eur(pf.cost)}</div>
        <div class="faint" style="margin-top:10px;font-size:13px">Depositi netti <span class="num">${eur0(history(pf).deposits)}</span></div>
      </div>
      <div style="flex:1"></div>
      <div class="updated hide-phone"><span class="dot"></span>Aggiornato ${dDay.format(NOW)}, ${dTime.format(NOW)} · ritardo ~15 min</div>
    </div>
    <div class="kpis">
      <div><div class="kpi-label">Guadagno/perdita</div><div class="kpi-value num ${gain >= 0 ? "gain" : "loss"}">${signed(gain)}</div><div class="kpi-sub num">${pct(gainPct)} sul capitale investito</div></div>
      <div><div class="kpi-label">Rendimento TWR ${icon("info")}</div><div class="kpi-value num ${twr >= 0 ? "gain" : "loss"}">${pct(twr)}</div><div class="kpi-sub">orizzonte ${state.horizon}</div></div>
      <div><div class="kpi-label">Rendimento annuo personale ${icon("info")}</div><div class="kpi-value num">${xirrShown ? pct(pf.xirr) : "—"}</div><div class="kpi-sub">${xirrShown ? "XIRR, annualizzato" : "solo da 1 anno in su"}</div></div>
      <div><div class="kpi-label">Cedole e dividendi</div><div class="kpi-value num">${eur(pf.income)}</div><div class="kpi-sub">netti, incassati nel 2026</div></div>
    </div>
    <div class="updated show-phone" style="margin-top:12px"><span class="dot"></span>Aggiornato ${dTime.format(NOW)} · ritardo ~15 min</div>
  </section>`;

  const chartCard = `
  <section class="card" aria-label="Grafico">
    <div class="card-head">
      <div class="segmented" role="group" aria-label="Tipo di grafico">
        ${[["value", "Valore"], ["twr", "Rendimento"], ["bars", "Variazioni"]].map(([k, l]) => `<button data-chart="${k}" aria-pressed="${state.chart === k}">${l}</button>`).join("")}
      </div>
      <div class="spacer"></div>
      ${state.chart === "twr" ? `<button class="btn btn-ghost hide-phone">${icon("bench")}MSCI World</button>` : `<button class="btn btn-ghost hide-phone">${icon("plus")}Confronta</button>`}
    </div>
    <div class="chart-wrap" id="chart"></div>
    <div class="chart-foot">
      <div class="segmented" role="group" aria-label="Orizzonte">
        ${HORIZONS.map(([h]) => `<button data-h="${h}" aria-pressed="${state.horizon === h}">${h}</button>`).join("")}
        <button aria-label="Periodo personalizzato">${icon("calendar").replace('stroke-width="2"', 'stroke-width="2" width="16" height="16"')}</button>
      </div>
      <div class="spacer" style="flex:1"></div>
      ${state.chart === "twr" ? `<span class="legend"><i style="background:var(--chart-line)"></i>${pf.name}</span><span class="legend"><i style="background:var(--bench)"></i>MSCI World (benchmark)</span>` : ""}
    </div>
  </section>`;

  const rows = pf.positions
    .slice()
    .sort((a, b) => b.value - a.value)
    .map((x) => {
      const a = ASSETS[x.a];
      const priceTxt = a.bond ? `${n2.format(a.price)}%` : eur(a.price);
      const avgTxt = a.bond ? `${n2.format(x.avg)}%` : eur(x.avg);
      const qtyTxt = a.bond ? `nom. ${n0.format(x.q)}` : `×${qty(x.q)}`;
      return `<tr>
        <td class="grow"><div class="asset"><div class="asset-logo" style="background:${a.logo}">${a.label}</div><div style="min-width:0"><div class="asset-name">${a.name}</div><div class="asset-meta">${a.ticker}<span class="chip num">${qtyTxt}</span>${a.ccy !== "EUR" ? `<span class="chip">${a.ccy}</span>` : ""}</div></div></div></td>
        <td class="hide-phone"><div class="two num"><span>${eur(x.cost)}</span><span>${avgTxt}</span></div></td>
        <td><div class="two num"><span>${eur(x.value)}</span><span>${priceTxt}</span></div><div class="two num show-phone" style="margin-top:2px">${deltaHtml(x.pl, x.plPct)}</div></td>
        <td class="hide-phone"><div class="two num ${x.pl >= 0 ? "gain" : "loss"}"><span>${signed(x.pl)}</span><span class="delta ${x.pl >= 0 ? "gain" : "loss"}" style="justify-content:flex-end">${icon(x.pl >= 0 ? "up" : "down")}${pct(x.plPct)}</span></div></td>
      </tr>`;
    })
    .join("");

  const positionsCard = `
  <section class="card phone-list" aria-label="Posizioni">
    <div class="card-head"><h2>Posizioni</h2><span class="chip">${pf.positions.length}</span><div class="spacer"></div><a class="btn btn-primary hide-phone" href="#/nuovo?tipo=buy">${icon("plus")}Nuovo movimento</a></div>
    <table class="table">
      <thead><tr><th>Titolo</th><th class="hide-phone">Carico · prezzo medio</th><th>Valore · prezzo</th><th class="hide-phone">Guadagno/perdita</th></tr></thead>
      <tbody>${rows}</tbody>
    </table>
  </section>`;

  const allocGroups = {
    type: groupBy(pf.positions, (x) => ({ ETF: "ETF", ETC: "ETC/ETN", Azione: "Azioni", Obbligazione: "Obbligazioni" })[ASSETS[x.a].type]),
    ccy: groupBy(pf.positions, (x) => ASSETS[x.a].ccy),
    sec: groupBy(pf.positions, (x) => ASSETS[x.a].ticker),
  }[state.alloc];

  const allocCard = `
  <section class="card" aria-label="Allocazione">
    <div class="card-head"><h2>Allocazione</h2><div class="spacer"></div><a class="icon-btn" href="#/totale" aria-label="Apri allocazione">${icon("chevron")}</a></div>
    <div class="segmented" role="group" aria-label="Raggruppa per">
      ${[["type", "Tipo"], ["ccy", "Valuta"], ["sec", "Titolo"]].map(([k, l]) => `<button data-alloc="${k}" aria-pressed="${state.alloc === k}">${l}</button>`).join("")}
    </div>
    <div class="donut-wrap">${donut(allocGroups)}<div class="donut-center"><div class="faint" style="font-size:12px">${allocGroups.length} gruppi</div><div class="num" style="font-weight:500">${eur0(pf.value)}</div></div></div>
    <div class="alloc-list">${allocGroups.map((g, i) => `<div class="alloc-row"><i style="background:var(--series-${(i % 6) + 1})"></i><span>${g.k}</span><span class="num muted">${eur0(g.v)}</span><span class="num" style="min-width:56px;text-align:right">${n2.format((g.v / pf.value) * 100)}%</span></div>`).join("")}</div>
  </section>`;

  const showBonds = isTotal || pf.id === "reddito";
  const showDivs = isTotal || pf.id === "lungo";
  const calRows = [
    showDivs && { d: new Date(2026, 11, 9), t: "Dividendo atteso · ENI", v: 116.0, est: true },
    showBonds && { d: new Date(2027, 1, 1), t: "Cedola · BTP 0,60% 2031", v: 52.5 },
    showBonds && { d: new Date(2027, 2, 1), t: "Cedola · BTP 3,25% 2046", v: 142.19 },
    showDivs && { d: new Date(2027, 2, 18), t: "Dividendo atteso · ENI", v: 116.0, est: true },
  ].filter(Boolean);
  const calCard = `
  <section class="card" aria-label="Prossimi incassi">
    <div class="card-head"><h2>Prossimi incassi</h2><div class="spacer"></div><a class="icon-btn" href="#/totale" aria-label="Apri calendario">${icon("chevron")}</a></div>
    <div class="list">${calRows.map((r) => `<div class="list-row"><div class="date-badge"><b class="num">${r.d.getDate()}</b><small>${dMonth.format(r.d)}</small></div><div style="flex:1;min-width:0"><div style="font-weight:500">${r.t}</div>${r.est ? '<span class="estimate-tag">≈ stima</span>' : '<span class="faint" style="font-size:12px">netto ritenuta 12,5%</span>'}</div><div class="num">${r.est ? "≈ " : ""}${eur(r.v)}</div></div>`).join("")}</div>
    <div class="faint" style="font-size:13px;margin-top:8px">Incassato nel 2026: <span class="num" style="color:var(--text)">${eur(pf.income)}</span></div>
  </section>`;

  const taxCard = `
  <section class="card" aria-label="Tasse latenti">
    <div class="card-head"><h2>Tasse latenti</h2><span class="estimate-tag">stima</span></div>
    <div class="estimate">
      <div class="num" style="font-size:24px;font-weight:500">≈ ${eur(latentTax)}</div>
      <div class="faint" style="font-size:13px;margin-top:4px">Se vendessi oggi le posizioni in guadagno: 26%, 12,5% sui titoli di Stato. Le perdite non sono compensate. Non sostituisce il calcolo del broker.</div>
    </div>
  </section>`;

  const pfCards = isTotal
    ? `<section class="card"><div class="card-head"><h2>Portafogli</h2><span class="chip">${PORTFOLIOS.length}</span><div class="spacer"></div><button class="btn btn-ghost">${icon("plus")}Nuovo portafoglio</button></div>
      <div class="pf-cards">${PORTFOLIOS.map((p) => `<a class="pf-card" href="#/portafoglio/${p.id}"><span class="muted">${p.name}</span><span class="v num">${eur(p.value)}</span>${deltaHtml(p.value - p.cost, ((p.value - p.cost) / p.cost) * 100)}<span class="faint" style="font-size:12px">${p.positions.length} titoli</span></a>`).join("")}</div></section>`
    : "";

  const actions = `<button class="icon-btn hide-phone" aria-label="Aggiorna prezzi">${icon("refresh")}</button><a class="btn btn-primary hide-phone" href="#/nuovo?tipo=buy">${icon("plus")}Movimento</a>`;
  const body = `${portfolioTabs(pf.id)}
    <div class="grid">
      <div class="col">${head}${chartCard}${pfCards}${positionsCard}</div>
      <div class="col side-cards">${allocCard}${calCard}${taxCard}</div>
    </div>`;
  return { html: shell(route, isTotal ? "Totale" : pf.name, actions, body), after: () => drawChart(pf) };
}

function groupBy(positions, keyFn) {
  const m = new Map();
  for (const x of positions) m.set(keyFn(x), (m.get(keyFn(x)) ?? 0) + x.value);
  return [...m.entries()].map(([k, v]) => ({ k, v })).sort((a, b) => b.v - a.v);
}

function drawChart(pf) {
  const el = document.getElementById("chart");
  if (!el) return;
  const h = state.horizon;
  if (state.chart === "bars") {
    const { V, B } = history(pf);
    const n = h === "1G" ? 30 : Math.min(Math.max(sliceDays(h), 14), DAYS - 1);
    // change_d = V_d − V_{d−1} − B_d (domain.md); no withdrawals or income in the mock history.
    const daily = [];
    for (let i = DAYS - n; i < DAYS; i++) daily.push({ d: DATES[i], v: V[i] - V[i - 1] - B[i] });
    let bars = daily;
    let xf = (d) => dShort.format(d);
    if (n > 120) {
      const byMonth = new Map();
      for (const b of daily) {
        const k = `${b.d.getFullYear()}-${b.d.getMonth()}`;
        const e = byMonth.get(k) ?? { d: new Date(b.d.getFullYear(), b.d.getMonth(), 1), v: 0 };
        e.v += b.v;
        byMonth.set(k, e);
      }
      bars = [...byMonth.values()];
      xf = (d) => dMonthYear.format(d);
    } else if (n > 31) {
      const weeks = [];
      for (let i = 0; i < daily.length; i += 7) weeks.push({ d: daily[i].d, v: daily.slice(i, i + 7).reduce((s, b) => s + b.v, 0) });
      bars = weeks;
    }
    barChart(el, { bars, xFormat: xf });
    return;
  }
  if (h === "1G") {
    const { pts, prevClose } = intraday(pf);
    lineChart(el, {
      points: pts,
      base: prevClose,
      format: (v, axis) => (axis ? `${n0.format(v)}` : eur(v)),
      xFormat: (d) => dTime.format(d),
    });
    return;
  }
  const n = sliceDays(h);
  const dates = DATES.slice(-n);
  const xFormat = (d, long) => (long ? dLong.format(d) : n > 400 ? dMonthYear.format(d) : n > 40 ? dMonth.format(d) : dShort.format(d));
  if (state.chart === "twr") {
    const t = seriesFor(pf, "twr").slice(-n);
    const b = seriesFor(pf, "bench").slice(-n);
    const pts = t.map((v, i) => ({ d: dates[i], v: (v / t[0] - 1) * 100 }));
    const bench = b.map((v, i) => ({ d: dates[i], v: (v / b[0] - 1) * 100 }));
    lineChart(el, { points: pts, bench, base: 0, format: (v) => pct(v), xFormat });
    return;
  }
  const s = seriesFor(pf, "value").slice(-n);
  lineChart(el, {
    points: s.map((v, i) => ({ d: dates[i], v })),
    base: s[0],
    format: (v, axis) => (axis ? `${n0.format(Math.round(v / 1000))}k` : eur(v)),
    xFormat,
  });
}

/* ---------- Transactions ---------- */

const TX = [
  { id: 1, d: new Date(2026, 10, 27), t: "buy", a: "swda", q: 10, p: 126.9, fee: 1.5, pf: "lungo", br: "Directa" },
  { id: 2, d: new Date(2026, 10, 27), t: "buy", a: "vwce", q: 5, p: 140.7, fee: 1.5, pf: "lungo", br: "Directa" },
  { id: 3, d: new Date(2026, 10, 20), t: "tax", a: null, amount: -34.2, kind: "Bollo", pf: "lungo", br: "Directa" },
  { id: 4, d: new Date(2026, 10, 18), t: "dividend", a: "eni", gross: 125.0, wh: 32.5, pf: "lungo", br: "Directa" },
  { id: 5, d: new Date(2026, 8, 1), t: "coupon", a: "btp46", gross: 162.5, wh: 20.31, pf: "reddito", br: "Directa" },
  { id: 6, d: new Date(2026, 7, 3), t: "coupon", a: "btp31", gross: 60.0, wh: 7.5, pf: "reddito", br: "Directa" },
  { id: 7, d: new Date(2026, 6, 14), t: "sell", a: "eni", q: 100, p: 15.02, fee: 1.5, pf: "lungo", br: "Fineco" },
  { id: 8, d: new Date(2026, 5, 2), t: "buy", a: "btp31", q: 5000, p: 84.6, fee: 2.5, acc: 4.11, pf: "reddito", br: "Directa" },
  { id: 9, d: new Date(2026, 4, 12), t: "buy", a: "xeon", q: 20, p: 148.3, fee: 1.5, pf: "reddito", br: "Fineco" },
];

const TX_TYPES = {
  buy: { l: "Acquisto", c: "var(--series-2)" },
  sell: { l: "Vendita", c: "var(--series-4)" },
  dividend: { l: "Dividendo", c: "var(--gain)" },
  coupon: { l: "Cedola", c: "var(--gain)" },
  split: { l: "Frazionamento", c: "var(--text-3)" },
  tax: { l: "Tassa", c: "var(--loss)" },
};

const txSel = new Set([1, 2]);

function txAmount(tx) {
  const a = tx.a && ASSETS[tx.a];
  if (tx.t === "buy") return -(tx.q * tx.p * (a.bond ? 0.01 : 1) + tx.fee + (tx.acc ?? 0));
  if (tx.t === "sell") return tx.q * tx.p * (a.bond ? 0.01 : 1) - tx.fee;
  if (tx.t === "dividend" || tx.t === "coupon") return tx.gross - tx.wh;
  return tx.amount ?? 0;
}

function viewTransactions(route) {
  const byDay = new Map();
  for (const tx of TX) {
    const k = tx.d.toDateString();
    if (!byDay.has(k)) byDay.set(k, []);
    byDay.get(k).push(tx);
  }
  const row = (tx) => {
    const a = tx.a && ASSETS[tx.a];
    const sel = txSel.has(tx.id);
    const detail =
      tx.t === "buy" || tx.t === "sell"
        ? a.bond
          ? `nom. ${n0.format(tx.q)} @ ${n2.format(tx.p)}%`
          : `${qty(tx.q)} × ${eur(tx.p)}`
        : tx.t === "tax"
          ? tx.kind
          : `lordo ${eur(tx.gross)} · ritenuta ${eur(tx.wh)}`;
    const amt = txAmount(tx);
    return `<tr class="${sel ? "selected" : ""}" data-tx="${tx.id}">
      <td style="width:34px"><span class="check" role="checkbox" aria-checked="${sel}" tabindex="0" data-sel="${tx.id}">${sel ? icon("check") : ""}</span></td>
      <td class="grow" style="text-align:left"><div class="asset">${a ? `<div class="asset-logo" style="background:${a.logo};width:32px;height:32px;font-size:10px">${a.label}</div>` : `<div class="asset-logo" style="background:var(--surface-3);color:var(--text-2);width:32px;height:32px">€</div>`}<div style="min-width:0"><div class="asset-name" style="font-weight:500">${a ? a.name : "Imposta di bollo"}</div><div class="asset-meta"><span class="tx-type"><i style="background:${TX_TYPES[tx.t].c}"></i>${TX_TYPES[tx.t].l}</span><span class="num show-phone show-tablet">· ${detail}</span></div></div></div></td>
      <td class="hide-phone hide-tablet num muted">${detail}</td>
      <td class="hide-phone hide-tablet"><span class="chip">${PORTFOLIOS.find((p) => p.id === tx.pf).name}</span></td>
      <td class="hide-phone hide-tablet"><span class="chip">${tx.br}</span></td>
      <td class="num" style="font-weight:500">${amt > 0 ? `<span class="gain">${signed(amt)}</span>` : signed(amt)}</td>
    </tr>`;
  };
  const groups = [...byDay.values()]
    .map(
      (txs) =>
        `<tr><td colspan="6" style="border:0;text-align:left;padding:0"><div class="day-head">${dLong.format(txs[0].d)}</div></td></tr>${txs.map(row).join("")}`,
    )
    .join("");
  const bar = txSel.size
    ? `<div class="action-bar" role="toolbar" aria-label="Azioni sui movimenti selezionati">
        <b class="num">${txSel.size}</b><span>selezionati</span><div style="flex:1"></div>
        <button class="btn btn-primary">${icon("move")}Sposta in…</button>
        <button class="btn hide-phone">${icon("trash")}Elimina</button>
        <button class="icon-btn" aria-label="Annulla selezione" data-clear>${icon("close")}</button>
      </div>`
    : "";
  const body = `
    <div class="filters">
      <button class="select">Portafoglio <b>Tutti</b>${icon("chevronDown").replace("<svg", '<svg width="14" height="14"')}</button>
      <button class="select">Titolo <b>Tutti</b>${icon("chevronDown").replace("<svg", '<svg width="14" height="14"')}</button>
      <button class="select">Tipo <b>Tutti</b>${icon("chevronDown").replace("<svg", '<svg width="14" height="14"')}</button>
      <button class="select">Broker <b>Tutti</b>${icon("chevronDown").replace("<svg", '<svg width="14" height="14"')}</button>
      <button class="select">Periodo <b>2026</b>${icon("chevronDown").replace("<svg", '<svg width="14" height="14"')}</button>
    </div>
    <section class="card phone-list">
      <table class="table"><tbody>${groups}</tbody></table>
    </section>
    ${bar}`;
  const actions = `<a class="btn hide-phone" href="#/movimenti">${icon("upload")}Importa CSV</a><a class="btn btn-primary hide-phone" href="#/nuovo?tipo=buy">${icon("plus")}Nuovo movimento</a>`;
  return { html: shell(route, "Movimenti", actions, body), after: bindTx };
}

function bindTx() {
  for (const el of document.querySelectorAll("[data-sel]")) {
    el.addEventListener("click", () => {
      const id = Number(el.dataset.sel);
      txSel.has(id) ? txSel.delete(id) : txSel.add(id);
      render();
    });
  }
  document.querySelector("[data-clear]")?.addEventListener("click", () => {
    txSel.clear();
    render();
  });
}

/* ---------- Transaction form ---------- */

function viewForm(route, q) {
  const tipo = q.get("tipo") ?? "buy";
  const assetId = q.get("titolo") ?? (tipo === "coupon" ? "btp31" : tipo === "dividend" ? "eni" : "swda");
  const a = ASSETS[assetId];
  const types = [
    ["buy", "Acquisto"],
    ["sell", "Vendita"],
    ["dividend", "Dividendo"],
    ["coupon", "Cedola"],
    ["split", "Frazionamento"],
    ["tax", "Tassa"],
  ];
  const field = (label, value, opts = {}) =>
    `<div class="field ${opts.full ? "full" : ""}"><label>${label}</label><div class="input ${opts.focus ? "focus" : ""}"><span class="num">${value}</span>${opts.unit ? `<span class="unit">${opts.unit}</span>` : ""}</div>${opts.hint ? `<span class="hint">${opts.hint}</span>` : ""}</div>`;
  const assetField = `<div class="field full"><label>Titolo</label><div class="input">${a ? `<div class="asset-logo" style="background:${a.logo};width:28px;height:28px;font-size:10px">${a.label}</div><span><b style="font-weight:500">${a.name}</b> <span class="faint">${a.isin}</span></span><span class="unit">${icon("search").replace("<svg", '<svg width="16" height="16"')}</span>` : '<span class="faint">Nessun titolo (imposta di bollo sul conto)</span>'}</div><span class="hint">Cerca per ISIN, ticker o nome. Se non lo trovi puoi crearlo a mano. Esempi: <a href="#/nuovo?tipo=${tipo}&titolo=swda" style="color:var(--text-2)">ETF</a> · <a href="#/nuovo?tipo=${tipo}&titolo=btp31" style="color:var(--text-2)">BTP</a> · <a href="#/nuovo?tipo=${tipo}&titolo=aapl" style="color:var(--text-2)">in USD</a></span></div>`;
  const common = `${field("Data", "27/11/2026")}${field("Portafoglio", a?.bond || assetId === "xeon" ? "Reddito" : "Lungo periodo", { unit: icon("chevronDown").replace("<svg", '<svg width="16" height="16"') })}`;
  const usd = a && a.ccy !== "EUR";
  let fields = "";
  let summary = "";
  if (tipo === "buy" || tipo === "sell") {
    if (a.bond) {
      const nom = 5000;
      const price = 84.6;
      const acc = 4.11;
      const fee = 2.5;
      const gross = nom * price * 0.01;
      fields = `${field("Valore nominale", n0.format(nom), { unit: "€" })}${field("Prezzo", n2.format(price), { unit: "% del nominale", focus: true })}${field(tipo === "buy" ? "Rateo pagato" : "Rateo incassato", n2.format(acc), { unit: "€", hint: "Copialo dal fissato bollato del broker." })}${field("Commissioni", n2.format(fee), { unit: "€" })}`;
      summary = `<div class="summary-row"><span class="muted">Controvalore (corso secco)</span><span class="num">${eur(gross)}</span></div><div class="summary-row"><span class="muted">Rateo</span><span class="num">${eur(acc)}</span></div><div class="summary-row"><span class="muted">Commissioni</span><span class="num">${eur(fee)}</span></div><div class="summary-row total"><span>Totale ${tipo === "buy" ? "pagato" : "incassato"}</span><span class="num">${eur(gross + (tipo === "buy" ? acc + fee : acc - fee))}</span></div>`;
    } else {
      const qn = 10;
      const price = usd ? 341.2 : 126.9;
      const fx = 1.0957;
      const fee = 1.5;
      const grossCcy = qn * price;
      const grossEur = usd ? grossCcy / fx : grossCcy;
      fields = `${field("Quantità", qty(qn))}${field("Prezzo unitario", n2.format(price), { unit: a.ccy, focus: true })}${usd ? `${field("Valuta", "USD")}${field("Cambio EUR/USD", nf(4, 4).format(fx), { hint: "Dollari per 1 euro, come sul fissato bollato." })}` : ""}${field("Commissioni", n2.format(fee), { unit: "€", hint: "Sempre in euro." })}${field("Broker", "Directa", { hint: "Etichetta facoltativa, per filtri e import." })}`;
      summary = `<div class="summary-row"><span class="muted">Controvalore</span><span class="num">${usd ? `${n2.format(grossCcy)} USD → ` : ""}${eur(grossEur)}</span></div><div class="summary-row"><span class="muted">Commissioni</span><span class="num">${eur(fee)}</span></div><div class="summary-row total"><span>Totale ${tipo === "buy" ? "pagato" : "incassato"}</span><span class="num">${eur(tipo === "buy" ? grossEur + fee : grossEur - fee)}</span></div>`;
    }
  } else if (tipo === "dividend" || tipo === "coupon") {
    const gross = tipo === "coupon" ? 60 : 125;
    const wh = tipo === "coupon" ? 7.5 : 32.5;
    fields = `${field("Importo lordo", n2.format(gross), { unit: "€", focus: true })}${field("Ritenuta", n2.format(wh), { unit: "€", hint: tipo === "coupon" ? "12,5% sui titoli di Stato." : "26% in Italia; per titoli esteri anche la ritenuta alla fonte." })}`;
    summary = `<div class="summary-row total"><span>Netto incassato</span><span class="num gain">${eur(gross - wh)}</span></div>`;
  } else if (tipo === "split") {
    fields = `${field("Nuove azioni", "4", { focus: true })}${field("Vecchie azioni", "1", { hint: "4:1 = ogni azione diventa 4. Raggruppamento: 1:10." })}`;
    summary = `<div class="summary-row"><span class="muted">Quantità</span><span class="num">352 → 1.408</span></div><div class="summary-row"><span class="muted">Prezzo medio</span><span class="num">96,40 € → 24,10 €</span></div><div class="summary-row"><span class="muted">Carico totale</span><span class="num">invariato</span></div>`;
  } else {
    fields = `${field("Tipo di imposta", "Imposta di bollo", { unit: icon("chevronDown").replace("<svg", '<svg width="16" height="16"') })}${field("Importo", "34,20", { unit: "€", focus: true })}`;
    summary = `<div class="summary-row total"><span>Registro tasse</span><span class="num loss">−34,20 €</span></div>`;
  }
  const body = `
    <section class="card form">
      <nav class="type-picker" aria-label="Tipo di movimento">${types.map(([k, l]) => `<a href="#/nuovo?tipo=${k}${k === "tax" ? "" : `&titolo=${k === "coupon" ? "btp31" : k === "dividend" ? "eni" : assetId}`}" ${k === tipo ? 'aria-current="true"' : ""}>${l}</a>`).join("")}</nav>
      <div class="form-grid">${tipo === "tax" ? "" : assetField}${common}${fields}</div>
      <div class="summary">${summary}</div>
      <div class="form-actions"><a class="btn" href="#/movimenti">Annulla</a><a class="btn btn-primary" href="#/movimenti">Salva</a></div>
    </section>`;
  const title = types.find((t) => t[0] === tipo)[1];
  return { html: shell(route, `Nuovo movimento · ${title}`, "", body) };
}

/* ---------- Router ---------- */

function render() {
  const [path, qs] = (location.hash.slice(1) || "/totale").split("?");
  const q = new URLSearchParams(qs ?? "");
  const parts = path.split("/").filter(Boolean);
  let view;
  if (parts[0] === "portafoglio") {
    const pf = PORTFOLIOS.find((p) => p.id === parts[1]) ?? PORTFOLIOS[0];
    view = viewPortfolio(pf, `pf:${pf.id}`);
  } else if (parts[0] === "movimenti") view = viewTransactions("movimenti");
  else if (parts[0] === "nuovo") view = viewForm("nuovo", q);
  else view = viewPortfolio(totalPortfolio(), "totale");
  document.getElementById("app").innerHTML = view.html;
  view.after?.();
  for (const b of document.querySelectorAll("[data-h]")) b.onclick = () => ((state.horizon = b.dataset.h), render());
  for (const b of document.querySelectorAll("[data-chart]")) b.onclick = () => ((state.chart = b.dataset.chart), render());
  for (const b of document.querySelectorAll("[data-alloc]")) b.onclick = () => ((state.alloc = b.dataset.alloc), render());
}

addEventListener("hashchange", () => {
  scrollTo(0, 0);
  render();
});
let resizeTimer;
addEventListener("resize", () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(render, 120);
});
render();
