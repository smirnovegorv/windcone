# Third-party notices

Windcone itself is MIT licensed. It runs models and reads data that belong to
other parties and are distributed under their own terms.

## Models

- **Aurora 1.5** — Microsoft Research. Weights are published on Hugging Face
  (`microsoft/aurora`) under the MIT license. The project README asks users
  interested in commercial applications to contact
  `AIWeatherClimate@microsoft.com`; that request is not part of the license text.

## Data

- **ECMWF open data** (IFS HRES) — CC BY 4.0, no API key required. The licence
  asks for the originator, the dataset, the access route, the licence and a note
  that the data were modified. The sentence we publish is:

  > ECMWF IFS Forecast data, © European Centre for Medium-Range Weather Forecasts
  > (ECMWF), accessed through the ECMWF open-data mirrors (Google Cloud), modified
  > by the forecast model, which uses it for the initial conditions only.
  > Licensed under CC-BY-4.0.

  It is shown in the footer of the map, stored in `meta.json` as `attribution`
  and written into the global attributes of the NetCDF artifact, so a downloaded
  file keeps its credit. ECMWF does not allow its logo to be used without written
  permission, so every credit is text only. Guidance:
  [Attributing and citing ECMWF data](https://confluence.ecmwf.int/spaces/DAC/pages/576396026/How+can+I+attribute+and+cite+ECMWF+data).

- **NOAA GFS** — public domain.

- **Open-Meteo** — the `open-meteo-gfs` preview model; API data are CC BY 4.0 and
  modified (interpolated onto a 0.25° grid), weather data by
  [Open-Meteo.com](https://open-meteo.com/). The map footer links the credit next
  to where the data are displayed. The free API is intended for non-commercial
  use and is rate-limited (600 calls per minute, one requested coordinate counts
  as one call).

## Basemap

- **OpenStreetMap** tiles — © OpenStreetMap contributors, ODbL. The footer shows
  that credit and links it to
  [openstreetmap.org/copyright](https://www.openstreetmap.org/copyright), as the
  [attribution guidelines](https://osmfoundation.org/wiki/Licence/Attribution_Guidelines)
  ask. The public tile server is meant for light use; point the map at your own
  tile server (`web/app.js`) before serving many users.
- **MapLibre GL JS** 4.7.1 — BSD-3-Clause, vendored in `web/vendor/`.

## Software

- **Earth2Studio** — NVIDIA, Apache-2.0.
- **PyTorch** — BSD-3-Clause.
- **FastAPI**, **xarray**, **NumPy**, **netCDF4**, **matplotlib**, **SciPy**,
  **Pillow** — their respective licenses.
