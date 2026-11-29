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

// ---------------------------------------------------------------- wind streaks
const OPACITY = { t2m: 0.8, wind: 0.82, tcc: 0.9, tp1h: 0.9, msl: 1 };

const WIND_VERTEX = `
attribute vec2 aPos;
void main() { gl_Position = vec4(aPos, 0.0, 1.0); }
`;

const WIND_FRAGMENT = `
precision highp float;
uniform sampler2D uWind;
uniform vec2 uMercMin;
uniform vec2 uMercMax;
uniform vec2 uResolution;
uniform float uTime;
uniform float uOpacity;

float hash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
             mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}

void main() {
  vec2 uv01 = gl_FragCoord.xy / uResolution;
  vec2 merc = mix(uMercMin, uMercMax, uv01);
  float lon = merc.x * 360.0 - 180.0;
  float lat = degrees(2.0 * atan(exp(3.14159265 * (1.0 - 2.0 * merc.y))) - 1.5707963);
  vec2 tex = vec2((lon + 180.0) / 360.0, (90.0 - lat) / 180.0);

  vec4 raw = texture2D(uWind, tex);
  vec2 wind = (raw.rg * 255.0 - 128.0) / 4.0;   // WIND_SCALE = 4
  float speed = length(wind);
  if (speed < 0.4) discard;

  // Direction on screen: Mercator stretches longitude by 1/cos(lat).
  float coslat = max(cos(radians(lat)), 0.15);
  vec2 dir = normalize(vec2(wind.x / coslat, -wind.y));

  vec2 screen = gl_FragCoord.xy;
  float along = dot(screen, dir) - uTime * speed * 7.0;
  float across = dot(screen, vec2(-dir.y, dir.x));
  float n = noise(vec2(along * 0.035, across * 0.55));

  float streak = smoothstep(0.70, 0.92, n);
  float mask = smoothstep(0.8, 4.5, speed);
  vec3 color = mix(vec3(0.55, 0.78, 1.0), vec3(1.0), clamp(speed / 16.0, 0.0, 1.0));
  float density = smoothstep(0.25, 0.65, noise(screen * 0.006));
  gl_FragColor = vec4(color, streak * mask * uOpacity * (0.35 + 0.65 * density));
}
`;

const wind = {
  enabled: false,
  gl: null,
  program: null,
  quad: null,
  texture: null,
  step: -1,
  image: null,
};

function compileWindLayer(gl) {
  const make = (type, source) => {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      throw new Error(gl.getShaderInfoLog(shader));
    }
    return shader;
  };
  const program = gl.createProgram();
  gl.attachShader(program, make(gl.VERTEX_SHADER, WIND_VERTEX));
  gl.attachShader(program, make(gl.FRAGMENT_SHADER, WIND_FRAGMENT));
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    throw new Error(gl.getProgramInfoLog(program));
  }
  wind.program = program;
  wind.quad = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, wind.quad);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
}

function uploadWindImage(gl) {
  if (!wind.image) return;
  try {
  if (!wind.texture) wind.texture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, wind.texture);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, wind.image);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  } catch (error) { console.error("wind texture:", error); }
}

async function loadWindImage(step) {
  if (step === wind.step) return;
  const url = `${API}/v1/runs/${state.runId}/windfield/${step}.png`;
  try {
    const response = await fetch(url);
    if (!response.ok) return;
    wind.image = await createImageBitmap(await response.blob());
    wind.step = step;
    if (wind.gl) uploadWindImage(wind.gl);
    if (map) map.triggerRepaint();
  } catch (error) {
    /* the streak layer simply stays empty */
  }
}

const windLayer = {
  id: "wind-streaks",
  type: "custom",
  renderingMode: "2d",
  onAdd(mapInstance, gl) {
    wind.gl = gl;
    try {
      compileWindLayer(gl);
    } catch (error) {
      console.error("wind shader:", error);
    }
    if (wind.image) uploadWindImage(gl);
  },
  render(gl) {
    if (!wind.texture || !wind.program) return;
    const width = map.getCanvas().clientWidth;
    const height = map.getCanvas().clientHeight;
    const bottomLeft = maplibregl.MercatorCoordinate.fromLngLat(map.unproject([0, height]).toArray());
    const topRight = maplibregl.MercatorCoordinate.fromLngLat(map.unproject([width, 0]).toArray());

    gl.useProgram(wind.program);
    gl.bindBuffer(gl.ARRAY_BUFFER, wind.quad);
    const attribute = gl.getAttribLocation(wind.program, "aPos");
    gl.enableVertexAttribArray(attribute);
    gl.vertexAttribPointer(attribute, 2, gl.FLOAT, false, 0, 0);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, wind.texture);
    gl.uniform1i(gl.getUniformLocation(wind.program, "uWind"), 0);
    gl.uniform2f(gl.getUniformLocation(wind.program, "uMercMin"), bottomLeft.x, bottomLeft.y);
    gl.uniform2f(gl.getUniformLocation(wind.program, "uMercMax"), topRight.x, topRight.y);
    gl.uniform2f(gl.getUniformLocation(wind.program, "uResolution"),
                 gl.drawingBufferWidth, gl.drawingBufferHeight);
    gl.uniform1f(gl.getUniformLocation(wind.program, "uTime"), performance.now() / 1000);
    gl.uniform1f(gl.getUniformLocation(wind.program, "uOpacity"), 0.9);

    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  },
};

let rafId = null;

function animateWind() {
  if (!wind.enabled) return;
  map.triggerRepaint();
  rafId = requestAnimationFrame(animateWind);
}

function setWindEnabled(enabled) {
  wind.enabled = enabled;
  if (!map) return;
  if (enabled) {
    if (!map.getLayer(windLayer.id)) map.addLayer(windLayer);
    loadWindImage(state.step);
    if (rafId === null) rafId = requestAnimationFrame(animateWind);
  } else {
    if (rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
    if (map.getLayer(windLayer.id)) map.removeLayer(windLayer.id);
    map.triggerRepaint();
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
    if (wind.enabled) setWindEnabled(true);
  });

  document.addEventListener("visibilitychange", () => {
    if (document.hidden) {
      if (rafId !== null) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
    } else if (wind.enabled && rafId === null) {
      rafId = requestAnimationFrame(animateWind);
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
  if (wind.enabled) loadWindImage(state.step);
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

  const rows = data.time.map((time, index) => {
    const t = convert(data.series.t2m[index] - 273.15, "temp", state.units.temp);
    const ws = convert(Math.hypot(data.series.u10m[index], data.series.v10m[index]), "wind", state.units.wind);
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

  if (params.get("wind") === "1") {
    $("wind-toggle").checked = true;
    wind.enabled = true;
  }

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
  }
  updateTimeLabel();
  renderTicks();
  if (wind.enabled) loadWindImage(state.step);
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
