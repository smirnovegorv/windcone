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

// ---------------------------------------------------------------- wind particles
const OPACITY = { t2m: 0.8, wind: 0.82, tcc: 0.9, tp1h: 0.9, msl: 1 };

const wind = { enabled: false, particles: null, step: -1 };

async function loadWindField(step) {
  if (!wind.particles || step === wind.step) return;
  try {
    await wind.particles.loadField(`${API}/v1/runs/${state.runId}/windfield/${step}.png`);
    wind.step = step;
  } catch (error) {
    console.error("wind field:", error);
  }
}

function setWindEnabled(enabled) {
  wind.enabled = enabled;
  if (!wind.particles) return;
  if (enabled) {
    loadWindField(state.step)
      .then(() => {
        if (!wind.enabled) return;
        try {
          wind.particles.start();
        } catch (error) {
          $("run-info").textContent = "wind start: " + error.message;
          console.error(error);
        }
      })
      .catch((error) => {
        $("run-info").textContent = "wind load: " + error.message;
        console.error(error);
      });
  } else {
    wind.particles.stop();
  }
}

// ---------------------------------------------------------------- map
let map = null;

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
    center: state.view ? state.view.center : [30.3, 57.5],
    zoom: state.view ? state.view.zoom : 3,
    maxZoom: 9,
    attributionControl: false,
  });

  map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right");

  try {
    wind.particles = new WindParticles(map, $("wind-canvas"));
  } catch (error) {
    $("run-info").textContent = "wind init: " + error.message;
    console.error(error);
  }
  map.on("resize", () => wind.particles && wind.particles.resize());
  // trails are drawn in screen space, so any camera move makes them stale
  map.on("move", () => wind.particles && wind.particles.clear());

  map.on("click", async (event) => {
    const { lat, lng } = event.lngLat;
    await showPoint(lat, lng);
  });

  map.on("load", () => {
    map.resize();
    renderLayerButtons();
    renderUnits();
    updateLegend();
    if (wind.enabled) setWindEnabled(true);
  });

  document.addEventListener("visibilitychange", () => {
    if (!wind.particles) return;
    if (document.hidden) {
      wind.particles.stop();
    } else if (wind.enabled) {
      wind.particles.start();
    }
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
  renderTicks();
  if (wind.enabled) loadWindField(state.step);
}

// ---------------------------------------------------------------- UI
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

function stepHours() {
  if (state.times.length < 2) return 6;
  const first = new Date(state.times[0] + "Z");
  const second = new Date(state.times[1] + "Z");
  return Math.round((second - first) / 3600000);
}

function updateTimeLabel() {
  const iso = state.times[state.step];
  if (!iso) return;
  const moment = new Date(iso + "Z");
  const date = moment.toLocaleDateString("ru-RU", { day: "numeric", month: "long", timeZone: "UTC" });
  $("time-label").textContent = `${date}, ${iso.slice(11, 16)} UTC`;
  $("time-local").textContent = moment.toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" }) + " местное";
  $("step-hint").textContent = `шаг модели ${stepHours()} ч`;
  $("time").value = state.step;
  $("time").max = Math.max(0, state.times.length - 1);
}

function renderTicks() {
  const box = $("ticks");
  const count = state.times.length;
  box.innerHTML = "";
  const span = Math.max(1, count - 1);

  state.times.forEach((iso, index) => {
    const tick = document.createElement("button");
    const isMidnight = iso.slice(11, 16) === "00:00";
    tick.className = "tick" + (index === state.step ? " active" : "") + (isMidnight ? " day" : "");
    tick.style.left = `${(index / span) * 100}%`;
    tick.innerHTML = `<span class="tick-mark"></span><span class="tick-label">${iso.slice(11, 16)}</span>`;
    tick.title = iso.replace("T", " ") + " UTC";
    tick.addEventListener("click", () => {
      state.step = index;
      applyStep();
    });
    box.appendChild(tick);
  });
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
async function showPoint(lat, lon) {
  const data = await api(`/v1/runs/${state.runId}/point?lat=${lat.toFixed(3)}&lon=${lon.toFixed(3)}`);
  state.point = data;
  $("point-title").textContent = `${lat.toFixed(2)}°, ${lon.toFixed(2)}°`;
  $("point-panel").classList.remove("hidden");

  // Not every engine produces every layer (persistence has four variables only),
  // so read defensively and print a dash for the missing ones.
  const value = (name, index) => (data.series[name] || [])[index];
  const num = (v, transform, digits = 1) =>
    (v === null || v === undefined ? "—" : fmt(transform(v), digits));

  const rows = data.time.map((time, index) => {
    const temp = value("t2m", index);
    const u = value("u10m", index);
    const v = value("v10m", index);
    const speed = Number.isFinite(u) && Number.isFinite(v) ? Math.hypot(u, v) : null;
    return `<tr><td>${time.slice(5, 16).replace("T", " ")}</td>
            <td>${num(temp, (x) => convert(x - 273.15, "temp", state.units.temp))}</td>
            <td>${num(speed, (x) => convert(x, "wind", state.units.wind))}</td>
            <td>${num(value("msl", index), (x) => convert(x, "pressure", state.units.pressure), 0)}</td>
            <td>${num(value("tcc", index), (x) => x * 100, 0)}</td>
            <td>${num(value("tp1h", index), (x) => convert(x * 1000, "precip", state.units.precip), 2)}</td></tr>`;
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
const STAGE_LABELS = {
  queued: "в очереди",
  loading_model: "загружаю модель",
  initial_conditions: "получаю данные IFS",
  downloading_ifs: "скачиваю IFS",
  rolling_out: "считаю прогноз",
  writing: "сохраняю",
  done: "готово",
};

async function refreshForecast() {
  const days = Number($("days").value) || 1;
  $("refresh").disabled = true;
  $("days").disabled = true;
  $("run-info").textContent = "запускаю прогноз…";
  try {
    const job = await api("/v1/jobs", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model_id: "aurora-1.5-6h", days, source: "ifs" }),
    });
    for (;;) {
      await new Promise((resolve) => setTimeout(resolve, 4000));
      const status = await api(`/v1/jobs/${job.job_id}`);
      const stage = STAGE_LABELS[status.stage] || status.stage;
      $("run-info").textContent = `прогноз: ${stage} ${Math.round((status.progress || 0) * 100)}%`;
      if (status.state === "done") break;
      if (status.state === "failed") {
        $("run-info").textContent = "ошибка: " + (status.error || "");
        return;
      }
    }
    await loadRun();
  } finally {
    $("refresh").disabled = false;
    $("days").disabled = $("days").options.length < 2;
  }
}

async function loadDaysOptions() {
  const { models } = await api("/v1/models");
  const target = models.find((m) => m.model_id === "aurora-1.5-6h") || models[0];
  const limit = Math.max(1, (target && target.days_limit) || 1);
  $("days").innerHTML = Array.from({ length: limit }, (_, i) => i + 1)
    .map((n) => `<option value="${n}">${n} сут</option>`)
    .join("");
  $("days").disabled = limit < 2;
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

  if (params.get("wind") === "1") {
    $("wind-toggle").checked = true;
    wind.enabled = true;
  }

  const view = {
    center: [Number(params.get("lon") ?? 30.3), Number(params.get("lat") ?? 57.5)],
    zoom: Number(params.get("zoom") ?? 3),
  };
  if (!Number.isFinite(view.center[0]) || !Number.isFinite(view.center[1])) view.center = [30.3, 57.5];
  if (!Number.isFinite(view.zoom)) view.zoom = 3;
  state.view = view;

  wind.step = -1;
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
    $("wind-toggle").addEventListener("change", (event) => setWindEnabled(event.target.checked));
  } else {
    renderLayerButtons();
    applyLayer();
    if (state.view) map.jumpTo({ center: state.view.center, zoom: state.view.zoom });
  }
  updateTimeLabel();
  renderTicks();
  if (wind.enabled) loadWindField(state.step);
}

$("point-close").addEventListener("click", () => $("point-panel").classList.add("hidden"));
$("point-all").addEventListener("click", showAll);
$("modal-close").addEventListener("click", () => $("modal").classList.add("hidden"));
$("refresh").addEventListener("click", () => refreshForecast().catch((error) => {
  $("run-info").textContent = "ошибка: " + error.message;
  $("refresh").disabled = false;
}));

detectApi()
  .then(() => Promise.all([
    loadRun(),
    loadDaysOptions().catch((error) => console.error("days:", error)),
  ]))
  .catch((error) => {
    $("run-info").textContent = "нет данных: " + error.message;
  });
