# Is it actually accurate?

Short answer: **yes — and on pressure and wind it matches ECMWF, one of the best
operational models in the world.** With caveats, listed below. This document breaks
down one control forecast produced locally on an ordinary GPU.

---

## 1. What was checked

**Aurora 1.5** is a machine-learning weather model from Microsoft Research: 1.26 billion
parameters, ~4.7 GB of weights. It does not solve the equations of fluid dynamics the way
classical models do; it learned them from a long observational archive (the ERA5 reanalysis,
back to 1940). It takes the current state of the atmosphere and returns the fields six hours
later; repeating that step gives a forecast for a day and beyond.

The check is called a **hindcast**: take a point in the past, run the forecast forward, and
compare it with what actually happened.

windcone runs the same Aurora 1.5 model; what is measured here is the accuracy of the model
itself, independent of the wrapper and the interface.

| | |
|---|---|
| Forecast start | 2026-12-01, 06:00 UTC |
| Verification | 2026-12-02, 06:00 UTC (exactly 24 h later) |
| Initial conditions | ECMWF IFS 0.25° analysis — the best description of the current atmosphere assembled from all observations |
| Coverage | the whole planet, 720 × 1440 grid (~28 km) |
| Cost | **3 minutes** on one RTX 5070 Ti; peak 20.8 GB, i.e. the model does not fit in 16 GB and part of it is computed through host memory |

This measured the full 0.25° engine. Section 8 repeats the global part of the
experiment with a 0.5° low-resolution variant: it was substantially worse and
has been removed from the model list.

Three different references were used, so as not to fool ourselves:

1. **IFS analysis** at the verification time — "what actually happened" according to ECMWF.
2. **IFS f024 forecast** from the same start cycle — a fair model-against-model comparison.
3. **METAR from 11 airports** — real measurements of temperature, wind and pressure.

---

## 2. How to read the numbers

The tables below use notation that is obvious to a meteorologist and to nobody else.

| Name | What it is, in plain words |
|---|---|
| **T2m** | air temperature at 2 m above ground — what an ordinary outdoor thermometer shows |
| **MSLP** | pressure reduced to sea level; what weather maps show |
| **Wind 10 m** | wind speed at 10 m — the standard height of an airport anemometer |
| **Dew point** | the temperature at which air becomes saturated; a measure of humidity |
| **RMSE** | the typical size of the miss, in the same units as the quantity. "1.3 K" means "off by 1.3 degrees on average" |
| **bias** | the average miss **with a sign**: −0.4 means "systematically 0.4 too low" |
| **K** | kelvin; for a temperature difference 1 K = 1 °C |
| **hPa** | hectopascal, roughly 1/1000 of normal atmospheric pressure; weather maps call it "millibar" |
| **m/s** | metres per second |
| **METAR** | the standard weather report an airport issues every hour: temperature, wind, pressure, cloud |
| **IFS** | the operational model of the European Centre for Medium-Range Weather Forecasts (ECMWF); the de facto benchmark |
| **+24 h** | lead time: how many hours ahead the forecast was run |

The key distinction: **RMSE** answers "how big are the misses", **bias** answers "do we
always miss in the same direction". A model with RMSE 1.0 and bias 0 is off by a degree
but not systematically; a model with RMSE 1.0 and bias +0.9 almost always runs high.

---

## 3. The headline numbers

A one-day forecast, whole planet, reference = ECMWF analysis
(the error is area-weighted: grid cells near the poles are smaller than tropical ones
and should not carry the same weight).

| Quantity | Aurora 1.5 | ECMWF IFS | Comment |
|---|---|---|---|
| **Temperature at 2 m** | 0.94 K | **0.78 K** | Aurora slightly worse |
| **Pressure** | **0.57 hPa** | 0.65 hPa | Aurora slightly better |
| **Wind at 10 m** | **0.95 m/s** | 0.98 m/s | on par |
| **Dew point** | 1.12 K | **0.92 K** | Aurora too moist |

The same, but against real measurements at 11 airports (44 comparisons: 11 stations × 4 lead times):

| Quantity | Aurora 1.5 | ECMWF IFS | "Tomorrow = today" |
|---|---|---|---|
| Temperature at 2 m | 1.30 K | **1.29 K** | 3.05 K |
| Pressure | 1.39 hPa | **1.37 hPa** | — |
| Wind at 10 m | **1.61 m/s** | 1.71 m/s | — |
| Dew point | 1.27 K | **0.94 K** | — |

The last column is the simplest possible forecast — "tomorrow will be like today". It misses
2.3 times worse, so the model really does work rather than repeating yesterday's weather.

---

## 4. What it looks like on a chart

![Daily temperature cycle: forecast against METAR](images/traces_by_city.png)

**How to read it:** horizontally, the lead time from the start (+6, +12, +18, +24 h);
vertically, the temperature at the surface. **Black** is the actual airport measurement,
**blue** is Aurora, **orange** is ECMWF.

Moscow, Dubai and Redmond have 2–3 airports each, hence three black lines and a grey band:
the band shows the spread between airports within one city, and the bold black line is
their mean.

What stands out:

- **Saint Petersburg and Dubai** — the model follows the shape of the diurnal cycle:
  nighttime cooling, daytime warming.
- **Moscow, +12 h** — both models are 0.8 °C colder than the mean of the three airports.
  Not "Aurora is bad" but "both missed the same way".
- **Sydney, +18 h** — the temperature jumped by 9 degrees and neither model caught it.
  That is not about the neural network: such events (an air-mass change) are hard for everyone.
- **Redmond, +18 h** — the spread between airports (7…11 °C) is larger than the model error.
  A model with a 28 km cell cannot tell a valley from a hill inside one city.

---

## 5. By city: where it hits, where it misses

Temperature error (RMSE), lower is better:

| City | Aurora 1.5 | ECMWF IFS | Verdict |
|---|---|---|---|
| Saint Petersburg | 0.74 K | **0.38 K** | acceptable |
| Moscow | 0.75 K | **0.53 K** | acceptable |
| Dubai | 1.48 K | **1.39 K** | average |
| Redmond (Seattle) | **0.64 K** | 1.13 K | **Aurora is better** |
| Sydney | **2.72 K** | 3.03 K | poor for both |
| Cape Town | 1.84 K | **0.70 K** | Aurora 2.6× worse |

At a lead time of +24 h both models landed within ±1 °C in 6 cases out of 11; within ±2 °C,
Aurora in all 11 and ECMWF in 10 of 11. So "within two degrees" is what you can rely on,
while "within one" is a matter of luck.

---

## 6. Systematic errors

These are not random scatter but persistent tilts. Worth knowing in order to read the
forecast correctly.

1. **Temperature runs slightly low** (bias −0.43 K), but the tilt is regional rather than
   global: +0.35 in Dubai, −2.5 in Sydney, −1.5 in Cape Town. There is no uniform
   "always too cold".

2. **Humidity runs high** — the dew point is +0.78 K off (ECMWF +0.31). The model is
   "wetter" than reality.

3. **Wind runs low by about 1 m/s.** ECMWF shows exactly the same (−1.03). This is not an
   Aurora defect; it is the difference between an anemometer on an open apron and an
   average over a 28 km cell.

4. **Drizzle.** Aurora reported precipitation in 10 of 44 cases where the airport reported
   none, and never missed real precipitation. 9 of those 10 false alarms are Seattle, with
   trace amounts (0.05–0.2 mm/h). The classic AI-model disease: smearing rain into light
   drizzle. ECMWF produced 1 false alarm in 44.

5. **Pressure in Moscow runs 2.4 hPa high — in both models equally.** This is not a
   forecast error but a difference in definitions: METAR reports QNH (pressure reduced to
   sea level using the standard atmosphere), while the model computes true sea-level
   pressure. In a winter anticyclone the gap between the two reaches 2 hPa.

6. **Polar latitudes are the weakest spot:** 2.2 K against ECMWF's 1.35 K. The cause is
   instructive: ECMWF open data carries no sea-ice concentration, and the first run zeroed
   it. The model saw open water instead of ice and produced +2.6 K in the Arctic. After
   substituting sea ice from GFS the global error fell from 2.00 to 1.21 K (counted per
   grid cell, without area weighting). **One input field — almost a degree of accuracy.**

---

## 7. Three days and seven days ahead

The same test, but with a 168-hour forecast: initialised 2026-11-25 06 UTC and verified at
+24, +72, +144 and +168 h. The grid is scored against the IFS analysis; the points are scored
against METAR from **46 airports** — the six cities above plus more than thirty major hubs on
every continent. The run took **30 minutes** on the same GPU.

### Grid error (area-weighted)

| Lead | T2m, K | Pressure, hPa | Wind, m/s |
|---|---|---|---|
| +24 h (day 1) | 0.91 | 0.63 | 0.99 |
| +72 h (day 3) | 1.16 | 1.22 | 1.38 |
| +144 h (day 6) | 1.99 | 4.24 | 2.32 |
| +168 h (day 7) | **2.25** | **5.94** | **2.71** |

ECMWF's own forecast from the same cycle, for comparison: +24 h — 0.75 / 0.68 / 1.02;
+72 h — 1.04 / 1.29 / 1.56. At three days Aurora is still at IFS level: slightly worse on
temperature, slightly better on pressure and wind.

### Airport error (46 stations, METAR)

| Day | T2m, K | Pressure, hPa | Wind, m/s | Persistence, K |
|---|---|---|---|---|
| 1 | 1.42 | 1.44 | 1.73 | 3.82 |
| 2 | 1.30 | 1.80 | 1.73 | 4.12 |
| 3 | 1.52 | 2.27 | 1.90 | 4.74 |
| 4 | 1.63 | 2.12 | 1.60 | 5.17 |
| 5 | 1.84 | 3.20 | 1.97 | 5.19 |
| 6 | 2.61 | 5.23 | 2.59 | 5.31 |
| 7 | 2.74 | 6.02 | 2.25 | 4.97 |

![Error growth with lead time](images/skill_decay.png)

**What this says.** The intuition that "from about day four accuracy visibly drops" is
confirmed, with a correction: temperature degrades gently until day five (1.4 → 1.8 K) and
then jumps to 2.6–2.7 K on days six and seven. **Pressure falls apart earlier and harder** —
1.4 → 6.0 hPa, a factor of four in a week. Pressure, not temperature, is the first thing to
stop being reliable on long leads. Every point on the curve is still 2–4 times better than
persistence, so the model never degenerates into repeating yesterday's weather.

### Why the jump at day six

It is not uniform across the planet, and that is visible.

![A week ahead by city](images/week_traces.png)

Dubai, Redmond and Cape Town hold the diurnal cycle for all seven days. Moscow and Saint
Petersburg begin to "warm" from day five: by day seven the model shows around 0 °C where the
airports measured −6…−1 °C. This is not a global drift but a **missed cold outbreak over
Europe**: at +168 h Rome was 8.1 K too warm, Moscow 5.6–7.1 K, Warsaw 5.5 K, Saint
Petersburg 5.1 K. Sydney, Seoul and Singapore erred the other way, 4–5 K too cold.

![Error on day seven](images/day7_map.png)

The day-7 error map shows the same structure: about 1 K in the tropics and over the oceans,
2–3 K in mid-latitudes, up to 8 K in the Arctic. The global average stays modest (2.25 K)
because the large misses cover a small fraction of the area.

### By city, temperature error (day 1 / 3 / 7)

| City | Day 1 | Day 3 | Day 7 |
|---|---|---|---|
| Saint Petersburg | 0.60 | 1.11 | **4.54** |
| Moscow | 0.37 | 0.60 | **3.73** |
| Dubai | 0.61 | 1.13 | 1.44 |
| Redmond | 2.66 | 0.68 | 1.53 |
| Sydney | 1.19 | 0.83 | **4.42** |
| Cape Town | 0.33 | 1.68 | 2.33 |

### Aurora against ECMWF at the same lead times

![Aurora and IFS over one week](images/week_compare.png)

| Day | METAR, °C (n) | T2m, K: Aurora | T2m, K: IFS | Pressure, hPa: Aurora | Pressure, hPa: IFS | Wind, m/s: Aurora | Wind, m/s: IFS |
|---|---|---|---|---|---|---|---|
| 1 | 11.6 (44) | **1.17** | 1.71 | **1.41** | 1.62 | **1.70** | 1.80 |
| 2 | 11.5 (45) | **1.26** | 1.78 | **1.68** | 1.81 | **1.85** | 1.96 |
| 3 | 11.6 (45) | **1.79** | 2.14 | **2.43** | 2.51 | **2.09** | 2.20 |
| 4 | 11.5 (46) | **1.57** | 2.09 | **2.13** | 2.45 | **1.69** | 2.03 |
| 5 | 11.9 (46) | **1.95** | 2.19 | 4.08 | **3.17** | 2.57 | **1.72** |
| 6 | 11.9 (45) | 3.07 | **2.83** | 5.42 | **3.64** | 3.27 | **2.64** |
| 7 | 11.8 (46) | **3.07** | 3.28 | 6.26 | **4.65** | **1.89** | 2.17 |

Bold marks the better of the two. The METAR column is the mean observed temperature at the same
46 airports, with the number of comparisons in brackets.

What it shows:

- **Through day four Aurora is not worse than IFS on any of the three fields**, and clearly
  better on temperature: 1.17 against 1.71 K on day one.
- **Day five is the turning point.** The temperature lines converge and then both climb.
- **Pressure is the one field where IFS clearly pulls ahead:** 3.17 against 4.08 hPa on day
  five and 4.65 against 6.26 on day seven. By the end of the week the physical model holds the
  pressure field about a third more accurately.
- **Aurora keeps the edge on wind almost all week**, except on day six.

One caveat: IFS is taken from the **00 UTC** cycle, because the 06 UTC cycle that Aurora started
from only publishes forecasts out to 90 hours. The lead times are identical (24…168 h) while the
valid times sit six hours apart, so the METAR column refers to Aurora's verification time (06 UTC).

## 8. Low-resolution mode: measured, not assumed

`aurora-1.5-6h` was also tested at 0.5°: the same checkpoint in bfloat16, with
the initial state and static fields resampled and the result interpolated back
to 0.25°. Does that preserve the skill above? It did not, and the variant was
removed from the model list.

I repeated the global part of the experiment with the same start (2026-12-01
06 UTC), the same +24 h verification time, the same IFS analysis reference and
the same area weighting. The IFS forecast baseline was recomputed with the same
code and reproduces the published IFS row (0.776 vs 0.78 K, 0.652 vs 0.65 hPa,
0.978 vs 0.98 m/s, 0.919 vs 0.92 K), so the comparison pipeline is sound.

| Quantity | Full Aurora (0.25°) | IFS f024 | **Lowres (0.5°)** | Persistence |
|---|---|---|---|---|
| Temperature at 2 m | 0.94 K | 0.78 K | **3.30 K** | 2.08 K |
| Pressure | 0.57 hPa | 0.65 hPa | **6.30 hPa** | 5.73 hPa |
| Wind at 10 m | 0.95 m/s | 0.98 m/s | **4.23 m/s** | 3.01 m/s |
| Dew point | 1.12 K | 0.92 K | **3.26 K** | 2.98 K |

Persistence here means repeating the IFS analysis at the start; it is the "no
forecast" baseline, computed on the same grid and with the same weighting. The
lowres mode is worse than persistence on all four quantities.

The lowres run is not merely a little smoother: it is about 3.5 times worse on
temperature and about 11 times worse on pressure. Its bias is also much larger
than the full model's: T2m −0.81 K, MSLP +1.16 hPa, wind −2.96 m/s, dew point
+0.36 K. The run used four six-hour steps, took about a minute after the IFS
cache was warm, and produced a 1.49 GB artifact.

A float32 control run with autocast disabled gave essentially the same global
errors (3.30 K / 6.38 hPa / 4.32 m/s / 3.33 K), so bfloat16 is not the cause:
the loss comes from running the 0.25° model at 0.5°.

The original station table cannot be reproduced exactly: the raw METAR extract
and the experiment scripts are not in this repository. Using hourly METAR from
Iowa State ASOS for the same 11 airports, the IFS baseline comes out at 2.96 K
rather than the published 1.29 K, so the station numbers are not directly
comparable. On that reconstruction the lowres temperature RMSE is 6.21 K with a
−4.97 K bias. Treat this as indicative, not as a second published table.

The conclusion is unambiguous: **0.5° is a visualisation compromise, not an
accuracy-preserving way to run Aurora on 8 GB.** The model was trained on the
0.25° grid; resampling its initial state and static fields moves it out of the
distribution it learned. It is worse than persistence at day 1, so it has
negative skill and does not correspond to any historical NWP level. The variant
has been removed from the model list; for quantitative forecasts use the full
0.25° engine on a 16 GB or larger GPU.

## 9. What follows from this

**Yes, it predicts — and for a local run on a single GPU this is surprisingly good.**
On pressure and wind the model competes with ECMWF; on temperature it is 0.16 K behind on
the planetary average. Three minutes for a day across the whole Earth, half an hour for a week.

**How far ahead it is worth looking.** A day and three days are essentially ECMWF level. Day
five is still usable: 1.8 K on temperature, 3.2 hPa on pressure. From day six it enters what
forecasters call the ensemble regime: 2.6–2.7 K and 6 hPa, plus regional failures of 5–8 K
when the model misreads a large synoptic pattern — here, a cold outbreak over Europe. Good
enough for "should I take an umbrella on Wednesday", not good enough for "will the frost hit
at the weekend".

What it does **not** do, and what to keep in mind:

- **It does not replace ECMWF.** It is a second opinion, not the primary forecast.
- **It is not for storm warnings** — that is the job of national weather services.
- **It is weak in polar latitudes** and along coastlines.
- **It cannot resolve anything smaller than a 28 km cell** — valleys, slopes, urban heat islands.
- **On long leads, pressure is less reliable than temperature** — treat it with care from day four.
- **One date is not statistics.** Here there are 46 airports, 1277 comparisons and one week of
  weather; serious conclusions need dozens of consecutive days. This is an illustration, not an
  error climatology.
- **The reference is not perfect either.** The ECMWF analysis is the best available
  description of the atmosphere, but not the final truth; that is why part of the evidence
  is duplicated with independent airport measurements.

---

## 10. Where to look next

| File | What is inside |
|---|---|
| [`images/skill_matrix.png`](images/skill_matrix.png) | the "accuracy traffic light": city × variable, where it hits and where it misses |
| [`images/skill_decay.png`](images/skill_decay.png) | error growth from day 1 to day 7 |
| [`images/week_compare.png`](images/week_compare.png) | Aurora against IFS, day by day |
| [`images/week_traces.png`](images/week_traces.png) | a week of forecasts against measurements in the six cities |
| [`images/day7_map.png`](images/day7_map.png) | the day-7 error field and its zonal profile |
| [`ARCHITECTURE.md`](ARCHITECTURE.md) | how windcone is built: layers, models, initial conditions |

Raw data and the full report with the methodology (`REPORT.md`, `points_verification.csv`,
`grid_verification.json`, the calculation and verification scripts) stay in the experiment
workspace: only what is needed to read this document lives here.
