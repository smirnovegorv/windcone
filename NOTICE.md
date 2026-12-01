# Third-party notices

Windcone itself is MIT licensed. It runs models and reads data that belong to
other parties and are distributed under their own terms.

## Models

- **Aurora 1.5** — Microsoft Research. Weights are published on Hugging Face
  (`microsoft/aurora`) under the MIT license. The project README asks users
  interested in commercial applications to contact
  `AIWeatherClimate@microsoft.com`; that request is not part of the license text.

## Data

- **ECMWF open data** (IFS HRES) — CC BY 4.0, no API key required.
- **NOAA GFS** — public domain.
- **Open-Meteo** — the `open-meteo-gfs` preview model; API data are CC BY 4.0,
  weather data by [Open-Meteo.com](https://open-meteo.com/). The free API is
  intended for non-commercial use and is rate-limited (600 calls per minute,
  one requested coordinate counts as one call).

## Basemap

- **OpenStreetMap** tiles — © OpenStreetMap contributors, ODbL. The public tile
  server is meant for light use; point the map at your own tile server
  (`web/app.js`) before serving many users.
- **MapLibre GL JS** 4.7.1 — BSD-3-Clause, vendored in `web/vendor/`.

## Software

- **Earth2Studio** — NVIDIA, Apache-2.0.
- **PyTorch** — BSD-3-Clause.
- **FastAPI**, **xarray**, **NumPy**, **netCDF4**, **matplotlib**, **SciPy**,
  **Pillow** — their respective licenses.
