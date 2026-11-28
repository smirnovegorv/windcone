let API = "/api";

async function detectApi() {
  for (const candidate of ["/api", ""]) {
    try {
      const response = await fetch(`${candidate}/health`);
      if (response.ok) {
        API = candidate;
        return;
      }
    } catch (error) {
      /* try the next one */
    }
  }
}

async function api(path, options) {
  const response = await fetch(API + path, options);
  if (!response.ok) throw new Error(`${response.status} ${await response.text()}`);
  return response.json();
}

const UNIT_OPTIONS = {
  temp: [["c", "°C"], ["f", "°F"]],
  wind: [["ms", "м/с"], ["kmh", "км/ч"], ["mph", "миль/ч"], ["kn", "узлы"]],
  precip: [["mmh", "мм/ч"], ["inh", "дюйм/ч"]],
  pressure: [["hpa", "гПа"], ["mmhg", "мм рт. ст."], ["inhg", "дюйм рт. ст."]],
  cloud: [["frac", "0–1"]],
};

const state = {
  runId: null,
  runs: [],
  layers: [],
  layer: "t2m",
  step: 0,
  times: [],
  units: { temp: "c", wind: "ms", precip: "mmh", pressure: "hpa", cloud: "frac" },
  point: null,
};

const $ = (id) => document.getElementById(id);

async function api(path, options) {
  const response = await fetch(API + path, options);
  if (!response.ok) throw new Error(`${response.status} ${await response.text()}`);
  return response.json();
}

function familyOf(layerId) {
  return (state.layers.find((l) => l.id === layerId) || {}).family || "temp";
}

function unit() {
  return state.units[familyOf(state.layer)];
}

function tileUrl() {
  const tpl = `${API}/v1/runs/${state.runId}/tiles/${state.layer}/{step}/{z}/{x}/{y}.png?units=${unit()}`;
  return tpl.replace("{step}", String(state.step));
}

// ---------------------------------------------------------------- conversions
function convert(value, family, units) {
  if (value === null || value === undefined || Number.isNaN(value)) return "—";
  if (family === "temp") return units === "f" ? value * 9 / 5 + 32 : value;
  if (family === "wind") {
    const factor = { ms: 1, kmh: 3.6, mph: 2.23694, kn: 1.94384 }[units] || 1;
    return value * factor;
  }
  if (family === "precip") return units === "inh" ? value / 25.4 : value;
  if (family === "pressure") {
    const factor = { hpa: 1 / 100, mmhg: 0.750062, inhg: 0.02953 }[units] || 1 / 100;
    return value * factor;
  }
  return value;
}

function fmt(value, digits = 1) {
  if (value === "—" || value === null || value === undefined) return "—";
  return Number(value).toFixed(digits).replace(".", ",");
}

// ---------------------------------------------------------------- map
let map = null;

const OPACITY = { t2m: 0.8, wind: 0.82, tcc: 0.9, tp1h: 0.9, msl: 1 };

function opacityFor(layer) {
  return OPACITY[layer] ?? 0.8;
}

function buildMap() {
  map = new maplibregl.Map({
    container: "map",
    style: {
      version: 8,
      sources: {
        osm: {
          type: "raster",
          tiles: ["https://tile.openstreetmap.org/{z}/{x}/{y}.png"],
          tileSize: 256,
          attribution: "© OpenStreetMap",
        },
        weather: { type: "raster", tiles: [tileUrl()], tileSize: 256, maxzoom: 8 },
      },
      layers: [
        { id: "bg", type: "background", paint: { "background-color": "#0b1420" } },
        {
          id: "osm",
          type: "raster",
          source: "osm",
          paint: { "raster-opacity": 0.95, "raster-saturation": -1, "raster-contrast": 0.05, "raster-brightness-max": 0.92 },
        },
        {
          id: "weather",
          type: "raster",
          source: "weather",
          paint: { "raster-opacity": opacityFor(state.layer) },
        },
      ],
    },
    center: [30.3, 57.5],
    zoom: 3,
    maxZoom: 9,
    attributionControl: { compact: true },
  });

  map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right");

  map.on("click", async (event) => {
    const { lat, lng } = event.lngLat;
    await showPoint(lat, lng);
  });

  map.on("load", () => {
    map.resize();
    renderLayerButtons();
    renderUnits();
    updateLegend();
  });
}

function applyLayer() {
  renderLayerButtons();
  renderUnits();
  updateLegend();
  if (!map || !map.getSource("weather")) return;
  map.getSource("weather").setTiles([tileUrl()]);
  map.setPaintProperty("weather", "raster-opacity", opacityFor(state.layer));
}

function applyStep() {
  if (!map || !map.getSource("weather")) return;
  map.getSource("weather").setTiles([tileUrl()]);
  updateTimeLabel();
}

// ---------------------------------------------------------------- UI parts
function renderLayerButtons() {
  const box = $("layers");
  box.innerHTML = state.layers
    .map((l) => `<button data-layer="${l.id}" class="${l.id === state.layer ? "active" : ""}">${l.label}</button>`)
    .join("");
  box.querySelectorAll("button").forEach((button) => {
    button.addEventListener("click", () => {
      state.layer = button.dataset.layer;
      applyLayer();
    });
  });
}

function renderUnits() {
  const family = familyOf(state.layer);
  const select = $("units");
  select.innerHTML = UNIT_OPTIONS[family]
    .map(([value, label]) => `<option value="${value}" ${state.units[family] === value ? "selected" : ""}>${label}</option>`)
    .join("");
}

function updateTimeLabel() {
  const time = state.times[state.step] || "—";
  $("time-label").textContent = time.replace("T", " ").slice(0, 16) + " UTC";
  $("time").value = state.step;
  $("time").max = Math.max(0, state.times.length - 1);
}

async function updateLegend() {
  const legend = await api(`/v1/runs/${state.runId}/legend/${state.layer}?units=${unit()}`);
  $("legend-bar").style.background = `linear-gradient(90deg, ${legend.colors.join(",")})`;
  $("legend-min").textContent = fmt(legend.min);
  $("legend-max").textContent = fmt(legend.max);
  const label = legend.label + (legend.unit === "frac" ? "" : `, ${legend.unit_label || legend.unit}`);
  $("legend-label").textContent = label;
}

// ---------------------------------------------------------------- point panel
function windSpeed(u, v) {
  return Math.hypot(u, v);
}

async function showPoint(lat, lon) {
  const data = await api(`/v1/runs/${state.runId}/point?lat=${lat.toFixed(3)}&lon=${lon.toFixed(3)}`);
  state.point = data;
  $("point-title").textContent = `${lat.toFixed(2)}°, ${lon.toFixed(2)}°`;
  $("point-panel").classList.remove("hidden");

  const rows = data.time.map((time, index) => {
    const t = convert(data.series.t2m[index] - 273.15, "temp", state.units.temp);
    const ws = convert(windSpeed(data.series.u10m[index], data.series.v10m[index]), "wind", state.units.wind);
    const p = convert(data.series.msl[index], "pressure", state.units.pressure);
    const cloud = data.series.tcc[index];
    const rain = convert(data.series.tp1h[index] * 1000, "precip", state.units.precip);
    return `<tr><td>${time.slice(5, 16).replace("T", " ")}</td><td>${fmt(t)}</td>
            <td>${fmt(ws)}</td><td>${fmt(p, 0)}</td><td>${fmt(cloud * 100, 0)}</td><td>${fmt(rain, 2)}</td></tr>`;
  }).join("");

  $("point-body").innerHTML = `<table><thead><tr>
      <th>время</th><th>T</th><th>ветер</th><th>давл.</th><th>обл.%</th><th>осадки</th>
    </tr></thead><tbody>${rows}</tbody></table>`;
}

function showAll() {
  if (!state.point) return;
  const data = state.point;
  const names = Object.keys(data.series).sort();
  const rows = names.map((name) => {
    const cells = data.series[name].map((v) => `<td>${v === null ? "—" : fmt(v, 3)}</td>`).join("");
    return `<tr><td>${name}</td>${cells}</tr>`;
  }).join("");
  const head = data.time.map((t) => `<th>${t.slice(5, 16).replace("T", " ")}</th>`).join("");
  $("modal-body").innerHTML = `<table><thead><tr><th>переменная</th>${head}</tr></thead><tbody>${rows}</tbody></table>`;
  $("modal").classList.remove("hidden");
}

// ---------------------------------------------------------------- refresh / init
async function refreshForecast() {
  $("refresh").disabled = true;
  $("run-info").textContent = "запускаю прогноз…";
  const job = await api("/v1/jobs", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ model_id: "aurora-1.5-6h", days: 1, source: "ifs" }),
  });
  for (;;) {
    await new Promise((resolve) => setTimeout(resolve, 4000));
    const status = await api(`/v1/jobs/${job.job_id}`);
    $("run-info").textContent = `прогноз: ${status.stage} ${Math.round((status.progress || 0) * 100)}%`;
    if (status.state === "done") break;
    if (status.state === "failed") {
      $("run-info").textContent = "ошибка: " + (status.error || "");
      $("refresh").disabled = false;
      return;
    }
  }
  $("refresh").disabled = false;
  await loadRun();
}

async function loadRun() {
  const { runs } = await api("/v1/runs");
  state.runs = runs;
  if (!runs.length) {
    $("run-info").textContent = "прогонов нет — нажмите «Обновить»";
    return;
  }
  state.runId = runs[0].run_id;
  const meta = runs[0];
  $("run-info").textContent =
    `${meta.job.model_id} · ${meta.source || ""} · старт ${String(meta.job.init_time).slice(0, 16).replace("T", " ")} UTC`;

  const info = await api(`/v1/runs/${state.runId}/layers`);
  state.times = info.steps;
  state.layers = info.layers;
  state.step = 0;
  const params = new URLSearchParams(location.search);
  const wanted = params.get("layer");
  if (wanted && state.layers.find((l) => l.id === wanted)) state.layer = wanted;
  const stepParam = Number(params.get("step") || 0);
  if (!Number.isNaN(stepParam)) state.step = Math.min(Math.max(0, stepParam), state.times.length - 1);
  if (!state.layers.find((l) => l.id === state.layer)) state.layer = state.layers[0].id;

  if (!map) {
    buildMap();
    $("time").addEventListener("input", (event) => {
      state.step = Number(event.target.value);
      applyStep();
    });
    $("units").addEventListener("change", (event) => {
      state.units[familyOf(state.layer)] = event.target.value;
      applyLayer();
      if (state.point) showPoint(state.point.lat, state.point.lon > 180 ? state.point.lon - 360 : state.point.lon);
    });
  } else {
    renderLayerButtons();
    applyLayer();
    applyStep();
  }
  updateTimeLabel();
}

$("point-close").addEventListener("click", () => $("point-panel").classList.add("hidden"));
$("point-all").addEventListener("click", showAll);
$("modal-close").addEventListener("click", () => $("modal").classList.add("hidden"));
$("refresh").addEventListener("click", () => refreshForecast().catch((error) => {
  $("run-info").textContent = "ошибка: " + error.message;
  $("refresh").disabled = false;
}));

detectApi()
  .then(loadRun)
  .catch((error) => {
    $("run-info").textContent = "нет данных: " + error.message;
  });