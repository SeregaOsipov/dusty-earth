# Dusty Earth (`dusty.earth`)

[![Status](https://img.shields.io/badge/Status-Operational-emerald)]()
[![Platform](https://img.shields.io/badge/Platform-Static%20WebGL%20%2F%20MapLibre-blue)]()
[![Python](https://img.shields.io/badge/Python-3.10%2B-informational)]()

> **Dusty Earth** is a standalone, GPU-accelerated (WebGL / MapLibre GL) multi-scale visualization platform for operational numerical weather, air quality, greenhouse gas, regional ocean & 3D oil spill forecasts (`WRF-Chem`, `ICON-ART`, `PALM-4U`, `ROMS / COAWST`, `OpenOil / OpenDrift`). Designed to zoom seamlessly from synoptic/regional dust storms and ocean basins (`10 km` / `2 km` / `1 km`) down to coastal shelves (`250 m`), city-scale SLUrb (`100 m`), and building-resolving urban LES (`10 m` / `1 m`) at hourly, `10-min`/`15-min`, and `1-minute` temporal cadences.

---

## Key Highlights

- **Compact Windy-Style Model Pill Capsule, Resolution Popover & Live Hover Preview**:
  Co-registers **multiple forecast streams across 6 model families** inside a single cycle manifest (`manifest.json`) — **`WRF-Chem`** (`10 km d01`, `2 km d02`), **`ICON-ART`** (`4.86 km DOM01`, `2.43 km DOM02`), **`ROMS`** (`1 km` / `2 km` Arabian Gulf & Oman parent $\rightarrow$ `250 m` Qatar Peninsula nest), **`PALM-4U`** (`100 m SLUrb`, `10 m / 1 m LES`), opt-in **`☢ Radionuclide`** emergency preparedness scenarios (`10 km Bushehr`, `10 km Barakah`), and opt-in **`🛢️ OpenOil 3D Spill`** coastal preparedness scenarios (`Ras Laffan`, `Halul`, `Doha Fairway`, `Strait of Hormuz`) — using a single-row minimalist bottom capsule paired with a clean popover pill grid (`_groupModelsByFamily`, without scrollers or header clutter). Hovering or focusing a family group or resolution chip projects a live crisp geographic footprint outline & corner label on the map (`_showDomainPreview`, without center beacon clutter), alongside zoom-driven auto-switching hysteresis (`6.9/6.4`, `5.7/5.3`, `7.8/7.3`, `10.5/10.0`, `12.2/11.7`, `14.0/13.5`), auto-tilt on urban LES zoom-in, and manual model pinning. Opt-in `radionuclide` and `oil_spill` scenarios stay sorted after air-quality/ocean models so `wrf_d01` remains `default_model`, `default_cycle` stays anchored on the newest cycle containing atmospheric (`wrf`/`icon`) streams even when ocean-only cycles publish ahead of CAMS/WRF, `★` starred demo cycles render with a star badge, and `_evaluateAutoModel` excludes opt-in emergency layers so zoom/pan never yanks users inspecting plumes or slicks.
- **WebGL Scene-Graph `CanvasSource`, 3D Urban Morphology, Base-Map Cutout & Lagrangian Oil Particles**:
  Renders scalar fields natively inside MapLibre's WebGL scene graph via `CanvasSource` (`nearest` texel filtering on PALM building masks), overlaid with 1:1 dissolved 3D static-driver buildings and 3-tier LAD tree canopy polygons (`buildings_extractor.py`, `buildings-layer.js`) plus a regional OpenFreeMap 3D context cutout (`[">", ["distance", polyFeat], 0]`) suppressing conflicting OSM building outlines and 3D extrusions inside active PALM domains, and an interactive **`OilParticlesLayer`** canvas overlay (`O` key) rendering `OpenOil` discrete 3D parcels (floating black + amber halo, `2–12 m` submerged cyan droplets, stranded crimson diamonds, plus an amber spill-origin crosshair). Includes proper WebGL layer z-ordering (`get3DBeforeLayerId`), ground-contact ambient occlusion outlines (`OSM_BLDG_AO_LAYER`, `PALM_BLDG_AO_LAYER`), directional roof/wall map lighting (`map.setLight`), and an interactive **3D Building Opacity slider (`30%–100%`)** in Settings (`setBuildingOpacity`).
- **Operational Variable Tabs (`🚨 Oil Intake & Arrival`, `🛢️ Oil Slick & Fate`, `🌊 Ocean (ROMS)`, `🚨 Emergency & Stakeholder`, `☢️ Radionuclide Physics`, `Particulates & Dust`, `Trace Gases`, `GHGs`, `Meteorology`, `Solar Energy`; Default `wind10m` / `ocean_current` / `oil_thickness_um`)**:
  Defaults to **`10m Wind` (`wind10m`)** on atmospheric models alongside animated streamlines, **`Ocean Currents` (`ocean_current`)** with animated surface current streamlines when viewing **`ROMS`** ocean models (including during **`Presentation Tour`** transitions onto `ROMS`), **`rn_i131_sfc`** on radionuclide models, or **`oil_thickness_um`** (`Bonn Code` 1–5 thickness + particle overlay) on OpenOil models, and covers `Surface Dust`, `Column Dust`, `PM2.5`, `PM10`, `NO₂`, `NOx`, `Ozone (O₃)`, `SO₂`, `CO`, **greenhouse gases (`CO₂` in `ppm` [415–465], `CH₄` in `ppbv` [1850–2650] with model-agnostic `ppmv` / `kg kg-1` / `mol mol-1` converters and `0.1 ppm` CO₂ probe precision)**, **`23` radionuclide diagnostics** (`4` static 2D cycle summaries + `19` dynamic dose/screening/physics fields), **`8` 3D oil spill diagnostics (`Slick Arrival TOA`, `Exposure Duration`, `Intake Plume 2–12 m` in `ppb`, `Peak Beached Oil`, `Slick Thickness`, `Surface Mass`, `Stranded Oil`, `Viscosity Pa·s`, live `% Evap / % Float / % Subm` weathering summary & `Qatar Sites (10)` desalination/MPA receptor triage popover)**, `10m Wind`, `2m Temperature`, `Rain Rate`, `Accum. Rain`, `Cloud Cover`, `Solar GHI`, and `Net Solar SW`.
  Log-scaled radionuclide and oil-spill fields force full `Float32` binary output (`use_uint16 = False`), render with GPU `log10` texture scaling (`scalar-layer.js`) with a transparent sub-`vmin` floor, display Doha & Qatar receptor popovers (`qatar_impact_*` / `qatar_oil_impact_*` -> `radionuclide_meta` / `oil_meta`), support Bonn thickness code, UTC arrival time & IAEA screening band hover readouts in `probe.js`, poll `manifest_meta.json` every 45 s for automatic latest-cycle switching alongside a compact top-left cycle capsule (`★` badge for pinned cycles), and acknowledge **Dr. Omer Abedrabboh** (PALM-4U) and **Dr. Rajeswari Jayarajan Roshini** (radionuclide forecasting) in `Model Info`.
- **Scale-Aware Sticky Playback Speed (`0.25–12 h/s`), Single-Clock Timeline (`AST` ↔ `UTC`), `🎬 Tour`, `3D` EarthCupola Link, `☢️ Radionuclide Demo` & `🛢️ Oil Spill Demo`**:
  Driven by a virtual forecast clock (`playheadMs` / `syncToUtc`, with compact single-line `useLocalTime` click-to-toggle `AST` ↔ `UTC` readout and `−`/`+`/wheel speed popover from **`0.25 h/s` to `12 h/s`**). Automatically applies scale-appropriate playback rates (`_getDefaultSpeedForModel` / `setAutoDefaultSpeed`: **`6 h/s`** on regional `WRF-Chem`/`ICON-ART`/`Radionuclide`/`OpenOil` models vs **`1 h/s`** on urban `PALM-4U` LES), while locking onto the user's explicit choice (`userPinnedSpeed`) once adjusted via `stepSpeed` or the speed popover. Includes an auto-playing **Presentation Tour (`🎬 Tour`, `P` key)** toggle in Settings that smoothly flies through the available air-quality + ocean model cascade (`10 km -> 2 km -> 5 km -> 2.5 km -> 1 km -> 250 m -> 100 m -> 10 m`), **bridges seamlessly into the 4K ray-traced `EarthCupola` (`/3d/?from_tour=1`) showcase (`Dust & Air Pollution` $\rightarrow$ `Sea Breeze & Clouds`) when `3d/manifest.json` has ready presets** before returning cleanly to `/?tour=standard` (disable handoff with `?tour_3d=0`), plus a top-left **`3D`** pill (`#btn-open-3d`, hotkey `3`) for one-click jumping between 2D and 3D views on the active cycle, automatic idle Tour resumption (default **`2 min`**, configurable via **`⏱️ Auto-Resume Tour`** in Settings or `?tour_timeout=<sec|off>`), and standalone **`☢️ Radionuclide Demo`** and **`🛢️ Oil Spill Demo`** showcase modes.
- **`1 m` Spatial & `1-Minute` (`1,440`-Step) Streaming Scalability**:
  - Worker-batched NetCDF extraction (`_export_timestep_batch_task`) reusing open file handles and KDTree weights.
  - Automatic **`Uint16` (`2 bytes/cell`) quantization** (`decodeFieldBuffer`) when frames exceed `1,000,000` cells or cycles exceed `40,000,000` total cell-steps (50% payload & memory reduction).
  - Compact `manifest.json` (`1.04 MB` at `1,440` steps), byte-budgeted LRU caches (`256 MB` scalar, `128 MB` wind), `inFlight` HTTP fetch deduplication, persistent `ImageData` reuse, and WebGL `MAX_TEXTURE_SIZE` downsampling stride.
- **Silky-Smooth 60 FPS Wind Streamlines & Urban Weather Probe**:
  Zoom-adaptive particle streamlines (default `1000` particles at `2x` speed) constrained to visible bounds and masked around NaN building obstacles, plus a bilinear cursor probe displaying concentration, wind speed/direction, and 3D building heights.
- **Meteorological Keyboard Shortcuts**:
  Full keyboard control (`Space`, `←` / `→`, `Shift + ←` / `→`, `↑` / `↓`, `Home` / `End`, `W`, `B`, `T`, `L`, `I`).

---

## Repository Structure

```text
dusty-earth/
├── pyproject.toml               # Python package configuration (dusty-export CLI)
├── README.md                    # System documentation
├── scripts/
│   └── deploy_to_portal.sh      # Operational Stage 4 deployment & retention hook
├── src/
│   └── dusty/
│       ├── __init__.py          # Package initialization
│       ├── buildings_extractor.py # Dissolved 3D PALM static buildings & 3-tier LAD canopy GeoJSON
│       ├── cli.py               # dusty-export command-line interface
│       ├── exporter.py          # Batched multiprocess Float32/Uint16 exporter & manifest compiler
│       ├── grid_extractor.py    # Robust xarray/pyproj coordinate, KDTree & field extractor
│       └── registry.py          # Pluggable variable, unit-converter & colormap registry (incl. GHGs)
├── tests/
│   └── test_dusty_export.py     # End-to-end multi-model, Uint16, 3D building & HTTP test suite
└── web/                         # Self-contained static WebGL application
    ├── index.html               # Main application layout
    ├── assets/
    │   └── coastline_mena.geojson # Regional MENA vector coastline overlay
    ├── css/
    │   └── styles.css           # Modern dark-mode Windy-style styling
    ├── js/
    │   ├── app.js               # Multi-model auto-zoom, layer dock & attribution controller
    │   ├── buildings-layer.js   # MapLibre 3D PALM buildings, 3-tier canopy & OSM cutout layer
    │   ├── grid-coords.js       # Exact geographic grid quad & lon/lat bilinear index helpers
    │   ├── map-engine.js        # MapLibre GL JS wrapper & WebGL capability helpers
    │   ├── oil-particles-layer.js # Interactive Lagrangian oil particle cloud & source reticle (`O` key)
    │   ├── probe.js             # Bilinear scalar/wind/Bonn-code + 3D building cursor sampling probe
    │   ├── scalar-layer.js      # CanvasSource WebGL scalar renderer (Uint16/Float32 + 256MB LRU)
    │   ├── timeline.js          # Virtual UTC clock (h/s speed) & sub-hourly timeline scrubber
    │   └── wind-particles.js    # Zoom-scaled 60 FPS particle streamline engine (128MB LRU)
    └── vendor/
        ├── maplibre-gl.css      # Offline MapLibre styles
        └── maplibre-gl.js       # Offline MapLibre GL bundle
```

---

## Quick Start & Installation

### 1. Install the Python Exporter CLI

Install `dusty-earth` in editable development mode within your active Python environment:

```bash
cd /home/osipovs/Models/dusty-earth
pip install -e .
```

### 2. Export Model Forecasts to Binary Grids

Run `dusty-export` against any standard WRF-Chem or NetCDF forecast file or directory:

```bash
dusty-export \
  --input /scratch/sims/WRF_run/operational_forecast/ag_weekly_7day_cycle/output/20261114_00 \
  --palm-root /scratch/sims/PALM_run/operational_forecast \
  --icon-root /scratch/sims/ICON_run/operational_forecast \
  --rn-root /scratch/sims/WRF_run/operational_forecast_rn \
  --roms-root /scratch/sims/ROMS_run/operational_forecast \
  --oil-root /scratch/sims/OIL_run/operational_forecast \
  --output /scratch/sims/WRF_run/operational_forecast/portal_web \
  --cycle 20261114_00 \
  --workers 6
```

Parameters:
- `-i, --input`: Path to a NetCDF/`wrfout` file or directory containing model outputs (`wrfout`, `icon-art`, `palm-4u`, `roms_*.nc`, `cams`).
- `-o, --output`: Web portal root directory where `index.html`, `manifest.json`, and `cycles/` reside (served at `http://10.161.93.135:8080/`, while the legacy static WebP portal resides at `/static`).
- `-c, --cycle`: (Optional) Forecast cycle ID (e.g. `20261114_00`). Automatically detected if omitted.
- `--palm-root`: (Optional) Root directory of PALM-4U runs (`doha_forecast_100m`, `doha_forecast_chem`) to auto-discover and co-register matching cycle runs alongside static 3D buildings/canopy.
- `--icon-root`: (Optional) Root directory of ICON-ART simulations (e.g. `/scratch/sims/ICON_run/operational_forecast`) to auto-discover matching `cycle_id` outputs.
- `--rn-root`: (Optional) Root directory of radionuclide dispersion derived outputs (e.g. `/scratch/sims/WRF_run/operational_forecast_rn`) discovering `derived/<cycle_id>/rn_derived_*_<cycle_id>.nc` and attaching sibling `qatar_impact_*_<cycle_id>.json` metadata (`radionuclide_meta`).
- `--roms-root`: (Optional) Root directory of ROMS regional ocean forecasts (e.g. `/scratch/sims/ROMS_run/operational_forecast`) discovering coarse-to-fine `roms_*.nc` ocean models (`1 km` Arabian Gulf & Oman $\rightarrow$ `250 m` Qatar Peninsula).
- `--oil-root`: (Optional) Root directory of 3D OpenOil spill forecasts (e.g. `/scratch/sims/OIL_run/operational_forecast`) discovering `derived/<cycle_id>/oil_derived_*_<cycle_id>.nc`, per-timestep Lagrangian super-particles (`oil_particles/sXXXXXX.bin`), and Qatar desalination/weathering metadata (`oil_meta`).
- `--extra-input`: (Optional) Additional model output directories/files to co-register in the cycle.
- `--merge-models`: (Optional) Preserve existing models registered for `cycle_id` in `manifest.json` so independent ocean and atmospheric pipelines can co-register asynchronously.
- `-v, --variables`: (Optional) Comma-separated / space-separated variable IDs to export (defaults to all registered).
- `-w, --workers`: Number of parallel multiprocessing workers for batched grid extraction (default: `min(8, cpu_count)`).

### 3. Operational Automation & Cache Hygiene (Stage 4 Integration)

Automatically invoked by `/home/osipovs/Models/operational-forecasting/scripts/run_portal_postproc.sh` at the end of every forecast simulation (or run standalone) to deploy new cycles to the root portal and prune non-starred cycles older than `RETENTION_DAYS` while **preserving all `★` starred demo cycles** and keeping **`default_cycle` anchored to the newest cycle containing atmospheric (`wrf`/`icon`) streams**. `deploy_to_portal.sh` automatically discovers `PALM_RUN_ROOT` (default `${WORK_DIR:-/scratch/sims}/PALM_run/operational_forecast`, passed as `--palm-root` to `dusty.cli`), `ICON_RUN_ROOT` (default `${WORK_DIR:-/scratch/sims}/ICON_run/operational_forecast`, passed as `--icon-root` to `dusty.cli`), `RN_RUN_ROOT` (default `${WORK_DIR:-/scratch/sims}/WRF_run/operational_forecast_rn`, passed as `--rn-root` to `dusty.cli`), `ROMS_RUN_ROOT` (default `${WORK_DIR:-/scratch/sims}/ROMS_run/operational_forecast`, passed as `--roms-root` to `dusty.cli`), and `OIL_RUN_ROOT` (default `${WORK_DIR:-/scratch/sims}/OIL_run/operational_forecast`, passed as `--oil-root`), and stamps `?v=<UTC_TIMESTAMP>` cache-busting query strings onto `css/styles.css` and `js/*.js` module imports:

```bash
./scripts/deploy_to_portal.sh \
  --input /scratch/sims/WRF_run/operational_forecast/ag_weekly_7day_cycle/output/20261114_00 \
  --output /scratch/sims/WRF_run/operational_forecast/portal_web \
  --retention-days 5
```

When served via [`serve_portal.py`](file:///home/osipovs/Models/operational-forecasting/postproc/serve_portal.py), the HTML/JS/CSS shell, `manifest.json`, and unversioned `.bin` tiles are served with `no-store`/`no-cache` revalidation headers so UI updates and incremental forecast segments appear immediately without manual hard reloads, query-versioned (`?v=...`) `/cycles/` assets retain `immutable` caching, and `/3d/` 4K MP4 videos stream with HTTP/1.1 `206 Partial Content` Byte-Range support.

---

## Variable Registry & Extension

All variables are defined centrally in `src/dusty/registry.py`, grouped across UI categories in `web/js/app.js` (`☢ Radionuclide`, `Particulates & Dust`, `Trace Gases`, `GHGs`, `Ocean`, `Meteorology`, `Solar Energy`). Ocean variables (`ocean_sst`, `ocean_sss`, `ocean_ssh`, `ocean_current`) auto-discover nested `roms_*.nc` domains and switch at `min_auto_zoom = 7.8` (`exit = 7.3`) from the `1 km` Arabian Gulf & Oman parent onto the `250 m` Qatar Peninsula nest. Model-agnostic converters (`convert_co2_ppm`, `convert_ch4_ppbv`, `convert_sconc_dust`, etc.) automatically normalize `kg/kg`, `ppmv`, `mol/mol`, `kg/m³`, or `K` inputs. To add a new diagnostic (e.g., Sea Salt concentration):

```python
DEFAULT_REGISTRY["sconc_seasalt"] = VariableConfig(
    id="sconc_seasalt",
    name="Surface Sea Salt Concentration",
    short_name="Sea Salt",
    units="µg/m³",
    category="aerosol",
    candidate_vars=["SEAS_1", "SEAS_2", "seasalt_conc", "salsa_s_SS", "salsa_s_SS_xy"],
    vmin=0.0,
    vmax=200.0,
    colormap_stops=[
        ColormapStop(0.00, (255, 255, 255, 0)),
        ColormapStop(0.10, (224, 243, 248, 120)),
        ColormapStop(0.50, (69, 117, 180, 200)),
        ColormapStop(1.00, (49, 54, 149, 230)),
    ],
    unit_converter=lambda arr, meta: arr * 1e9,  # e.g. kg/m³ to µg/m³
)
```

---

## Keyboard Shortcuts

| Shortcut | Action |
| :--- | :--- |
| `Space` | Play / Pause continuous animation loop (`h/s` constant speed) |
| `←` / `→` | Step backward / forward by 1 native timestep (e.g. `1h`, `10m`, or `1m`) |
| `Shift + ←` / `→` | Jump backward / forward by ±1 hour UTC across sub-hourly frames |
| `↑` / `↓` | Switch to previous / next forecast variable layer |
| `Home` / `End` | Jump to forecast initialization ($T+00$) / final timestep |
| `W` | Toggle animated wind streamlines overlay |
| `O` | Toggle Lagrangian oil super-particle cloud overlay (visible for `oil_spill` models) |
| `B` | Toggle 3D urban buildings layer |
| `T` | Toggle 3D PALM vegetation canopy layer |
| `L` | Toggle loop mode (Continuous `Repeat` vs `Bounce`) |
| `P` | Toggle Presentation Tour (`2D` + ready `EarthCupola /3d/` showcase) |
| `3` | Open `EarthCupola` 4K 3D view (`/3d/`) for current forecast cycle |
| `I` | Open System & Scientific Attribution modal (`Esc` to close) |

---

## Verification & Testing

Dusty Earth includes an automated end-to-end 7-test verification suite (`test_dusty_export.py`) covering regular NetCDF + HTTP serving, multi-domain WRF + PALM + Uint16 + 3D morphology, ICON-ART 5 km/2.5 km co-registration, Test 4 radionuclide `--rn-root` discovery (`t > 0` NaN probe, `default_model` preservation, `log_scale` metadata, and `float32` encoding), Test 5 incremental `.bin` timestep cache reuse across multi-segment exports, Test 6 nested multi-domain ROMS (`1 km -> 250 m`, `7.8/7.3` auto-zoom), and Test 7 3D OpenOil (`oil_meta`, `8` diagnostics, and `oil_particles/*.bin` super-particle export):

```bash
PYTHONPATH=src python tests/test_dusty_export.py
```

---

## Future Improvements & Roadmap

- **Lateral Boundary Relaxation Zone Switch / Diagnostic View**:
  - By design, `dusty-export` exports the full model grid (`0..nx-1`, `0..ny-1`) including the WRF lateral boundary sponge/relaxation zone (`spec_bdy_width = 5`: `1` specified cell + `4` relaxation cells) so boundary conditions can be diagnosed internally.
  - **Planned Feature**: Add a UI toggle (or a dedicated diagnostic view/page) allowing users to dynamically show or hide/mask the lateral boundary relaxation zone (`spec_bdy_width = 5`) on the WebGL canvas.
