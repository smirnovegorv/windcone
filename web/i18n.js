// Localisation for the map page. Loaded before app.js as window.I18n.
//
// The UI language comes from the saved choice, then from the browser/OS
// languages, then from English. Only the UI is translated here; numbers,
// dates and the known job-log lines are formatted for the chosen locale.
(function (global) {
  "use strict";

  const LOCALES = ["ru", "en"];
  const DEFAULT_LOCALE = "en";
  const STORAGE_KEY = "windcone.locale";

  const MESSAGES = {
    ru: {
      "page.title": "windcone — прогноз на всю Землю",
      "status.loading": "загрузка…",

      "run.none": "прогонов нет — нажмите «Обновить»",
      "run.info": "{model} · {source} · старт {time} UTC",

      "controls.forecast": "прогноз",
      "controls.openJob": "Открыть окно прогноза",
      "controls.wind": "ветер",
      "controls.windTitle": "Анимация ветра поверх слоя",
      "controls.unitsTitle": "Единицы измерения",
      "controls.refresh": "Обновить прогноз",
      "controls.refreshTitle": "Запустить новый прогноз",
      "controls.language": "Язык интерфейса",
      "controls.ru": "Русский",
      "controls.en": "English",

      "time.step": "шаг модели {hours} ч",
      "time.stepFallback": "шаг модели 6 ч",
      "time.local": "местное",
      "map.attribTitle": "Подложка карты",
      "common.close": "Закрыть",
      "attrib.licence": "CC BY 4.0",
      "attrib.ifs": "данные: {ecmwf} IFS, © ECMWF, {licence} · изменено моделью {model}",
      "attrib.openMeteo": "погодные данные {openMeteo}, {licence} · интерполировано на 0,25°",
      "attrib.gfs": "данные NOAA GFS, public domain",

      "layer.t2m": "Температура",
      "layer.wind": "Ветер",
      "layer.tcc": "Облачность",
      "layer.tp1h": "Осадки",
      "layer.msl": "Давление",

      "unit.c": "°C",
      "unit.f": "°F",
      "unit.ms": "м/с",
      "unit.kmh": "км/ч",
      "unit.mph": "миль/ч",
      "unit.kn": "узлы",
      "unit.mmh": "мм/ч",
      "unit.inh": "дюйм/ч",
      "unit.hpa": "гПа",
      "unit.mmhg": "мм рт. ст.",
      "unit.inhg": "дюйм рт. ст.",
      "unit.frac": "0–1",

      "point.title": "Точка",
      "point.all": "Все данные",
      "point.time": "время",
      "point.temp": "T",
      "point.wind": "ветер",
      "point.pressure": "давл.",
      "point.cloud": "обл.%",
      "point.precip": "осадки",
      "point.variable": "переменная",
      "point.allTitle": "Все переменные",
      "point.chart": "График",
      "point.table": "Таблица",
      "point.expand": "Развернуть",
      "point.meteogram": "Метеограмма",
      "point.forecast": "Прогноз для точки",
      "point.note": "наведите курсор, чтобы прочитать значения",
      "point.scroll": "Прокрутите вправо →",
      "point.horizon": "{hours} ч",
      "point.today": "Сегодня",
      "point.tomorrow": "Завтра",
      "point.rowWind": "ветер",
      "point.from": "откуда",
      "point.fromShort": "отк.",
      "point.rowTemp": "темп.",
      "point.rowRain": "осадки",
      "point.rowCloud": "облака",
      "point.rowPress": "давл.",
      "point.tempTitle": "Температура",
      "point.windTitle": "Ветер",
      "point.rainTitle": "Осадки",
      "point.cloudTitle": "Облачность",
      "point.minTemp": "мин. T {value}",
      "point.maxWind": "макс. ветер {value}",
      "point.maxRain": "макс. осадки {value}",
      "point.modelUnknown": "модель",

      "job.new": "Новый прогноз",
      "job.update": "Обновление прогноза",
      "job.model": "Модель",
      "job.cycle": "Цикл, UTC",
      "job.horizon": "Срок",
      "job.start": "Запустить",
      "job.again": "Новый прогноз",
      "job.minimise": "Свернуть",
      "job.latest": "последний",
      "job.days": "{n} сут",
      "job.hint": "шаг модели {step} ч, до {limit} сут",
      "job.noWeights": "веса не скачаны: windcone init --model {model}",
      "job.noWeightsSuffix": " · нет весов",
      "job.stepOf": "шаг {step} из {steps}",
      "job.eta": "осталось ~{time}",
      "job.lessMinute": "меньше минуты",
      "job.files": "{files} из {total} файлов",
      "job.mb": "МБ",
      "job.mbPerSecond": "МБ/с",
      "job.perStep": "~{seconds} с на шаг",
      "job.chip": "прогноз {percent}%",
      "job.chipError": "прогноз: ошибка",
      "job.chipDone": "прогноз готов",
      "job.noConnection": "нет связи с сервером: {error}",
      "job.lost": "сервер перезапустился, задание потеряно — смотрите логи контейнера",
      "job.error": "ошибка",

      "stage.queued": "в очереди",
      "stage.loading_model": "загружаю модель",
      "stage.initial_conditions": "получаю начальные условия",
      "stage.downloading": "скачиваю данные",
      "stage.rolling_out": "считаю прогноз",
      "stage.writing": "записываю результат",
      "stage.done": "готово",
      "stageShort.loading_model": "модель",
      "stageShort.initial_conditions": "данные",
      "stageShort.rolling_out": "расчёт",
      "stageShort.writing": "запись",
      "stageShort.done": "готово",

      "log.start": "{model}, {days}, {source}, цикл {cycle} UTC",
      "log.mirror": "зеркало IFS: {mirror}",
      "log.waiting": "ждёт: на GPU считается предыдущий прогноз",
      "log.step": "шаг {step} из {steps} · {seconds} с",
      "log.downloadStart": "{source}: {total} файлов",
      "log.downloadDone": "скачано {files} файлов · {mb} МБ за {seconds} с",
      "log.cycleFallback": "цикл {requested} UTC ещё не опубликован — взят {actual} UTC",
      "log.done": "готово: {id}",

      "error.windFrame": "кадр ветра: {error}",
      "error.windStart": "запуск ветра: {error}",
      "error.windLoad": "загрузка ветра: {error}",
      "error.windInit": "инициализация ветра: {error}",
      "error.noData": "нет данных: {error}",
    },

    en: {
      "page.title": "windcone — a forecast for the whole planet",
      "status.loading": "loading…",

      "run.none": "no runs yet — press «Update forecast»",
      "run.info": "{model} · {source} · started {time} UTC",

      "controls.forecast": "forecast",
      "controls.openJob": "Open the forecast window",
      "controls.wind": "wind",
      "controls.windTitle": "Wind animation over the layer",
      "controls.unitsTitle": "Units",
      "controls.refresh": "Update forecast",
      "controls.refreshTitle": "Run a new forecast",
      "controls.language": "Interface language",
      "controls.ru": "Russian",
      "controls.en": "English",

      "time.step": "model step {hours} h",
      "time.stepFallback": "model step 6 h",
      "time.local": "local",
      "map.attribTitle": "Map basemap",
      "common.close": "Close",
      "attrib.licence": "CC BY 4.0",
      "attrib.ifs": "data: {ecmwf} IFS, © ECMWF, {licence} · modified by {model}",
      "attrib.openMeteo": "weather data by {openMeteo}, {licence} · interpolated to 0.25°",
      "attrib.gfs": "NOAA GFS data, public domain",

      "layer.t2m": "Temperature",
      "layer.wind": "Wind",
      "layer.tcc": "Cloud cover",
      "layer.tp1h": "Precipitation",
      "layer.msl": "Pressure",

      "unit.c": "°C",
      "unit.f": "°F",
      "unit.ms": "m/s",
      "unit.kmh": "km/h",
      "unit.mph": "mph",
      "unit.kn": "knots",
      "unit.mmh": "mm/h",
      "unit.inh": "in/h",
      "unit.hpa": "hPa",
      "unit.mmhg": "mmHg",
      "unit.inhg": "inHg",
      "unit.frac": "0–1",

      "point.title": "Point",
      "point.all": "All data",
      "point.time": "time",
      "point.temp": "T",
      "point.wind": "wind",
      "point.pressure": "pressure",
      "point.cloud": "cloud %",
      "point.precip": "precip",
      "point.variable": "variable",
      "point.allTitle": "All variables",
      "point.chart": "Chart",
      "point.table": "Table",
      "point.expand": "Expand",
      "point.meteogram": "Meteogram",
      "point.forecast": "Forecast for this point",
      "point.note": "hover the chart to read the values",
      "point.scroll": "Scroll right →",
      "point.horizon": "{hours} h",
      "point.today": "Today",
      "point.tomorrow": "Tomorrow",
      "point.rowWind": "wind",
      "point.from": "from",
      "point.fromShort": "from",
      "point.rowTemp": "temp.",
      "point.rowRain": "precip",
      "point.rowCloud": "cloud",
      "point.rowPress": "press.",
      "point.tempTitle": "Temperature",
      "point.windTitle": "Wind",
      "point.rainTitle": "Precipitation",
      "point.cloudTitle": "Cloud cover",
      "point.minTemp": "min T {value}",
      "point.maxWind": "max wind {value}",
      "point.maxRain": "max precip {value}",
      "point.modelUnknown": "model",

      "job.new": "New forecast",
      "job.update": "Forecast update",
      "job.model": "Model",
      "job.cycle": "Cycle, UTC",
      "job.horizon": "Horizon",
      "job.start": "Run",
      "job.again": "New forecast",
      "job.minimise": "Minimise",
      "job.latest": "latest",
      "job.days_one": "{n} day",
      "job.days_other": "{n} days",
      "job.hint_one": "model step {step} h, up to {limit} day",
      "job.hint_other": "model step {step} h, up to {limit} days",
      "job.noWeights": "weights are missing: windcone init --model {model}",
      "job.noWeightsSuffix": " · no weights",
      "job.stepOf": "step {step} of {steps}",
      "job.eta": "~{time} left",
      "job.lessMinute": "less than a minute",
      "job.files": "{files} of {total} files",
      "job.mb": "MB",
      "job.mbPerSecond": "MB/s",
      "job.perStep": "~{seconds} s per step",
      "job.chip": "forecast {percent}%",
      "job.chipError": "forecast: error",
      "job.chipDone": "forecast ready",
      "job.noConnection": "no connection to the server: {error}",
      "job.lost": "the server restarted and the job was lost — check the container log",
      "job.error": "error",

      "stage.queued": "queued",
      "stage.loading_model": "loading the model",
      "stage.initial_conditions": "fetching initial conditions",
      "stage.downloading": "downloading the data",
      "stage.rolling_out": "computing the forecast",
      "stage.writing": "writing the result",
      "stage.done": "done",
      "stageShort.loading_model": "model",
      "stageShort.initial_conditions": "data",
      "stageShort.rolling_out": "compute",
      "stageShort.writing": "write",
      "stageShort.done": "done",

      "log.start": "{model}, {days}, {source}, cycle {cycle} UTC",
      "log.mirror": "IFS mirror: {mirror}",
      "log.waiting": "waiting: another forecast is using the GPU",
      "log.step": "step {step} of {steps} · {seconds} s",
      "log.downloadStart": "downloading {source}: {total} files",
      "log.downloadDone": "downloaded {files} files · {mb} MB in {seconds} s",
      "log.cycleFallback": "cycle {requested} UTC is not published yet — using {actual} UTC",
      "log.done": "done: {id}",
      "log.noVariables": "{source}: no model variable is available from this source",
      "log.sourceUnavailable": "{source}: cycle {cycle} UTC is unavailable ({error})",
      "log.notPublished": "not published",

      "error.windFrame": "wind frame: {error}",
      "error.windStart": "wind start: {error}",
      "error.windLoad": "wind load: {error}",
      "error.windInit": "wind init: {error}",
      "error.noData": "no data: {error}",
    },
  };

  const TAGS = { ru: "ru-RU", en: "en-GB" };
  const PLURALS = {
    ru: new Intl.PluralRules("ru-RU"),
    en: new Intl.PluralRules("en-GB"),
  };
  const SERVER_STAGES = {
    "в очереди": "stage.queued",
    "загружаю модель": "stage.loading_model",
    "получаю начальные условия": "stage.initial_conditions",
    "скачиваю IFS": "stage.downloading",
    "скачиваю GFS": "stage.downloading",
    "скачиваю данные": "stage.downloading",
    "считаю прогноз": "stage.rolling_out",
    "записываю результат": "stage.writing",
    "готово": "stage.done",
  };

  let current = DEFAULT_LOCALE;

  function normalize(value) {
    if (!value) return null;
    const base = String(value).toLowerCase().split(/[-_]/)[0];
    return LOCALES.includes(base) ? base : null;
  }

  function detect() {
    try {
      const requested = normalize(new URLSearchParams(global.location.search).get("lang"));
      if (requested) return requested;
    } catch (error) {
      /* location may be unavailable */
    }

    try {
      const saved = normalize(global.localStorage.getItem(STORAGE_KEY));
      if (saved) return saved;
    } catch (error) {
      /* storage may be unavailable */
    }

    const navigator = global.navigator || {};
    const languages = navigator.languages && navigator.languages.length
      ? navigator.languages
      : [navigator.language || ""];
    for (const language of languages) {
      const locale = normalize(language);
      if (locale) return locale;
    }
    return DEFAULT_LOCALE;
  }

  function setLocale(locale, options) {
    const normalized = normalize(locale) || DEFAULT_LOCALE;
    current = normalized;
    if (options && options.persist) {
      try {
        global.localStorage.setItem(STORAGE_KEY, normalized);
      } catch (error) {
        /* storage may be unavailable */
      }
    }
    return current;
  }

  function getLocale() {
    return current;
  }

  function tag() {
    return TAGS[current] || TAGS.en;
  }

  function interpolate(template, params) {
    return String(template).replace(/\{(\w+)\}/g, (match, name) => (
      params && Object.prototype.hasOwnProperty.call(params, name) ? params[name] : match
    ));
  }

  function lookup(key) {
    const table = MESSAGES[current] || MESSAGES.en;
    if (Object.prototype.hasOwnProperty.call(table, key)) return table[key];
    return MESSAGES.en[key];
  }

  function t(key, params) {
    const template = lookup(key);
    return template === undefined ? key : interpolate(template, params);
  }

  function tn(key, count, params) {
    const category = (PLURALS[current] || PLURALS.en).select(Number(count));
    const candidates = [`${key}_${category}`, `${key}_other`, key];
    const table = MESSAGES[current] || MESSAGES.en;
    for (const candidate of candidates) {
      if (Object.prototype.hasOwnProperty.call(table, candidate)) {
        return interpolate(table[candidate], { ...params, n: count });
      }
    }
    for (const candidate of candidates) {
      if (Object.prototype.hasOwnProperty.call(MESSAGES.en, candidate)) {
        return interpolate(MESSAGES.en[candidate], { ...params, n: count });
      }
    }
    return key;
  }

  function number(value, digits) {
    const numeric = Number(value);
    if (value === null || value === undefined || Number.isNaN(numeric)) return "—";
    return new Intl.NumberFormat(tag(), {
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
      useGrouping: false,
    }).format(numeric);
  }

  const LOG_RULES = [
    [/^шаг (\d+) из (\d+) · (.+) с$/, (match) => t("log.step", {
      step: match[1], steps: match[2], seconds: match[3],
    })],
    [/^скачиваю (.+): (\d+) файлов$/, (match) => t("log.downloadStart", {
      source: match[1], total: Number(match[2]),
    })],
    [/^скачано (\d+) файлов · ([\d.]+) МБ за (\d+) с$/, (match) => t("log.downloadDone", {
      files: Number(match[1]), mb: Number(match[2]), seconds: Number(match[3]),
    })],
    [/^цикл (.+) UTC ещё не опубликован — взят (.+) UTC$/, (match) => t("log.cycleFallback", {
      requested: match[1], actual: match[2],
    })],
    [/^готово: (.+)$/, (match) => t("log.done", { id: match[1] })],
    [/^зеркало IFS: (.+)$/, (match) => t("log.mirror", { mirror: match[1] })],
    [/^ждёт: на GPU считается предыдущий прогноз$/, () => t("log.waiting")],
    [/^(?:[A-Za-z]+: )?(\w+): ни одна переменная не найдена в источнике$/, (match) => t("log.noVariables", {
      source: match[1],
    })],
    [/^(?:[A-Za-z]+: )?(\w+): цикл (.+) UTC недоступен \((.*)\)$/, (match) => t("log.sourceUnavailable", {
      source: match[1],
      cycle: match[2],
      error: match[3] === "не опубликован" ? t("log.notPublished") : match[3],
    })],
    [/^(.+), (\d+) сут, (.+), цикл (.+) UTC$/, (match) => t("log.start", {
      model: match[1],
      days: tn("job.days", Number(match[2])),
      source: match[3],
      cycle: match[4],
    })],
  ];

  function log(text) {
    if (current === "ru" || !text) return text;
    if (Object.prototype.hasOwnProperty.call(SERVER_STAGES, text)) {
      return t(SERVER_STAGES[text]);
    }
    for (const [pattern, render] of LOG_RULES) {
      const match = pattern.exec(String(text));
      if (match) return render(match);
    }
    return text;
  }

  global.I18n = {
    LOCALES,
    DEFAULT_LOCALE,
    detect,
    setLocale,
    getLocale,
    tag,
    t,
    tn,
    number,
    log,
  };
})(window);
