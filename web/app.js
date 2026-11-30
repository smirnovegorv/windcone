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

// ---------------------------------------------------------------- job panel
const STAGES = [
  ["loading_model", "модель"],
  ["initial_conditions", "данные IFS"],
  ["rolling_out", "расчёт"],
  ["writing", "запись"],
  ["done", "готово"],
];
const STAGE_TEXT = {
  queued: "в очереди",
  loading_model: "загружаю модель",
  initial_conditions: "получаю начальные условия",
  downloading_ifs: "скачиваю IFS",
  rolling_out: "считаю прогноз",
  writing: "записываю результат",
  done: "готово",
};
const STEP_OF = {
  queued: 0, loading_model: 0, initial_conditions: 1, downloading_ifs: 1,
  rolling_out: 2, writing: 3, done: 4,
};
const MONTHS = ["янв", "фев", "мар", "апр", "мая", "июн", "июл", "авг", "сен", "окт", "ноя", "дек"];

const MODELS = [];
const job = {
  id: null, state: "idle", stage: "", progress: 0, error: null, log: [], seen: 0,
  step: null, steps: null, step_seconds: null, eta_seconds: null, etaAt: null,
};

function jobActive() {
  return job.state === "queued" || job.state === "running";
}

async function loadModels() {
  const { models } = await api("/v1/models");
  MODELS.length = 0;
  MODELS.push(...models);
  $("job-model").innerHTML = models
    .map((m) => `<option value="${m.model_id}">${m.model_id}${m.weights_ready ? "" : " · нет весов"}</option>`)
    .join("");
  const preferred = models.find((m) => m.model_id === "aurora-1.5-6h" && m.weights_ready) || models[0];
  if (preferred) $("job-model").value = preferred.model_id;
  renderJobForm();
}

function currentModel() {
  return MODELS.find((m) => m.model_id === $("job-model").value) || MODELS[0];
}

function renderJobForm() {
  const model = currentModel();
  if (!model) return;
  const limit = Math.max(1, model.days_limit || 1);
  const wanted = Math.min(Number($("job-days").value) || 1, limit);
  $("job-days").innerHTML = Array.from({ length: limit }, (_, i) => i + 1)
    .map((n) => `<option value="${n}">${n} сут</option>`)
    .join("");
  $("job-days").value = String(wanted);
  $("job-start").disabled = !model.weights_ready;
  $("job-hint").textContent = model.weights_ready
    ? `шаг модели ${model.step_hours} ч, до ${limit} сут`
    : `веса не скачаны: windcone init --model ${model.model_id}`;
}

function fillCycles() {
  const now = new Date();
  const floored = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(),
    now.getUTCHours() - (now.getUTCHours() % 6)));
  const options = [];
  for (let back = 0; back < 4; back += 1) {
    const moment = new Date(floored.getTime() - back * 6 * 3600 * 1000);
    const label = `${moment.getUTCDate()} ${MONTHS[moment.getUTCMonth()]}, `
      + `${String(moment.getUTCHours()).padStart(2, "0")}:00 UTC`
      + (back === 0 ? " · последний" : "");
    options.push(`<option value="${moment.toISOString()}">${label}</option>`);
  }
  $("job-cycle").innerHTML = options.join("");
}

function showJobPanel() {
  if (job.state === "idle") fillCycles();
  $("job-panel").classList.remove("hidden");
  renderJobPanel();
}

function hideJobPanel() {
  $("job-panel").classList.add("hidden");
}

function renderJobPanel() {
  const showForm = job.state === "idle";
  $("job-form").classList.toggle("hidden", !showForm);
  $("job-progress").classList.toggle("hidden", showForm);
  $("job-title").textContent = showForm ? "Новый прогноз" : "Обновление прогноза";
  $("job-again").classList.toggle("hidden", jobActive() || showForm);
  if (showForm) return;

  const step = STEP_OF[job.stage] ?? 0;
  $("job-steps").innerHTML = STAGES.map(([, label], index) => {
    const state = job.state === "done" || index < step ? "done" : (index === step ? "active" : "");
    return `<li class="${state}">${label}</li>`;
  }).join("");

  renderJobBody();
  renderJobLog();
}

// The engine reports one completed step at a time, so the bar advances in steps;
// between them it is estimated from the measured duration of the previous ones.
function displayedProgress() {
  const base = job.progress || 0;
  if (!jobActive() || job.stage !== "rolling_out" || !job.step || !job.steps || !job.step_seconds) {
    return base;
  }
  const since = Math.max(0, (Date.now() - (job.etaAt || Date.now())) / 1000);
  const within = Math.min(1, since / job.step_seconds);
  return Math.min(0.9, base + (0.75 / job.steps) * within);
}

function etaLeft() {
  if (!jobActive() || job.eta_seconds === null || job.eta_seconds === undefined) return null;
  const since = Math.max(0, (Date.now() - (job.etaAt || Date.now())) / 1000);
  return Math.max(0, job.eta_seconds - since);
}

function mmss(seconds) {
  const total = Math.max(0, Math.round(seconds));
  const minutes = Math.floor(total / 60);
  const rest = total % 60;
  if (minutes >= 60) {
    const hours = Math.floor(minutes / 60);
    return `${hours}:${String(minutes % 60).padStart(2, "0")}:${String(rest).padStart(2, "0")}`;
  }
  return `${minutes}:${String(rest).padStart(2, "0")}`;
}

function stateText() {
  if (job.state === "failed") return "ошибка";
  if (job.state === "done") return "готово";
  const stage = STAGE_TEXT[job.stage] || job.stage;
  return job.step && job.steps ? `${stage} · шаг ${job.step} из ${job.steps}` : stage;
}

function renderJobBody() {
  const percent = Math.min(100, Math.round(displayedProgress() * 100));
  const indeterminate = jobActive() && job.stage === "downloading_ifs";
  $("job-bar").classList.toggle("indeterminate", indeterminate);
  $("job-bar").classList.toggle("failed", job.state === "failed");
  $("job-bar").style.width = indeterminate ? "100%" : `${percent}%`;
  $("job-percent").textContent = `${percent}%`;
  $("job-state").textContent = stateText();

  const left = etaLeft();
  const eta = left === null ? "" : (left < 1 ? " · меньше минуты" : ` · осталось ~${mmss(left)}`);
  $("job-elapsed").textContent = elapsedText() + eta;
}

let jobTimer = null;

function jobWatch() {
  if (jobTimer) return;
  jobTimer = setInterval(() => {
    if (!jobActive()) {
      jobUnwatch();
      return;
    }
    renderJobBody();
  }, 500);
}

function jobUnwatch() {
  if (jobTimer) clearInterval(jobTimer);
  jobTimer = null;
}

function elapsedText() {
  if (!job.started_at) return "";
  const started = new Date(job.started_at);
  if (Number.isNaN(started.getTime())) return "";
  return mmss((Date.now() - started.getTime()) / 1000);
}

function renderJobLog() {
  const box = $("job-log");
  if (job.seen > job.log.length) {
    job.seen = 0;
    box.textContent = "";
  }
  const lines = job.log.slice(job.seen);
  if (!lines.length) return;

  const atBottom = box.scrollTop + box.clientHeight >= box.scrollHeight - 16;
  for (const line of lines) {
    const moment = new Date(line.t);
    const clock = Number.isNaN(moment.getTime()) ? "" : moment.toLocaleTimeString("ru-RU");
    const row = document.createElement("div");
    row.className = line.level === "error" ? "err" : "";
    row.textContent = `${clock}  ${line.text}`.trim();
    box.appendChild(row);
  }
  job.seen = job.log.length;
  if (atBottom) box.scrollTop = box.scrollHeight;
}

function setChip(text, kind) {
  const chip = $("job-chip");
  chip.textContent = text;
  chip.classList.remove("hidden", "running", "error", "done");
  if (kind) chip.classList.add(kind);
}

function updateChip() {
  if (jobActive()) setChip(`прогноз ${Math.round((job.progress || 0) * 100)}%`, "running");
  else if (job.state === "failed") setChip("прогноз: ошибка", "error");
  else if (job.state === "done") setChip("прогноз готов", "done");
}

function resetJob() {
  jobUnwatch();
  job.id = null;
  job.state = "idle";
  job.stage = "";
  job.progress = 0;
  job.error = null;
  job.started_at = null;
  job.step = null;
  job.steps = null;
  job.step_seconds = null;
  job.eta_seconds = null;
  job.etaAt = null;
  job.log = [];
  job.seen = 0;
  sessionStorage.removeItem(JOB_KEY);
  $("job-log").textContent = "";
  $("job-chip").classList.add("hidden");
  fillCycles();
  renderJobPanel();
}

async function startJob(event) {
  event.preventDefault();
  const model = currentModel();
  if (!model || !model.weights_ready || jobActive()) return;

  const body = {
    model_id: model.model_id,
    days: Number($("job-days").value) || 1,
    source: model.source,
    init_time: $("job-cycle").value,
  };
  job.id = null;
  job.state = "queued";
  job.stage = "queued";
  job.progress = 0;
  job.error = null;
  job.started_at = null;
  job.step = null;
  job.steps = null;
  job.step_seconds = null;
  job.eta_seconds = null;
  job.etaAt = null;
  job.log = [];
  job.seen = 0;
  $("job-log").textContent = "";
  updateChip();
  renderJobPanel();

  try {
    const created = await api("/v1/jobs", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    job.id = created.job_id;
    sessionStorage.setItem(JOB_KEY, created.job_id);
    pollJob();
  } catch (error) {
    job.state = "failed";
    job.log = [{ t: new Date().toISOString(), level: "error", text: error.message }];
    updateChip();
    renderJobPanel();
  }
}

async function pollJob() {
  if (!job.id) return;
  try {
    const status = await api(`/v1/jobs/${job.id}`);
    job.state = status.state;
    job.stage = status.stage || job.stage;
    job.progress = status.progress || 0;
    job.error = status.error || null;
    job.started_at = status.started_at || job.started_at;
    applyTiming(status);
    job.log = status.log || [];
  } catch (error) {
    job.log = job.log.concat([{
      t: new Date().toISOString(), level: "error", text: `нет связи с сервером: ${error.message}`,
    }]);
  }

  updateChip();
  renderJobPanel();
  if (jobActive()) {
    jobWatch();
    setTimeout(pollJob, 1500);
    return;
  }
  jobUnwatch();
  if (job.state === "done") await loadRun();
}

const JOB_KEY = "windcone.job";

function applyTiming(status) {
  job.step = status.step || null;
  job.steps = status.steps || null;
  job.step_seconds = status.step_seconds || null;
  job.eta_seconds = status.eta_seconds === undefined ? null : status.eta_seconds;
  job.etaAt = status.eta_set_at ? new Date(status.eta_set_at).getTime() : null;
}

function applyJobStatus(status) {
  job.id = status.job_id;
  job.state = status.state;
  job.stage = status.stage;
  job.progress = status.progress || 0;
  job.started_at = status.started_at || null;
  applyTiming(status);
  job.log = status.log || [];
  job.seen = 0;
}

async function openJobById(id) {
  try {
    applyJobStatus(await api(`/v1/jobs/${id}`));
  } catch (error) {
    console.error("job:", error);
    return false;
  }
  sessionStorage.setItem(JOB_KEY, id);
  updateChip();
  showJobPanel();
  if (jobActive()) pollJob();
  return true;
}

async function restoreJob() {
  let status = null;
  const saved = sessionStorage.getItem(JOB_KEY);
  if (saved) {
    try {
      status = await api(`/v1/jobs/${saved}`);
    } catch (error) {
      sessionStorage.removeItem(JOB_KEY);
    }
  }
  if (!status) {
    const { jobs } = await api("/v1/jobs");
    status = jobs.filter((item) => item.state === "queued" || item.state === "running").pop() || null;
  }
  if (!status) return false;

  applyJobStatus(status);
  updateChip();
  if (jobActive()) {
    showJobPanel();
    pollJob();
  }
  return true;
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
$("refresh").addEventListener("click", showJobPanel);
$("job-chip").addEventListener("click", showJobPanel);
$("job-min").addEventListener("click", hideJobPanel);
$("job-close").addEventListener("click", hideJobPanel);
$("job-model").addEventListener("change", renderJobForm);
$("job-form").addEventListener("submit", startJob);
$("job-again").addEventListener("click", resetJob);

detectApi()
  .then(() => Promise.all([
    loadRun(),
    loadModels().catch((error) => console.error("models:", error)),
    restoreJob().catch((error) => console.error("jobs:", error)),
  ]))
  .then(() => {
    const wanted = new URLSearchParams(location.search).get("job");
    if (!wanted) return;
    if (wanted === "1") showJobPanel();
    else openJobById(wanted);
  })
  .catch((error) => {
    $("run-info").textContent = "нет данных: " + error.message;
  });
