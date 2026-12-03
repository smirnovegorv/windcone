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

This measured the full 0.25° engine. Section 7 repeats the global part of the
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

## 7. Low-resolution mode: measured, not assumed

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

## 8. What follows from this

**Yes, it predicts — and for a local run on a single GPU this is surprisingly good.**
On pressure and wind the model competes with ECMWF; on temperature it is 0.16 K behind on
the planetary average. Three minutes for a day across the whole Earth.

What it does **not** do, and what to keep in mind:

- **It does not replace ECMWF.** It is a second opinion, not the primary forecast.
- **It is not for storm warnings** — that is the job of national weather services.
- **It is weak in polar latitudes** and along coastlines.
- **It cannot resolve anything smaller than a 28 km cell** — valleys, slopes, urban heat islands.
- **One date is not statistics.** Here there are 11 airports and 44 comparisons; serious
  conclusions need dozens of consecutive days. This is an illustration, not an error climatology.
- **The reference is not perfect either.** The ECMWF analysis is the best available
  description of the atmosphere, but not the final truth; that is why part of the evidence
  is duplicated with independent airport measurements.

---

## 9. Where to look next

| File | What is inside |
|---|---|
| [`images/skill_matrix.png`](images/skill_matrix.png) | the "accuracy traffic light": city × variable, where it hits and where it misses |
| [`ARCHITECTURE.md`](ARCHITECTURE.md) | how windcone is built: layers, models, initial conditions |

Raw data and the full report with the methodology (`REPORT.md`, `points_verification.csv`,
`grid_verification.json`, the calculation and verification scripts) stay in the experiment
workspace: only what is needed to read this document lives here.
