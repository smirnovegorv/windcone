/* ==========================================================================
   windcone — forecast window demo
   Self-contained mock: synthetic 48 h point forecast, no API calls.
   The product front end (web/app.js) is intentionally not imported or changed.
   ========================================================================== */
(() => {
  "use strict";

  // ---------------------------------------------------------------- constants
  const TZ = "Europe/Moscow";
  const N = 8;
  const STEP_HOURS = 6;
  const START = Date.UTC(2026, 11, 2, 6, 0, 0); // 2 Dec 2026, 09:00 MSK, +6 h from the 00 UTC run
  const RUN_LABEL = "Aurora 1.5 · IFS 12Z";
  const NIGHT_FROM = 17; // local hour
  const NIGHT_TO = 8;
  const WIND_MAX = 16;
  const RAIN_MAX = 4;

  const $ = (id) => document.getElementById(id);
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

  // ---------------------------------------------------------------- i18n
  const STRINGS = {
    ru: {
      "demo.title": "демо окна прогноза",
      "demo.tag": "данные синтетические",
      "demo.toggle": "Окно",
      "demo.expand": "Развёрнутый вид",
      "demo.hint": "Клик по карте — новая точка · наведение на график показывает значения · клик закрепляет время",
      "tab.chart": "График",
      "tab.table": "Таблица",
      "scale.wind": "ветер",
      "table.hint": "Прокрутите вправо →",
      "foot.all": "Все переменные →",
      "sheet.kicker": "Прогноз для точки",
      "sheet.meteogram": "Метеограмма",
      "sheet.table": "Таблица",
      "sheet.note": "наведите курсор, чтобы прочитать значения",
      "today": "Сегодня",
      "tomorrow": "Завтра",
      "point": "Точка на карте",
      "row.wind": "ветер",
      "row.temp": "темп.",
      "row.rain": "осадки",
      "row.cloud": "облака",
      "row.press": "давл.",
      "unit.ms": "м/с",
      "unit.kmh": "км/ч",
      "unit.mph": "миль/ч",
      "unit.kn": "уз",
      "unit.mm": "мм",
      "unit.mmh": "мм/ч",
      "unit.mm6h": "мм/6ч",
      "unit.hpa": "гПа",
      "unit.pct": "%",
      "unit.c": "°C",
      "tz": "МСК",
      "hours": "48 ч",
      "run.src": "2 дек, 00:00 UTC · шаг 6 ч",
      "sheet.sub": "Aurora 1.5 · IFS 12Z · 2 дек, 00:00 UTC · шаг 6 ч · время местное (МСК)",
      "sheet.src": "Aurora 1.5 · IFS 12Z · синтетические данные для демонстрации дизайна",
      "tbl.time": "время",
      "toast.all": "Здесь откроется существующая модалка «Все переменные»",
      "summary": "Σ осадки {rain} · мин. T {tmin} · макс. ветер {wmax}",
    },
    en: {
      "demo.title": "forecast window demo",
      "demo.tag": "synthetic data",
      "demo.toggle": "Window",
      "demo.expand": "Expanded view",
      "demo.hint": "Click the map for a new point · hover the chart for values · click to pin the time",
      "tab.chart": "Chart",
      "tab.table": "Table",
      "scale.wind": "wind",
      "table.hint": "Scroll right →",
      "foot.all": "All variables →",
      "sheet.kicker": "Forecast for this point",
      "sheet.meteogram": "Meteogram",
      "sheet.table": "Table",
      "sheet.note": "hover the chart to read the values",
      "today": "Today",
      "tomorrow": "Tomorrow",
      "point": "Point on map",
      "row.wind": "wind",
      "row.temp": "temp.",
      "row.rain": "precip",
      "row.cloud": "cloud",
      "row.press": "press.",
      "unit.ms": "m/s",
      "unit.kmh": "km/h",
      "unit.mph": "mph",
      "unit.kn": "knots",
      "unit.mm": "mm",
      "unit.mmh": "mm/h",
      "unit.mm6h": "mm/6h",
      "unit.hpa": "hPa",
      "unit.pct": "%",
      "unit.c": "°C",
      "tz": "MSK",
      "hours": "48 h",
      "run.src": "Dec 2, 00:00 UTC · 6 h steps",
      "sheet.sub": "Aurora 1.5 · IFS 12Z · Dec 2, 00:00 UTC · 6 h steps · local time (MSK)",
      "sheet.src": "Aurora 1.5 · IFS 12Z · synthetic data for the design review",
      "tbl.time": "time",
      "toast.all": "The existing “All variables” modal opens here",
      "summary": "Σ precip {rain} · min T {tmin} · max wind {wmax}",
    },
  };

  const S = {
    lang: "ru",
    selected: 1,
    hover: null,
    tab: "chart",
    sheetTab: "chart",
    point: { lat: 60.02, lon: 30.25 },
    pct: { x: 0.78, y: 0.33 },
    windUnit: "ms",
    charts: { compact: null, big: null },
  };

  const WIND_UNITS = {
    ms: { factor: 1, label: "unit.ms", readout: 1 },
    kmh: { factor: 3.6, label: "unit.kmh", readout: 0 },
    mph: { factor: 2.23694, label: "unit.mph", readout: 0 },
    kn: { factor: 1.94384, label: "unit.kn", readout: 1 },
  };

  const t = (key, vars) => {
    let value = (STRINGS[S.lang] && STRINGS[S.lang][key]) || STRINGS.ru[key] || key;
    if (vars) {
      Object.keys(vars).forEach((name) => {
        value = value.replace(`{${name}}`, vars[name]);
      });
    }
    return value;
  };
  const locale = () => (S.lang === "ru" ? "ru-RU" : "en-US");

  function fmtN(value, digits = 1) {
    if (!Number.isFinite(value)) return "—";
    return new Intl.NumberFormat(locale(), {
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    }).format(value);
  }

  function fmtTemp(value, digits = 1) {
    if (!Number.isFinite(value)) return "—";
    return `${value < 0 ? "−" : ""}${fmtN(Math.abs(value), digits)}°`;
  }

  function tempNumber(value, digits = 0) {
    if (!Number.isFinite(value)) return "—";
    return `${value < 0 ? "−" : ""}${fmtN(Math.abs(value), digits)}`;
  }

  const fmtInt = (value) => (Number.isFinite(value) ? String(Math.round(value)) : "—");

  const windUnitLabel = () => t(WIND_UNITS[S.windUnit].label);
  const windValue = (value) => value * WIND_UNITS[S.windUnit].factor;
  const fmtSpeed = (value, digits = 0) => (Number.isFinite(value) ? fmtN(windValue(value), digits) : "—");

  // ---------------------------------------------------------------- time
  const times = Array.from({ length: N }, (_, i) => new Date(START + i * STEP_HOURS * 3600e3));
  const dateKeyFmt = new Intl.DateTimeFormat("en-CA", {
    timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit",
  });
  const hourFmt = new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hour: "2-digit", hour12: false });
  const hhmmFmt = new Intl.DateTimeFormat("ru-RU", {
    timeZone: TZ, hour: "2-digit", minute: "2-digit", hour12: false,
  });

  const dateKey = (d) => dateKeyFmt.format(d);
  const localHour = (d) => Number(hourFmt.format(d)) % 24;
  const dayMonth = (d) => new Intl.DateTimeFormat(locale(), {
    timeZone: TZ, day: "numeric", month: "short",
  }).format(d).replace(/\.$/, "");
  const weekday = (d) => {
    const value = new Intl.DateTimeFormat(locale(), {
      timeZone: TZ, weekday: "short",
    }).format(d);
    return value.charAt(0).toUpperCase() + value.slice(1);
  };
  const hhmm = (d) => hhmmFmt.format(d);
  const hourOnly = (d) => String(localHour(d)).padStart(2, "0");

  function isNightDate(d) {
    const h = localHour(d);
    return h < NIGHT_TO || h >= NIGHT_FROM;
  }
  const isNight = (i) => isNightDate(times[i]);

  function dayLabel(d) {
    const key = dateKey(d);
    const today = dateKey(times[0]);
    const tomorrow = dateKey(new Date(times[0].getTime() + 864e5));
    if (key === today) return t("today");
    if (key === tomorrow) return t("tomorrow");
    return weekday(d);
  }
  const dayLabelFull = (d) => `${dayLabel(d)} · ${dayMonth(d)}`;

  function dayHeaderLabel(group) {
    return group.count <= 1 ? dayMonth(group.time) : dayLabelFull(group.time);
  }

  // ---------------------------------------------------------------- synthetic data
  function mulberry32(seed) {
    let a = seed >>> 0;
    return () => {
      a = (a + 0x6d2b79f5) >>> 0;
      let x = Math.imul(a ^ (a >>> 15), 1 | a);
      x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
      return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
    };
  }
  const rnd = mulberry32(0x51c0ffee);

  function keyed(keys, x) {
    if (x <= keys[0][0]) return keys[0][1];
    for (let j = 0; j < keys.length - 1; j += 1) {
      const [x0, y0] = keys[j];
      const [x1, y1] = keys[j + 1];
      if (x <= x1) {
        let u = (x - x0) / (x1 - x0);
        u = u * u * (3 - 2 * u);
        return y0 + (y1 - y0) * u;
      }
    }
    return keys[keys.length - 1][1];
  }

  const KEYS = {
    temp: [[0, -3.4], [3, -2.6], [6, -1.9], [9, -2.3], [12, -3.1], [15, -3.9], [18, -4.7], [21, -5.3], [24, -4.9], [27, -5.7], [30, -6.4], [33, -7.0], [36, -7.4], [42, -8.0], [48, -8.6]],
    wind: [[0, 4.6], [6, 5.4], [12, 7.2], [18, 9.6], [24, 12.4], [30, 14.8], [33, 13.6], [36, 10.2], [42, 7.4], [48, 6.2]],
    dirFrom: [[0, 215], [6, 225], [12, 240], [18, 255], [24, 270], [30, 285], [33, 300], [36, 310], [42, 318], [48, 322]],
    rain: [[0, 0], [6, 0], [8, 0.2], [10, 0.7], [12, 0.5], [14, 0.2], [16, 0.1], [18, 0], [21, 0], [24, 0.3], [27, 0.9], [30, 2.2], [33, 3.4], [35, 2.8], [37, 1.2], [39, 0.5], [42, 0.15], [45, 0], [48, 0]],
    cloud: [[0, 50], [4, 65], [8, 85], [12, 96], [16, 100], [20, 88], [24, 70], [27, 85], [30, 98], [33, 100], [36, 96], [39, 80], [42, 62], [48, 55]],
    press: [[0, 1013], [6, 1011], [12, 1008], [18, 1005], [24, 1002], [30, 997], [33, 996], [36, 999], [42, 1004], [48, 1009]],
  };

  const temp = [];
  const speed = [];
  const dirFrom = [];
  const rain = [];
  const cloud = [];
  const press = [];

  for (let i = 0; i < N; i += 1) {
    const h = i * STEP_HOURS;

    temp.push(Number((keyed(KEYS.temp, h) + (rnd() - 0.5) * 0.5).toFixed(2)));

    const w = keyed(KEYS.wind, h);
    speed.push(Number(Math.max(0.2, w * (1 + (rnd() - 0.5) * 0.05)).toFixed(2)));

    const from = keyed(KEYS.dirFrom, h) + (rnd() - 0.5) * 4;
    dirFrom.push(from % 360);

    const r = keyed(KEYS.rain, h);
    rain.push(Number((r > 0.04 ? Math.max(0, r * (0.72 + rnd() * 0.5)) : 0).toFixed(2)));

    cloud.push(Number(clamp(keyed(KEYS.cloud, h) + (rnd() - 0.5) * 5, 0, 100).toFixed(0)));

    press.push(Number((keyed(KEYS.press, h) + (rnd() - 0.5) * 0.6).toFixed(1)));
  }

  // ---------------------------------------------------------------- colours
  const WIND_STOPS = [
    [0, [46, 158, 150]],
    [4, [86, 192, 127]],
    [8, [201, 210, 79]],
    [12, [240, 169, 58]],
    [16, [234, 95, 71]],
  ];
  const PANEL_RGB = [13, 23, 34];

  function windRGB(value) {
    const v = clamp(value, 0, WIND_MAX);
    for (let i = 0; i < WIND_STOPS.length - 1; i += 1) {
      const [v0, c0] = WIND_STOPS[i];
      const [v1, c1] = WIND_STOPS[i + 1];
      if (v <= v1) {
        const u = (v - v0) / (v1 - v0);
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

  // ---------------------------------------------------------------- icons
  const ICONS = {
    sun: '<svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="3" fill="#ffd27a"/><g stroke="#ffd27a" stroke-width="1.1" stroke-linecap="round"><path d="M8 1.2v1.7M8 13.1v1.7M1.2 8h1.7M13.1 8h1.7M3.2 3.2l1.2 1.2M11.6 11.6l1.2 1.2M3.2 12.8l1.2-1.2M11.6 4.4l1.2-1.2"/></g></svg>',
    moon: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M10.9 2.5a5.9 5.9 0 1 0 2.6 9.1A6.4 6.4 0 0 1 10.9 2.5Z" fill="#d7e3f2"/></svg>',
    cloud: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4.3 12.6h7.2a2.8 2.8 0 0 0 .2-5.6 4 4 0 0 0-7.7-.9 3.4 3.4 0 0 0 .3 6.5Z" fill="#c6d2e0"/></svg>',
    partly: '<svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="5.8" cy="5.2" r="2.4" fill="#ffd27a"/><g stroke="#ffd27a" stroke-width="1" stroke-linecap="round"><path d="M5.8 1.4v1M1.9 5.2h1M3.1 2.5l.7.7"/></g><path d="M6.2 13.2h6.4a2.5 2.5 0 0 0 .1-5 3.5 3.5 0 0 0-6.8-.8 3 3 0 0 0 .3 5.8Z" fill="#c6d2e0"/></svg>',
    partlyNight: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8.2 1.9a4.4 4.4 0 1 0 2 6.9A4.9 4.9 0 0 1 8.2 1.9Z" fill="#d7e3f2"/><path d="M6.2 13.2h6.4a2.5 2.5 0 0 0 .1-5 3.5 3.5 0 0 0-6.8-.8 3 3 0 0 0 .3 5.8Z" fill="#c6d2e0"/></svg>',
    rain: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4.3 10.6h7.2a2.8 2.8 0 0 0 .2-5.6 4 4 0 0 0-7.7-.9 3.4 3.4 0 0 0 .3 6.5Z" fill="#c6d2e0"/><g stroke="#5aa7ff" stroke-width="1.1" stroke-linecap="round"><path d="M5.6 12.1 5 14M8.2 12.1 7.6 14M10.8 12.1 10.2 14"/></g></svg>',
    snow: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4.3 10.2h7.2a2.8 2.8 0 0 0 .2-5.6 4 4 0 0 0-7.7-.9 3.4 3.4 0 0 0 .3 6.5Z" fill="#c6d2e0"/><g stroke="#9fd0ff" stroke-width="1" stroke-linecap="round"><path d="M5.4 12.1v2.1M4.4 13.1h2M10.6 12.1v2.1M9.6 13.1h2"/></g></svg>',
  };

  function skyIcon(cloudValue, rainValue, tempValue, night) {
    if (rainValue >= 0.12) return tempValue < 0 ? ICONS.snow : ICONS.rain;
    if (cloudValue >= 72) return ICONS.cloud;
    if (cloudValue >= 32) return night ? ICONS.partlyNight : ICONS.partly;
    return night ? ICONS.moon : ICONS.sun;
  }

  // ---------------------------------------------------------------- geometry
  const GEO_C = {
    w: 372,
    h: 298,
    gutter: 46,
    x0: 46,
    x1: 366,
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

  const GEO_B = {
    w: 900,
    h: 446,
    gutter: 64,
    x0: 64,
    x1: 892,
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

  const GEO_BM = {
    w: 390,
    h: 326,
    gutter: 42,
    x0: 42,
    x1: 384,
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

  // ---------------------------------------------------------------- chart
  function dayGroupsOf(indexes) {
    const groups = [];
    indexes.forEach((i) => {
      const key = dateKey(times[i]);
      const last = groups[groups.length - 1];
      if (!last || last.key !== key) {
        groups.push({ key, start: i, count: 1, time: times[i] });
      } else {
        last.count += 1;
      }
    });
    return groups;
  }

  function nightRuns() {
    const runs = [];
    let start = -1;
    for (let i = 0; i <= N; i += 1) {
      const on = i < N && isNight(i);
      if (on && start < 0) start = i;
      if (!on && start >= 0) {
        runs.push([start, i]);
        start = -1;
      }
    }
    return runs;
  }

  function arrowStroke(size, colour, width) {
    const a = size;
    return `<path d="M0,${a.toFixed(2)} L0,${(-a).toFixed(2)} M${(-a * 0.55).toFixed(2)},${(-a * 0.25).toFixed(2)} L0,${(-a).toFixed(2)} L${(a * 0.55).toFixed(2)},${(-a * 0.25).toFixed(2)}" fill="none" stroke="${colour}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"/>`;
  }

  function rowLabel(geo, big, row, name, unit, colour) {
    const f = geo.fonts;
    const y1 = row.y + (big ? 18 : 11);
    const y2 = row.y + (big ? 31 : 21);
    return `<g>
      <rect x="0" y="${row.y + 2}" width="2" height="${Math.max(8, row.h - 4)}" rx="1" fill="${colour}" opacity="0.85"/>
      <text x="7" y="${y1}" font-size="${f.row}" fill="#93a6ba">${name}</text>
      <text x="7" y="${y2}" font-size="${f.unit}" fill="#657b90">${unit}</text>
    </g>`;
  }

  function renderChart(kind) {
    const big = kind === "big";
    const geo = big ? (window.innerWidth <= 720 ? GEO_BM : GEO_B) : GEO_C;
    const svg = $(big ? "big-chart" : "chart");
    svg.setAttribute("viewBox", `0 0 ${geo.w} ${geo.h}`);
    const id = big ? "b" : "c";
    const f = geo.fonts;
    const step = (geo.x1 - geo.x0) / N;
    const cx = (i) => geo.x0 + (i + 0.5) * step;

    const tMin = Math.min(...temp) - 0.8;
    const tMax = Math.max(...temp) + 0.8;
    const tempBase = geo.temp.y + geo.temp.h - 2;
    const tempTop = geo.temp.y + (big ? 10 : 7);
    const tempY = (v) => tempBase - ((v - tMin) / (tMax - tMin)) * (tempBase - tempTop);

    const cellCount = N;
    const cellW = (geo.x1 - geo.x0) / cellCount;

    const rainBase = geo.rain.y + geo.rain.h;
    const rainY = (v) => rainBase - clamp(v / RAIN_MAX, 0, 1) * (geo.rain.h - 2);

    const pMin = Math.min(...press) - 1;
    const pMax = Math.max(...press) + 1;
    const pressY = (v) => geo.press.y + geo.press.h - 3 - ((v - pMin) / (pMax - pMin)) * (geo.press.h - 6);

    const plotBottom = geo.press.y + geo.press.h;
    const dense = big && geo.w > 500;
    const out = [];

    out.push(`<defs>
      <linearGradient id="${id}tg" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#ffb26b" stop-opacity="0.28"/>
        <stop offset="1" stop-color="#ffb26b" stop-opacity="0"/>
      </linearGradient>
      <linearGradient id="${id}rg" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#6fb6ff" stop-opacity="0.95"/>
        <stop offset="1" stop-color="#3d7fd6" stop-opacity="0.5"/>
      </linearGradient>
    </defs>`);

    // night bands, plot + axis
    nightRuns().forEach(([start, end]) => {
      const x = geo.x0 + start * step;
      const w = (end - start) * step;
      out.push(`<rect x="${x.toFixed(2)}" y="${geo.axis.bottom}" width="${w.toFixed(2)}" height="${plotBottom - geo.axis.bottom}" fill="rgba(80,120,178,0.055)"/>`);
      out.push(`<rect x="${x.toFixed(2)}" y="${geo.axis.nightTop}" width="${w.toFixed(2)}" height="${geo.axis.bottom - geo.axis.nightTop}" fill="rgba(80,120,178,0.16)"/>`);
    });

    // day separators
    dayGroupsOf(times.map((_, i) => i)).forEach((g) => {
      if (g.start === 0) return;
      const x = geo.x0 + g.start * step;
      out.push(`<line x1="${x.toFixed(2)}" y1="${geo.axis.nightTop}" x2="${x.toFixed(2)}" y2="${plotBottom}" stroke="rgba(122,152,184,0.2)" stroke-width="1" stroke-dasharray="2 3"/>`);
    });

    // row guides
    [geo.temp, geo.rain, geo.cloud, geo.press].forEach((row) => {
      out.push(`<line x1="${geo.x0}" y1="${row.y - 2}" x2="${geo.x1}" y2="${row.y - 2}" stroke="rgba(255,255,255,0.05)" stroke-width="1"/>`);
    });

    // day labels
    dayGroupsOf(times.map((_, i) => i)).forEach((g) => {
      out.push(`<text x="${(geo.x0 + g.start * step + 3).toFixed(2)}" y="${geo.axis.day}" font-size="${f.day}" font-weight="600" fill="#cfe0ef">${dayHeaderLabel(g)}</text>`);
    });

    // hour labels: one per model step
    for (let i = 0; i < N; i += 1) {
      const anchor = i === 0 ? "start" : "middle";
      const x = i === 0 ? geo.x0 + 2 : cx(i);
      const night = isNight(i);
      out.push(`<text x="${x.toFixed(2)}" y="${geo.axis.hour}" text-anchor="${anchor}" font-size="${f.hour}" fill="${night ? "#6b8096" : "#8ea2b8"}">${hourOnly(times[i])}</text>`);
    }

    // row labels
    out.push(rowLabel(geo, big, geo.wind, t("row.wind"), windUnitLabel(), "#58c07f"));
    out.push(rowLabel(geo, big, geo.temp, t("row.temp"), t("unit.c"), "#ffb26b"));
    out.push(rowLabel(geo, big, geo.rain, t("row.rain"), t("unit.mmh"), "#5aa7ff"));
    out.push(rowLabel(geo, big, geo.cloud, t("row.cloud"), t("unit.pct"), "#b9c8da"));
    out.push(rowLabel(geo, big, geo.press, t("row.press"), t("unit.hpa"), "#a9b8ff"));

    // wind: 3-hour coloured cells, speed / arrow / direction
    for (let c = 0; c < cellCount; c += 1) {
      const x = geo.x0 + c * cellW;
      const rgb = windRGB(speed[c]);
      const alpha = 0.8;
      const composed = rgb.map((channel, k) => Math.round(channel * alpha + PANEL_RGB[k] * (1 - alpha)));
      const ink = windInk(composed);
      const bx = x + cellW / 2;
      const deg = Math.round(dirFrom[c]) % 360;
      out.push(`<rect x="${x.toFixed(2)}" y="${geo.wind.y}" width="${cellW.toFixed(2)}" height="${geo.wind.h}" fill="rgba(${rgb[0]},${rgb[1]},${rgb[2]},${alpha})"><title>${fmtSpeed(speed[c], 0)} ${windUnitLabel()} · ${deg}°</title></rect>`);
      out.push(`<g>
        <text class="wind-label" x="${bx.toFixed(2)}" y="${(geo.wind.y + geo.windText.speed).toFixed(2)}" text-anchor="middle" font-size="${geo.cell.speed}" font-weight="600" fill="${ink}">${fmtSpeed(speed[c], 0)}</text>
        <g transform="translate(${bx.toFixed(2)},${(geo.wind.y + geo.windText.arrow).toFixed(2)}) rotate(${dirFrom[c].toFixed(0)})">${arrowStroke(geo.arrow, ink, geo.arrowWidth)}</g>
        <text class="wind-label" x="${bx.toFixed(2)}" y="${(geo.wind.y + geo.windText.deg).toFixed(2)}" text-anchor="middle" font-size="${geo.cell.deg}" fill="${ink}">${deg}°</text>
      </g>`);
    }

    // temperature
    const tempPts = temp.map((v, i) => [cx(i), tempY(v)]);
    const tempLine = tempPts.map(([x, y], k) => `${k ? "L" : "M"}${x.toFixed(2)},${y.toFixed(2)}`).join(" ");
    const tempArea = `M${tempPts[0][0].toFixed(2)},${tempBase} ${tempPts.map(([x, y]) => `L${x.toFixed(2)},${y.toFixed(2)}`).join(" ")} L${tempPts[tempPts.length - 1][0].toFixed(2)},${tempBase} Z`;
    out.push(`<path d="${tempArea}" fill="url(#${id}tg)"/>`);
    out.push(`<path d="${tempLine}" fill="none" stroke="#ffb26b" stroke-width="${big ? 2 : 1.6}" stroke-linejoin="round" stroke-linecap="round"/>`);

    const tempLabels = dense ? [0, 1, 2, 3, 4, 5, 6, 7] : [1, 3, 5, 7];
    tempLabels.forEach((i) => {
      const y = Math.max(tempY(temp[i]) - 5, geo.temp.y + 8);
      out.push(`<text x="${cx(i).toFixed(2)}" y="${y.toFixed(2)}" text-anchor="middle" font-size="${f.value}" fill="#f0c08e">${fmtTemp(temp[i], 0)}</text>`);
    });

    // rain
    rain.forEach((v, i) => {
      if (v <= 0.02) return;
      const top = rainY(v);
      const bw = Math.max(1.2, step * 0.62);
      out.push(`<rect x="${(cx(i) - bw / 2).toFixed(2)}" y="${top.toFixed(2)}" width="${bw.toFixed(2)}" height="${(rainBase - top).toFixed(2)}" rx="0.8" fill="url(#${id}rg)"/>`);
    });
    const peak = rain.indexOf(Math.max(...rain));
    if (rain[peak] >= 0.3) {
      out.push(`<text x="${cx(peak).toFixed(2)}" y="${(rainY(rain[peak]) - 3).toFixed(2)}" text-anchor="middle" font-size="${f.value}" fill="#9cc9ff">${fmtN(rain[peak], 1)}</text>`);
    }

    // clouds: filled squares, one per model step
    const cloudSize = geo.cloud.size;
    const cloudTop = geo.cloud.y + 4;
    const cloudTextY = cloudTop + cloudSize + (geo.w > 500 ? 12 : big ? 9 : 10);
    for (let i = 0; i < N; i += 1) {
      const x = cx(i) - cloudSize / 2;
      const fillH = ((cloudSize - 2) * cloud[i]) / 100;
      out.push(`<rect x="${x.toFixed(2)}" y="${cloudTop}" width="${cloudSize}" height="${cloudSize}" rx="2" fill="rgba(255,255,255,0.03)" stroke="rgba(190,205,220,0.35)" stroke-width="1"><title>${cloud[i]}%</title></rect>`);
      if (fillH > 0.5) {
        out.push(`<rect x="${(x + 1).toFixed(2)}" y="${(cloudTop + 1 + (cloudSize - 2) - fillH).toFixed(2)}" width="${cloudSize - 2}" height="${fillH.toFixed(2)}" rx="1" fill="rgba(201,212,226,0.6)"/>`);
      }
      out.push(`<text x="${cx(i).toFixed(2)}" y="${cloudTextY}" text-anchor="middle" font-size="${f.cloud}" fill="#c9d4e2">${cloud[i]}%</text>`);
    }

    // pressure
    const pressLine = press.map((v, i) => `${i ? "L" : "M"}${cx(i).toFixed(2)},${pressY(v).toFixed(2)}`).join(" ");
    out.push(`<path d="${pressLine}" fill="none" stroke="#a9b8ff" stroke-width="${big ? 1.8 : 1.3}" stroke-linejoin="round" stroke-linecap="round"/>`);

    const pressLabels = dense ? [0, 2, 4, 6, 7] : [0, 4, 7];
    pressLabels.forEach((i) => {
      const x = i === 0 ? geo.x0 + 2 : i === N - 1 ? geo.x1 - 2 : cx(i);
      const anchor = i === 0 ? "start" : i === N - 1 ? "end" : "middle";
      const y = clamp(pressY(press[i]) - 8, geo.press.y + 8, geo.press.y + geo.press.h - 2);
      out.push(`<text x="${x.toFixed(2)}" y="${y.toFixed(2)}" text-anchor="${anchor}" font-size="${f.value - 0.5}" fill="#a9b8ff">${Math.round(press[i])}</text>`);
    });

    out.push('<g class="cur"></g>');
    svg.innerHTML = out.join("");

    S.charts[kind] = {
      geo, step, cx, cellW, tempY, rainY, pressY,
      cur: svg.querySelector(".cur"),
    };
    updateCursor(kind);
  }

  function updateCursor(kind) {
    const st = S.charts[kind];
    if (!st || !st.cur) return;
    const i = S.hover === null ? S.selected : S.hover;
    const { geo, cx } = st;
    const x = cx(i);
    const bottom = geo.press.y + geo.press.h;
    const ty = st.tempY(temp[i]);
    const py = st.pressY(press[i]);
    const big = kind === "big";
    const cell = i;
    const cellX = geo.x0 + cell * st.cellW;
    const lineTop = geo.wind.y + geo.wind.h;
    const cloudTop = geo.cloud.y;
    const cloudBottom = geo.cloud.y + geo.cloud.h;
    st.cur.innerHTML = `
      <rect x="${cellX.toFixed(2)}" y="${geo.wind.y}" width="${st.cellW.toFixed(2)}" height="${geo.wind.h}" rx="2" fill="none" stroke="rgba(255,255,255,0.62)" stroke-width="1"/>
      <line x1="${x.toFixed(2)}" y1="${lineTop}" x2="${x.toFixed(2)}" y2="${cloudTop}" stroke="rgba(77,163,255,0.9)" stroke-width="${big ? 1.3 : 1}"/>
      <line x1="${x.toFixed(2)}" y1="${cloudBottom}" x2="${x.toFixed(2)}" y2="${bottom}" stroke="rgba(77,163,255,0.9)" stroke-width="${big ? 1.3 : 1}"/>
      <circle cx="${x.toFixed(2)}" cy="${ty.toFixed(2)}" r="${big ? 3 : 2.4}" fill="#ffb26b" stroke="#0b131d" stroke-width="1"/>
      <circle cx="${x.toFixed(2)}" cy="${py.toFixed(2)}" r="${big ? 2.8 : 2.2}" fill="#a9b8ff" stroke="#0b131d" stroke-width="1"/>
    `;
  }

  // ---------------------------------------------------------------- readout
  function setArrow(node, deg) {
    if (!node) return;
    node.style.transform = `rotate(${deg}deg)`;
  }

  function updateReadout() {
    const i = S.hover === null ? S.selected : S.hover;
    const d = times[i];

    $("ro-day").textContent = dayLabel(d);
    $("ro-hour").textContent = hhmm(d);
    $("ro-temp").textContent = fmtTemp(temp[i]);
    $("ro-wind").textContent = fmtSpeed(speed[i], WIND_UNITS[S.windUnit].readout);
    $("ro-rain").textContent = rain[i] < 0.05 ? "0" : fmtN(rain[i], 1);
    $("ro-cloud").textContent = fmtN(cloud[i], 0);
    setArrow($("ro-arrow"), dirFrom[i]);

    $("sheet-ro-day").textContent = dayLabel(d);
    $("sheet-ro-hour").textContent = hhmm(d);
    $("sheet-ro-temp").textContent = fmtTemp(temp[i]);
    $("sheet-ro-wind").textContent = fmtSpeed(speed[i], WIND_UNITS[S.windUnit].readout);
    $("sheet-ro-rain").textContent = rain[i] < 0.05 ? "0" : fmtN(rain[i], 1);
    $("sheet-ro-cloud").textContent = fmtN(cloud[i], 0);
    $("sheet-ro-press").textContent = fmtInt(press[i]);
    setArrow($("sheet-ro-arrow"), dirFrom[i]);
  }

  function refresh() {
    updateCursor("compact");
    updateCursor("big");
    updateReadout();
  }

  // ---------------------------------------------------------------- table
  function stepRows() {
    return times.map((time, i) => ({
      i,
      time,
      wind: speed[i],
      dir: dirFrom[i],
      temp: temp[i],
      rain: rain[i] * STEP_HOURS,
      cloud: cloud[i],
      press: press[i],
      night: isNight(i),
    }));
  }

  function arrowPath(fill) {
    return `<path d="M8 1.6 12.4 9.2H9.3V14.4H6.7V9.2H3.6Z" fill="${fill}"/>`;
  }

  function renderTable(kind) {
    const big = kind === "big";
    const table = $(big ? "big-table" : "wg");
    const wrap = $(big ? "big-tbl-wrap" : "tbl-wrap");
    const hint = $("tbl-hint");
    if (!table) return;

    const rows = stepRows();
    const groups = [];
    rows.forEach((r, index) => {
      const key = dateKey(r.time);
      const last = groups[groups.length - 1];
      if (!last || last.key !== key) groups.push({ key, start: index, count: 1, time: r.time });
      else last.count += 1;
    });

    const dayCells = groups
      .map((g) => `<th colspan="${g.count}">${dayHeaderLabel(g)}</th>`)
      .join("");

    const hourCells = rows
      .map((r) => `<th class="${isNightDate(r.time) ? "night" : ""}">${hourOnly(r.time)}</th>`)
      .join("");

    const iconCells = rows
      .map((r) => `<th>${skyIcon(r.cloud, r.rain, r.temp, isNightDate(r.time))}</th>`)
      .join("");

    const windCells = rows.map((r) => {
      const rgb = windRGB(r.wind);
      const alpha = 0.2 + clamp(r.wind / 14, 0, 1) * 0.5;
      const composed = rgb.map((channel, k) => Math.round(channel * alpha + PANEL_RGB[k] * (1 - alpha)));
      const ink = windInk(composed);
      return `<td class="wind" style="background:rgba(${rgb[0]},${rgb[1]},${rgb[2]},${alpha.toFixed(2)})">
        <span class="wind-cell">
          <svg class="wc-arrow" viewBox="0 0 16 16" aria-hidden="true" style="transform:rotate(${r.dir.toFixed(0)}deg)">${arrowPath(ink)}</svg>
          <span class="wc-val" style="color:${ink}">${fmtSpeed(r.wind, 0)}</span>
        </span>
      </td>`;
    }).join("");

    const tempCells = rows
      .map((r) => `<td class="temp" style="background:${tempBg(r.temp)}">${tempNumber(r.temp)}</td>`)
      .join("");

    const rainCells = rows
      .map((r) => `<td class="rain${r.rain < 0.05 ? " zero" : ""}" style="background:${rainBg(r.rain)}">${r.rain < 0.05 ? "—" : fmtN(r.rain, 1)}</td>`)
      .join("");

    const cloudCells = rows
      .map((r) => `<td class="cloud" style="background:${cloudBg(r.cloud)}">${fmtN(r.cloud, 0)}</td>`)
      .join("");

    const pressCells = rows.map((r, index) => {
      const prev = rows[index - 1] ? rows[index - 1].press : r.press;
      const diff = r.press - prev;
      const trend = diff > 0.8 ? "↑" : diff < -0.8 ? "↓" : "→";
      return `<td class="press">${fmtInt(r.press)}<span class="trend">${trend}</span></td>`;
    }).join("");

    table.innerHTML = `<thead>
      <tr class="day-row"><th class="corner"></th>${dayCells}</tr>
      <tr class="hour-row"><th class="corner">${t("tbl.time")}</th>${hourCells}</tr>
      <tr class="icon-row"><th class="corner"></th>${iconCells}</tr>
    </thead>
    <tbody>
      <tr><th scope="row">${t("row.wind")}<i>${windUnitLabel()}</i></th>${windCells}</tr>
      <tr><th scope="row">${t("row.temp")}<i>${t("unit.c")}</i></th>${tempCells}</tr>
      <tr><th scope="row">${t("row.rain")}<i>${t("unit.mm6h")}</i></th>${rainCells}</tr>
      <tr><th scope="row">${t("row.cloud")}<i>${t("unit.pct")}</i></th>${cloudCells}</tr>
      <tr><th scope="row">${t("row.press")}<i>${t("unit.hpa")}</i></th>${pressCells}</tr>
    </tbody>`;

    if (big) {
      const summary = $("big-summary");
      if (summary) {
        const totalRain = rows.reduce((acc, row) => acc + row.rain, 0);
        summary.textContent = t("summary", {
          rain: `${fmtN(totalRain, 1)} ${t("unit.mm")}`,
          tmin: fmtTemp(Math.min(...temp), 0),
          wmax: `${fmtSpeed(Math.max(...speed), 0)} ${windUnitLabel()}`,
        });
      }
    }

    if (hint && !big) {
      requestAnimationFrame(() => {
        const overflow = wrap && wrap.scrollWidth > wrap.clientWidth + 2;
        hint.classList.toggle("hidden", !overflow);
        if (wrap) wrap.classList.toggle("scrollable", overflow);
      });
    }
  }

  // ---------------------------------------------------------------- location
  const CITIES = [
    { lat: 59.94, lon: 30.31, ru: "Санкт-Петербург", en: "Saint Petersburg" },
    { lat: 55.75, lon: 37.62, ru: "Москва", en: "Moscow" },
    { lat: 60.17, lon: 24.94, ru: "Хельсинки", en: "Helsinki" },
    { lat: 59.44, lon: 24.75, ru: "Таллин", en: "Tallinn" },
    { lat: 56.95, lon: 24.11, ru: "Рига", en: "Riga" },
    { lat: 59.33, lon: 18.07, ru: "Стокгольм", en: "Stockholm" },
    { lat: 52.23, lon: 21.01, ru: "Варшава", en: "Warsaw" },
    { lat: 52.52, lon: 13.4, ru: "Берлин", en: "Berlin" },
    { lat: 50.45, lon: 30.52, ru: "Киев", en: "Kyiv" },
    { lat: 51.51, lon: -0.13, ru: "Лондон", en: "London" },
    { lat: 48.86, lon: 2.35, ru: "Париж", en: "Paris" },
    { lat: 59.91, lon: 10.75, ru: "Осло", en: "Oslo" },
    { lat: 55.68, lon: 12.57, ru: "Копенгаген", en: "Copenhagen" },
    { lat: 54.69, lon: 25.28, ru: "Вильнюс", en: "Vilnius" },
    { lat: 53.9, lon: 27.57, ru: "Минск", en: "Minsk" },
  ];

  function nearestCity(lat, lon) {
    let best = null;
    let bestD = Infinity;
    CITIES.forEach((city) => {
      const dx = (city.lon - lon) * Math.cos((lat * Math.PI) / 180);
      const dy = city.lat - lat;
      const d = Math.hypot(dx, dy);
      if (d < bestD) {
        bestD = d;
        best = city;
      }
    });
    return bestD <= 1.6 ? best : null;
  }

  function updateLocation() {
    const { lat, lon } = S.point;
    const city = nearestCity(lat, lon);
    const name = city ? city[S.lang] : t("point");
    $("fp-place").textContent = name;
    $("sheet-place").textContent = name;

    const coords = `${fmtN(Math.abs(lat), 2)}° ${lat >= 0 ? "N" : "S"} · ${fmtN(Math.abs(lon), 2)}° ${lon >= 0 ? "E" : "W"}`;
    $("fp-coords").textContent = coords;
    $("sheet-coords").textContent = coords;

    $("fp-run").textContent = RUN_LABEL;
    $("fp-src").textContent = t("run.src");
    $("sheet-sub").textContent = t("sheet.sub");
    $("sheet-src").textContent = t("sheet.src");
    $("tab-note").textContent = t("hours");
    document.querySelectorAll(".ro-tz").forEach((node) => { node.textContent = t("tz"); });
    document.querySelectorAll(".ro-wind i").forEach((node) => { node.textContent = windUnitLabel(); });
    document.querySelectorAll(".ro-rain i").forEach((node) => { node.textContent = t("unit.mm"); });
    document.querySelectorAll(".ro-cloud i").forEach((node) => { node.textContent = t("unit.pct"); });
    document.querySelectorAll(".ro-press i").forEach((node) => { node.textContent = t("unit.hpa"); });
  }

  // ---------------------------------------------------------------- popup placement
  const popup = $("popup");
  const pin = $("pin");

  function setPin() {
    pin.style.left = `${(S.pct.x * 100).toFixed(2)}%`;
    pin.style.top = `${(S.pct.y * 100).toFixed(2)}%`;
  }

  function placePopup() {
    if (window.innerWidth <= 900) {
      popup.style.left = "";
      popup.style.top = "";
      popup.style.transformOrigin = "";
      return;
    }
    const pinX = S.pct.x * window.innerWidth;
    const pinY = S.pct.y * window.innerHeight;
    const w = popup.offsetWidth || 460;
    const h = popup.offsetHeight || 460;

    let left = pinX - w - 34;
    if (left < 16) left = pinX + 34;
    left = clamp(left, 16, window.innerWidth - w - 16);

    let top = pinY - 128;
    top = clamp(top, 74, window.innerHeight - h - 16);

    popup.style.left = `${Math.round(left)}px`;
    popup.style.top = `${Math.round(top)}px`;
    popup.style.transformOrigin = left < pinX ? "100% 30%" : "0% 30%";
  }

  function showPopup() {
    popup.classList.remove("hidden");
    $("toggle-popup").classList.add("active");
    placePopup();
  }

  function hidePopup() {
    popup.classList.add("hidden");
    $("toggle-popup").classList.remove("active");
  }

  // ---------------------------------------------------------------- chart interaction
  function indexAt(svg, geo, event) {
    const rect = svg.getBoundingClientRect();
    const x = ((event.clientX - rect.left) / rect.width) * geo.w;
    const step = (geo.x1 - geo.x0) / N;
    return clamp(Math.floor((x - geo.x0) / step), 0, N - 1);
  }

  function attachChart(svgId, kind) {
    const svg = $(svgId);
    svg.addEventListener("pointermove", (event) => {
      const st = S.charts[kind];
      if (!st) return;
      S.hover = indexAt(svg, st.geo, event);
      refresh();
    });
    svg.addEventListener("pointerleave", () => {
      S.hover = null;
      refresh();
    });
    svg.addEventListener("click", (event) => {
      const st = S.charts[kind];
      if (!st) return;
      S.selected = indexAt(svg, st.geo, event);
      S.hover = null;
      refresh();
    });
    svg.addEventListener("keydown", (event) => {
      const keys = ["ArrowLeft", "ArrowRight", "Home", "End"];
      if (!keys.includes(event.key)) return;
      event.preventDefault();
      const base = S.hover === null ? S.selected : S.hover;
      let next = base;
      if (event.key === "ArrowLeft") next = base - 1;
      if (event.key === "ArrowRight") next = base + 1;
      if (event.key === "Home") next = 0;
      if (event.key === "End") next = N - 1;
      S.selected = clamp(next, 0, N - 1);
      S.hover = null;
      refresh();
    });
  }

  // ---------------------------------------------------------------- tabs & sheet
  function setPopupTab(which) {
    S.tab = which;
    document.querySelectorAll(".fp-tabs .tab").forEach((tab) => {
      const active = tab.dataset.tab === which;
      tab.classList.toggle("active", active);
      tab.setAttribute("aria-selected", String(active));
    });
    $("pane-chart").classList.toggle("hidden", which !== "chart");
    $("pane-table").classList.toggle("hidden", which !== "table");
    if (which === "table") {
      renderTable("compact");
    } else {
      renderChart("compact");
      refresh();
    }
  }

  function setSheetTab(which) {
    S.sheetTab = which;
    document.querySelectorAll(".sheet-tabs .tab").forEach((tab) => {
      const active = tab.dataset.sheetTab === which;
      tab.classList.toggle("active", active);
      tab.setAttribute("aria-selected", String(active));
    });
    $("sheet-pane-chart").classList.toggle("hidden", which !== "chart");
    $("sheet-pane-table").classList.toggle("hidden", which !== "table");
    if (which === "table") {
      renderTable("big");
    } else {
      renderChart("big");
      refresh();
    }
  }

  function openSheet() {
    $("overlay").classList.remove("hidden");
    if (S.sheetTab === "table") renderTable("big");
    else {
      renderChart("big");
      refresh();
    }
  }

  function closeSheet() {
    $("overlay").classList.add("hidden");
    S.hover = null;
    refresh();
  }

  let toastTimer = null;
  function toast(message) {
    const node = $("toast");
    node.textContent = message;
    node.classList.remove("hidden");
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => node.classList.add("hidden"), 2600);
  }

  // ---------------------------------------------------------------- i18n apply
  function renderWindUnits() {
    const select = $("wind-units");
    if (!select) return;
    select.innerHTML = Object.keys(WIND_UNITS)
      .map((key) => `<option value="${key}">${t(WIND_UNITS[key].label)}</option>`)
      .join("");
    select.value = S.windUnit;
  }

  function applyStatic() {
    document.documentElement.lang = S.lang;
    document.querySelectorAll("[data-i18n]").forEach((node) => {
      node.textContent = t(node.dataset.i18n);
    });
    document.querySelectorAll("#lang-switch button").forEach((button) => {
      button.classList.toggle("active", button.dataset.lang === S.lang);
    });
    renderWindUnits();
  }

  function renderAll() {
    applyStatic();
    updateLocation();
    renderChart("compact");
    renderChart("big");
    renderTable("compact");
    renderTable("big");
    refresh();
  }

  // ---------------------------------------------------------------- events
  $("lang-switch").addEventListener("click", (event) => {
    const button = event.target.closest("button[data-lang]");
    if (!button || button.dataset.lang === S.lang) return;
    S.lang = button.dataset.lang;
    renderAll();
    placePopup();
  });

  $("wind-units").addEventListener("change", (event) => {
    if (!WIND_UNITS[event.target.value]) return;
    S.windUnit = event.target.value;
    renderAll();
  });

  $("fp-close").addEventListener("click", hidePopup);
  $("fp-expand").addEventListener("click", openSheet);
  $("demo-expand").addEventListener("click", openSheet);
  $("sheet-close").addEventListener("click", closeSheet);

  $("toggle-popup").addEventListener("click", () => {
    if (popup.classList.contains("hidden")) showPopup();
    else hidePopup();
  });

  $("fp-all").addEventListener("click", () => toast(t("toast.all")));

  document.querySelectorAll(".fp-tabs .tab").forEach((tab) => {
    tab.addEventListener("click", () => setPopupTab(tab.dataset.tab));
  });
  document.querySelectorAll(".sheet-tabs .tab").forEach((tab) => {
    tab.addEventListener("click", () => setSheetTab(tab.dataset.sheetTab));
  });

  $("overlay").addEventListener("click", (event) => {
    if (event.target === $("overlay")) closeSheet();
  });

  document.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;
    if (!$("overlay").classList.contains("hidden")) closeSheet();
    else if (!popup.classList.contains("hidden")) hidePopup();
  });

  $("map").addEventListener("click", (event) => {
    if (event.target.closest(".fp, .demo-bar, .pin, .map-hint, .overlay")) return;
    const rect = $("map").getBoundingClientRect();
    const xPct = clamp((event.clientX - rect.left) / rect.width, 0.04, 0.96);
    const yPct = clamp((event.clientY - rect.top) / rect.height, 0.08, 0.92);

    S.pct = { x: xPct, y: yPct };
    S.point = {
      lat: 75 - 45 * yPct,
      lon: -23.5 + 69 * xPct,
    };
    setPin();
    updateLocation();
    showPopup();
    refresh();
  });

  pin.addEventListener("click", (event) => {
    event.stopPropagation();
    showPopup();
  });

  let narrowLayout = window.innerWidth <= 720;
  window.addEventListener("resize", () => {
    window.requestAnimationFrame(() => {
      placePopup();
      const isNarrow = window.innerWidth <= 720;
      if (isNarrow !== narrowLayout) {
        narrowLayout = isNarrow;
        renderChart("big");
      }
    });
  });

  // ---------------------------------------------------------------- boot
  const query = new URLSearchParams(window.location.search);
  if (query.get("lang") && STRINGS[query.get("lang")]) S.lang = query.get("lang");
  if (query.get("units") && WIND_UNITS[query.get("units")]) S.windUnit = query.get("units");
  if (query.has("index")) S.selected = clamp(Number(query.get("index")) || 0, 0, N - 1);

  setPin();
  attachChart("chart", "compact");
  attachChart("big-chart", "big");
  renderAll();
  showPopup();

  if (query.get("tab") === "table") setPopupTab("table");
  if (query.get("sheet")) {
    openSheet();
    if (query.get("sheetTab") === "table" || query.get("sheet") === "table") setSheetTab("table");
  }

  window.requestAnimationFrame(() => {
    placePopup();
    if (query.get("tab") !== "table") setPopupTab("chart");
    if (S.sheetTab !== "table") setSheetTab("chart");
  });

  // expose a tiny handle for demos, screenshots and manual review
  window.windconeDemo = {
    select(index) {
      S.selected = clamp(index, 0, N - 1);
      S.hover = null;
      refresh();
    },
    openSheet,
    closeSheet,
    setTab: setPopupTab,
    setSheetTab,
    setLang(lang) {
      if (!STRINGS[lang]) return;
      S.lang = lang;
      renderAll();
      placePopup();
    },
    setUnits(unit) {
      if (!WIND_UNITS[unit]) return;
      S.windUnit = unit;
      renderAll();
    },
  };
})();
