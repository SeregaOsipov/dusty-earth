"""
End-to-End Verification Test Suite for Dusty Earth.
Validates:
  1. Single-model regular lat-lon export & live HTTP serving (backward compat).
  2. Multi-domain WRF-Chem (d01 10 km + d02 2 km) with native 15-minute timesteps.
  3. Config-agnostic PALM-4U urban/microscale export at 100 m and 1 m resolutions
     with NaN building masks, metric x/y -> WGS84 conversion, and Uint16 quantization.
"""

from __future__ import annotations
import http.server
import json
from pathlib import Path
import subprocess
import tempfile
import threading
import urllib.request
import numpy as np
import xarray as xr

from dusty.exporter import export_forecast, _write_array_bin


def create_synthetic_forecast(
    nc_path: Path,
    nt: int = 5,
    nx: int = 80,
    ny: int = 60,
    lon_range: tuple = (35.0, 60.0),
    lat_range: tuple = (15.0, 35.0),
) -> Path:
    """Creates a realistic synthetic multi-timestep atmospheric forecast dataset."""
    lons = np.linspace(lon_range[0], lon_range[1], nx, dtype=np.float32)
    lats = np.linspace(lat_range[0], lat_range[1], ny, dtype=np.float32)

    times = [
        np.datetime64("2026-10-22T00:00:00") + np.timedelta64(h * 3, "h")
        for h in range(nt)
    ]

    lon2d, lat2d = np.meshgrid(lons, lats)

    sconc = np.zeros((nt, ny, nx), dtype=np.float32)
    dust_load = np.zeros((nt, ny, nx), dtype=np.float32)
    dod550 = np.zeros((nt, ny, nx), dtype=np.float32)
    t2m = np.zeros((nt, ny, nx), dtype=np.float32)
    u10 = np.zeros((nt, ny, nx), dtype=np.float32)
    v10 = np.zeros((nt, ny, nx), dtype=np.float32)

    for t in range(nt):
        cx = 45.0 + t * 0.8
        cy = 28.0 - t * 0.5
        plume = np.exp(-(((lon2d - cx) ** 2) / 12.0 + ((lat2d - cy) ** 2) / 8.0))

        sconc[t] = (20.0 + 850.0 * plume) * 1e-9
        dust_load[t] = (50.0 + 1800.0 * plume) * 1e-6
        dod550[t] = 0.08 + 1.6 * plume
        t2m[t] = 295.15 + 12.0 * np.sin((t / nt) * np.pi) - 0.3 * (lat2d - 15.0)
        u10[t] = 5.0 + 8.0 * plume
        v10[t] = -6.0 - 10.0 * plume

    ds = xr.Dataset(
        data_vars={
            "sconc_dust": (("time", "lat", "lon"), sconc, {"units": "kg m-3"}),
            "dust_load": (("time", "lat", "lon"), dust_load, {"units": "kg m-2"}),
            "dod550": (("time", "lat", "lon"), dod550, {"units": "1"}),
            "t2m": (("time", "lat", "lon"), t2m, {"units": "K"}),
            "u10": (("time", "lat", "lon"), u10, {"units": "m s-1"}),
            "v10": (("time", "lat", "lon"), v10, {"units": "m s-1"}),
        },
        coords={
            "time": times,
            "lat": ("lat", lats, {"units": "degrees_north"}),
            "lon": ("lon", lons, {"units": "degrees_east"}),
        },
        attrs={"title": "Synthetic Dusty Earth Verification Dataset"},
    )

    nc_path.parent.mkdir(parents=True, exist_ok=True)
    ds.to_netcdf(nc_path)
    return nc_path


def create_synthetic_wrfout(
    wrf_path: Path,
    dx_m: float,
    nx: int,
    ny: int,
    lon_center: float,
    lat_center: float,
    minutes: list[int],
) -> Path:
    """Creates a synthetic WRF-Chem wrfout NetCDF with 15-minute Times and curvilinear XLAT/XLONG."""
    nt = len(minutes)
    dlon = dx_m / 100000.0
    dlat = dx_m / 111000.0
    x = np.arange(nx) - nx / 2.0
    y = np.arange(ny) - ny / 2.0
    xx, yy = np.meshgrid(x, y)
    # Slight curvilinear rotation like Lambert Conformal
    lon2d = lon_center + xx * dlon * 0.998 - yy * dlat * 0.04
    lat2d = lat_center + yy * dlat * 0.998 + xx * dlon * 0.04

    times_chars = []
    for m in minutes:
        hh = m // 60
        mm = m % 60
        s = f"2026-11-14_{hh:02d}:{mm:02d}:00"
        times_chars.append(np.array([c.encode("ascii") for c in s], dtype="|S1"))

    no2 = np.full((nt, 2, ny, nx), 0.015, dtype=np.float32)
    co2 = np.full((nt, 2, ny, nx), 432.5, dtype=np.float32)
    ch4 = np.full((nt, 2, ny, nx), 2.15, dtype=np.float32)
    t2 = np.full((nt, ny, nx), 298.15, dtype=np.float32)
    u10 = np.full((nt, ny, nx), 4.0, dtype=np.float32)
    v10 = np.full((nt, ny, nx), -3.0, dtype=np.float32)

    ds = xr.Dataset(
        data_vars={
            "Times": (("Time", "DateStrLen"), np.stack(times_chars)),
            "XLAT": (("Time", "south_north", "west_east"), np.broadcast_to(lat2d, (nt, ny, nx)).astype(np.float32)),
            "XLONG": (("Time", "south_north", "west_east"), np.broadcast_to(lon2d, (nt, ny, nx)).astype(np.float32)),
            "no2": (("Time", "bottom_top", "south_north", "west_east"), no2, {"units": "ppmv"}),
            "co2": (("Time", "bottom_top", "south_north", "west_east"), co2, {"units": "ppmv"}),
            "ch4": (("Time", "bottom_top", "south_north", "west_east"), ch4, {"units": "ppmv"}),
            "T2": (("Time", "south_north", "west_east"), t2, {"units": "K"}),
            "U10": (("Time", "south_north", "west_east"), u10, {"units": "m s-1"}),
            "V10": (("Time", "south_north", "west_east"), v10, {"units": "m s-1"}),
        },
        attrs={"DX": np.float32(dx_m), "DY": np.float32(dx_m)},
    )
    ds.to_netcdf(wrf_path)
    return wrf_path


def create_synthetic_palm_run(
    palm_case_dir: Path,
    cycle_id: str,
    dx_m: float,
    nx: int,
    ny: int,
    origin_lat: float,
    origin_lon: float,
    with_static: bool = False,
) -> Path:
    """Creates a synthetic PALM-4U cycle OUTPUT/DATA_MASK_NETCDF_M001 with building NaNs (+ optional static driver)."""
    out_dir = palm_case_dir / cycle_id / "OUTPUT"
    out_dir.mkdir(parents=True, exist_ok=True)
    mask_fp = out_dir / "DATA_MASK_NETCDF_M001"

    x = (np.arange(nx, dtype=np.float64) + 0.5) * dx_m
    y = (np.arange(ny, dtype=np.float64) + 0.5) * dx_m
    t_sec = np.array([60.0, 120.0, 180.0, 9.969209968386869e36], dtype=np.float64)

    kc_no2 = np.full((4, 2, ny, nx), 0.025, dtype=np.float32)
    u = np.full((4, 2, ny, nx), 2.5, dtype=np.float32)
    v = np.full((4, 2, ny, nx), -1.2, dtype=np.float32)
    ta = np.full((4, 2, ny, nx), 26.5, dtype=np.float32)

    # Carve a synthetic building block in the center with NaNs
    r0, r1 = ny // 3, ny // 2
    c0, c1 = nx // 3, nx // 2
    kc_no2[:, :, r0:r1, c0:c1] = np.nan
    u[:, :, r0:r1, c0:c1] = np.nan
    v[:, :, r0:r1, c0:c1] = np.nan
    ta[:, :, r0:r1, c0:c1] = np.nan

    ds = xr.Dataset(
        data_vars={
            "kc_NO2": (("time", "ku_above_surf", "y", "x"), kc_no2, {"units": "ppm"}),
            "u": (("time", "ku_above_surf", "y", "x"), u, {"units": "m/s"}),
            "v": (("time", "ku_above_surf", "y", "x"), v, {"units": "m/s"}),
            "ta": (("time", "ku_above_surf", "y", "x"), ta, {"units": "degree_C"}),
        },
        coords={
            "time": ("time", t_sec, {"units": "seconds since 2026-11-14 00:00:00 +00"}),
            "ku_above_surf": ("ku_above_surf", np.array([1.0, 3.0])),
            "x": ("x", x, {"units": "meters"}),
            "y": ("y", y, {"units": "meters"}),
        },
        attrs={
            "origin_lat": np.float64(origin_lat),
            "origin_lon": np.float64(origin_lon),
            "origin_time": "2026-11-14 00:00:00 +00",
        },
    )
    ds.to_netcdf(mask_fp)

    if with_static:
        import netCDF4 as nc
        from pyproj import Transformer
        in_dir = palm_case_dir / cycle_id / "INPUT"
        in_dir.mkdir(parents=True, exist_ok=True)
        static_fp = in_dir / f"{palm_case_dir.name}_static"
        tr = Transformer.from_crs("EPSG:4326", "EPSG:32639", always_xy=True)
        origin_x, origin_y = tr.transform(origin_lon, origin_lat)

        b2d = np.full((ny, nx), -9999.0, dtype=np.float32)
        b2d[r0:r1, c0:c1] = 14.5
        bid = np.full((ny, nx), -9999, dtype=np.int32)
        bid[r0:r1, c0:c1] = 1001
        zt = np.full((ny, nx), 5.0, dtype=np.float32)
        zlad = np.array([0.0, 2.0, 6.0], dtype=np.float32)
        lad = np.full((3, ny, nx), -9999.0, dtype=np.float32)
        lad[1:, 2:5, 2:5] = 0.65

        with nc.Dataset(static_fp, "w") as sds:
            sds.createDimension("y", ny)
            sds.createDimension("x", nx)
            sds.createDimension("zlad", 3)
            sds.origin_x = float(origin_x)
            sds.origin_y = float(origin_y)
            sds.origin_lat = float(origin_lat)
            sds.origin_lon = float(origin_lon)
            sds.rotation_angle = 0.0
            vx = sds.createVariable("x", "f8", ("x",))
            vx[:] = x
            vy = sds.createVariable("y", "f8", ("y",))
            vy[:] = y
            vz = sds.createVariable("zlad", "f4", ("zlad",))
            vz[:] = zlad
            vcrs = sds.createVariable("crs", "i4", ())
            vcrs.epsg_code = "EPSG:32639"
            vzt = sds.createVariable("zt", "f4", ("y", "x"), fill_value=-9999.0)
            vzt[:] = zt
            vb = sds.createVariable("buildings_2d", "f4", ("y", "x"), fill_value=-9999.0)
            vb[:] = b2d
            vbi = sds.createVariable("building_id", "i4", ("y", "x"), fill_value=-9999)
            vbi[:] = bid
            vlad = sds.createVariable("lad", "f4", ("zlad", "y", "x"), fill_value=-9999.0)
            vlad[:] = lad

    return mask_fp


def test_single_model_and_http_serving() -> None:
    repo_dir = Path(__file__).resolve().parent.parent
    with tempfile.TemporaryDirectory(prefix="dusty_test_") as tmpdir:
        tmp_path = Path(tmpdir)
        synth_nc = tmp_path / "synthetic_dust.nc"
        web_out = tmp_path / "web_portal"

        nx, ny, nt = 80, 60, 4
        print(f"[Test 1] Synthetic regular lat-lon ({nt} steps, {nx}x{ny}) + HTTP serving...")
        create_synthetic_forecast(synth_nc, nt=nt, nx=nx, ny=ny)

        manifest_path = export_forecast(
            input_path=synth_nc,
            output_dir=web_out,
            cycle_str="20261022_00",
            workers=2,
        )
        assert manifest_path.exists()
        with open(manifest_path, "r", encoding="utf-8") as f:
            manifest = json.load(f)

        assert manifest.get("app") == "Dusty Earth"
        cycle = manifest["cycles"][0]
        assert cycle["id"] == "20261022_00"
        assert cycle["label"] == "2026-10-22", f"Unexpected cycle label: {cycle['label']}"
        assert (web_out / "manifest_meta.json").is_file(), "Missing manifest_meta.json"
        meta = json.loads((web_out / "manifest_meta.json").read_text(encoding="utf-8"))
        assert meta["default_cycle"] == "20261022_00"
        assert meta["cycles"][0]["id"] == "20261022_00"
        assert str(cycle.get("export_id", "")).isdigit(), f"Missing export_id on cycle: {cycle.keys()}"
        assert len(cycle["models"]) == 1
        grid = cycle["grid"]
        assert grid["nx"] == nx and grid["ny"] == ny
        expected_bytes = nx * ny * 4
        timesteps = cycle["timesteps"]
        assert len(timesteps) == nt

        for ts in timesteps:
            scalar_bin = web_out / ts["files"]["sconc_dust"]["scalar"]
            assert scalar_bin.stat().st_size == expected_bytes
            buf = np.frombuffer(scalar_bin.read_bytes(), dtype=np.float32)
            assert not np.isnan(buf).any()
            assert float(np.min(buf)) >= 0.0

        deploy_script = repo_dir / "scripts" / "deploy_to_portal.sh"
        subprocess.run(
            [
                "bash",
                str(deploy_script),
                "--input", str(synth_nc),
                "--cycle", "20261022_00",
                "--output", str(web_out),
                "--workers", "2",
            ],
            env={**dict(__import__("os").environ), "PALM_RUN_ROOT": str(tmp_path / "no_palm")},
            check=True,
        )
        for req_asset in (
            "index.html",
            "css/styles.css",
            "js/app.js",
            "js/scalar-layer.js",
            "js/buildings-layer.js",
            "js/grid-coords.js",
            "js/wind-particles.js",
            "js/map-engine.js",
        ):
            assert (web_out / req_asset).exists(), f"Missing deployed asset: {req_asset}"
        index_html = (web_out / "index.html").read_text(encoding="utf-8")
        assert "js/app.js?v=" in index_html and "css/styles.css?v=" in index_html
        assert 'id="domain-preview-card"' in index_html and 'id="domain-preview-overlay"' in index_html
        assert 'id="setting-tour-idle-timeout"' in index_html
        assert "omer-abedrabboh" in index_html and "rajeswari-jayarajan-roshini" in index_html
        assert "OpenOil" in index_html
        assert "dusty.earth" not in index_html and ">Cycle<" not in index_html
        app_js = (web_out / "js" / "app.js").read_text(encoding="utf-8")
        assert "_groupModelsByFamily" in app_js and "setPreviewDomains" in app_js
        assert "tourBand" in app_js
        assert "_checkForManifestUpdate" in app_js and "_formatCycleLabel" in app_js
        assert "setTourIdleTimeout" in app_js and "_onIdleTourTimeout" in app_js
        assert "_evaluateModelFitForUI" in app_js
        assert "_preferredOceanVarId" in app_js and "_getStreamlineField" in app_js
        assert "./scalar-layer.js?v=" in app_js

        handler = http.server.SimpleHTTPRequestHandler
        server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), lambda *a: handler(*a, directory=str(web_out)))
        port = server.server_address[1]
        t = threading.Thread(target=server.serve_forever, daemon=True)
        t.start()
        try:
            base_url = f"http://127.0.0.1:{port}"
            with urllib.request.urlopen(f"{base_url}/manifest.json") as resp:
                assert resp.status == 200
            with urllib.request.urlopen(f"{base_url}/js/map-engine.js") as resp:
                assert "_applyEnglishLabels" in resp.read().decode()
        finally:
            server.shutdown()
        print("  -> Test 1 PASSED.")


def test_multidomain_15min_and_config_agnostic_palm() -> None:
    print("[Test 2] Multi-domain WRF (10 km + 2 km, 15-min) + PALM-4U (100 m + 1 m configs) + Uint16...")
    with tempfile.TemporaryDirectory(prefix="dusty_multi_") as tmpdir:
        tmp_path = Path(tmpdir)
        wrf_dir = tmp_path / "wrf_run"
        wrf_dir.mkdir()
        palm_root = tmp_path / "palm_oper"
        web_out = tmp_path / "portal"

        mins = [0, 15, 30, 45, 60]
        create_synthetic_wrfout(wrf_dir / "wrfout_d01_2026-11-14_00_00_00", 10000.0, 30, 25, 51.0, 25.5, mins)
        create_synthetic_wrfout(wrf_dir / "wrfout_d02_2026-11-14_00_00_00", 2000.0, 28, 24, 51.5, 25.3, mins)

        # Two completely different PALM configs (100m urban + 1m microscale street canyon w/ static buildings+canopy)
        create_synthetic_palm_run(palm_root / "doha_urban_100m", "20261114_00", 100.0, 24, 24, 25.25, 51.48)
        create_synthetic_palm_run(palm_root / "doha_micro_1m", "20261114_00", 1.0, 32, 32, 25.285, 51.505, with_static=True)

        mpath = export_forecast(
            input_path=wrf_dir,
            output_dir=web_out,
            cycle_str="20261114_00",
            workers=2,
            palm_root=palm_root,
        )
        manifest = json.loads(mpath.read_text(encoding="utf-8"))
        cycle = manifest["cycles"][0]
        models = cycle["models"]
        assert len(models) == 4, f"Expected 4 models (10km, 2km, 100m, 1m), got {[m['id'] for m in models]}"

        # Verify sorting: coarsest -> finest
        resolutions = [m["resolution_m"] for m in models]
        assert resolutions == sorted(resolutions, reverse=True), f"Unsorted resolutions: {resolutions}"
        badges = [m["badge"] for m in models]
        assert badges == ["10 km", "2 km", "100 m", "1 m"], f"Unexpected badges: {badges}"

        # Verify native 15-min steps preserved on WRF d01 & d02
        wrf_steps = models[0]["timesteps"]
        assert [t["lead_seconds"] for t in wrf_steps] == [0, 900, 1800, 2700, 3600]
        assert [t["lead_label"] for t in wrf_steps] == ["T+00", "T+00:15", "T+00:30", "T+00:45", "T+01"]

        # Verify GHGs tab variables (co2 ppm & ch4 ppbv converted from ppmv)
        wrf_vars = {v["id"]: v for v in models[0]["variables"]}
        assert "co2" in wrf_vars and wrf_vars["co2"]["category"] == "ghg" and wrf_vars["co2"]["units"] == "ppm"
        assert "ch4" in wrf_vars and wrf_vars["ch4"]["category"] == "ghg" and wrf_vars["ch4"]["units"] == "ppbv"
        assert abs(wrf_steps[0]["stats"]["co2"]["mean"] - 432.5) < 0.5
        assert abs(wrf_steps[0]["stats"]["ch4"]["mean"] - 2150.0) < 5.0

        # Verify PALM NaN building cutout, native quad, dissolved 3D buildings, and canopy
        palm_1m = models[-1]
        assert len(palm_1m["timesteps"]) == 3, f"Expected unfilled 9.969e36 slot skipped, got {len(palm_1m['timesteps'])}"
        assert palm_1m["grid"]["has_nan_mask"] is True
        assert isinstance(palm_1m["grid"].get("canvas_quad"), list) and len(palm_1m["grid"]["canvas_quad"]) == 4
        assert palm_1m.get("buildings_3d") is not None, "Expected buildings_3d metadata for 1m static driver"
        assert palm_1m["buildings_3d"]["feature_count"] == 1, f"Expected 1 dissolved polygon, got {palm_1m['buildings_3d']}"
        assert palm_1m["buildings_3d"]["max_height_m"] == 14.5
        assert (web_out / palm_1m["buildings_3d"]["url"]).exists()
        assert palm_1m.get("canopy_3d") is not None and palm_1m["canopy_3d"]["feature_count"] >= 1
        assert (web_out / palm_1m["canopy_3d"]["url"]).exists()

        bin_1m = web_out / palm_1m["timesteps"][0]["files"]["no2"]["scalar"]
        arr_1m = np.frombuffer(bin_1m.read_bytes(), dtype=np.float32)
        assert np.isnan(arr_1m).any(), "Expected NaN building mask to be preserved!"
        assert np.nanmean(arr_1m) > 20.0, "Expected kc_NO2 (0.025 ppm -> 25 ppbv)"

        # Verify Uint16 round-trip with NaN mask
        big = np.array([[np.nan, 10.0], [25.5, 40.0]], dtype=np.float32)
        u16_fp = tmp_path / "test_u16.bin"
        meta = _write_array_bin(big, u16_fp, use_uint16=True)
        assert meta["encoding"] == "uint16"
        codes = np.frombuffer(u16_fp.read_bytes(), dtype=np.uint16).reshape(2, 2)
        assert codes[0, 0] == 0
        decoded = meta["qmin"] + ((codes[0, 1] - 1) / 65534.0) * (meta["qmax"] - meta["qmin"])
        assert abs(decoded - 10.0) < 1e-3

        print("  -> Test 2 PASSED.")


def test_icon_art_co_registration() -> None:
    print("[Test 3] ICON-ART 5 km co-registration & coarsest-to-finest model ordering...")
    with tempfile.TemporaryDirectory(prefix="dusty_icon_") as tmpdir:
        tmp_path = Path(tmpdir)
        wrf_dir = tmp_path / "wrf_run"
        wrf_dir.mkdir()
        palm_root = tmp_path / "palm_oper"
        icon_root = tmp_path / "icon_oper"
        web_out = tmp_path / "portal"

        mins = [0, 60]
        create_synthetic_wrfout(wrf_dir / "wrfout_d01_2026-11-14_00_00_00", 10000.0, 24, 24, 51.0, 25.5, mins)
        create_synthetic_wrfout(wrf_dir / "wrfout_d02_2026-11-14_00_00_00", 2000.0, 24, 24, 51.5, 25.3, mins)
        create_synthetic_palm_run(palm_root / "doha_urban_100m", "20261114_00", 100.0, 20, 20, 25.25, 51.48)

        # Create synthetic ICON-ART CF NetCDF on 0.045 deg grid under icon_root/output/20261114_00/
        icon_out_dir = icon_root / "output" / "20261114_00"
        icon_out_dir.mkdir(parents=True, exist_ok=True)
        lats = np.linspace(24.0, 27.0, 20, dtype=np.float32)
        lons = np.linspace(49.0, 53.0, 24, dtype=np.float32)
        times = [np.datetime64("2026-11-14T00:00:00"), np.datetime64("2026-11-14T01:00:00")]
        icon_ds = xr.Dataset(
            data_vars={
                "t2m": (("time", "lat", "lon"), np.full((2, 20, 24), 299.5, dtype=np.float32), {"units": "K"}),
                "u10": (("time", "lat", "lon"), np.full((2, 20, 24), 4.0, dtype=np.float32), {"units": "m s-1"}),
                "v10": (("time", "lat", "lon"), np.full((2, 20, 24), -3.0, dtype=np.float32), {"units": "m s-1"}),
                "sconc_dust": (("time", "lat", "lon"), np.full((2, 20, 24), 120.0, dtype=np.float32), {"units": "ug m-3"}),
                "dust_load": (("time", "lat", "lon"), np.full((2, 20, 24), 450.0, dtype=np.float32), {"units": "mg m-2"}),
                "so2": (("time", "lat", "lon"), np.full((2, 20, 24), 4.2, dtype=np.float32), {"units": "ppbv"}),
                "no2": (("time", "lat", "lon"), np.full((2, 20, 24), 8.5, dtype=np.float32), {"units": "ppbv"}),
                "o3": (("time", "lat", "lon"), np.full((2, 20, 24), 45.0, dtype=np.float32), {"units": "ppbv"}),
                "co": (("time", "lat", "lon"), np.full((2, 20, 24), 130.0, dtype=np.float32), {"units": "ppbv"}),
                "co2": (("time", "lat", "lon"), np.full((2, 20, 24), 425.0, dtype=np.float32), {"units": "ppm"}),
                "ch4": (("time", "lat", "lon"), np.full((2, 20, 24), 1980.0, dtype=np.float32), {"units": "ppbv"}),
            },
            coords={"time": times, "lat": lats, "lon": lons},
        )
        icon_ds.to_netcdf(icon_out_dir / "icon_art_20261114_00.nc")
        icon_ds.to_netcdf(icon_out_dir / "icon_art_dom02_20261114_00.nc")

        mpath = export_forecast(
            input_path=wrf_dir,
            output_dir=web_out,
            cycle_str="20261114_00",
            workers=2,
            palm_root=palm_root,
            icon_root=icon_root,
        )
        manifest = json.loads(mpath.read_text(encoding="utf-8"))
        models = manifest["cycles"][0]["models"]
        assert [m["id"] for m in models] == [
            "wrf_d01",
            "icon_art_5km",
            "icon_art_qatar_2_5km",
            "wrf_d02",
            "palm_doha_urban_100m_m001_100m",
        ]
        assert [m["badge"] for m in models] == ["10 km", "5 km", "2.5 km", "2 km", "100 m"]
        icon_m = models[1]
        icon_nest = models[2]
        assert icon_m["model_family"] == "icon"
        assert abs(icon_m["min_auto_zoom"] - 5.7) < 1e-6
        assert abs(icon_nest["min_auto_zoom"] - 6.9) < 1e-6
        icon_var_ids = {v["id"] for v in icon_m["variables"]}
        assert {"t2m", "wind10m", "sconc_dust", "dust_load", "so2", "no2", "o3", "co", "co2", "ch4"}.issubset(icon_var_ids)
        print("  -> Test 3 PASSED.")


def test_radionuclide_co_registration_and_defaults() -> None:
    print("[Test 4] Radionuclide derived NetCDF discovery, default_model safety & log_scale...")
    with tempfile.TemporaryDirectory(prefix="dusty_rn_") as tmpdir:
        tmp_path = Path(tmpdir)
        wrf_dir = tmp_path / "wrf_run"
        wrf_dir.mkdir()
        rn_root = tmp_path / "rn_root"
        derived_dir = rn_root / "derived" / "20261114_00"
        derived_dir.mkdir(parents=True, exist_ok=True)
        web_out = tmp_path / "portal"

        create_synthetic_wrfout(wrf_dir / "wrfout_d01_2026-11-14_00_00_00", 10000.0, 20, 20, 51.0, 25.5, [0, 60])

        nt, ny, nx = 2, 16, 16
        t_bytes = np.array([[c.encode("ascii") for c in s] for s in ("2026-11-14_00:00:00", "2026-11-14_01:00:00")], dtype="|S1")
        lat2d = np.broadcast_to(np.linspace(24.0, 29.0, ny, dtype=np.float32)[:, None], (ny, nx))
        lon2d = np.broadcast_to(np.linspace(50.0, 53.0, nx, dtype=np.float32)[None, :], (ny, nx))
        xlat = np.broadcast_to(lat2d[None, :, :], (nt, ny, nx)).copy()
        xlong = np.broadcast_to(lon2d[None, :, :], (nt, ny, nx)).copy()

        sfc = np.zeros((nt, ny, nx), dtype=np.float32)
        sfc[1, 8, 8] = 250.0
        col = np.zeros((nt, ny, nx), dtype=np.float32)
        col[1, 8, 8] = 5.0e4
        pct_nan_t0 = np.full((nt, ny, nx), np.nan, dtype=np.float32)
        pct_nan_t0[1, 8, 8] = 75.0
        toa_2d = np.full((ny, nx), np.nan, dtype=np.float32)
        toa_2d[8, 8] = 1.0
        be_2d = np.full((ny, nx), np.nan, dtype=np.float32)
        be_2d[8, 8] = 2.5e16

        for pid, pname in (("bushehr", "Bushehr NPP"), ("barakah", "Barakah NPP")):
            rn_ds = xr.Dataset(
                data_vars={
                    "Times": (("Time", "DateStrLen"), t_bytes),
                    "XLAT": (("Time", "south_north", "west_east"), xlat),
                    "XLONG": (("Time", "south_north", "west_east"), xlong),
                    "U10": (("Time", "south_north", "west_east"), np.full((nt, ny, nx), 4.0, dtype=np.float32), {"units": "m s-1"}),
                    "V10": (("Time", "south_north", "west_east"), np.full((nt, ny, nx), -2.0, dtype=np.float32), {"units": "m s-1"}),
                    "T2": (("Time", "south_north", "west_east"), np.full((nt, ny, nx), 298.0, dtype=np.float32), {"units": "K"}),
                    "rn_i131_sfc": (("Time", "south_north", "west_east"), sfc, {"units": "Bq m-3"}),
                    "rn_i131_col": (("Time", "south_north", "west_east"), col, {"units": "Bq m-2"}),
                    "rn_i131_dep": (("Time", "south_north", "west_east"), col * 0.2, {"units": "Bq m-2"}),
                    "rn_i131_ddep": (("Time", "south_north", "west_east"), col * 0.15, {"units": "Bq m-2"}),
                    "rn_i131_wdep": (("Time", "south_north", "west_east"), col * 0.05, {"units": "Bq m-2"}),
                    "rn_i131_upt": (("Time", "south_north", "west_east"), col * 0.1, {"units": "Bq m-2"}),
                    "rn_i131_gas_pct": (("Time", "south_north", "west_east"), pct_nan_t0, {"units": "%"}),
                    "rn_i131_coarse_pct": (("Time", "south_north", "west_east"), pct_nan_t0 * 0.2, {"units": "%"}),
                    "rn_cs137_sfc": (("Time", "south_north", "west_east"), sfc * 0.1, {"units": "Bq m-3"}),
                    "rn_cs137_col": (("Time", "south_north", "west_east"), col * 0.1, {"units": "Bq m-2"}),
                    "rn_cs137_dep": (("Time", "south_north", "west_east"), col * 0.02, {"units": "Bq m-2"}),
                    "rn_cs137_coarse_pct": (("Time", "south_north", "west_east"), pct_nan_t0 * 0.3, {"units": "%"}),
                    "rn_i131_toa": (("south_north", "west_east"), toa_2d, {"units": "h"}),
                    "rn_breakeven_release": (("south_north", "west_east"), be_2d, {"units": "Bq"}),
                    "rn_dose_thyroid_child": (("Time", "south_north", "west_east"), sfc * 0.01, {"units": "mSv"}),
                    "rn_iaea_screening": (("Time", "south_north", "west_east"), pct_nan_t0 * 1e-3, {"units": "ratio"}),
                },
                attrs={
                    "DX": np.float32(10000.0),
                    "DY": np.float32(10000.0),
                    "PLANT_ID": pid,
                    "PLANT_NAME": pname,
                    "CYCLE_ID": "20261114_00",
                },
            )
            rn_ds.to_netcdf(derived_dir / f"rn_derived_{pid}_20261114_00.nc")
            (derived_dir / f"qatar_impact_{pid}_20261114_00.json").write_text(
                json.dumps({"plant_id": pid, "plant_name": pname, "nuclides": {"I131": {"doha_arrival_hour": 1.0, "doha_sfc_peak_bq_m3": 10.0}}}),
                encoding="utf-8",
            )

        mpath = export_forecast(
            input_path=wrf_dir,
            output_dir=web_out,
            cycle_str="20261114_00",
            workers=2,
            rn_root=rn_root,
        )
        manifest = json.loads(mpath.read_text(encoding="utf-8"))
        cyc = manifest["cycles"][0]
        assert cyc["default_model"] == "wrf_d01", f"Expected wrf_d01 default_model, got {cyc['default_model']}"
        assert len(cyc["models"][0]["timesteps"]) == 2
        assert [m["id"] for m in cyc["models"]] == ["wrf_d01", "rn_barakah", "rn_bushehr"]

        rn_b = cyc["models"][2]
        assert rn_b["model_family"] == "radionuclide"
        assert rn_b["min_auto_zoom"] >= 99.0
        assert rn_b["radionuclide_meta"]["nuclides"]["I131"]["doha_arrival_hour"] == 1.0
        rn_vars = {v["id"]: v for v in rn_b["variables"]}
        assert "rn_i131_sfc" in rn_vars and rn_vars["rn_i131_sfc"]["log_scale"] is True
        assert "rn_i131_gas_pct" in rn_vars, "Expected t=0 NaN percentage variable to be discovered via t>0 probe"
        assert rn_vars["rn_i131_toa"]["category"] == "rn_stakeholder"
        assert rn_vars["rn_i131_toa"]["is_static"] is True
        assert rn_vars["rn_dose_thyroid_child"]["iaea_limit"] == 50.0
        assert rn_b["timesteps"][0]["files"]["rn_i131_toa"]["scalar"] == "cycles/20261114_00/rn_bushehr/rn_i131_toa/static.bin"
        assert rn_b["timesteps"][1]["files"]["rn_i131_toa"]["scalar"] == "cycles/20261114_00/rn_bushehr/rn_i131_toa/static.bin"
        assert rn_b["timesteps"][1]["files"]["rn_i131_toa"]["encoding"] == "float32"
        assert (web_out / "cycles/20261114_00/rn_bushehr/rn_i131_toa/static.bin").is_file()
        assert not (web_out / "cycles/20261114_00/rn_bushehr/rn_i131_toa/s000000.bin").exists()
        assert rn_b["timesteps"][1]["files"]["rn_i131_sfc"]["encoding"] == "float32"
        print("  -> Test 4 PASSED.")


def test_incremental_bin_cache_reuse() -> None:
    print("[Test 5] Incremental .bin timestep reuse across multi-segment exports...")
    with tempfile.TemporaryDirectory(prefix="dusty_inc_") as tmpdir:
        tmp = Path(tmpdir)
        nc_path = create_synthetic_forecast(tmp / "fc.nc", nt=3, nx=24, ny=20)
        web_out = tmp / "portal"
        mpath1 = export_forecast(input_path=nc_path, output_dir=web_out, cycle_str="20261022_00", workers=2)
        m1 = json.loads(mpath1.read_text(encoding="utf-8"))
        assert len(m1["cycles"][0]["models"][0]["timesteps"]) == 3
        rel0 = m1["cycles"][0]["models"][0]["timesteps"][0]["files"]["t2m"]["scalar"]
        bin0 = web_out / rel0
        ino_before = bin0.stat().st_ino
        mtime_before = bin0.stat().st_mtime_ns

        # Re-running with same unchanged source reuses cached .bin without rewriting
        export_forecast(input_path=nc_path, output_dir=web_out, cycle_str="20261022_00", workers=2)
        assert bin0.stat().st_ino == ino_before and bin0.stat().st_mtime_ns == mtime_before

        # Extending source to 5 timesteps reuses first 3 steps and appends 2 new steps
        nc_path2 = create_synthetic_forecast(tmp / "fc.nc", nt=5, nx=24, ny=20)
        mpath2 = export_forecast(input_path=nc_path2, output_dir=web_out, cycle_str="20261022_00", workers=2)
        m2 = json.loads(mpath2.read_text(encoding="utf-8"))
        assert len(m2["cycles"][0]["models"][0]["timesteps"]) == 5
        assert bin0.stat().st_mtime_ns == mtime_before
        rel4 = m2["cycles"][0]["models"][0]["timesteps"][4]["files"]["t2m"]["scalar"]
        assert (web_out / rel4).is_file()
        print("  -> Test 5 PASSED.")


def test_roms_nested_multidomain_auto_zoom() -> None:
    import xarray as xr

    with tempfile.TemporaryDirectory(prefix="dusty_roms_nest_") as tmpdir:
        tmp = Path(tmpdir)
        in_dir = tmp / "roms_out"
        in_dir.mkdir(parents=True)
        t_vals = np.array([0.0, 600.0], dtype=np.float64)

        for fname, lats, lons, sst_val in (
            (
                "roms_arabian_gulf_1km_20261205.nc",
                np.arange(22.4, 24.4, 0.01, dtype=np.float64),
                np.arange(50.0, 52.0, 0.01, dtype=np.float64),
                25.0,
            ),
            (
                "roms_qatar_250m_20261205.nc",
                np.arange(24.8, 25.0, 0.0025, dtype=np.float64),
                np.arange(51.4, 51.6, 0.0025, dtype=np.float64),
                26.0,
            ),
        ):
            shape = (2, len(lats), len(lons))
            ds = xr.Dataset(
                {
                    "ocean_sst": (("time", "lat", "lon"), np.full(shape, sst_val, dtype=np.float32), {"units": "degree_Celsius"}),
                    "ocean_sss": (("time", "lat", "lon"), np.full(shape, 40.0, dtype=np.float32), {"units": "PSU"}),
                    "ocean_ssh": (("time", "lat", "lon"), np.full(shape, 0.1, dtype=np.float32), {"units": "meter"}),
                    "u_sur_eastward": (("time", "lat", "lon"), np.full(shape, 0.2, dtype=np.float32), {"units": "m s-1"}),
                    "v_sur_northward": (("time", "lat", "lon"), np.full(shape, -0.1, dtype=np.float32), {"units": "m s-1"}),
                },
                coords={
                    "time": ("time", t_vals, {"units": "seconds since 2026-12-05 00:00:00", "calendar": "standard"}),
                    "lat": ("lat", lats, {"units": "degrees_north"}),
                    "lon": ("lon", lons, {"units": "degrees_east"}),
                },
            )
            ds.to_netcdf(in_dir / fname)

        web_out = tmp / "portal"
        mpath = export_forecast(input_path=in_dir, output_dir=web_out, cycle_str="20261205_00", workers=2)
        m = json.loads(mpath.read_text(encoding="utf-8"))
        models = m["cycles"][0]["models"]
        assert [mod["id"] for mod in models] == ["roms_arabian_gulf_1km", "roms_qatar_250m"]
        assert abs(models[0]["min_auto_zoom"] - 0.0) < 1e-6
        assert abs(models[1]["min_auto_zoom"] - 7.8) < 1e-6
        assert abs(models[1]["exit_auto_zoom"] - 7.3) < 1e-6
        assert models[0]["variables"][0]["id"] == "ocean_current"
        assert models[0]["variables"][0]["is_vector"] is True
        oc0 = models[0]["timesteps"][0]["files"]["ocean_current"]
        assert (web_out / oc0["scalar"]).is_file()
        assert (web_out / oc0["u"]).is_file() and (web_out / oc0["v"]).is_file()
        print("  -> Test 6 (ROMS multi-domain) PASSED.")


def test_openoil_coregistration_and_particles() -> None:
    from datetime import datetime, timezone
    import xarray as xr

    with tempfile.TemporaryDirectory(prefix="dusty_oil_") as tmpdir:
        tmp = Path(tmpdir)
        wrf_nc = create_synthetic_forecast(tmp / "primary_wrf.nc", nt=2, nx=16, ny=16)
        oil_root = tmp / "oil_run"
        derived_dir = oil_root / "derived" / "20261022_00"
        derived_dir.mkdir(parents=True)

        lats = np.arange(25.0, 25.2, 0.01, dtype=np.float64)
        lons = np.arange(51.4, 51.6, 0.01, dtype=np.float64)
        t_vals = np.array([
            datetime(2026, 10, 22, 0, 0, tzinfo=timezone.utc).timestamp(),
            datetime(2026, 10, 22, 1, 0, tzinfo=timezone.utc).timestamp(),
        ], dtype=np.float64)
        shape = (2, len(lats), len(lons))
        thick = np.zeros(shape, dtype=np.float32)
        thick[:, 5:8, 5:8] = 12.5
        toa = np.full((len(lats), len(lons)), np.nan, dtype=np.float32)
        toa[5:8, 5:8] = 1.0

        oil_ds = xr.Dataset(
            {
                "oil_thickness_um": (("time", "lat", "lon"), thick, {"units": "um"}),
                "oil_submerged_ppb": (("time", "lat", "lon"), np.zeros(shape, dtype=np.float32), {"units": "ppb"}),
                "oil_toa_hours": (("lat", "lon"), toa, {"units": "h"}),
                "u10": (("time", "lat", "lon"), np.full(shape, 5.0, dtype=np.float32), {"units": "m s-1"}),
                "v10": (("time", "lat", "lon"), np.full(shape, -2.0, dtype=np.float32), {"units": "m s-1"}),
            },
            coords={
                "time": ("time", t_vals, {"units": "seconds since 1970-01-01 00:00:00", "calendar": "proleptic_gregorian"}),
                "lat": ("lat", lats, {"units": "degrees_north"}),
                "lon": ("lon", lons, {"units": "degrees_east"}),
            },
            attrs={
                "SCENARIO_ID": "ras_laffan",
                "SCENARIO_NAME": "Ras Laffan LNG Condensate",
                "OIL_TYPE": "QATAR NORTH FIELD CONDENSATE (NFR-1), MOBIL",
                "SOURCE_LAT": np.float32(25.10),
                "SOURCE_LON": np.float32(51.50),
                "DX": np.float32(1000.0),
                "DY": np.float32(1000.0),
            },
        )
        oil_ds.to_netcdf(derived_dir / "oil_derived_ras_laffan_20261022_00.nc")

        parts_ds = xr.Dataset(
            {
                "lon": (("time", "particle"), np.array([[51.50, 51.51], [51.52, 51.53]], dtype=np.float32)),
                "lat": (("time", "particle"), np.array([[25.10, 25.11], [25.09, 25.12]], dtype=np.float32)),
                "depth_m": (("time", "particle"), np.array([[0.0, 4.5], [0.0, 0.0]], dtype=np.float32)),
                "state": (("time", "particle"), np.array([[0, 1], [0, 2]], dtype=np.uint8)),
                "mass_kg": (("time", "particle"), np.array([[100.0, 50.0], [90.0, 50.0]], dtype=np.float32)),
            },
            coords={
                "time": ("time", t_vals, {"units": "seconds since 1970-01-01 00:00:00", "calendar": "proleptic_gregorian"}),
            },
        )
        parts_ds.to_netcdf(derived_dir / "oil_particles_ras_laffan_20261022_00.nc")

        impact_meta = {
            "scenario_id": "ras_laffan",
            "scenario_name": "Ras Laffan LNG Condensate",
            "oil_type": "QATAR NORTH FIELD CONDENSATE (NFR-1), MOBIL",
            "source_lat": 25.10,
            "source_lon": 51.50,
            "weathering_timeseries": {
                "evaporated_pct": [10.0, 62.5],
                "floating_pct": [85.0, 25.0],
                "submerged_pct": [5.0, 10.0],
                "stranded_pct": [0.0, 2.5],
                "emulsion_water_pct": [0.0, 0.0],
                "mean_viscosity_pas": [0.001, 0.002],
            },
            "qatar_receptors": [
                {"site": "Ras Laffan SWRO/LNG Intake", "lat": 25.10, "lon": 51.50, "toa_h": 1.0, "peak_thickness_um": 12.5, "peak_submerged_ppb": 0.0, "peak_stranded_gm2": 0.0, "risk_band": "intake_watch"},
            ],
            "first_qatar_arrival": {"site": "Ras Laffan SWRO/LNG Intake", "arrival_h": 1.0},
        }
        (derived_dir / "qatar_oil_impact_ras_laffan_20261022_00.json").write_text(
            json.dumps(impact_meta), encoding="utf-8"
        )

        web_out = tmp / "portal"
        mpath = export_forecast(
            input_path=wrf_nc,
            output_dir=web_out,
            cycle_str="20261022_00",
            oil_root=oil_root,
            workers=2,
        )
        m = json.loads(mpath.read_text(encoding="utf-8"))
        cyc = m["cycles"][0]
        assert cyc["default_model"] == "primary_d01"
        models = cyc["models"]
        assert [mod["id"] for mod in models] == ["primary_d01", "oil_ras_laffan"]
        oil_mod = models[1]
        assert oil_mod["model_family"] == "oil_spill"
        assert oil_mod["encoding"] == "float32"
        assert oil_mod["oil_meta"]["weathering_timeseries"]["evaporated_pct"][-1] == 62.5

        ts0 = oil_mod["timesteps"][0]["files"]
        assert ts0["oil_toa_hours"]["static"] is True
        assert (web_out / ts0["oil_toa_hours"]["scalar"]).is_file()
        op_entry = ts0["oil_particles"]
        assert op_entry["count"] == 2 and op_entry["stride"] == 5
        arr = np.frombuffer((web_out / op_entry["bin"]).read_bytes(), dtype="<f4").reshape(-1, 5)
        assert arr.shape == (2, 5)
        assert abs(float(arr[1, 3]) - 1.0) < 1e-6  # submerged state == 1
        assert abs(float(arr[1, 2]) - 4.5) < 1e-5  # depth_m == 4.5
        print("  -> Test 7 (OpenOil co-registration + particles.bin) PASSED.")


def test_openoil_live_sar_polygons_and_stride6_origin_marker() -> None:
    from datetime import datetime, timezone
    import xarray as xr

    with tempfile.TemporaryDirectory(prefix="dusty_sar_oil_") as tmpdir:
        tmp = Path(tmpdir)
        wrf_nc = create_synthetic_forecast(tmp / "primary_wrf.nc", nt=2, nx=16, ny=16)
        oil_root = tmp / "oil_run"
        derived_dir = oil_root / "derived" / "20261022_00"
        derived_dir.mkdir(parents=True)

        lats = np.arange(25.0, 25.2, 0.02, dtype=np.float64)
        lons = np.arange(51.4, 51.6, 0.02, dtype=np.float64)
        t_vals = np.array([
            datetime(2026, 10, 22, 0, 0, tzinfo=timezone.utc).timestamp(),
            datetime(2026, 10, 22, 1, 0, tzinfo=timezone.utc).timestamp(),
        ], dtype=np.float64)
        shape = (2, len(lats), len(lons))
        thick = np.zeros(shape, dtype=np.float32)
        thick[:, 3:5, 3:5] = 20.0

        for sid, sname in (("ras_laffan", "Ras Laffan"), ("gulf_live_sar", "Live Sentinel-1 SAR Oil Spills")):
            xr.Dataset(
                {
                    "oil_thickness_um": (("time", "lat", "lon"), thick, {"units": "um"}),
                    "u10": (("time", "lat", "lon"), np.full(shape, 4.0, dtype=np.float32), {"units": "m s-1"}),
                    "v10": (("time", "lat", "lon"), np.full(shape, -2.0, dtype=np.float32), {"units": "m s-1"}),
                },
                coords={
                    "time": ("time", t_vals, {"units": "seconds since 1970-01-01 00:00:00", "calendar": "proleptic_gregorian"}),
                    "lat": ("lat", lats, {"units": "degrees_north"}),
                    "lon": ("lon", lons, {"units": "degrees_east"}),
                },
                attrs={
                    "SCENARIO_ID": sid,
                    "SCENARIO_NAME": sname,
                    "OIL_TYPE": "QATAR MARINE",
                    "DX": np.float32(2000.0 if sid == "gulf_live_sar" else 500.0),
                    "DY": np.float32(2000.0 if sid == "gulf_live_sar" else 500.0),
                },
            ).to_netcdf(derived_dir / f"oil_derived_{sid}_20261022_00.nc")

        xr.Dataset(
            {
                "lon": (("time", "particle"), np.array([[51.45, 51.55], [51.46, 51.56]], dtype=np.float32)),
                "lat": (("time", "particle"), np.array([[25.05, 25.12], [25.06, 25.13]], dtype=np.float32)),
                "depth_m": (("time", "particle"), np.zeros((2, 2), dtype=np.float32)),
                "state": (("time", "particle"), np.array([[0, 0], [0, 2]], dtype=np.uint8)),
                "mass_kg": (("time", "particle"), np.array([[100.0, 250.0], [90.0, 250.0]], dtype=np.float32)),
                "origin_marker": (("particle",), np.array([0, 1], dtype=np.int32)),
            },
            coords={
                "time": ("time", t_vals, {"units": "seconds since 1970-01-01 00:00:00", "calendar": "proleptic_gregorian"}),
            },
        ).to_netcdf(derived_dir / "oil_particles_gulf_live_sar_20261022_00.nc")

        sar_fc = {
            "type": "FeatureCollection",
            "features": [
                {
                    "type": "Feature",
                    "id": "6001",
                    "properties": {"origin_marker": 0, "slick_id": "6001", "slick_timestamp": "2026-10-22T00:00:00Z"},
                    "geometry": {"type": "MultiPolygon", "coordinates": [[[[51.44, 25.04], [51.46, 25.04], [51.46, 25.06], [51.44, 25.06], [51.44, 25.04]]]]},
                }
            ],
        }
        (derived_dir / "sar_polygons_gulf_live_sar_20261022_00.geojson").write_text(json.dumps(sar_fc), encoding="utf-8")
        (derived_dir / "qatar_oil_impact_gulf_live_sar_20261022_00.json").write_text(
            json.dumps({
                "scenario_id": "gulf_live_sar",
                "mode": "live_sar",
                "sar_detections": [{"origin_marker": 0, "slick_id": "6001"}],
                "qatar_receptors": [],
            }),
            encoding="utf-8",
        )

        web_out = tmp / "portal"
        mpath = export_forecast(
            input_path=wrf_nc,
            output_dir=web_out,
            cycle_str="20261022_00",
            oil_root=oil_root,
            workers=2,
        )
        m = json.loads(mpath.read_text(encoding="utf-8"))
        models = m["cycles"][0]["models"]
        # oil_gulf_live_sar must sort ahead of oil_ras_laffan inside oil_spill family
        assert [mod["id"] for mod in models] == ["primary_d01", "oil_gulf_live_sar", "oil_ras_laffan"]
        sar_mod = models[1]
        assert sar_mod["short_name"] == "🛰️ Live SAR"
        assert sar_mod["sar_polygons_url"] == "cycles/20261022_00/oil_gulf_live_sar/sar_polygons.geojson"
        assert (web_out / sar_mod["sar_polygons_url"]).is_file()
        op_entry = sar_mod["timesteps"][0]["files"]["oil_particles"]
        assert op_entry["stride"] == 6 and op_entry["count"] == 2
        arr = np.frombuffer((web_out / op_entry["bin"]).read_bytes(), dtype="<f4").reshape(-1, 6)
        assert arr.shape == (2, 6)
        assert [int(round(arr[0, 5])), int(round(arr[1, 5]))] == [0, 1]
        print("  -> Test 8 (Live SAR polygons + stride-6 origin_marker) PASSED.")


def run_verification_test() -> None:
    print("======================================================================")
    print(" Running Dusty Earth Multi-Model Verification Suite")
    print("======================================================================")
    test_single_model_and_http_serving()
    test_multidomain_15min_and_config_agnostic_palm()
    test_icon_art_co_registration()
    test_radionuclide_co_registration_and_defaults()
    test_incremental_bin_cache_reuse()
    test_roms_nested_multidomain_auto_zoom()
    test_openoil_coregistration_and_particles()
    test_openoil_live_sar_polygons_and_stride6_origin_marker()
    print("======================================================================")
    print(" ALL VERIFICATION CHECKS PASSED (100% OK)")
    print("======================================================================")


if __name__ == "__main__":
    run_verification_test()
