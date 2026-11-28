const API = "/api";
const STAGES = {
  queued: "в очереди",
  loading_model: "загружаю модель",
  initial_conditions: "готовлю начальные условия",
  rolling_out: "считаю прогноз",
  writing: "сохраняю результат",
  done: "готово",
  failed: "ошибка",
};

const $ = (id) => document.getElementById(id);

async function api(path, options) {
  const response = await fetch(API + path, options);
  if (!response.ok) throw new Error(`${response.status} ${await response.text()}`);
  return response.json();
}

function setStatus(text, cls = "") {
  const el = $("status");
  el.textContent = text;
  el.className = "status " + cls;
}

async function loadHealth() {
  try {
    const health = await api("/health");
    const gpu = health.gpu ? `${health.gpu.name}, ${health.gpu.vram_gb} ГБ` : "без GPU";
    setStatus(`готово · ${gpu} · прогонов: ${health.runs}`, "ok");
  } catch (error) {
    setStatus("API недоступен: " + error.message, "err");
  }
}

async function loadModels() {
  const { models } = await api("/v1/models");
  const select = $("model");
  select.innerHTML = models
    .map((m) => `<option value="${m.model_id}">${m.model_id} — ${m.description}</option>`)
    .join("");
}

async function loadRuns() {
  const { runs } = await api("/v1/runs");
  const box = $("runs");
  if (!runs.length) {
    box.textContent = "пока пусто";
    return;
  }
  box.innerHTML = runs
    .map((r) => {
      const created = (r.created_at || "").replace("T", " ").slice(0, 19);
      const model = r.job?.model_id ?? "?";
      return `<div class="run">
        <span>${r.run_id}</span>
        <span>${model} · ${r.steps} шагов · ${created}</span>
        <a href="${API}/v1/runs/${r.run_id}/artifact">скачать .nc</a>
      </div>`;
    })
    .join("");
}

function setProgress(stage, fraction) {
  $("progress-box").classList.remove("hidden");
  $("progress-fill").style.width = `${Math.round(fraction * 100)}%`;
  $("stage").textContent = STAGES[stage] || stage;
  $("percent").textContent = `${Math.round(fraction * 100)}%`;
}

async function startJob() {
  const button = $("run");
  button.disabled = true;
  $("hint").textContent = "";
  try {
    const body = {
      model_id: $("model").value,
      days: Number($("days").value),
      source: $("source").value,
    };
    const job = await api("/v1/jobs", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    setProgress("queued", 0);

    for (;;) {
      await new Promise((resolve) => setTimeout(resolve, 2000));
      const state = await api(`/v1/jobs/${job.job_id}`);
      setProgress(state.stage || state.state, state.progress ?? 0);
      if (state.state === "done") {
        $("hint").textContent = `Готово: ${state.run_id}`;
        break;
      }
      if (state.state === "failed") {
        $("hint").textContent = "Ошибка: " + (state.error || "неизвестно");
        break;
      }
    }
  } catch (error) {
    $("hint").textContent = "Ошибка: " + error.message;
  } finally {
    button.disabled = false;
    loadHealth();
    loadRuns();
  }
}

async function showPoint() {
  try {
    const { runs } = await api("/v1/runs");
    if (!runs.length) {
      $("point-out").classList.add("hidden");
      $("hint").textContent = "Сначала запустите прогноз.";
      return;
    }
    const runId = runs[0].run_id;
    const lat = $("lat").value;
    const lon = $("lon").value;
    const data = await api(`/v1/runs/${runId}/point?lat=${lat}&lon=${lon}`);

    const names = Object.keys(data.series);
    const head = ["время", ...names].map((h) => `<th>${h}</th>`).join("");
    const rows = data.time
      .map((time, index) => {
        const cells = names
          .map((name) => `<td>${data.series[name][index] ?? "—"}</td>`)
          .join("");
        return `<tr><td>${time.replace("T", " ")}</td>${cells}</tr>`;
      })
      .join("");

    $("point-table").innerHTML = `<thead><tr>${head}</tr></thead><tbody>${rows}</tbody>`;
    $("point-out").classList.remove("hidden");
  } catch (error) {
    $("hint").textContent = "Ошибка: " + error.message;
  }
}

$("run").addEventListener("click", startJob);
$("point").addEventListener("click", showPoint);

loadHealth();
loadModels().catch((error) => setStatus("модели: " + error.message, "err"));
loadRuns().catch(() => {});
