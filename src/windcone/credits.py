"""Who owns the data a run is built from, and what the licences require us to say.

ECMWF open data and the Open-Meteo API are both CC BY 4.0: the credit must name
the originator, the dataset and the licence, and it must say that the data were
modified. ECMWF also asks for text only — its logo may not be used — and for the
access route when the data do not come straight from ECMWF.

The same text goes three places: the footer of the map, `meta.json` and the
global attributes of the NetCDF, so a downloaded artifact keeps its credit.
"""

from __future__ import annotations

from typing import Any

ECMWF_URL = "https://www.ecmwf.int/en/forecasts/datasets/open-data"
OPEN_METEO_URL = "https://open-meteo.com/"
LICENCE_URL = "https://creativecommons.org/licenses/by/4.0/"
OSM_URL = "https://www.openstreetmap.org/copyright"

ECMWF_TEXT = (
    "ECMWF IFS Forecast data, © European Centre for Medium-Range Weather Forecasts "
    "(ECMWF), accessed through the ECMWF open-data mirrors (Google Cloud), modified "
    "by the {model} model, which uses it for the initial conditions only. Licensed "
    "under CC-BY-4.0."
)
OPEN_METEO_TEXT = (
    "Weather data by Open-Meteo.com, © Open-Meteo, modified: the GFS fields are "
    "interpolated onto a 0.25° grid. Licensed under CC-BY-4.0."
)
GFS_TEXT = "NOAA GFS analysis fields, public domain."


def for_source(source: str, model_id: str) -> dict[str, Any] | None:
    """Attribution for a run, or None when no third party supplied the fields."""
    if source == "ifs":
        return {
            "dataset": "ECMWF IFS open data",
            "originator": "European Centre for Medium-Range Weather Forecasts (ECMWF)",
            "access": "ECMWF open-data mirrors on Google Cloud",
            "licence": "CC-BY-4.0",
            "url": ECMWF_URL,
            "licence_url": LICENCE_URL,
            "modified": f"initial conditions only; the forecast is computed by {model_id}",
            "text": ECMWF_TEXT.format(model=model_id),
        }
    if source == "open-meteo":
        return {
            "dataset": "Open-Meteo GFS",
            "originator": "Open-Meteo.com",
            "access": "Open-Meteo API",
            "licence": "CC-BY-4.0",
            "url": OPEN_METEO_URL,
            "licence_url": LICENCE_URL,
            "modified": f"interpolated to a 0.25° grid and repeated by {model_id}",
            "text": OPEN_METEO_TEXT,
        }
    if source == "gfs":
        return {
            "dataset": "NOAA GFS",
            "originator": "NOAA / NCEP",
            "access": "NOAA NOMADS",
            "licence": "public domain",
            "url": "https://www.nco.ncep.noaa.gov/pmb/products/gfs/",
            "licence_url": "",
            "modified": f"initial conditions only; the forecast is computed by {model_id}",
            "text": GFS_TEXT,
        }
    return None
