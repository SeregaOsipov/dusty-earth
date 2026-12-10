/**
 * Interactive Weather Probe Tooltip for Dusty Earth.
 * Bilinearly samples active Float32/Uint16 scalar and vector buffers under the cursor,
 * handles NaN building cutouts gracefully (including 3D height lookup), and shows
 * active model resolution provenance.
 */

import { lonLatToGridIndices } from "./grid-coords.js";

export class WeatherProbe {
  constructor(containerElement, mapEngine, scalarLayer, windParticles) {
    this.el = containerElement;
    this.mapEngine = mapEngine;
    this.scalarLayer = scalarLayer;
    this.windParticles = windParticles;
    this.buildingsLayer = null;
    this.oilParticlesLayer = null;

    this.coordsEl = this.el.querySelector(".probe-coords");
    this.scalarEl = this.el.querySelector(".probe-scalar");
    this.windEl = this.el.querySelector(".probe-wind");

    this.pinned = false;
    this.lastLngLat = null;
    this.activeVarConfig = null;
    this.activeModelMeta = null;
    this.cycleInitIso = null;

    this._bindEvents();
  }

  setVarConfig(varConfig) {
    this.activeVarConfig = varConfig;
  }

  setModelMeta(modelMeta) {
    this.activeModelMeta = modelMeta;
  }

  setCycleInitTime(isoStr) {
    this.cycleInitIso = isoStr || null;
  }

  setBuildingsLayer(buildingsLayer) {
    this.buildingsLayer = buildingsLayer;
  }

  setOilParticlesLayer(oilParticlesLayer) {
    this.oilParticlesLayer = oilParticlesLayer;
  }

  _bonnLabel(um) {
    if (!Number.isFinite(um) || um < 0.04) return "Trace (<0.04 µm)";
    if (um < 0.3) return "Code 1 (Silver Sheen)";
    if (um < 5.0) return "Code 2 (Rainbow)";
    if (um < 50.0) return "Code 3 (Metallic)";
    if (um < 200.0) return "Code 4 (Discont. True)";
    return "Code 5 (Thick Mousse)";
  }

  _formatArrivalUtc(leadHours) {
    if (!this.cycleInitIso || !Number.isFinite(leadHours)) return "";
    const baseMs = Date.parse(this.cycleInitIso);
    if (Number.isNaN(baseMs)) return "";
    const dt = new Date(baseMs + leadHours * 3600 * 1000);
    const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    const d = String(dt.getUTCDate()).padStart(2, "0");
    const m = months[dt.getUTCMonth()];
    const hh = String(dt.getUTCHours()).padStart(2, "0");
    const mm = String(dt.getUTCMinutes()).padStart(2, "0");
    return `${d} ${m} ${hh}:${mm} UTC`;
  }

  _iaeaBandLabel(ratio) {
    if (!Number.isFinite(ratio) || ratio < 1e-3) return "Trace (<0.1%)";
    if (ratio < 1e-2) return "Detectable (0.1–1%)";
    if (ratio < 1e-1) return "Monitor (1–10%)";
    if (ratio < 1.0) return "Prepare (10–100%)";
    return "ACT (≥100% IAEA)";
  }

  _bindEvents() {
    const map = this.mapEngine.map;
    if (!map) return;

    map.on("mousemove", (e) => {
      if (this.pinned) return;
      this.update(e.lngLat, e.point);
    });

    map.on("click", (e) => {
      if (this.buildingsLayer && this.buildingsLayer.handleMapClick(e, this.activeModelMeta)) {
        this.pinned = false;
        this.el.classList.remove("pinned");
        this.hide();
        return;
      }
      this.pinned = !this.pinned;
      this.update(e.lngLat, e.point);
      if (this.pinned) {
        this.el.classList.add("pinned");
      } else {
        this.el.classList.remove("pinned");
      }
    });

    map.on("mouseout", () => {
      if (!this.pinned) {
        this.hide();
      }
    });

    this.mapEngine.onMove(() => {
      if (this.lastLngLat && this.el.classList.contains("visible")) {
        const point = this.mapEngine.project(this.lastLngLat.lng, this.lastLngLat.lat);
        this._positionTooltip(point.x, point.y);
      }
    });
  }

  sampleScalar(lon, lat) {
    const buf = this.scalarLayer.getCurrentBuffer();
    const meta = this.scalarLayer.gridMeta;
    if (!buf || !meta) return { value: null, inBounds: false };

    const pos = lonLatToGridIndices(lon, lat, meta);
    if (!pos.inBounds) {
      return { value: null, inBounds: false };
    }

    const { nx, ny } = meta;
    const col = pos.col;
    const row = pos.row;

    const c0 = Math.max(0, Math.min(nx - 1, Math.floor(col)));
    const r0 = Math.max(0, Math.min(ny - 1, Math.floor(row)));
    const c1 = Math.min(nx - 1, c0 + 1);
    const r1 = Math.min(ny - 1, r0 + 1);

    const fx = col - c0;
    const fy = row - r0;

    const s00 = buf[r0 * nx + c0];
    const s01 = buf[r0 * nx + c1];
    const s10 = buf[r1 * nx + c0];
    const s11 = buf[r1 * nx + c1];

    if (
      Number.isNaN(s00) || Number.isNaN(s01) || Number.isNaN(s10) || Number.isNaN(s11)
    ) {
      const nc = Math.max(0, Math.min(nx - 1, Math.round(col)));
      const nr = Math.max(0, Math.min(ny - 1, Math.round(row)));
      const nearVal = buf[nr * nx + nc];
      if (Number.isNaN(nearVal)) {
        return { value: null, inBounds: true };
      }
      return { value: nearVal, inBounds: true };
    }

    const v0 = (1 - fx) * s00 + fx * s01;
    const v1 = (1 - fx) * s10 + fx * s11;
    return { value: (1 - fy) * v0 + fy * v1, inBounds: true };
  }

  update(lngLat, point) {
    this.lastLngLat = lngLat;
    const lon = lngLat.lng;
    const lat = lngLat.lat;

    const scalarRes = this.sampleScalar(lon, lat);
    const scalarVal = scalarRes.value;
    const windVec = this.windParticles.sampleVector(lon, lat);

    const meta = this.scalarLayer.gridMeta;
    const isMicroMask = Boolean(
      scalarRes.inBounds && scalarVal === null && meta && meta.has_nan_mask && meta.dx_m > 0 && meta.dx_m <= 250
    );
    const varId = this.activeVarConfig ? this.activeVarConfig.id : "";
    const varName = this.activeVarConfig ? (this.activeVarConfig.short_name || this.activeVarConfig.name) : "";
    let rnBlankText = null;
    if (scalarRes.inBounds && scalarVal === null && this.activeVarConfig && this.activeVarConfig.category === "rn_stakeholder") {
      if (varId === "rn_i131_toa" || varId === "rn_cs137_toa" || varId === "rn_i131_duration") {
        rnBlankText = `${varName}: Plume does not arrive`;
      } else if (
        varId === "rn_iaea_screening" ||
        varId === "rn_i131_leafy_oil7" ||
        varId === "rn_cs137_leafy_oil7" ||
        varId === "rn_breakeven_release"
      ) {
        rnBlankText = `${varName}: Below threshold / offshore`;
      }
    } else if (scalarRes.inBounds && scalarVal === null && this.activeVarConfig && this.activeVarConfig.category === "oil_stakeholder") {
      if (varId === "oil_toa_hours" || varId === "oil_duration_hours") {
        rnBlankText = `${varName}: Slick does not arrive`;
      } else if (varId === "oil_beached_peak_gm2") {
        rnBlankText = `${varName}: No shoreline stranding`;
      }
    }

    const oilParcel = this.oilParticlesLayer ? this.oilParticlesLayer.sampleNearest(lon, lat) : null;
    const sarPoly =
      (!oilParcel || !oilParcel.sar_slick) &&
      this.oilParticlesLayer &&
      typeof this.oilParticlesLayer.sampleSarPolygonAt === "function"
        ? this.oilParticlesLayer.sampleSarPolygonAt(lon, lat)
        : null;

    if (scalarVal === null && windVec === null && !isMicroMask && !rnBlankText && !oilParcel && !sarPoly) {
      this.hide();
      return;
    }

    const resM = meta && meta.dx_m ? meta.dx_m : 10000;
    const decimals = resM < 50 ? 5 : resM < 500 ? 4 : resM < 5000 ? 3 : 2;
    const latDir = lat >= 0 ? "°N" : "°S";
    const lonDir = lon >= 0 ? "°E" : "°W";
    const modelTag = this.activeModelMeta ? ` · ${this.activeModelMeta.short_name}` : "";
    this.coordsEl.textContent = `${Math.abs(lat).toFixed(decimals)}${latDir}, ${Math.abs(lon).toFixed(decimals)}${lonDir}${modelTag}`;

    if (scalarVal !== null && this.activeVarConfig) {
      const units = this.activeVarConfig.units || "";
      const name = this.activeVarConfig.short_name || this.activeVarConfig.name;
      if (varId === "rn_i131_toa" || varId === "rn_cs137_toa" || varId === "oil_toa_hours") {
        const utcTxt = this._formatArrivalUtc(scalarVal);
        this.scalarEl.textContent = `${name}: T+${scalarVal.toFixed(1)} h${utcTxt ? ` (${utcTxt})` : ""}`;
      } else {
        let formatted;
        if (this.activeVarConfig.log_scale) {
          if (!Number.isFinite(scalarVal) || scalarVal <= 0) {
            formatted = "0";
          } else if (scalarVal < 0.1 || scalarVal >= 1e4) {
            formatted = scalarVal.toExponential(2);
          } else {
            formatted = scalarVal >= 100 ? scalarVal.toFixed(0) : scalarVal >= 10 ? scalarVal.toFixed(1) : scalarVal.toFixed(2);
          }
        } else {
          formatted =
            this.activeVarConfig.id === "co2"
              ? scalarVal.toFixed(1)
              : scalarVal >= 100
              ? scalarVal.toFixed(0)
              : scalarVal >= 10
              ? scalarVal.toFixed(1)
              : scalarVal.toFixed(2);
        }
        if (varId === "rn_iaea_screening") {
          this.scalarEl.textContent = `${name}: ${formatted} · ${this._iaeaBandLabel(scalarVal)}`;
        } else if (varId === "oil_thickness_um") {
          this.scalarEl.textContent = `${name}: ${formatted} ${units} · ${this._bonnLabel(scalarVal)}`;
        } else if (typeof this.activeVarConfig.iaea_limit === "number" && this.activeVarConfig.iaea_limit > 0) {
          const lim = this.activeVarConfig.iaea_limit;
          const pct = (scalarVal / lim) * 100.0;
          const pctTxt = pct >= 10 ? pct.toFixed(0) : pct >= 0.1 ? pct.toFixed(1) : pct > 0 ? pct.toExponential(1) : "0";
          this.scalarEl.textContent = `${name}: ${formatted} ${units} (${pctTxt}% of ${lim} IAEA)`;
        } else {
          this.scalarEl.textContent = `${name}: ${formatted} ${units}`;
        }
      }
      this.scalarEl.style.display = "block";
    } else if (rnBlankText) {
      this.scalarEl.textContent = rnBlankText;
      this.scalarEl.style.display = "block";
    } else if (isMicroMask) {
      const bHit = this.buildingsLayer ? this.buildingsLayer.queryBuildingAt(point) : null;
      const bH = bHit && bHit.properties ? Number(bHit.properties.height_agl ?? bHit.properties.render_height) : Number.NaN;
      this.scalarEl.textContent = Number.isFinite(bH) ? `🏢 Building (${bH.toFixed(1)} m AGL)` : "Building / Obstacle";
      this.scalarEl.style.display = "block";
    } else {
      this.scalarEl.style.display = "none";
    }

    if (oilParcel) {
      const stateLabel =
        oilParcel.state === 2
          ? "Stranded (Beach)"
          : oilParcel.state === 1
          ? `Submerged (${Number(oilParcel.depth_m || 0).toFixed(1)} m)`
          : "Floating Slick";
      const parcelTxt = `🟠 Parcel: ${stateLabel} · ${Number(oilParcel.mass_kg || 0).toFixed(0)} kg`;
      if (this.scalarEl.style.display === "block") {
        this.scalarEl.textContent = `${this.scalarEl.textContent} · ${parcelTxt}`;
      } else {
        this.scalarEl.textContent = parcelTxt;
        this.scalarEl.style.display = "block";
      }
    }

    const sarSlick = (oilParcel && oilParcel.sar_slick) || sarPoly;
    if (sarSlick) {
      const rawTs = String(sarSlick.slick_timestamp || "");
      const tsShort = rawTs.length >= 16 ? `${rawTs.slice(5, 16).replace("T", " ")}Z` : rawTs;
      const confPct = Math.round(Number(sarSlick.machine_confidence || 0) * 100);
      const areaKm2 = Number(sarSlick.area_km2 || 0).toFixed(2);
      const attr = sarSlick.attribution_label || sarSlick.oil_type || "Sentinel-1 SAR";
      const sarTxt = `🛰️ S1 SAR #${sarSlick.slick_id} (${tsShort} · ${confPct}% · ${areaKm2} km² · ${attr})`;
      if (this.scalarEl.style.display === "block") {
        this.scalarEl.textContent = `${this.scalarEl.textContent} · ${sarTxt}`;
      } else {
        this.scalarEl.textContent = sarTxt;
        this.scalarEl.style.display = "block";
      }
    }

    if (windVec) {
      const [u, v] = windVec;
      const speed = Math.hypot(u, v);
      const isOceanVec = Boolean(this.windParticles && this.windParticles.vectorMode === "ocean");
      // Meteorological wind is reported "from" (-u, -v); ocean currents are reported flowing "toward" (+u, +v)
      let deg = (isOceanVec ? Math.atan2(u, v) : Math.atan2(-u, -v)) * (180.0 / Math.PI);
      if (deg < 0) deg += 360.0;

      const cardinals = ["N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE", "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW"];
      const cardIdx = Math.round(deg / 22.5) % 16;
      const cardinal = cardinals[cardIdx];

      if (isOceanVec) {
        this.windEl.innerHTML = `<span>🌀 ${speed.toFixed(2)} m/s</span> <span style="color:var(--text-muted)">(&rarr; ${cardinal} ${deg.toFixed(0)}°)</span>`;
      } else {
        this.windEl.innerHTML = `<span>💨 ${speed.toFixed(1)} m/s</span> <span style="color:var(--text-muted)">(${cardinal} ${deg.toFixed(0)}°)</span>`;
      }
      this.windEl.style.display = "flex";
    } else {
      this.windEl.style.display = "none";
    }

    this._positionTooltip(point.x, point.y);
    this.show();
  }

  _positionTooltip(x, y) {
    const margin = 16;
    const tooltipW = 225;
    const tooltipH = 85;

    let posX = x + margin;
    let posY = y + margin;

    if (posX + tooltipW > window.innerWidth) {
      posX = x - tooltipW - margin;
    }
    if (posY + tooltipH > window.innerHeight) {
      posY = y - tooltipH - margin;
    }

    this.el.style.left = `${posX}px`;
    this.el.style.top = `${posY}px`;
  }

  show() {
    this.el.classList.add("visible");
  }

  hide() {
    if (!this.pinned) {
      this.el.classList.remove("visible");
    }
  }

  unpin() {
    this.pinned = false;
    this.el.classList.remove("pinned", "visible");
  }
}
