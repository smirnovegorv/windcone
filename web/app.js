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
  if (!response.ok) {
    const text = await response.text();
    let message = text;
    try {
      const payload = JSON.parse(text);
      if (payload && typeof payload.detail === "string") message = payload.detail;
    } catch (error) {
      /* keep the raw response text */
    }
    const error = new Error(message);
    error.status = response.status;
    throw error;
  }
  return response.json();
}

const I18N = window.I18n;
const t = (key, params) => I18N.t(key, params);
const tn = (key, count, params) => I18N.tn(key, count, params);

const UNIT_OPTIONS = {
  temp: ["c", "f"],
  wind: ["ms", "kmh", "mph", "kn"],
  precip: ["mmh", "inh"],
  pressure: ["hpa", "mmhg", "inhg"],
  cloud: ["frac"],
};

const state = {
  runId: null,
  runs: [],
  runMeta: null,
  runLoaded: false,
  runError: null,
  layers: [],
  layer: "t2m",
  step: 0,
  times: [],
  units: { temp: "c", wind: "ms", precip: "mmh", pressure: "hpa", cloud: "frac" },
  point: null,
};

const $ = (id) => document.getElementById(id);

function localeTag() {
  return I18N.tag();
}

function layerLabel(layer) {
  const key = `layer.${layer.id}`;
  const label = t(key);
  return label === key ? layer.label : label;
}

function unitLabel(code) {
  const key = `unit.${code}`;
  const label = t(key);
  return label === key ? code : label;
}

function stageLabel(code) {
  const key = `stage.${code}`;
  const label = t(key);
  return label === key ? code : label;
}

function formatStart(value) {
  const moment = new Date(value);
  if (Number.isNaN(moment.getTime())) return String(value).slice(0, 16).replace("T", " ");
  return moment.toLocaleString(localeTag(), {
    dateStyle: "short", timeStyle: "short", timeZone: "UTC",
  });
}

function formatPointTime(value) {
  const moment = new Date(`${value}Z`);
  if (Number.isNaN(moment.getTime())) return String(value).slice(5, 16).replace("T", " ");
  return moment.toLocaleString(localeTag(), {
    day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "UTC",
  });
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
  return I18N.number(value, digits);
}

// ---------------------------------------------------------------- wind particles
const OPACITY = { t2m: 0.8, wind: 0.82, tcc: 0.65, tp1h: 0.9, msl: 1 };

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
          $("run-info").textContent = t("error.windStart", { error: error.message });
          console.error(error);
        }
      })
      .catch((error) => {
        $("run-info").textContent = t("error.windLoad", { error: error.message });
        console.error(error);
      });
  } else {
    wind.particles.stop();
  }
}

// ---------------------------------------------------------------- map
let map = null;
let pointMarker = null;

function clearPointMarker() {
  if (pointMarker) {
    pointMarker.remove();
    pointMarker = null;
  }
}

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
    $("run-info").textContent = t("error.windInit", { error: error.message });
    console.error(error);
  }
  map.on("resize", () => wind.particles && wind.particles.resize());
  // trails are drawn in screen space, so any camera move makes them stale
  map.on("move", () => {
    if (wind.particles) wind.particles.clear();
    if (window.WindconePoint) WindconePoint.reposition();
  });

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
  if (state.point && window.WindconePoint) WindconePoint.syncStep(state.step);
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
    .map((l) => `<button data-layer="${l.id}" class="${l.id === state.layer ? "active" : ""}">${layerLabel(l)}</button>`)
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
  select.innerHTML = (UNIT_OPTIONS[family] || [])
    .map((value) => `<option value="${value}" ${state.units[family] === value ? "selected" : ""}>${unitLabel(value)}</option>`)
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
  const date = moment.toLocaleDateString(localeTag(), { day: "numeric", month: "long", timeZone: "UTC" });
  $("time-label").textContent = `${date}, ${iso.slice(11, 16)} UTC`;
  const local = moment.toLocaleTimeString(localeTag(), { hour: "2-digit", minute: "2-digit" });
  $("time-local").textContent = `${local} ${t("time.local")}`;
  $("step-hint").textContent = t("time.step", { hours: stepHours() });
  $("time").value = state.step;
  $("time").max = Math.max(0, state.times.length - 1);
}

function renderTicks() {
  const box = $("ticks");
  const count = state.times.length;
  box.innerHTML = "";
  const span = Math.max(1, count - 1);
  const longRun = count > 12;

  state.times.forEach((iso, index) => {
    const tick = document.createElement("button");
    const isMidnight = iso.slice(11, 16) === "00:00";
    tick.className = "tick" + (index === state.step ? " active" : "") + (isMidnight ? " day" : "");
    tick.style.left = `${(index / span) * 100}%`;
    let label = "";
    if (!longRun) {
      label = iso.slice(11, 16);
    } else if (index === 0 || isMidnight) {
      const date = new Date(iso + "Z");
      label = `${date.getUTCDate()}.${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
    }
    tick.innerHTML = `<span class="tick-mark"></span><span class="tick-label">${label}</span>`;
    tick.title = iso.replace("T", " ") + " UTC";
    tick.addEventListener("click", () => {
      state.step = index;
      applyStep();
    });
    box.appendChild(tick);
  });
}

async function updateLegend() {
  if (!state.runId) return;
  const legend = await api(`/v1/runs/${state.runId}/legend/${state.layer}?units=${unit()}`);
  $("legend-bar").style.background = `linear-gradient(90deg, ${legend.colors.join(",")})`;
  $("legend-min").textContent = fmt(legend.min);
  $("legend-max").textContent = fmt(legend.max);

  let unitName = "";
  if (legend.unit !== "frac") {
    const key = `unit.${legend.unit}`;
    const translated = t(key);
    unitName = translated === key ? (legend.unit_label || legend.unit) : translated;
  }
  const label = layerLabel({ id: state.layer, label: legend.label });
  $("legend-label").textContent = label + (unitName ? `, ${unitName}` : "");
}

// ---------------------------------------------------------------- point panel
async function showPoint(lat, lon) {
  if (!state.runId) return;
  const data = await api(`/v1/runs/${state.runId}/point?lat=${lat.toFixed(3)}&lon=${lon.toFixed(3)}`);
  state.point = data;
  if (map) {
    clearPointMarker();
    pointMarker = new maplibregl.Marker({ color: "#4da3ff" })
      .setLngLat([((lon + 180) % 360 + 360) % 360 - 180, lat])
      .addTo(map);
  }
  if (window.WindconePoint) WindconePoint.show(data, state.runMeta, state.step);
}

function showAll() {
  if (!state.point) return;
  const data = state.point;
  const names = Object.keys(data.series).sort();
  const rows = names.map((name) => {
    const cells = data.series[name].map((v) => `<td>${v === null ? "—" : fmt(v, 3)}</td>`).join("");
    return `<tr><td>${name}</td>${cells}</tr>`;
  }).join("");
  const head = data.time.map((time) => `<th>${formatPointTime(time)}</th>`).join("");
  $("modal-body").innerHTML = `<table><thead><tr><th>${t("point.variable")}</th>${head}</tr></thead><tbody>${rows}</tbody></table>`;
  $("modal").classList.remove("hidden");
}

// ---------------------------------------------------------------- job panel
const STAGES = ["loading_model", "initial_conditions", "rolling_out", "writing", "done"];
const STEP_OF = {
  queued: 0, loading_model: 0, initial_conditions: 1, downloading: 1,
  rolling_out: 2, writing: 3, done: 4,
};

const MODELS = [];
const job = {
  id: null, state: "idle", stage: "", progress: 0, error: null, log: [], seen: 0,
  step: null, steps: null, step_seconds: null, step_share: null,
  eta_seconds: null, etaAt: null,
  files: null, files_total: null, megabytes: null, mb_per_s: null,
};

function jobActive() {
  return job.state === "queued" || job.state === "running";
}

function renderModelOptions() {
  const select = $("job-model");
  const previous = select.value;
  select.innerHTML = MODELS
    .map((m) => `<option value="${m.model_id}">${m.model_id}${m.weights_ready ? "" : t("job.noWeightsSuffix")}</option>`)
    .join("");
  if (previous && MODELS.some((m) => m.model_id === previous)) select.value = previous;
}

async function loadModels() {
  const { models } = await api("/v1/models");
  MODELS.length = 0;
  MODELS.push(...models);
  renderModelOptions();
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
  $("job-days").innerHTML = Array.from({ length: limit }, (_, i) => {
    const days = i + 1;
    return `<option value="${days}">${tn("job.days", days)}</option>`;
  }).join("");
  $("job-days").value = String(wanted);
  $("job-start").disabled = !model.weights_ready;
  $("job-hint").textContent = model.weights_ready
    ? tn("job.hint", limit, { step: model.step_hours, limit })
    : t("job.noWeights", { model: model.model_id });
}

function fillCycles(preserve = false) {
  const select = $("job-cycle");
  const previous = preserve ? select.value : "";
  const now = new Date();
  const floored = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(),
    now.getUTCHours() - (now.getUTCHours() % 6)));
  const dayMonth = new Intl.DateTimeFormat(localeTag(), {
    day: "numeric", month: "short", timeZone: "UTC",
  });
  const options = [];
  for (let back = 0; back < 4; back += 1) {
    const moment = new Date(floored.getTime() - back * 6 * 3600 * 1000);
    const date = dayMonth.format(moment);
    const label = `${date}, ${String(moment.getUTCHours()).padStart(2, "0")}:00 UTC`
      + (back === 0 ? ` · ${t("job.latest")}` : "");
    options.push(`<option value="${moment.toISOString()}">${label}</option>`);
  }
  select.innerHTML = options.join("");
  if (previous && Array.from(select.options).some((option) => option.value === previous)) {
    select.value = previous;
  }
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
  $("job-title").textContent = showForm ? t("job.new") : t("job.update");
  $("job-again").classList.toggle("hidden", jobActive() || showForm);
  if (showForm) {
    if (MODELS.length) renderJobForm();
    return;
  }

  const step = STEP_OF[job.stage] ?? 0;
  $("job-steps").innerHTML = STAGES.map((stage, index) => {
    const state = job.state === "done" || index < step ? "done" : (index === step ? "active" : "");
    return `<li class="${state}">${t(`stageShort.${stage}`)}</li>`;
  }).join("");

  renderJobBody();
  renderJobLog();
}

// The engine reports one completed step at a time, so the bar advances in steps;
// between them it is estimated from the measured duration of the previous ones.
// The size of one step on the bar comes from the server (step_share), which also
// accounts for the download that shares the bar with the rollout.
function displayedProgress() {
  const base = job.progress || 0;
  if (!jobActive() || job.stage !== "rolling_out" || !job.step || !job.steps || !job.step_seconds) {
    return base;
  }
  const share = job.step_share || 1 / job.steps;
  const since = Math.max(0, (Date.now() - (job.etaAt || Date.now())) / 1000);
  // A report can arrive noticeably later than the measured step time, so the bar
  // creeps at most four fifths of the way into the step it is waiting for.
  const within = Math.min(0.8, since / job.step_seconds);
  return Math.min(1, base + share * within);
}

// What the job is busy with right now, in units the stage can actually count.
function jobNote() {
  if (job.state === "done" || job.state === "failed") return "";
  if (job.stage === "downloading") {
    const total = job.files_total || 0;
    const files = job.files || 0;
    const mb = job.megabytes || 0;
    if (!total) return "";
    const rate = job.mb_per_s ? ` · ${I18N.number(job.mb_per_s, 1)} ${t("job.mbPerSecond")}` : "";
    return `${t("job.files", { files, total })} · ${I18N.number(mb, 1)} ${t("job.mb")}${rate}`;
  }
  if (job.stage === "rolling_out" && job.step_seconds) {
    return t("job.perStep", { seconds: I18N.number(job.step_seconds, 0) });
  }
  return "";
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
  if (job.state === "failed") return t("job.error");
  if (job.state === "done") return t("stage.done");
  const stage = stageLabel(job.stage);
  return job.step && job.steps
    ? `${stage} · ${t("job.stepOf", { step: job.step, steps: job.steps })}`
    : stage;
}

function renderJobBody() {
  const percent = Math.min(100, Math.round(displayedProgress() * 100));
  $("job-bar").classList.toggle("failed", job.state === "failed");
  $("job-bar").style.width = `${percent}%`;
  $("job-percent").textContent = `${percent}%`;
  $("job-state").textContent = stateText();
  $("job-note").textContent = jobNote();

  const left = etaLeft();
  const eta = left === null
    ? ""
    : (left < 1 ? ` · ${t("job.lessMinute")}` : ` · ${t("job.eta", { time: mmss(left) })}`);
  $("job-elapsed").textContent = elapsedText() + eta;
  updateChip();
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
    const clock = Number.isNaN(moment.getTime())
      ? ""
      : moment.toLocaleTimeString(localeTag(), {
        hour: "2-digit", minute: "2-digit", second: "2-digit",
      });
    const row = document.createElement("div");
    row.className = line.level === "error" ? "err" : "";
    row.textContent = `${clock}  ${I18N.log(line.text)}`.trim();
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
  if (jobActive()) {
    setChip(t("job.chip", { percent: Math.round(displayedProgress() * 100) }), "running");
  } else if (job.state === "failed") {
    setChip(t("job.chipError"), "error");
  } else if (job.state === "done") {
    setChip(t("job.chipDone"), "done");
  }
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
  job.step_share = null;
  job.files = null;
  job.files_total = null;
  job.megabytes = null;
  job.mb_per_s = null;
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
  job.step_share = null;
  job.files = null;
  job.files_total = null;
  job.megabytes = null;
  job.mb_per_s = null;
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
    if (error.status === 404) {
      job.state = "failed";
      job.error = error.message;
      job.log = job.log.concat([{
        t: new Date().toISOString(),
        level: "error",
        text: t("job.lost"),
      }]);
      sessionStorage.removeItem(JOB_KEY);
      updateChip();
      renderJobPanel();
      jobUnwatch();
      return;
    }
    job.log = job.log.concat([{
      t: new Date().toISOString(),
      level: "error",
      text: t("job.noConnection", { error: error.message }),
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
  job.step_share = status.step_share || null;
  job.files = status.files === undefined ? null : status.files;
  job.files_total = status.files_total === undefined ? null : status.files_total;
  job.megabytes = status.megabytes === undefined ? null : status.megabytes;
  job.mb_per_s = status.mb_per_s === undefined ? null : status.mb_per_s;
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
  // The log is rendered by index, so a reset without a cleared box would draw
  // every line a second time (restoreJob and ?job=<id> both land here).
  job.seen = 0;
  $("job-log").textContent = "";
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

// Both ECMWF open data and Open-Meteo are CC BY 4.0: the credit names the origin,
// the dataset, the licence and the fact that the fields were modified, and it links
// to the licence. The long legal sentence lives in NOTICE.md, meta.json and the
// NetCDF attributes; the footer stays one line.
const CREDITS = {
  ecmwf: "https://www.ecmwf.int/en/forecasts/datasets/open-data",
  openMeteo: "https://open-meteo.com/",
  licence: "https://creativecommons.org/licenses/by/4.0/",
};

function creditLink(text, href) {
  return `<a href="${href}" target="_blank" rel="noopener">${text}</a>`;
}

function dataCredit(meta) {
  if (!meta) return "";
  const model = (meta.job && meta.job.model_id) || "";
  if (meta.source === "ifs") {
    return t("attrib.ifs", {
      ecmwf: creditLink("ECMWF", CREDITS.ecmwf),
      licence: creditLink(t("attrib.licence"), CREDITS.licence),
      model,
    });
  }
  if (meta.source === "open-meteo") {
    return t("attrib.openMeteo", {
      openMeteo: creditLink("Open-Meteo.com", CREDITS.openMeteo),
      licence: creditLink(t("attrib.licence"), CREDITS.licence),
    });
  }
  if (meta.source === "gfs") {
    return t("attrib.gfs");
  }
  return "";
}

function renderRunInfo() {
  const dataAttrib = $("data-attrib");
  if (dataAttrib) {
    dataAttrib.innerHTML = dataCredit(state.runMeta);
    dataAttrib.title = (state.runMeta && state.runMeta.attribution
      && state.runMeta.attribution.text) || "";
  }
  if (state.runError) {
    $("run-info").textContent = t("error.noData", { error: state.runError });
    return;
  }
  if (!state.runLoaded) {
    $("run-info").textContent = t("status.loading");
    return;
  }
  if (!state.runMeta) {
    $("run-info").textContent = t("run.none");
    return;
  }
  const meta = state.runMeta;
  $("run-info").textContent = t("run.info", {
    model: meta.job.model_id,
    source: meta.source || "",
    time: formatStart(meta.job.init_time),
  });
}

async function loadRun() {
  if (state.point) {
    state.point = null;
    if (window.WindconePoint) WindconePoint.close();
  }
  clearPointMarker();
  const { runs } = await api("/v1/runs");
  state.runError = null;
  state.runs = runs;
  state.runLoaded = true;
  state.runMeta = runs[0] || null;
  renderRunInfo();
  if (!runs.length) {
    state.runId = null;
    return;
  }

  state.runId = runs[0].run_id;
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
      if (state.point && window.WindconePoint) WindconePoint.setUnits(state.units);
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

// ---------------------------------------------------------------- localisation
function applyStaticText() {
  document.documentElement.lang = I18N.getLocale();
  document.querySelectorAll("[data-i18n]").forEach((element) => {
    element.textContent = t(element.dataset.i18n);
  });
  document.querySelectorAll("[data-i18n-title]").forEach((element) => {
    element.title = t(element.dataset.i18nTitle);
  });
  document.querySelectorAll("[data-i18n-aria-label]").forEach((element) => {
    element.setAttribute("aria-label", t(element.dataset.i18nAriaLabel));
  });
  document.title = t("page.title");
  renderLanguageSwitch();
}

function renderLanguageSwitch() {
  document.querySelectorAll("#lang-switch button").forEach((button) => {
    const active = button.dataset.lang === I18N.getLocale();
    button.classList.toggle("active", active);
    button.setAttribute("aria-pressed", String(active));
  });
}

function renderLocalizedUI() {
  renderRunInfo();

  if (state.layers.length) {
    renderLayerButtons();
    renderUnits();
  }
  if (state.runId) {
    updateLegend().catch((error) => console.error("legend:", error));
  }
  if (state.times.length) {
    updateTimeLabel();
    renderTicks();
  }
  if (MODELS.length) {
    renderModelOptions();
    renderJobForm();
  }
  if (!$("job-panel").classList.contains("hidden") && job.state === "idle") {
    fillCycles(true);
  }
  if (job.state !== "idle" || !$("job-panel").classList.contains("hidden")) {
    job.seen = 0;
    $("job-log").textContent = "";
    renderJobPanel();
  }
  updateChip();
  if (state.point) {
    if (window.WindconePoint) WindconePoint.refresh();
    if (!$("modal").classList.contains("hidden")) showAll();
  }
}

function changeLocale(locale) {
  if (!I18N.LOCALES.includes(locale)) return;
  I18N.setLocale(locale, { persist: true });
  try {
    const params = new URLSearchParams(location.search);
    if (params.has("lang")) {
      params.delete("lang");
      const query = params.toString();
      history.replaceState(null, "", `${location.pathname}${query ? `?${query}` : ""}${location.hash}`);
    }
  } catch (error) {
    /* the URL override is a convenience; the UI language is already set */
  }
  applyStaticText();
  renderLocalizedUI();
}

function bindLanguageSwitch() {
  document.querySelectorAll("#lang-switch button").forEach((button) => {
    button.addEventListener("click", () => changeLocale(button.dataset.lang));
  });
}

// The header grows when its controls wrap, and the panels and the zoom buttons are
// placed below it, so its height is published as a CSS variable instead of guessed.
function trackHeaderHeight() {
  const header = document.querySelector(".panel.top");
  if (!header) return;
  const publish = () => {
    document.documentElement.style.setProperty("--header-h", `${Math.round(header.offsetHeight)}px`);
  };
  publish();
  if (typeof ResizeObserver === "function") new ResizeObserver(publish).observe(header);
  window.addEventListener("resize", publish);
}

$("modal-close").addEventListener("click", () => $("modal").classList.add("hidden"));
$("refresh").addEventListener("click", showJobPanel);
$("job-chip").addEventListener("click", showJobPanel);
$("job-min").addEventListener("click", hideJobPanel);
$("job-close").addEventListener("click", hideJobPanel);
$("job-model").addEventListener("change", renderJobForm);
$("job-form").addEventListener("submit", startJob);
$("job-again").addEventListener("click", resetJob);

I18N.setLocale(I18N.detect());
applyStaticText();
bindLanguageSwitch();
trackHeaderHeight();

if (window.WindconePoint) {
  WindconePoint.init({
    t,
    tn,
    unitLabel,
    convert,
    fmt,
    localeTag,
    formatStart,
    stepHours,
    getUnits: () => state.units,
    projectPoint(lat, lon) {
      if (!map) return null;
      const point = map.project([((lon + 180) % 360 + 360) % 360 - 180, lat]);
      return { x: point.x, y: point.y };
    },
    onStep(index) {
      state.step = index;
      applyStep();
    },
    onAll: showAll,
    onClose: clearPointMarker,
  });
}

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
    state.runError = error.message;
    state.runLoaded = true;
    renderRunInfo();
  });
