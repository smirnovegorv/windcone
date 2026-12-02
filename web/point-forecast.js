/* ==========================================================================
   Point forecast window for windcone
   Renders /v1/runs/{id}/point data as a compact meteogram and a wide sheet.
   The module is wired to app.js through init({...}) and does not touch the map.
   ========================================================================== */
(() => {
  "use strict";

  const $ = (id) => document.getElementById(id);
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

  let ctx = null;

  const ui = {
    data: null,
    meta: null,
    series: null,
    times: [],
    lat: 0,
    lon: 0,
    stepHours: 6,
    selected: 0,
    hover: null,
    tab: "chart",
    sheetTab: "chart",
    open: false,
    sheetOpen: false,
    units: { temp: "c", wind: "ms", precip: "mmh", pressure: "hpa", cloud: "frac" },
    charts: { compact: null, big: null },
  };

  const WIND_STOPS = [
    [0, [46, 158, 150]],
    [4, [86, 192, 127]],
    [8, [201, 210, 79]],
    [12, [240, 169, 58]],
    [16, [234, 95, 71]],
  ];
  const PANEL_RGB = [13, 23, 34];

  const ICONS = {
    sun: '<svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="3" fill="#ffd27a"/><g stroke="#ffd27a" stroke-width="1.1" stroke-linecap="round"><path d="M8 1.2v1.7M8 13.1v1.7M1.2 8h1.7M13.1 8h1.7M3.2 3.2l1.2 1.2M11.6 11.6l1.2 1.2M3.2 12.8l1.2-1.2M11.6 4.4l1.2-1.2"/></g></svg>',
    moon: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M10.9 2.5a5.9 5.9 0 1 0 2.6 9.1A6.4 6.4 0 0 1 10.9 2.5Z" fill="#d7e3f2"/></svg>',
    cloud: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4.3 12.6h7.2a2.8 2.8 0 0 0 .2-5.6 4 4 0 0 0-7.7-.9 3.4 3.4 0 0 0 .3 6.5Z" fill="#c6d2e0"/></svg>',
    partly: '<svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="5.8" cy="5.2" r="2.4" fill="#ffd27a"/><g stroke="#ffd27a" stroke-width="1" stroke-linecap="round"><path d="M5.8 1.4v1M1.9 5.2h1M3.1 2.5l.7.7"/></g><path d="M6.2 13.2h6.4a2.5 2.5 0 0 0 .1-5 3.5 3.5 0 0 0-6.8-.8 3 3 0 0 0 .3 5.8Z" fill="#c6d2e0"/></svg>',
    partlyNight: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8.2 1.9a4.4 4.4 0 1 0 2 6.9A4.9 4.9 0 0 1 8.2 1.9Z" fill="#d7e3f2"/><path d="M6.2 13.2h6.4a2.5 2.5 0 0 0 .1-5 3.5 3.5 0 0 0-6.8-.8 3 3 0 0 0 .3 5.8Z" fill="#c6d2e0"/></svg>',
    rain: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4.3 10.6h7.2a2.8 2.8 0 0 0 .2-5.6 4 4 0 0 0-7.7-.9 3.4 3.4 0 0 0 .3 6.5Z" fill="#c6d2e0"/><g stroke="#5aa7ff" stroke-width="1.1" stroke-linecap="round"><path d="M5.6 12.1 5 14M8.2 12.1 7.6 14M10.8 12.1 10.2 14"/></g></svg>',
    snow: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4.3 10.2h7.2a2.8 2.8 0 0 0 .2-5.6 4 4 0 0 0-7.7-.9 3.4 3.4 0 0 0 .3 6.5Z" fill="#c6d2e0"/><g stroke="#9fd0ff" stroke-width="1" stroke-linecap="round"><path d="M5.4 12.1v2.1M4.4 13.1h2M10.6 12.1v2.1M9.6 13.1h2"/></g></svg>',
  };

  // ---------------------------------------------------------------- helpers
  const parseTime = (value) => {
    const text = String(value);
    return new Date(text.endsWith("Z") || /[+-]\d\d:\d\d$/.test(text) ? text : `${text}Z`);
  };

  const finite = (value) => Number.isFinite(value);

  function normalizeLon(value) {
    if (!finite(value)) return 0;
    return ((value + 180) % 360 + 360) % 360 - 180;
  }

  function inferStep(times) {
    if (times.length < 2) return null;
    const hours = (times[1] - times[0]) / 3600000;
    return Number.isFinite(hours) && hours > 0 ? Math.round(hours) : null;
  }

  function sunAltitude(date, lat, lon) {
    if (!finite(lat) || !finite(lon)) return 0;
    const rad = Math.PI / 180;
    const yearStart = Date.UTC(date.getUTCFullYear(), 0, 0);
    const day = Math.floor((Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()) - yearStart) / 86400000);
    const declination = -23.44 * Math.cos((2 * Math.PI * (day + 10)) / 365);
    const solarHour = date.getUTCHours() + date.getUTCMinutes() / 60 + lon / 15;
    const hourAngle = ((solarHour - 12) * 15) * rad;
    const altitude = Math.asin(
      Math.sin(lat * rad) * Math.sin(declination * rad)
      + Math.cos(lat * rad) * Math.cos(declination * rad) * Math.cos(hourAngle),
    );
    return altitude / rad;
  }

  function isNightAt(date) {
    if (!finite(ui.lat) || !finite(ui.lon)) {
      const h = date.getHours();
      return h < 6 || h >= 18;
    }
    return sunAltitude(date, ui.lat, ui.lon) < -0.833;
  }

  const dateKeyLocal = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
  const monthDay = (date) => new Intl.DateTimeFormat(ctx.localeTag(), {
    day: "numeric", month: "short",
  }).format(date).replace(/\.$/, "");
  const weekday = (date) => {
    const text = new Intl.DateTimeFormat(ctx.localeTag(), { weekday: "short" }).format(date);
    return text.charAt(0).toUpperCase() + text.slice(1);
  };
  const hhmm = (date) => new Intl.DateTimeFormat(ctx.localeTag(), {
    hour: "2-digit", minute: "2-digit", hour12: false,
  }).format(date).replace(/^24:/, "00:");
  const hourOnly = (date) => {
    const hour = Number(new Intl.DateTimeFormat(ctx.localeTag(), {
      hour: "2-digit", hour12: false,
    }).format(date)) % 24;
    return String(hour).padStart(2, "0");
  };

  function dayLabel(date) {
    const key = dateKeyLocal(date);
    const now = new Date();
    const today = dateKeyLocal(now);
    const tomorrowDate = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
    if (key === today) return ctx.t("point.today");
    if (key === dateKeyLocal(tomorrowDate)) return ctx.t("point.tomorrow");
    return weekday(date);
  }

  const dayLabelFull = (date) => `${dayLabel(date)} · ${monthDay(date)}`;

  function dayGroups() {
    const groups = [];
    ui.times.forEach((time, index) => {
      const key = dateKeyLocal(time);
      const last = groups[groups.length - 1];
      if (!last || last.key !== key) {
        groups.push({ key, start: index, count: 1, time });
      } else {
        last.count += 1;
      }
    });
    return groups;
  }

  function dayHeaderLabel(group) {
    return group.count <= 1 ? monthDay(group.time) : dayLabelFull(group.time);
  }

  function coordText() {
    const parts = [];
    if (finite(ui.lat)) parts.push(`${ctx.fmt(Math.abs(ui.lat), 2)}° ${ui.lat >= 0 ? "N" : "S"}`);
    if (finite(ui.lon)) parts.push(`${ctx.fmt(Math.abs(ui.lon), 2)}° ${ui.lon >= 0 ? "E" : "W"}`);
    return parts.join(" · ") || ctx.t("point.title");
  }

  function sourceText(includeStart) {
    const meta = ui.meta || {};
    const job = meta.job || {};
    const model = job.model_id || ctx.t("point.modelUnknown");
    const source = (meta.source || "").toUpperCase();
    const step = ctx.t("time.step", { hours: ui.stepHours });
    const start = includeStart && job.init_time ? `${ctx.formatStart(job.init_time)} UTC` : "";
    return [model, source, start, step].filter(Boolean).join(" · ");
  }

  // ---------------------------------------------------------------- units
  const unit = () => ui.units;
  const unitText = (family) => ctx.unitLabel(unit()[family]);
  const tempValue = (v) => ctx.convert(v, "temp", unit().temp);
  const windValue = (v) => ctx.convert(v, "wind", unit().wind);
  const rainValue = (v) => ctx.convert(v, "precip", unit().precip);
  const pressValue = (v) => ctx.convert(v, "pressure", unit().pressure);

  const tempText = (v, digits = 1) => (finite(v) ? ctx.fmt(tempValue(v), digits) : "—");
  const windText = (v, digits = 0) => (finite(v) ? ctx.fmt(windValue(v), digits) : "—");
  const rainText = (v, digits = 1) => (finite(v) ? ctx.fmt(rainValue(v), digits) : "—");
  const pressText = (v, digits = 0) => (finite(v) ? ctx.fmt(pressValue(v), digits) : "—");

  // ---------------------------------------------------------------- data
  function buildSeries(data) {
    const source = data.series || {};
    const pick = (name, index) => {
      const series = source[name];
      if (!series) return null;
      const value = series[index];
      return finite(value) ? value : null;
    };
    const result = { temp: [], speed: [], dir: [], rain: [], cloud: [], press: [] };
    data.time.forEach((_, index) => {
      const kelvin = pick("t2m", index);
      result.temp.push(finite(kelvin) ? kelvin - 273.15 : null);

      const u = pick("u10m", index);
      const v = pick("v10m", index);
      if (finite(u) && finite(v)) {
        result.speed.push(Math.hypot(u, v));
        result.dir.push(((Math.atan2(u, v) * 180) / Math.PI + 180 + 360) % 360);
      } else {
        result.speed.push(null);
        result.dir.push(null);
      }

      const tp = pick("tp1h", index);
      result.rain.push(finite(tp) ? Math.max(0, tp * 1000) : null);

      const tcc = pick("tcc", index);
      result.cloud.push(finite(tcc) ? clamp(tcc * 100, 0, 100) : null);

      const msl = pick("msl", index);
      result.press.push(finite(msl) ? msl : null);
    });
    return result;
  }

  function prepare(data, meta, step) {
    ui.data = data;
    ui.meta = meta || {};
    ui.times = (data.time || []).map(parseTime);
    ui.lat = Number(data.lat);
    ui.lon = normalizeLon(Number(data.lon));
    ui.stepHours = Number(ui.meta.step_hours)
      || inferStep(ui.times)
      || ctx.stepHours()
      || 6;
    ui.series = buildSeries(data);
    ui.selected = clamp(Number(step) || 0, 0, Math.max(0, ui.times.length - 1));
    ui.hover = null;
    ui.tab = "chart";
    ui.sheetTab = "chart";
    ui.units = ctx.getUnits();
    ui.night = ui.times.map(isNightAt);
  }

  // ---------------------------------------------------------------- placement
  function placePanel() {
    const panel = $("point-panel");
    if (!ui.open || !panel || panel.classList.contains("hidden")) return;
    if (window.innerWidth <= 900) {
      panel.style.left = "";
      panel.style.top = "";
      panel.style.right = "";
      return;
    }
    if (!ctx.projectPoint) return;
    const point = ctx.projectPoint(ui.lat, ui.lon);
    if (!point) return;

    const margin = 14;
    const gap = 28;
    const header = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--header-h")) || 58;
    const footer = document.querySelector(".bottom");
    const footerTop = footer ? footer.getBoundingClientRect().top : window.innerHeight - 120;
    const width = panel.offsetWidth || 460;
    const height = panel.offsetHeight || 480;

    let left = point.x - width - gap;
    if (left < margin) left = point.x + gap;
    left = clamp(left, margin, Math.max(margin, window.innerWidth - width - margin));

    let top = point.y - Math.min(height * 0.48, 190);
    top = clamp(top, header + 10, Math.max(header + 10, footerTop - height - 12));

    panel.style.left = `${Math.round(left)}px`;
    panel.style.top = `${Math.round(top)}px`;
    panel.style.right = "auto";
  }

  // ---------------------------------------------------------------- header
  function renderHeader() {
    const coords = coordText();
    $("point-title").textContent = coords;
    $("point-coords").textContent = sourceText(false);
    $("point-source").textContent = sourceText(true);
    $("point-note").textContent = ctx.t("point.horizon", { hours: ui.times.length * ui.stepHours });

    $("point-sheet-place").textContent = coords;
    $("point-sheet-coords").textContent = sourceText(false);
    $("point-sheet-sub").textContent = `${sourceText(true)} · ${ctx.t("time.local")}`;
    $("point-sheet-source").textContent = sourceText(true);
  }

  // Meteorological direction is where the wind comes from; arrows and particles
  // show where it goes. Keep that 180° difference explicit in one place.
  const toDirection = (from) => (from + 180) % 360;

  // ---------------------------------------------------------------- readout
  function setArrow(node, dir) {
    if (!node) return;
    if (!finite(dir)) {
      node.style.opacity = "0.2";
      return;
    }
    node.style.opacity = "1";
    node.style.transform = `rotate(${toDirection(dir)}deg)`;
  }

  function updateReadout() {
    if (!ui.series || !ui.times.length) return;
    const index = ui.hover === null ? ui.selected : ui.hover;
    const time = ui.times[index];
    const temp = ui.series.temp[index];
    const speed = ui.series.speed[index];
    const dir = ui.series.dir[index];
    const rain = ui.series.rain[index];
    const cloud = ui.series.cloud[index];
    const press = ui.series.press[index];

    const day = dayLabel(time);
    const clock = hhmm(time);
    const tempUnit = unitText("temp");
    const windUnit = unitText("wind");
    const rainUnit = unitText("precip");
    const pressUnit = unitText("pressure");

    $("point-ro-day").textContent = day;
    $("point-ro-time").textContent = clock;
    $("point-ro-temp").textContent = tempText(temp, 1);
    $("point-ro-tempunit").textContent = tempUnit;
    $("point-ro-wind").textContent = windText(speed, 1);
    $("point-ro-windunit").textContent = windUnit;
    $("point-ro-rain").textContent = rainText(rain, 1);
    $("point-ro-rainunit").textContent = rainUnit;
    $("point-ro-cloud").textContent = finite(cloud) ? ctx.fmt(cloud, 0) : "—";
    setArrow($("point-ro-arrow"), dir);

    $("point-sheet-ro-day").textContent = day;
    $("point-sheet-ro-time").textContent = clock;
    $("point-sheet-ro-temp").textContent = tempText(temp, 1);
    $("point-sheet-ro-tempunit").textContent = tempUnit;
    $("point-sheet-ro-wind").textContent = windText(speed, 1);
    $("point-sheet-ro-windunit").textContent = windUnit;
    $("point-sheet-ro-rain").textContent = rainText(rain, 1);
    $("point-sheet-ro-rainunit").textContent = rainUnit;
    $("point-sheet-ro-cloud").textContent = finite(cloud) ? ctx.fmt(cloud, 0) : "—";
    $("point-sheet-ro-press").textContent = pressText(press, 0);
    $("point-sheet-ro-pressunit").textContent = pressUnit;
    setArrow($("point-sheet-ro-arrow"), dir);
  }

  // ---------------------------------------------------------------- chart
  function windRGB(value) {
    const v = clamp(value, 0, 16);
    for (let i = 0; i < WIND_STOPS.length - 1; i += 1) {
      const [v0, c0] = WIND_STOPS[i];
      const [v1, c1] = WIND_STOPS[i + 1];
      if (v <= v1) {
        const u = v1 === v0 ? 0 : (v - v0) / (v1 - v0);
        return [0, 1, 2].map((k) => Math.round(c0[k] + (c1[k] - c0[k]) * u));
      }
    }
    return WIND_STOPS[WIND_STOPS.length - 1][1];
  }

  function windInk(rgb) {
    const lum = 0.299 * rgb[0] + 0.587 * rgb[1] + 0.114 * rgb[2];
    return lum > 130 ? "#08131f" : "#ffffff";
  }

  function tempBg(value) {
    const u = clamp((value + 12) / 16, 0, 1);
    const cold = [76, 108, 186];
    const warm = [234, 162, 96];
    const rgb = [0, 1, 2].map((k) => Math.round(cold[k] + (warm[k] - cold[k]) * u));
    return `rgba(${rgb[0]},${rgb[1]},${rgb[2]},0.26)`;
  }

  const rainBg = (v) => `rgba(90,167,255,${(0.05 + clamp(v / 3, 0, 1) * 0.34).toFixed(3)})`;
  const cloudBg = (v) => `rgba(190,205,220,${(0.03 + clamp(v / 100, 0, 1) * 0.17).toFixed(3)})`;

  function arrowStroke(size, colour, width) {
    const a = size;
    return `<path d="M0,${a.toFixed(2)} L0,${(-a).toFixed(2)} M${(-a * 0.55).toFixed(2)},${(-a * 0.25).toFixed(2)} L0,${(-a).toFixed(2)} L${(a * 0.55).toFixed(2)},${(-a * 0.25).toFixed(2)}" fill="none" stroke="${colour}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"/>`;
  }

  function arrowPath(fill) {
    return `<path d="M8 1.6 12.4 9.2H9.3V14.4H6.7V9.2H3.6Z" fill="${fill}"/>`;
  }

  function geoFor(kind, width, narrow) {
    if (kind === "big") {
      if (narrow) {
        return {
          w: width, h: 326, gutter: 42, x0: 42, x1: width - 6,
          axis: { day: 12, hour: 30, nightTop: 15, bottom: 34 },
          wind: { y: 42, h: 58 },
          temp: { y: 112, h: 52 },
          rain: { y: 174, h: 42 },
          cloud: { y: 226, h: 50, size: 34 },
          press: { y: 284, h: 32 },
          fonts: { day: 9, hour: 7.5, row: 8.5, unit: 7, value: 8, cloud: 8 },
          cell: { speed: 10, deg: 8 },
          windText: { speed: 16, arrow: 34, deg: 50 },
          arrow: 6,
          arrowWidth: 1.2,
        };
      }
      return {
        w: width, h: 446, gutter: 64, x0: 64, x1: width - 8,
        axis: { day: 13, hour: 37, nightTop: 16, bottom: 42 },
        wind: { y: 52, h: 82 },
        temp: { y: 148, h: 78 },
        rain: { y: 242, h: 58 },
        cloud: { y: 314, h: 72, size: 50 },
        press: { y: 390, h: 48 },
        fonts: { day: 11, hour: 9, row: 10.5, unit: 8.5, value: 9.5, cloud: 10 },
        cell: { speed: 15, deg: 10.5 },
        windText: { speed: 24, arrow: 50, deg: 76 },
        arrow: 11,
        arrowWidth: 2.2,
      };
    }
    return {
      w: width, h: 298, gutter: 46, x0: 46, x1: width - 6,
      axis: { day: 12, hour: 30, nightTop: 16, bottom: 34 },
      wind: { y: 40, h: 58 },
      temp: { y: 110, h: 40 },
      rain: { y: 160, h: 32 },
      cloud: { y: 202, h: 46, size: 28 },
      press: { y: 256, h: 32 },
      fonts: { day: 9.5, hour: 8.5, row: 9.5, unit: 8, value: 8.5, cloud: 8.5 },
      cell: { speed: 11, deg: 8 },
      windText: { speed: 16, arrow: 34, deg: 49 },
      arrow: 7,
      arrowWidth: 1.4,
    };
  }

  function rowLabel(geo, big, row, name, unitName, colour) {
    const f = geo.fonts;
    const y1 = row.y + (big ? 18 : 11);
    const y2 = row.y + (big ? 31 : 21);
    return `<g>
      <rect x="0" y="${row.y + 2}" width="2" height="${Math.max(8, row.h - 4)}" rx="1" fill="${colour}" opacity="0.85"/>
      <text x="7" y="${y1}" font-size="${f.row}" fill="#93a6ba">${name}</text>
      <text x="7" y="${y2}" font-size="${f.unit}" fill="#657b90">${unitName}</text>
    </g>`;
  }

  function nightRuns() {
    const runs = [];
    let start = -1;
    for (let i = 0; i <= ui.times.length; i += 1) {
      const on = i < ui.times.length && ui.night[i];
      if (on && start < 0) start = i;
      if (!on && start >= 0) {
        runs.push([start, i]);
        start = -1;
      }
    }
    return runs;
  }

  function pickIndices(wanted) {
    const n = ui.times.length;
    if (!n) return [];
    const result = [];
    const total = Math.min(wanted, n);
    if (total === 1) return [0];
    for (let k = 0; k < total; k += 1) {
      const index = Math.round((k * (n - 1)) / (total - 1));
      if (!result.includes(index)) result.push(index);
    }
    return result;
  }

  function renderChart(kind) {
    const big = kind === "big";
    const narrow = big && window.innerWidth <= 720;
    const wrap = $(big ? "point-sheet-chart-wrap" : "point-chart-scroll");
    const svg = $(big ? "point-sheet-chart" : "point-chart");
    if (!wrap || !svg || !ui.series || !ui.times.length) return;

    const box = wrap.clientWidth || (big ? 880 : 432);
    const minCell = big ? (narrow ? 38 : 56) : 38;
    const width = Math.max(box, ui.times.length * minCell, big ? 300 : 280);
    const geo = geoFor(kind, width, narrow);
    svg.setAttribute("viewBox", `0 0 ${geo.w} ${geo.h}`);
    svg.setAttribute("aria-label", ctx.t("point.meteogram"));
    svg.style.width = width <= box + 1 ? "100%" : `${Math.round(width)}px`;
    svg.style.minWidth = "100%";

    const f = geo.fonts;
    const n = ui.times.length;
    const cellW = (geo.x1 - geo.x0) / n;
    const cx = (i) => geo.x0 + (i + 0.5) * cellW;
    const t = ui.series.temp;
    const speed = ui.series.speed;
    const dir = ui.series.dir;
    const rain = ui.series.rain;
    const cloud = ui.series.cloud;
    const press = ui.series.press;

    const temps = t.filter(finite);
    const tMin = temps.length ? Math.min(...temps) - 0.8 : 0;
    const tMax = temps.length ? Math.max(...temps) + 0.8 : 1;
    const tempBase = geo.temp.y + geo.temp.h - 2;
    const tempTop = geo.temp.y + (big ? 10 : 7);
    const tempY = (v) => tempBase - ((v - tMin) / Math.max(0.1, tMax - tMin)) * (tempBase - tempTop);

    const rainBase = geo.rain.y + geo.rain.h;
    const rates = rain.filter(finite);
    const rainMax = Math.max(1, ...rates);
    const rainY = (v) => rainBase - clamp(v / rainMax, 0, 1) * (geo.rain.h - 2);

    const pressValues = press.filter(finite);
    const pMin = pressValues.length ? Math.min(...pressValues) - 1 : 1000;
    const pMax = pressValues.length ? Math.max(...pressValues) + 1 : 1010;
    const pressY = (v) => geo.press.y + geo.press.h - 3 - ((v - pMin) / Math.max(0.1, pMax - pMin)) * (geo.press.h - 6);

    const plotBottom = geo.press.y + geo.press.h;
    const out = [];

    out.push(`<defs>
      <linearGradient id="pf-${kind}-tg" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#ffb26b" stop-opacity="0.28"/>
        <stop offset="1" stop-color="#ffb26b" stop-opacity="0"/>
      </linearGradient>
      <linearGradient id="pf-${kind}-rg" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#6fb6ff" stop-opacity="0.95"/>
        <stop offset="1" stop-color="#3d7fd6" stop-opacity="0.5"/>
      </linearGradient>
    </defs>`);

    nightRuns().forEach(([start, end]) => {
      const x = geo.x0 + start * cellW;
      const w = (end - start) * cellW;
      out.push(`<rect x="${x.toFixed(2)}" y="${geo.axis.bottom}" width="${w.toFixed(2)}" height="${plotBottom - geo.axis.bottom}" fill="rgba(80,120,178,0.055)"/>`);
      out.push(`<rect x="${x.toFixed(2)}" y="${geo.axis.nightTop}" width="${w.toFixed(2)}" height="${geo.axis.bottom - geo.axis.nightTop}" fill="rgba(80,120,178,0.16)"/>`);
    });

    const groups = dayGroups();
    groups.forEach((group) => {
      if (group.start === 0) return;
      const x = geo.x0 + group.start * cellW;
      out.push(`<line x1="${x.toFixed(2)}" y1="${geo.axis.nightTop}" x2="${x.toFixed(2)}" y2="${plotBottom}" stroke="rgba(122,152,184,0.2)" stroke-width="1" stroke-dasharray="2 3"/>`);
    });

    [geo.temp, geo.rain, geo.cloud, geo.press].forEach((row) => {
      out.push(`<line x1="${geo.x0}" y1="${row.y - 2}" x2="${geo.x1}" y2="${row.y - 2}" stroke="rgba(255,255,255,0.05)" stroke-width="1"/>`);
    });

    groups.forEach((group) => {
      out.push(`<text x="${(geo.x0 + group.start * cellW + 3).toFixed(2)}" y="${geo.axis.day}" font-size="${f.day}" font-weight="600" fill="#cfe0ef">${dayHeaderLabel(group)}</text>`);
    });

    for (let i = 0; i < n; i += 1) {
      const anchor = i === 0 ? "start" : "middle";
      const x = i === 0 ? geo.x0 + 2 : cx(i);
      out.push(`<text x="${x.toFixed(2)}" y="${geo.axis.hour}" text-anchor="${anchor}" font-size="${f.hour}" fill="${ui.night[i] ? "#6b8096" : "#8ea2b8"}">${hourOnly(ui.times[i])}</text>`);
    }

    const gutterParts = [
      rowLabel(geo, big, geo.wind, ctx.t("point.rowWind"), unitText("wind"), "#58c07f"),
      rowLabel(geo, big, geo.temp, ctx.t("point.rowTemp"), unitText("temp"), "#ffb26b"),
      rowLabel(geo, big, geo.rain, ctx.t("point.rowRain"), unitText("precip"), "#5aa7ff"),
      rowLabel(geo, big, geo.cloud, ctx.t("point.rowCloud"), "%", "#b9c8da"),
      rowLabel(geo, big, geo.press, ctx.t("point.rowPress"), unitText("pressure"), "#a9b8ff"),
    ];

    // Wind: one cell per model step, speed / arrow / degrees.
    for (let i = 0; i < n; i += 1) {
      const x = geo.x0 + i * cellW;
      const s = speed[i];
      const d = dir[i];
      if (!finite(s)) {
        out.push(`<rect x="${x.toFixed(2)}" y="${geo.wind.y}" width="${cellW.toFixed(2)}" height="${geo.wind.h}" fill="rgba(255,255,255,0.035)"/>`);
        out.push(`<text x="${cx(i).toFixed(2)}" y="${(geo.wind.y + geo.windText.speed).toFixed(2)}" text-anchor="middle" font-size="${geo.cell.speed}" fill="#6c8095">—</text>`);
        continue;
      }
      const rgb = windRGB(s);
      const alpha = 0.8;
      const composed = rgb.map((channel, k) => Math.round(channel * alpha + PANEL_RGB[k] * (1 - alpha)));
      const ink = windInk(composed);
      const bx = cx(i);
      const deg = finite(d) ? Math.round(d) % 360 : null;
      out.push(`<rect x="${x.toFixed(2)}" y="${geo.wind.y}" width="${cellW.toFixed(2)}" height="${geo.wind.h}" fill="rgba(${rgb[0]},${rgb[1]},${rgb[2]},${alpha})"><title>${windText(s, 0)} ${unitText("wind")}${deg === null ? "" : ` · ${deg}° ${ctx.t("point.from")}`}</title></rect>`);
      out.push(`<g>
        <text class="wind-label" x="${bx.toFixed(2)}" y="${(geo.wind.y + geo.windText.speed).toFixed(2)}" text-anchor="middle" font-size="${geo.cell.speed}" font-weight="600" fill="${ink}">${windText(s, 0)}</text>
        ${deg === null ? "" : `<g transform="translate(${bx.toFixed(2)},${(geo.wind.y + geo.windText.arrow).toFixed(2)}) rotate(${toDirection(deg)})">${arrowStroke(geo.arrow, ink, geo.arrowWidth)}</g>`}
        ${deg === null ? "" : `<text class="wind-label" x="${bx.toFixed(2)}" y="${(geo.wind.y + geo.windText.deg).toFixed(2)}" text-anchor="middle" font-size="${geo.cell.deg}" fill="${ink}">${deg}°<tspan dx="1" font-size="${(geo.cell.deg * 0.7).toFixed(1)}" fill-opacity="0.72">${ctx.t("point.fromShort")}</tspan></text>`}
      </g>`);
    }

    // Temperature: line segments that survive missing fields.
    const tempSegments = [];
    let segment = [];
    t.forEach((value, i) => {
      if (finite(value)) {
        segment.push([cx(i), tempY(value)]);
      } else if (segment.length) {
        tempSegments.push(segment);
        segment = [];
      }
    });
    if (segment.length) tempSegments.push(segment);
    tempSegments.forEach((points) => {
      if (points.length > 1) {
        const area = `M${points[0][0].toFixed(2)},${tempBase} ${points.map(([x, y]) => `L${x.toFixed(2)},${y.toFixed(2)}`).join(" ")} L${points[points.length - 1][0].toFixed(2)},${tempBase} Z`;
        out.push(`<path d="${area}" fill="url(#pf-${kind}-tg)"/>`);
        const line = points.map(([x, y], k) => `${k ? "L" : "M"}${x.toFixed(2)},${y.toFixed(2)}`).join(" ");
        out.push(`<path d="${line}" fill="none" stroke="#ffb26b" stroke-width="${big ? 2 : 1.6}" stroke-linejoin="round" stroke-linecap="round"/>`);
      }
    });

    pickIndices(big ? (narrow ? 4 : 8) : 4).forEach((i) => {
      if (!finite(t[i])) return;
      const y = Math.max(tempY(t[i]) - 5, geo.temp.y + 8);
      out.push(`<text x="${cx(i).toFixed(2)}" y="${y.toFixed(2)}" text-anchor="middle" font-size="${f.value}" fill="#f0c08e">${tempText(t[i], 0)}°</text>`);
    });

    // Rain: hourly intensity bars.
    let peak = null;
    rain.forEach((value, i) => {
      if (!finite(value) || value <= 0.02) return;
      if (peak === null || value > rain[peak]) peak = i;
      const top = rainY(value);
      const bw = Math.max(1.2, cellW * 0.62);
      out.push(`<rect x="${(cx(i) - bw / 2).toFixed(2)}" y="${top.toFixed(2)}" width="${bw.toFixed(2)}" height="${(rainBase - top).toFixed(2)}" rx="0.8" fill="url(#pf-${kind}-rg)"/>`);
    });
    if (peak !== null && rain[peak] >= 0.1) {
      out.push(`<text x="${cx(peak).toFixed(2)}" y="${(rainY(rain[peak]) - 3).toFixed(2)}" text-anchor="middle" font-size="${f.value}" fill="#9cc9ff">${rainText(rain[peak], 1)}</text>`);
    }

    // Cloud: filled squares, one per step.
    const cloudSize = geo.cloud.size;
    const cloudTop = geo.cloud.y + 4;
    const cloudTextY = cloudTop + cloudSize + (geo.w > 500 ? 12 : big ? 9 : 10);
    for (let i = 0; i < n; i += 1) {
      const value = cloud[i];
      const x = cx(i) - cloudSize / 2;
      const fillH = finite(value) ? ((cloudSize - 2) * value) / 100 : 0;
      out.push(`<rect x="${x.toFixed(2)}" y="${cloudTop}" width="${cloudSize}" height="${cloudSize}" rx="2" fill="rgba(255,255,255,0.03)" stroke="rgba(190,205,220,0.35)" stroke-width="1"><title>${finite(value) ? `${ctx.fmt(value, 0)}%` : "—"}</title></rect>`);
      if (fillH > 0.5) {
        out.push(`<rect x="${(x + 1).toFixed(2)}" y="${(cloudTop + 1 + (cloudSize - 2) - fillH).toFixed(2)}" width="${cloudSize - 2}" height="${fillH.toFixed(2)}" rx="1" fill="rgba(201,212,226,0.6)"/>`);
      }
      out.push(`<text x="${cx(i).toFixed(2)}" y="${cloudTextY}" text-anchor="middle" font-size="${f.cloud}" fill="#c9d4e2">${finite(value) ? `${ctx.fmt(value, 0)}%` : "—"}</text>`);
    }

    // Pressure.
    const pressSegments = [];
    let pressSegment = [];
    press.forEach((value, i) => {
      if (finite(value)) {
        pressSegment.push([cx(i), pressY(value)]);
      } else if (pressSegment.length) {
        pressSegments.push(pressSegment);
        pressSegment = [];
      }
    });
    if (pressSegment.length) pressSegments.push(pressSegment);
    pressSegments.forEach((points) => {
      if (points.length < 2) return;
      const line = points.map(([x, y], k) => `${k ? "L" : "M"}${x.toFixed(2)},${y.toFixed(2)}`).join(" ");
      out.push(`<path d="${line}" fill="none" stroke="#a9b8ff" stroke-width="${big ? 1.8 : 1.3}" stroke-linejoin="round" stroke-linecap="round"/>`);
    });

    pickIndices(big ? (narrow ? 4 : 5) : 3).forEach((i) => {
      if (!finite(press[i])) return;
      const x = i === 0 ? geo.x0 + 2 : i === n - 1 ? geo.x1 - 2 : cx(i);
      const anchor = i === 0 ? "start" : i === n - 1 ? "end" : "middle";
      const y = clamp(pressY(press[i]) - 8, geo.press.y + 8, geo.press.y + geo.press.h - 2);
      out.push(`<text x="${x.toFixed(2)}" y="${y.toFixed(2)}" text-anchor="${anchor}" font-size="${f.value - 0.5}" fill="#a9b8ff">${pressText(press[i], 0)}</text>`);
    });

    out.push('<g class="cur"></g>');
    svg.innerHTML = out.join("");

    const gutter = $(big ? "point-sheet-chart-gutter" : "point-chart-gutter");
    if (gutter) {
      gutter.setAttribute("viewBox", `0 0 ${geo.gutter} ${geo.h}`);
      gutter.setAttribute("width", String(geo.gutter));
      gutter.setAttribute("height", String(geo.h));
      gutter.style.width = `${geo.gutter}px`;
      gutter.style.height = `${geo.h}px`;
      gutter.innerHTML = gutterParts.join("");
    }

    ui.charts[kind] = {
      geo, cellW, cx, tempY, pressY, cur: svg.querySelector(".cur"),
    };
    const scrollHint = $(big ? "point-sheet-chart-hint" : "point-chart-hint");
    const scrollable = width > box + 1;
    wrap.classList.toggle("scrollable", scrollable);
    if (scrollHint) scrollHint.classList.toggle("hidden", !scrollable);
    updateCursor(kind);
  }

  function ensureSelectedVisible(kind) {
    const chart = ui.charts[kind];
    const wrap = $(kind === "big" ? "point-sheet-chart-wrap" : "point-chart-scroll");
    if (!chart || !wrap || !wrap.clientWidth) return;
    const x = chart.geo.x0 + (ui.selected + 0.5) * chart.cellW;
    if (x < wrap.scrollLeft || x > wrap.scrollLeft + wrap.clientWidth) {
      wrap.scrollLeft = Math.max(0, x - wrap.clientWidth / 2);
    }
  }

  function updateCursor(kind) {
    const chart = ui.charts[kind];
    if (!chart || !chart.cur || !ui.series || !ui.times.length) return;
    const i = ui.hover === null ? ui.selected : ui.hover;
    const { geo, cellW, cx, tempY, pressY } = chart;
    const x = cx(i);
    const cellX = geo.x0 + i * cellW;
    const lineTop = geo.wind.y + geo.wind.h;
    const cloudTop = geo.cloud.y;
    const cloudBottom = geo.cloud.y + geo.cloud.h;
    const bottom = geo.press.y + geo.press.h;
    const big = kind === "big";
    const temp = ui.series.temp[i];
    const press = ui.series.press[i];

    chart.cur.innerHTML = `
      <rect x="${cellX.toFixed(2)}" y="${geo.wind.y}" width="${cellW.toFixed(2)}" height="${geo.wind.h}" rx="2" fill="none" stroke="rgba(255,255,255,0.62)" stroke-width="1"/>
      <line x1="${x.toFixed(2)}" y1="${lineTop}" x2="${x.toFixed(2)}" y2="${cloudTop}" stroke="rgba(77,163,255,0.9)" stroke-width="${big ? 1.3 : 1}"/>
      <line x1="${x.toFixed(2)}" y1="${cloudBottom}" x2="${x.toFixed(2)}" y2="${bottom}" stroke="rgba(77,163,255,0.9)" stroke-width="${big ? 1.3 : 1}"/>
      ${finite(temp) ? `<circle cx="${x.toFixed(2)}" cy="${tempY(temp).toFixed(2)}" r="${big ? 3 : 2.4}" fill="#ffb26b" stroke="#0b131d" stroke-width="1"/>` : ""}
      ${finite(press) ? `<circle cx="${x.toFixed(2)}" cy="${pressY(press).toFixed(2)}" r="${big ? 2.8 : 2.2}" fill="#a9b8ff" stroke="#0b131d" stroke-width="1"/>` : ""}
    `;
  }

  function refreshView() {
    updateReadout();
    updateCursor("compact");
    if (ui.sheetOpen) updateCursor("big");
  }

  // ---------------------------------------------------------------- table
  function skyIcon(cloudValue, rainValue, tempC, night) {
    if (finite(rainValue) && rainValue >= 0.1) return finite(tempC) && tempC < 0 ? ICONS.snow : ICONS.rain;
    if (!finite(cloudValue) || cloudValue >= 72) return ICONS.cloud;
    if (cloudValue >= 32) return night ? ICONS.partlyNight : ICONS.partly;
    return night ? ICONS.moon : ICONS.sun;
  }

  function renderTable(kind) {
    const big = kind === "big";
    const table = $(big ? "point-sheet-table" : "point-table");
    const wrap = $(big ? "point-sheet-table-wrap" : "point-table-wrap");
    const hint = $(big ? "point-sheet-table-hint" : "point-table-hint");
    if (!table || !ui.series || !ui.times.length) return;

    const groups = dayGroups();
    const dayCells = groups.map((group) => `<th colspan="${group.count}">${dayHeaderLabel(group)}</th>`).join("");
    const hourCells = ui.times.map((time, i) => `<th class="${ui.night[i] ? "night" : ""}">${hourOnly(time)}</th>`).join("");
    const iconCells = ui.times.map((time, i) => `<th>${skyIcon(ui.series.cloud[i], ui.series.rain[i], ui.series.temp[i], ui.night[i])}</th>`).join("");

    const windCells = ui.times.map((time, i) => {
      const s = ui.series.speed[i];
      const d = ui.series.dir[i];
      if (!finite(s)) return '<td class="wind" style="background:rgba(255,255,255,0.035)">—</td>';
      const rgb = windRGB(s);
      const alpha = 0.2 + clamp(s / 14, 0, 1) * 0.5;
      const composed = rgb.map((channel, k) => Math.round(channel * alpha + PANEL_RGB[k] * (1 - alpha)));
      const ink = windInk(composed);
      const deg = finite(d) ? Math.round(d) % 360 : null;
      return `<td class="wind" style="background:rgba(${rgb[0]},${rgb[1]},${rgb[2]},${alpha.toFixed(2)})"${deg === null ? "" : ` title="${deg}° ${ctx.t("point.from")}"`}>
        <span class="wind-cell">
          ${deg === null ? "" : `<svg class="wc-arrow" viewBox="0 0 16 16" aria-hidden="true" style="transform:rotate(${toDirection(deg)}deg)">${arrowPath(ink)}</svg>`}
          <span class="wc-val" style="color:${ink}">${windText(s, 0)}</span>
        </span>
      </td>`;
    }).join("");

    const tempCells = ui.times.map((time, i) => {
      const value = ui.series.temp[i];
      return finite(value)
        ? `<td class="temp" style="background:${tempBg(value)}">${tempText(value, 0)}</td>`
        : '<td class="temp">—</td>';
    }).join("");

    const rainCells = ui.times.map((time, i) => {
      const value = ui.series.rain[i];
      return finite(value)
        ? `<td class="rain${value < 0.05 ? " zero" : ""}" style="background:${rainBg(value)}">${rainText(value, 1)}</td>`
        : '<td class="rain zero">—</td>';
    }).join("");

    const cloudCells = ui.times.map((time, i) => {
      const value = ui.series.cloud[i];
      return finite(value)
        ? `<td class="cloud" style="background:${cloudBg(value)}">${ctx.fmt(value, 0)}</td>`
        : '<td class="cloud">—</td>';
    }).join("");

    const pressCells = ui.times.map((time, i) => {
      const value = ui.series.press[i];
      if (!finite(value)) return '<td class="press">—</td>';
      const prev = ui.series.press[i - 1];
      const diff = finite(prev) ? value - prev : 0;
      const trend = diff > 80 ? "↑" : diff < -80 ? "↓" : "→";
      return `<td class="press">${pressText(value, 0)}<span class="trend">${trend}</span></td>`;
    }).join("");

    table.innerHTML = `<thead>
      <tr class="day-row"><th class="corner"></th>${dayCells}</tr>
      <tr class="hour-row"><th class="corner">${ctx.t("point.time")}</th>${hourCells}</tr>
      <tr class="icon-row"><th class="corner"></th>${iconCells}</tr>
    </thead>
    <tbody>
      <tr><th scope="row">${ctx.t("point.rowWind")}<i>${unitText("wind")}</i></th>${windCells}</tr>
      <tr><th scope="row">${ctx.t("point.rowTemp")}<i>${unitText("temp")}</i></th>${tempCells}</tr>
      <tr><th scope="row">${ctx.t("point.rowRain")}<i>${unitText("precip")}</i></th>${rainCells}</tr>
      <tr><th scope="row">${ctx.t("point.rowCloud")}<i>%</i></th>${cloudCells}</tr>
      <tr><th scope="row">${ctx.t("point.rowPress")}<i>${unitText("pressure")}</i></th>${pressCells}</tr>
    </tbody>`;

    if (big) {
      const summary = $("point-sheet-summary");
      if (summary) {
        const temps = ui.series.temp.filter(finite);
        const winds = ui.series.speed.filter(finite);
        const rains = ui.series.rain.filter(finite);
        const parts = [];
        if (temps.length) parts.push(ctx.t("point.minTemp", { value: `${tempText(Math.min(...temps), 0)} ${unitText("temp")}` }));
        if (winds.length) parts.push(ctx.t("point.maxWind", { value: `${windText(Math.max(...winds), 0)} ${unitText("wind")}` }));
        if (rains.length) parts.push(ctx.t("point.maxRain", { value: `${rainText(Math.max(...rains), 1)} ${unitText("precip")}` }));
        summary.textContent = parts.join(" · ");
      }
    }

    if (hint && wrap) {
      requestAnimationFrame(() => {
        const overflow = wrap.scrollWidth > wrap.clientWidth + 2;
        wrap.classList.toggle("scrollable", overflow);
        hint.classList.toggle("hidden", !overflow);
      });
    }
  }

  // ---------------------------------------------------------------- tabs & sheet
  function setPointTab(tab, rerender = true) {
    ui.tab = tab;
    document.querySelectorAll("[data-point-tab]").forEach((button) => {
      const active = button.dataset.pointTab === tab;
      button.classList.toggle("active", active);
      button.setAttribute("aria-selected", String(active));
    });
    $("point-pane-chart").classList.toggle("hidden", tab !== "chart");
    $("point-pane-table").classList.toggle("hidden", tab !== "table");
    if (!rerender) return;
    if (tab === "chart") {
      renderChart("compact");
      updateCursor("compact");
      ensureSelectedVisible("compact");
    } else {
      renderTable("compact");
    }
    requestAnimationFrame(placePanel);
  }

  function setSheetTab(tab) {
    ui.sheetTab = tab;
    document.querySelectorAll("[data-point-sheet-tab]").forEach((button) => {
      const active = button.dataset.pointSheetTab === tab;
      button.classList.toggle("active", active);
      button.setAttribute("aria-selected", String(active));
    });
    $("point-sheet-pane-chart").classList.toggle("hidden", tab !== "chart");
    $("point-sheet-pane-table").classList.toggle("hidden", tab !== "table");
    if (tab === "chart") {
      renderChart("big");
      updateCursor("big");
      ensureSelectedVisible("big");
    } else {
      renderTable("big");
    }
  }

  function openSheet() {
    if (!ui.data) return;
    $("point-sheet").classList.remove("hidden");
    ui.sheetOpen = true;
    ui.sheetTab = "chart";
    setSheetTab("chart");
    updateReadout();
  }

  function closeSheet() {
    $("point-sheet").classList.add("hidden");
    ui.sheetOpen = false;
    ui.hover = null;
    refreshView();
  }

  function show(data, meta, step) {
    if (!data || !Array.isArray(data.time) || !data.time.length) return;
    prepare(data, meta, step);
    closeSheet();
    $("point-panel").classList.remove("hidden");
    ui.open = true;
    setPointTab("chart", false);
    renderHeader();
    renderTable("compact");
    renderChart("compact");
    refreshView();
    ensureSelectedVisible("compact");
    requestAnimationFrame(placePanel);
  }

  function close() {
    closeSheet();
    $("point-panel").classList.add("hidden");
    $("point-panel").style.left = "";
    $("point-panel").style.top = "";
    $("point-panel").style.right = "";
    ui.open = false;
    ui.hover = null;
    if (ctx.onClose) ctx.onClose();
  }

  function syncStep(step) {
    if (!ui.open || !ui.data) return;
    ui.selected = clamp(Number(step) || 0, 0, Math.max(0, ui.times.length - 1));
    ui.hover = null;
    refreshView();
    ensureSelectedVisible("compact");
    if (ui.sheetOpen) ensureSelectedVisible("big");
  }

  function setUnits(units) {
    ui.units = units || ctx.getUnits();
    if (!ui.data) return;
    renderHeader();
    renderTable("compact");
    if (ui.tab === "chart") renderChart("compact");
    if (ui.sheetOpen) {
      renderTable("big");
      if (ui.sheetTab === "chart") renderChart("big");
    }
    refreshView();
    requestAnimationFrame(placePanel);
  }

  function refresh() {
    if (!ui.data) return;
    ui.units = ctx.getUnits();
    renderHeader();
    renderTable("compact");
    if (ui.tab === "chart") renderChart("compact");
    if (ui.sheetOpen) {
      renderTable("big");
      if (ui.sheetTab === "chart") renderChart("big");
    }
    refreshView();
    requestAnimationFrame(placePanel);
  }

  // ---------------------------------------------------------------- interaction
  function indexAt(svg, chart, event) {
    const rect = svg.getBoundingClientRect();
    const x = ((event.clientX - rect.left) / rect.width) * chart.geo.w;
    return clamp(Math.floor((x - chart.geo.x0) / chart.cellW), 0, ui.times.length - 1);
  }

  function selectIndex(index) {
    ui.selected = clamp(index, 0, Math.max(0, ui.times.length - 1));
    ui.hover = null;
    refreshView();
    ctx.onStep(ui.selected);
  }

  function attachChart(svgId, kind) {
    const svg = $(svgId);
    if (!svg) return;
    svg.addEventListener("pointermove", (event) => {
      const chart = ui.charts[kind];
      if (!chart) return;
      ui.hover = indexAt(svg, chart, event);
      refreshView();
    });
    svg.addEventListener("pointerleave", () => {
      ui.hover = null;
      refreshView();
    });
    svg.addEventListener("click", (event) => {
      const chart = ui.charts[kind];
      if (!chart) return;
      selectIndex(indexAt(svg, chart, event));
    });
    svg.addEventListener("keydown", (event) => {
      const keys = ["ArrowLeft", "ArrowRight", "Home", "End"];
      if (!keys.includes(event.key)) return;
      event.preventDefault();
      const base = ui.hover === null ? ui.selected : ui.hover;
      let next = base;
      if (event.key === "ArrowLeft") next = base - 1;
      if (event.key === "ArrowRight") next = base + 1;
      if (event.key === "Home") next = 0;
      if (event.key === "End") next = ui.times.length - 1;
      selectIndex(next);
    });
  }

  function bind() {
    document.querySelectorAll("[data-point-tab]").forEach((button) => {
      button.addEventListener("click", () => setPointTab(button.dataset.pointTab));
    });
    document.querySelectorAll("[data-point-sheet-tab]").forEach((button) => {
      button.addEventListener("click", () => setSheetTab(button.dataset.pointSheetTab));
    });
    $("point-close").addEventListener("click", close);
    $("point-expand").addEventListener("click", openSheet);
    $("point-sheet-close").addEventListener("click", closeSheet);
    $("point-all").addEventListener("click", () => ctx.onAll());
    $("point-sheet").addEventListener("click", (event) => {
      if (event.target === $("point-sheet")) closeSheet();
    });
    document.addEventListener("keydown", (event) => {
      if (event.key !== "Escape") return;
      const modal = $("modal");
      if (modal && !modal.classList.contains("hidden")) return;
      if (ui.sheetOpen) closeSheet();
      else if (ui.open) close();
    });
    window.addEventListener("resize", () => {
      if (!ui.open) return;
      window.requestAnimationFrame(() => {
        if (ui.tab === "chart") {
          renderChart("compact");
          ensureSelectedVisible("compact");
        }
        if (ui.sheetOpen && ui.sheetTab === "chart") {
          renderChart("big");
          ensureSelectedVisible("big");
        }
        placePanel();
      });
    });
    attachChart("point-chart", "compact");
    attachChart("point-sheet-chart", "big");
  }

  window.WindconePoint = {
    init(context) {
      ctx = context;
      bind();
    },
    show,
    close,
    syncStep,
    setUnits,
    refresh,
    reposition: placePanel,
  };
})();
