/**
 * Main Application Controller for Dusty Earth.
 * Orchestrates MapEngine, ScalarLayer, WindParticles, Timeline, WeatherProbe,
 * and Windy-style Multi-Model Resolution Switching (Auto-Zoom + Manual Pin).
 */

import { MapEngine } from "./map-engine.js";
import { ScalarLayer } from "./scalar-layer.js";
import { WindParticles } from "./wind-particles.js";
import { OilParticlesLayer } from "./oil-particles-layer.js";
import { BuildingsLayer } from "./buildings-layer.js";
import { WeatherProbe } from "./probe.js";
import { TimelineController } from "./timeline.js";

class DustyApp {
  constructor() {
    this.manifest = null;
    this.activeCycle = null;
    this.activeModel = null;
    this.activeVariable = null;
    this.autoModelMode = false;
    this.tourScope = "standard"; // "standard" | "radionuclide" | "oil_spill" | null
    this.tourIdleTimeoutSec = 120; // Auto-resume tour after 2 minutes of inactivity (0 = disabled)
    this._homeTourScope = "standard";
    this._homeVarId = null;
    this.isModelCatalogOpen = false;
    this._modelGroups = [];
    this._renderedBarModelId = null;
    this._renderedInlineCap = -1;

    this._autoEvalTimer = null;
    this._isProgrammaticMove = false;
    this._progMoveTimer = null;
    this._tourPlayTimer = null;
    this._tourBannerTimer = null;
    this._tourBannerHideTimer = null;
    this._idleTourTimer = null;
    this._pendingIdleTourResume = false;
    this._lastIdleResetMs = 0;
    this._lastPointerPos = null;
    this._preloadedNextTourKey = null;
    this._preferredAtmoVarId = null;
    this._preferredRnVarId = "rn_i131_sfc";
    this._preferredOilVarId = "oil_thickness_um";
    this._preferredOceanVarId = "ocean_current";
    this._autoTilted = false;
    this._lastBoundsSig = null;
    this._timestepTicket = 0;
    this._renderInFlight = false;
    this._queuedPlayTimestep = null;
    this._lastWindUpdateMs = 0;
    this._previewState = null;
    this._urlPinnedCycleId = null;
    this._latestCycleId = null;
    this._manifestSignature = null;
    this._lastHeadSignature = null;
    this._manifestPollTimer = null;
    this._manifestPollInFlight = false;
    this._3dManifest = null;
    this._urlTour3dDisabled = false;

    this.mapEngine = new MapEngine("map");
    this.scalarLayer = null;
    this.buildingsLayer = null;
    this.windParticles = null;
    this.oilParticlesLayer = null;
    this.probe = null;
    this.timeline = null;

    this.showWindOverlay = true;
    this.showOilParticles = true;
    this.showBuildings3D = true;
    this.showCanopy3D = true;
    this.showMapLabels = true;

    this.dom = {
      cycleSelect: document.getElementById("cycle-select"),
      open3dBtn: document.getElementById("btn-open-3d"),
      brand3dSep: document.getElementById("brand-3d-sep"),
      modelSelectorWrap: document.querySelector(".model-selector-wrap"),
      modelSelectorBar: document.getElementById("model-selector-bar"),
      modelCatalogPopover: document.getElementById("model-catalog-popover"),
      modelTourBtn: document.getElementById("btn-model-tour"),
      modelAutoBtn: document.getElementById("btn-model-auto"),
      modelPillsList: document.getElementById("model-pills-list"),
      tourBanner: document.getElementById("tour-stage-banner"),
      tourBannerStep: document.getElementById("tour-stage-step"),
      tourBannerTitle: document.getElementById("tour-stage-title"),
      tourBannerBadge: document.getElementById("tour-stage-badge"),
      domainPreviewCard: document.getElementById("domain-preview-card"),
      domainPreviewOverlay: document.getElementById("domain-preview-overlay"),
      layerDock: document.getElementById("layer-dock-list"),
      windToggleBtn: document.getElementById("btn-toggle-wind"),
      oilParticlesToggleBtn: document.getElementById("btn-toggle-oil-particles"),
      buildingsToggleBtn: document.getElementById("btn-toggle-buildings"),
      canopyToggleBtn: document.getElementById("btn-toggle-canopy"),
      legendDock: document.getElementById("legend-dock"),
      legendTitle: document.getElementById("legend-var-title"),
      legendUnits: document.getElementById("legend-var-units"),
      legendGradient: document.getElementById("legend-gradient"),
      legendMin: document.getElementById("legend-min"),
      legendMax: document.getElementById("legend-max"),
      weatherProbe: document.getElementById("weather-probe"),
      // Timeline DOM references
      playBtn: document.getElementById("btn-play"),
      playIcon: document.getElementById("play-icon"),
      playLabel: document.getElementById("play-label"),
      prevBtn: document.getElementById("btn-prev"),
      nextBtn: document.getElementById("btn-next"),
      firstBtn: document.getElementById("btn-first"),
      lastBtn: document.getElementById("btn-last"),
      slider: document.getElementById("timeline-slider"),
      ticksContainer: document.getElementById("timeline-ticks"),
      validTime: document.getElementById("scrub-valid-time"),
      leadTime: document.getElementById("scrub-lead-time"),
      loopBtn: document.getElementById("btn-loop-mode"),
      speedControlWrap: document.getElementById("speed-control-wrap"),
      speedDownBtn: document.getElementById("btn-speed-down"),
      speedBadgeBtn: document.getElementById("btn-speed-badge"),
      speedUpBtn: document.getElementById("btn-speed-up"),
      speedPopover: document.getElementById("speed-popover"),
      speedPresets: document.getElementById("speed-presets"),
      speedFpsHint: document.getElementById("speed-fps-hint"),
      fpsSlider: document.getElementById("fps-slider"),
      fpsValue: document.getElementById("fps-value"),
      // Settings panel
      settingsBtn: document.getElementById("btn-settings"),
      settingsPanel: document.getElementById("settings-panel"),
      settingsClose: document.getElementById("settings-close"),
      settingTourBtn: document.getElementById("btn-setting-tour"),
      settingRnTourBtn: document.getElementById("btn-setting-rn-tour"),
      settingOilTourBtn: document.getElementById("btn-setting-oil-tour"),
      settingTourIdleSelect: document.getElementById("setting-tour-idle-timeout"),
      particleCountSlider: document.getElementById("setting-particle-count"),
      particleCountVal: document.getElementById("setting-particle-count-val"),
      particleSpeedSlider: document.getElementById("setting-particle-speed"),
      particleSpeedVal: document.getElementById("setting-particle-speed-val"),
      fieldOpacitySlider: document.getElementById("setting-field-opacity"),
      fieldOpacityVal: document.getElementById("setting-field-opacity-val"),
      bldgOpacitySlider: document.getElementById("setting-bldg-opacity"),
      bldgOpacityVal: document.getElementById("setting-bldg-opacity-val"),
      labelsToggleBtn: document.getElementById("btn-toggle-labels"),
      // Model Info & Scientific Attribution Modal
      modelInfoBtn: document.getElementById("btn-model-info"),
      attrLeadTrigger: document.getElementById("attr-lead-trigger"),
      attrInfoTrigger: document.getElementById("attr-info-trigger"),
      modelInfoBackdrop: document.getElementById("model-info-backdrop"),
      modelInfoModal: document.getElementById("model-info-modal"),
      modelInfoClose: document.getElementById("model-info-close"),
      copyCitationBtn: document.getElementById("btn-copy-citation"),
      citationText: document.getElementById("citation-text"),
    };
  }

  async init() {
    console.info(
      [
        "========================================================================",
        " Dusty Earth — Operational Atmospheric & Air Quality Forecasting System",
        " Build Version : v1.4.0 (WebGL Scene-Graph & 3D Urban Buildings/Canopy)",
        " Modeling Core : WRF-Chem / PALM-4U / ICON-ART Multi-Scale Pipeline",
        " Institution   : QEERI / Hamad Bin Khalifa University (HBKU)",
        " Lead PI & System Architect: Dr. Sergey Osipov (QEERI / HBKU)",
        "========================================================================",
      ].join("\n")
    );

    await this.mapEngine.init([50.0, 25.0], 5.0);

    this.scalarLayer = new ScalarLayer(this.mapEngine);
    this.scalarLayer.attachToMap();
    this.buildingsLayer = new BuildingsLayer(this.mapEngine);
    this.windParticles = new WindParticles(this.mapEngine.particleCanvas, this.mapEngine);
    this.oilParticlesLayer = new OilParticlesLayer(this.mapEngine.oilParticleCanvas, this.mapEngine);
    this.probe = new WeatherProbe(
      this.dom.weatherProbe,
      this.mapEngine,
      this.scalarLayer,
      this.windParticles
    );
    this.probe.setBuildingsLayer(this.buildingsLayer);
    this.probe.setOilParticlesLayer(this.oilParticlesLayer);

    this.mapEngine.onMove(() => {
      this.scalarLayer.render();
      if (this.windParticles && this.showWindOverlay) {
        this.windParticles.clear();
      }
      if (this.oilParticlesLayer && this.showOilParticles) {
        this.oilParticlesLayer.render();
      }
      if (this._previewState) {
        this._updatePreviewOverlay();
      }
    });

    if (this.mapEngine.map) {
      ["dragstart", "zoomstart", "rotatestart", "pitchstart", "boxzoomstart"].forEach((evtName) => {
        this.mapEngine.map.on(evtName, (e) => {
          if (e && e.originalEvent && this.tourScope) {
            this.disableTourMode(`map-${evtName}`);
          }
        });
      });
      const mapContainer = this.mapEngine.map.getContainer ? this.mapEngine.map.getContainer() : null;
      if (mapContainer) {
        mapContainer.addEventListener("pointerdown", (e) => {
          if (e.target && e.target.closest && e.target.closest(".maplibregl-ctrl-group") && this.tourScope) {
            this.disableTourMode("map-nav-ctrl");
          }
        });
      }

      this.mapEngine.map.on("moveend", () => {
        if (!this._isProgrammaticMove) {
          this._scheduleAutoModelEval();
        }
        if (this.windParticles && this.showWindOverlay) {
          const b = this.mapEngine.map.getBounds();
          const sig = b
            ? `${b.getWest().toFixed(2)}:${b.getEast().toFixed(2)}:${this.mapEngine.map.getZoom().toFixed(1)}`
            : null;
          if (sig && sig !== this._lastBoundsSig) {
            this._lastBoundsSig = sig;
            this.windParticles.respawnInView();
          }
        }
      });
    }

    this.timeline = new TimelineController(this.dom);
    this.timeline.onFrameChange((timestep) => {
      this.loadTimestep(timestep);
      if (
        !this.tourScope &&
        this.autoModelMode &&
        this.activeModel &&
        timestep &&
        !this._isModelTemporallyValid(this.activeModel, timestep.valid_time)
      ) {
        this._scheduleAutoModelEval(40);
      }
    });
    this.timeline.onSequenceEnd(() => {
      this._advanceTourToNextModel();
    });
    this.timeline.onUserTransport((action) => {
      if (this.tourScope) {
        this.disableTourMode(`timeline-${action}`);
      }
    });

    this._bindEvents();
    await this.loadManifest();
    this._startManifestAutoRefresh();
  }

  _versionAssetUrl(url, vTag) {
    if (!url || !vTag || /[?&]v=/.test(url)) return url;
    return `${url}${url.includes("?") ? "&" : "?"}v=${encodeURIComponent(vTag)}`;
  }

  _normalizeCycleModels(cycle) {
    const rawModels =
      cycle.models && Array.isArray(cycle.models) && cycle.models.length > 0
        ? cycle.models
        : [
            {
              id: "default",
              name: "Operational Forecast",
              short_name: "Forecast",
              badge: cycle.grid && cycle.grid.dx_m ? `${Math.round(cycle.grid.dx_m / 1000)} km` : "10 km",
              model_family: "wrf",
              resolution_m: cycle.grid && cycle.grid.dx_m ? cycle.grid.dx_m : 10000,
              min_auto_zoom: 0.0,
              exit_auto_zoom: 0.0,
              grid: cycle.grid,
              variables: cycle.variables || [],
              timesteps: cycle.timesteps || [],
            },
          ];

    const vTag = cycle.export_id || cycle.exported_at || (this.manifest && this.manifest.generated_at) || "";
    if (!vTag) return rawModels;

    rawModels.forEach((m) => {
      (m.timesteps || []).forEach((ts) => {
        if (!ts || !ts.files) return;
        Object.values(ts.files).forEach((entry) => {
          if (!entry || typeof entry !== "object") return;
          if (entry.scalar) entry.scalar = this._versionAssetUrl(entry.scalar, vTag);
          if (entry.u) entry.u = this._versionAssetUrl(entry.u, vTag);
          if (entry.v) entry.v = this._versionAssetUrl(entry.v, vTag);
          if (entry.bin) entry.bin = this._versionAssetUrl(entry.bin, vTag);
        });
      });
      if (m.buildings_3d && m.buildings_3d.url) {
        m.buildings_3d.url = this._versionAssetUrl(m.buildings_3d.url, vTag);
      }
      if (m.canopy_3d && m.canopy_3d.url) {
        m.canopy_3d.url = this._versionAssetUrl(m.canopy_3d.url, vTag);
      }
    });
    return rawModels;
  }

  async loadManifest() {
    try {
      const res = await fetch(`manifest.json?_t=${Date.now()}`);
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}: ${res.statusText}`);
      }
      this.manifest = await res.json();
      console.log("[Dusty Earth] Loaded manifest:", this.manifest);

      const cycles = this.manifest.cycles || [];
      if (cycles.length === 0) {
        alert("No forecast cycles found in manifest.json. Run dusty-export first.");
        return;
      }

      const params = new URLSearchParams(window.location.search);
      const urlCycleId = params.get("cycle");
      const urlModelId = params.get("model");
      const rawUrlVarId = params.get("var");
      const urlVarId = rawUrlVarId === "ocean_currents" ? "ocean_current" : rawUrlVarId;
      const urlTourParam = (params.get("tour") || "").trim().toLowerCase();
      const urlTourDisabled = ["0", "false", "off", "none"].includes(urlTourParam);
      const rawTour3d = (params.get("tour_3d") || "").trim().toLowerCase();
      this._urlTour3dDisabled = ["0", "false", "off", "no"].includes(rawTour3d);

      if (urlVarId) {
        if (urlVarId.startsWith("ocean_")) {
          this._preferredOceanVarId = urlVarId;
        } else if (urlVarId.startsWith("rn_")) {
          this._preferredRnVarId = urlVarId;
        } else if (urlVarId.startsWith("oil_")) {
          this._preferredOilVarId = urlVarId;
        } else {
          this._preferredAtmoVarId = urlVarId;
        }
      }
      this._homeVarId = urlVarId || null;

      let initialTourScope = "standard";
      if (urlModelId || urlTourDisabled) {
        initialTourScope = null;
      } else if (["rn", "radionuclide"].includes(urlTourParam)) {
        initialTourScope = "radionuclide";
      } else if (["oil", "oil_spill", "openoil"].includes(urlTourParam)) {
        initialTourScope = "oil_spill";
      }

      this._homeTourScope = ["rn", "radionuclide"].includes(urlTourParam)
        ? "radionuclide"
        : ["oil", "oil_spill", "openoil"].includes(urlTourParam)
        ? "oil_spill"
        : "standard";

      const initialIdleSec = this._parseTourIdleTimeoutParam(params, urlTourDisabled);
      this.setTourIdleTimeout(initialIdleSec, { scheduleNow: false });

      this._urlPinnedCycleId =
        urlCycleId && cycles.some((c) => c.id === urlCycleId) ? urlCycleId : null;
      this._latestCycleId = this.manifest.default_cycle || cycles[0].id;
      this._manifestSignature = this._computeManifestSignature(this.manifest);

      this._populateCycles(cycles);
      const startCycleId = this._urlPinnedCycleId || this._latestCycleId;
      this.selectCycle(startCycleId, {
        preferredModelId: urlModelId,
        preferredVarId: urlVarId,
        tourScope: initialTourScope,
      });
      void this._probe3dManifest();
    } catch (err) {
      console.error("[Dusty Earth] Failed to load manifest.json:", err);
      this.dom.legendTitle.textContent = "Waiting for manifest.json...";
    }
  }

  _extractCycleDateParts(cycle) {
    const initStr = String((cycle && cycle.init_time) || "").trim();
    let m = initStr.match(/^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})/);
    if (m) return { date: m[1], time: m[2] };

    const idStr = String((cycle && cycle.id) || "").trim();
    m = idStr.match(/^(\d{4})(\d{2})(\d{2})(?:_(\d{2}))?/);
    if (m) {
      return {
        date: `${m[1]}-${m[2]}-${m[3]}`,
        time: `${m[4] || "00"}:00`,
      };
    }

    const raw = String((cycle && (cycle.label || cycle.id)) || "")
      .replace(/\([^)]*\)/g, "")
      .replace(/\bUTC\b/gi, "")
      .replace(/\s+/g, " ")
      .trim();
    m = raw.match(/^(\d{4}-\d{2}-\d{2})(?:\s+(\d{2}:\d{2}))?/);
    if (m) return { date: m[1], time: m[2] || "00:00" };
    return { date: raw || idStr, time: "" };
  }

  _formatCycleLabel(cycle, allCycles = []) {
    const { date, time } = this._extractCycleDateParts(cycle);
    let baseLabel = "";
    if (!date) {
      baseLabel = String((cycle && (cycle.label || cycle.id)) || "");
    } else {
      const sameDateCount = (allCycles || []).filter(
        (c) => this._extractCycleDateParts(c).date === date
      ).length;
      baseLabel = sameDateCount > 1 || (time && time !== "00:00") ? `${date} ${time}`.trim() : date;
    }
    return cycle && cycle.starred ? `★ ${baseLabel}` : baseLabel;
  }

  _computeManifestSignature(payload) {
    if (!payload || !Array.isArray(payload.cycles)) return "";
    const def = payload.default_cycle || "";
    const parts = payload.cycles.map((c) => {
      const mCount =
        typeof c.model_count === "number"
          ? c.model_count
          : Array.isArray(c.models)
          ? c.models.length
          : 0;
      const starFlag = c.starred ? "1" : "0";
      return `${c.id || ""}:${c.export_id || ""}:${c.exported_at || ""}:${mCount}:${starFlag}`;
    });
    return `${def}::${parts.join("|")}`;
  }

  _populateCycles(cycles) {
    this.dom.cycleSelect.innerHTML = "";
    cycles.forEach((c) => {
      const opt = document.createElement("option");
      opt.value = c.id;
      opt.textContent = this._formatCycleLabel(c, cycles);
      this.dom.cycleSelect.appendChild(opt);
    });
  }

  async _probe3dManifest() {
    try {
      const res = await fetch(`3d/manifest.json?_t=${Date.now()}`, { cache: "no-store" });
      if (!res.ok) return;
      const next3d = await res.json();
      if (next3d && Array.isArray(next3d.cycles)) {
        this._3dManifest = next3d;
        this._sync3dLinkUI();
      }
    } catch (_err) {
      // Ignore probe errors if 3D showcase is not published yet
    }
  }

  _getReady3dCycleId(preferredCycleId = null) {
    if (!this._3dManifest || !Array.isArray(this._3dManifest.cycles)) return null;
    const isReady = (c) =>
      Boolean(c && (c.ready || (c.presets && Object.values(c.presets).some((p) => p && p.ready))));
    if (preferredCycleId) {
      const exact = this._3dManifest.cycles.find((c) => c.id === preferredCycleId && isReady(c));
      if (exact) return exact.id;
    }
    if (this._3dManifest.default_cycle) {
      const def = this._3dManifest.cycles.find((c) => c.id === this._3dManifest.default_cycle && isReady(c));
      if (def) return def.id;
    }
    const firstReady = this._3dManifest.cycles.find(isReady);
    return firstReady ? firstReady.id : null;
  }

  _build3dHref({ fromTour = false, targetCycleId = null } = {}) {
    const activeCid = this.activeCycle ? this.activeCycle.id : "";
    const resolved3dCid = targetCycleId || this._getReady3dCycleId(activeCid) || activeCid;
    const params = new URLSearchParams();
    if (fromTour) {
      params.set("from_tour", "1");
    }
    if (resolved3dCid) {
      params.set("cycle", resolved3dCid);
    }
    const returnCid = fromTour ? (this._urlPinnedCycleId || "") : activeCid;
    if (returnCid) {
      params.set("return_cycle", returnCid);
    }
    const curParams = new URLSearchParams(window.location.search);
    const rawTimeout = curParams.get("tour_timeout") ?? curParams.get("idle_tour");
    if (rawTimeout && rawTimeout.trim()) {
      params.set("tour_timeout", rawTimeout.trim());
    }
    const qs = params.toString();
    return qs ? `3d/?${qs}` : "3d/";
  }

  _sync3dLinkUI() {
    if (!this.dom.open3dBtn) return;
    const activeCid = this.activeCycle ? this.activeCycle.id : "";
    const ready3dCid = this._getReady3dCycleId(activeCid);
    this.dom.open3dBtn.href = this._build3dHref({ fromTour: false, targetCycleId: ready3dCid });
    if (ready3dCid && activeCid && ready3dCid !== activeCid) {
      this.dom.open3dBtn.title = `Open EarthCupola 4K 3D View (${ready3dCid} ★) (3)`;
    } else {
      this.dom.open3dBtn.title = "Open EarthCupola 4K 3D Ray-Traced View (3)";
    }
  }

  _startManifestAutoRefresh() {
    if (this._manifestPollTimer) return;
    this._manifestPollTimer = setInterval(() => {
      void this._checkForManifestUpdate();
    }, 45000);
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible") {
        void this._checkForManifestUpdate();
      }
    });
    window.addEventListener("online", () => {
      void this._checkForManifestUpdate();
    });
  }

  async _checkForManifestUpdate() {
    if (this._manifestPollInFlight) return;
    if (document.visibilityState === "hidden") return;
    this._manifestPollInFlight = true;
    void this._probe3dManifest();
    try {
      let shouldFetchManifest = false;
      try {
        const metaRes = await fetch(`manifest_meta.json?_t=${Date.now()}`, { cache: "no-store" });
        if (metaRes.ok) {
          const meta = await metaRes.json();
          const metaSig = this._computeManifestSignature(meta);
          if (!metaSig || metaSig === this._manifestSignature) {
            return;
          }
          shouldFetchManifest = true;
        }
      } catch (_metaErr) {
        // Ignore transient probe errors and fall back to HEAD manifest.json
      }

      if (!shouldFetchManifest) {
        try {
          const headRes = await fetch(`manifest.json?_t=${Date.now()}`, {
            method: "HEAD",
            cache: "no-store",
          });
          if (!headRes.ok) return;
          const headSig = [
            headRes.headers.get("etag") || "",
            headRes.headers.get("last-modified") || "",
            headRes.headers.get("content-length") || "",
          ].join("|");
          if (this.manifest && headSig !== "||" && headSig === this._lastHeadSignature) {
            return;
          }
          this._lastHeadSignature = headSig;
        } catch (_headErr) {
          return;
        }
      }

      const res = await fetch(`manifest.json?_t=${Date.now()}`, { cache: "no-store" });
      if (!res.ok) return;
      const headSig = [
        res.headers.get("etag") || "",
        res.headers.get("last-modified") || "",
        res.headers.get("content-length") || "",
      ].join("|");
      if (headSig !== "||") this._lastHeadSignature = headSig;

      const nextManifest = await res.json();
      if (!nextManifest || !Array.isArray(nextManifest.cycles) || nextManifest.cycles.length === 0) {
        return;
      }
      this._applyManifestUpdate(nextManifest);
    } catch (err) {
      console.debug("[Dusty Earth] Manifest refresh skipped:", err);
    } finally {
      this._manifestPollInFlight = false;
    }
  }

  _applyManifestUpdate(nextManifest) {
    const nextSig = this._computeManifestSignature(nextManifest);
    if (!nextSig || nextSig === this._manifestSignature) return;

    const prevLatestId = this._latestCycleId;
    const prevCycleId = this.activeCycle ? this.activeCycle.id : null;
    const prevExportKey = this.activeCycle
      ? `${this.activeCycle.export_id || ""}:${this.activeCycle.exported_at || ""}:${(this.activeCycle.models || []).length}`
      : "";

    this.manifest = nextManifest;
    this._manifestSignature = nextSig;
    const cycles = nextManifest.cycles || [];
    const newestId = nextManifest.default_cycle || cycles[0].id;
    this._latestCycleId = newestId;
    this._populateCycles(cycles);

    if (!this.activeCycle) {
      this.selectCycle(newestId, { tourScope: "standard" });
      return;
    }

    const activeStillExists = cycles.some((c) => c.id === prevCycleId);
    const hasNewCycle = Boolean(prevLatestId && newestId !== prevLatestId);

    if ((hasNewCycle && !this._urlPinnedCycleId) || !activeStillExists) {
      if (this._urlPinnedCycleId && !activeStillExists) {
        this._urlPinnedCycleId = null;
      }
      console.info(`[Dusty Earth] Auto-switching to newly published forecast cycle: ${newestId}`);
      const keepTour = this.tourScope;
      const keepAuto = this.autoModelMode;
      const keepModelId =
        !this.tourScope && !this.autoModelMode && this.activeModel ? this.activeModel.id : null;
      const keepVarId = this.activeVariable ? this.activeVariable.id : null;
      this.selectCycle(newestId, {
        preferredModelId: keepModelId,
        preferredVarId: keepVarId,
        tourScope: keepTour,
        preserveView: !keepTour,
      });
      if (keepAuto && !keepTour) {
        this.autoModelMode = true;
        this._scheduleAutoModelEval(60);
      }
      return;
    }

    const updatedCycle = cycles.find((c) => c.id === prevCycleId);
    if (!updatedCycle) return;

    this.dom.cycleSelect.value = prevCycleId;
    const nextExportKey = `${updatedCycle.export_id || ""}:${updatedCycle.exported_at || ""}:${(updatedCycle.models || []).length}`;
    if (nextExportKey === prevExportKey) return;

      console.info(`[Dusty Earth] Refreshing active forecast cycle (${prevCycleId}) with updated models/timesteps.`);
    updatedCycle.models = this._normalizeCycleModels(updatedCycle);
    this.activeCycle = updatedCycle;
    if (this.probe) {
      this.probe.setCycleInitTime(updatedCycle.init_time);
    }
    this._populateModels(updatedCycle.models);
    if (this.dom.settingRnTourBtn) {
      this.dom.settingRnTourBtn.hidden = this._getTourPlaylist("radionuclide").length === 0;
    }
    if (this.dom.settingOilTourBtn) {
      this.dom.settingOilTourBtn.hidden = this._getTourPlaylist("oil_spill").length === 0;
    }

    if (this.activeModel) {
      const updatedModel = updatedCycle.models.find((m) => m.id === this.activeModel.id);
      if (updatedModel) {
        const targetUtc = this.timeline ? this.timeline.getPlayheadIso() : null;
        this.activeModel = updatedModel;
        this.probe.setModelMeta(updatedModel);
        if (this.timeline) {
          this.timeline.setTimesteps(updatedModel.timesteps || [], true, updatedCycle.init_time);
          if (targetUtc) {
            this.timeline.syncToUtc(targetUtc, false);
          }
        }
        const frameTs = this.timeline ? this.timeline.getCurrentTimestep() : null;
        if (frameTs) {
          this.loadTimestep(frameTs);
        }
      } else {
        const fallback = updatedCycle.models[0];
        if (fallback) {
          this.selectModel(fallback.id, { fromAuto: this.autoModelMode, fitView: false });
        }
      }
    }

    if (this.autoModelMode && !this.tourScope) {
      this._scheduleAutoModelEval(80);
    }
  }

  _runProgrammaticCamera(actionFn, fallbackMs = 1250) {
    if (!this.mapEngine.map) return;
    this._isProgrammaticMove = true;
    if (this._progMoveTimer) clearTimeout(this._progMoveTimer);
    this.mapEngine.map.once("moveend", () => {
      this._isProgrammaticMove = false;
      if (this._progMoveTimer) {
        clearTimeout(this._progMoveTimer);
        this._progMoveTimer = null;
      }
    });
    actionFn();
    this._progMoveTimer = setTimeout(() => {
      this._isProgrammaticMove = false;
      this._progMoveTimer = null;
    }, fallbackMs);
  }

  _fitBoundsSafe(gridMeta, extra = {}) {
    if (!gridMeta || !this.mapEngine.map) return;
    const dur = typeof extra.duration === "number" ? extra.duration : 1000;
    this._runProgrammaticCamera(
      () => this.mapEngine.fitBounds(gridMeta.lon_min, gridMeta.lat_min, gridMeta.lon_max, gridMeta.lat_max, 45, extra),
      dur + 500
    );
  }

  _updateToggleButtonUI(btn, isOn) {
    if (!btn) return;
    btn.classList.toggle("active", Boolean(isOn));
    const stateEl = btn.querySelector(".toggle-state");
    if (stateEl) {
      stateEl.textContent = isOn ? "ON" : "OFF";
    }
  }

  selectCycle(
    cycleId,
    { preferredModelId = null, preferredVarId = null, tourScope = undefined, preserveView = false } = {}
  ) {
    const cycle = this.manifest.cycles.find((c) => c.id === cycleId) || this.manifest.cycles[0];
    if (!cycle) return;

    if (this._tourPlayTimer) {
      clearTimeout(this._tourPlayTimer);
      this._tourPlayTimer = null;
    }
    this._preloadedNextTourKey = null;
    this._hideTourStageBanner();
    this.closeModelCatalog();

    cycle.models = this._normalizeCycleModels(cycle);
    this.activeCycle = cycle;
    this._sync3dLinkUI();
    this.activeModel = null;
    this._closeRnSitesPopover();
    this._closeOilSitesPopover();
    if (this.probe) {
      this.probe.setCycleInitTime(cycle.init_time);
    }
    this.dom.cycleSelect.value = cycle.id;

    this._populateModels(cycle.models);

    if (this.dom.settingRnTourBtn) {
      this.dom.settingRnTourBtn.hidden = this._getTourPlaylist("radionuclide").length === 0;
    }
    if (this.dom.settingOilTourBtn) {
      this.dom.settingOilTourBtn.hidden = this._getTourPlaylist("oil_spill").length === 0;
    }

    const explicitModel = preferredModelId ? cycle.models.find((m) => m.id === preferredModelId) : null;
    let requestedScope = tourScope !== undefined ? tourScope : this.tourScope;

    if (explicitModel) {
      this.tourScope = null;
      this.autoModelMode = false;
      if (this.timeline) this.timeline.setTourMode(false);
      this.selectModel(explicitModel.id, { fromAuto: false, fitView: !preserveView, preferredVarId });
      this._scheduleIdleTourResume({ preserveExisting: true });
      return;
    }

    if (requestedScope) {
      let playlist = this._getTourPlaylist(requestedScope);
      if (playlist.length === 0 && (requestedScope === "radionuclide" || requestedScope === "oil_spill")) {
        requestedScope = "standard";
        playlist = this._getTourPlaylist("standard");
      }
      if (playlist.length > 0) {
        this.enableTourMode(requestedScope, { restartFromFirst: true, preferredVarId });
        return;
      }
    }

    this.tourScope = null;
    this.autoModelMode = true;
    if (this.timeline) this.timeline.setTourMode(false);
    const startModel = cycle.models.find((m) => m.id === cycle.default_model) || cycle.models[0];
    this.selectModel(startModel.id, { fromAuto: true, fitView: !preserveView, preferredVarId });
    this._scheduleIdleTourResume({ preserveExisting: true });
  }

  _getTourPlaylist(scope = "standard") {
    if (!this.activeCycle || !Array.isArray(this.activeCycle.models)) return [];
    const groups = this._groupModelsByFamily(this.activeCycle.models);
    const filteredGroups = [];
    for (const grp of groups) {
      const k = grp.meta.key;
      const isRn = k === "radionuclide";
      const isOil = k === "oil_spill";
      if (scope === "radionuclide" && !isRn) continue;
      if (scope === "oil_spill" && !isOil) continue;
      if (scope === "standard" && isRn) continue;
      filteredGroups.push(grp);
    }
    if (scope === "standard") {
      const tourBand = (k) => (k === "oil_spill" ? 2 : k === "roms" ? 1 : 0);
      filteredGroups.sort((a, b) => {
        const ba = tourBand(a.meta.key);
        const bb = tourBand(b.meta.key);
        if (ba !== bb) return ba - bb;
        return (
          (Number(b.models[0] && b.models[0].resolution_m) || 0) -
          (Number(a.models[0] && a.models[0].resolution_m) || 0)
        );
      });
    }
    const ordered = filteredGroups.flatMap((grp) => grp.models);
    const playable = ordered.filter((m) => Array.isArray(m.timesteps) && m.timesteps.length >= 2);
    return playable.length > 0
      ? playable
      : ordered.filter((m) => Array.isArray(m.timesteps) && m.timesteps.length > 0);
  }

  enableTourMode(scope = "standard", { restartFromFirst = false, preferredVarId = null } = {}) {
    const playlist = this._getTourPlaylist(scope);
    if (playlist.length === 0) return false;

    if (this._tourPlayTimer) {
      clearTimeout(this._tourPlayTimer);
      this._tourPlayTimer = null;
    }
    this._preloadedNextTourKey = null;
    this.tourScope = scope;
    this.autoModelMode = false;
    if (this.timeline) {
      this.timeline.pause();
      this.timeline.setTourMode(true);
    }

    const currIdx = this.activeModel ? playlist.findIndex((m) => m.id === this.activeModel.id) : -1;
    const targetIdx = !restartFromFirst && currIdx >= 0 ? currIdx : 0;
    const targetModel = playlist[targetIdx];

    const atEnd =
      this.timeline &&
      this.timeline.timesteps.length > 1 &&
      this.timeline.currentIndex >= this.timeline.timesteps.length - 1;
    const resetStart = restartFromFirst || currIdx < 0 || atEnd;

    this.selectModel(targetModel.id, {
      fromTour: true,
      fitView: true,
      fitDurationMs: 1650,
      resetTimelineToStart: resetStart,
      preferredVarId,
    });

    this._showTourStageBanner(targetModel, targetIdx + 1, playlist.length, scope);

    const expectedId = targetModel.id;
    this._tourPlayTimer = setTimeout(() => {
      this._tourPlayTimer = null;
      if (this.tourScope === scope && this.activeModel && this.activeModel.id === expectedId && this.timeline) {
        this.timeline.play();
      }
    }, 1050);

    if (scope !== this._getResumeTourScope()) {
      this._scheduleIdleTourResume({ preserveExisting: true });
    }
    return true;
  }

  disableTourMode(reason = "manual") {
    if (this._tourPlayTimer) {
      clearTimeout(this._tourPlayTimer);
      this._tourPlayTimer = null;
    }
    this._preloadedNextTourKey = null;
    const wasActive = Boolean(this.tourScope);
    this.tourScope = null;
    if (this.timeline) {
      this.timeline.setTourMode(false);
    }
    this._hideTourStageBanner();
    if (wasActive) {
      console.log(`[Dusty Earth] Presentation tour paused (${reason}).`);
      this._syncModelSelectorUI();
    }
    this._scheduleIdleTourResume({ force: true });
  }

  _parseTourIdleTimeoutParam(params, urlTourDisabled) {
    const raw = (params.get("tour_timeout") ?? params.get("idle_tour") ?? "").trim().toLowerCase();
    if (!raw) {
      return urlTourDisabled ? 0 : 120;
    }
    if (["0", "false", "off", "none", "disable", "disabled"].includes(raw)) {
      return 0;
    }
    const m = raw.match(/^(\d+(?:\.\d+)?)\s*(s|sec|secs|m|min|mins)?$/);
    if (!m) {
      return urlTourDisabled ? 0 : 120;
    }
    const num = Number(m[1]);
    if (!Number.isFinite(num) || num <= 0) {
      return 0;
    }
    const unit = m[2] || "s";
    const sec = unit.startsWith("m") ? Math.round(num * 60) : Math.round(num);
    return Math.max(1, sec);
  }

  _formatIdleTimeoutLabel(sec) {
    if (!Number.isFinite(sec) || sec <= 0) return "Off";
    if (sec >= 60 && sec % 60 === 0) return `${sec / 60} min`;
    return `${sec} sec`;
  }

  _syncTourIdleUI() {
    const sec = this.tourIdleTimeoutSec;
    const select = this.dom.settingTourIdleSelect;
    if (select) {
      const valStr = String(sec);
      const hasOption = Array.from(select.options).some((opt) => opt.value === valStr);
      if (!hasOption) {
        const opt = document.createElement("option");
        opt.value = valStr;
        opt.textContent = this._formatIdleTimeoutLabel(sec);
        const insertBefore = Array.from(select.options).find((o) => Number(o.value) > sec);
        if (insertBefore) {
          select.insertBefore(opt, insertBefore);
        } else {
          select.appendChild(opt);
        }
      }
      select.value = valStr;
    }
    if (this.dom.modelTourBtn) {
      this.dom.modelTourBtn.title =
        sec > 0
          ? `Presentation Tour (P) · Auto-resumes after ${this._formatIdleTimeoutLabel(sec)} idle`
          : "Presentation Tour (P)";
    }
  }

  setTourIdleTimeout(seconds, { scheduleNow = true } = {}) {
    const parsed = Number(seconds);
    this.tourIdleTimeoutSec = Number.isFinite(parsed) && parsed > 0 ? Math.max(1, Math.round(parsed)) : 0;
    this._syncTourIdleUI();
    if (this.tourIdleTimeoutSec <= 0) {
      this._clearIdleTourTimer();
      this._pendingIdleTourResume = false;
    } else if (scheduleNow) {
      this._scheduleIdleTourResume({ force: true });
    }
  }

  _clearIdleTourTimer() {
    if (this._idleTourTimer) {
      clearTimeout(this._idleTourTimer);
      this._idleTourTimer = null;
    }
  }

  _getResumeTourScope() {
    const preferred = this._homeTourScope || "standard";
    if (this._getTourPlaylist(preferred).length > 0) {
      return preferred;
    }
    for (const cand of ["standard", "radionuclide", "oil_spill"]) {
      if (this._getTourPlaylist(cand).length > 0) {
        return cand;
      }
    }
    return null;
  }

  _scheduleIdleTourResume({ force = false, preserveExisting = false } = {}) {
    if (this.tourIdleTimeoutSec <= 0) return;
    if (preserveExisting && this._idleTourTimer) return;
    const now = performance.now();
    if (!force && this._idleTourTimer && now - this._lastIdleResetMs < 500) {
      return;
    }
    this._lastIdleResetMs = now;
    this._pendingIdleTourResume = false;
    this._clearIdleTourTimer();
    this._idleTourTimer = setTimeout(() => {
      this._onIdleTourTimeout();
    }, this.tourIdleTimeoutSec * 1000);
  }

  _recordUserActivity(force = false) {
    if (this.tourIdleTimeoutSec <= 0) return;
    this._scheduleIdleTourResume({ force });
  }

  _cleanupTransientUIForTour() {
    this.closeModelInfoModal();
    if (this.dom.settingsPanel) {
      this.dom.settingsPanel.classList.remove("open");
    }
    this.closeModelCatalog();
    this._closeRnSitesPopover();
    this._closeOilSitesPopover();
    if (this.timeline && typeof this.timeline.closeSpeedPopover === "function") {
      this.timeline.closeSpeedPopover();
    }
    if (this.buildingsLayer && typeof this.buildingsLayer.closePopup === "function") {
      this.buildingsLayer.closePopup();
    }
    if (this.probe && typeof this.probe.unpin === "function") {
      this.probe.unpin();
    }
    this._clearDomainPreview();
  }

  _onIdleTourTimeout() {
    this._idleTourTimer = null;
    if (this.tourIdleTimeoutSec <= 0 || !this.manifest || !this.activeCycle) {
      return;
    }
    if (document.visibilityState === "hidden") {
      this._pendingIdleTourResume = true;
      return;
    }
    this._pendingIdleTourResume = false;
    this._cleanupTransientUIForTour();

    const targetScope = this._getResumeTourScope();
    if (!targetScope) return;

    const needsCycleRestore =
      !this._urlPinnedCycleId &&
      Boolean(this._latestCycleId) &&
      Boolean(this.activeCycle) &&
      this.activeCycle.id !== this._latestCycleId;

    if (this.tourScope === targetScope && !needsCycleRestore) {
      if (this.timeline) {
        this.timeline.userPinnedSpeed = false;
        if (this.activeModel) {
          this.timeline.setAutoDefaultSpeed(this._getDefaultSpeedForModel(this.activeModel));
        }
        if (!this.timeline.isPlaying && !this._tourPlayTimer) {
          this.timeline.play();
        }
      }
      return;
    }

    console.info(
      `[Dusty Earth] Idle timeout (${this.tourIdleTimeoutSec}s) reached — auto-resuming ${targetScope} tour.`
    );
    if (this.timeline) {
      this.timeline.userPinnedSpeed = false;
    }
    this._preferredAtmoVarId = this._homeVarId;
    this._preferredRnVarId = "rn_i131_sfc";
    this._preferredOilVarId = "oil_thickness_um";
    this._preferredOceanVarId = "ocean_current";
    this.activeVariable = null;

    if (needsCycleRestore) {
      this.selectCycle(this._latestCycleId, {
        preferredVarId: this._homeVarId,
        tourScope: targetScope,
      });
    } else {
      this.enableTourMode(targetScope, {
        restartFromFirst: false,
        preferredVarId: this._homeVarId,
      });
    }
  }

  _advanceTourToNextModel() {
    const scope = this.tourScope;
    if (!scope) return;
    const playlist = this._getTourPlaylist(scope);
    if (playlist.length === 0) {
      this.disableTourMode("empty-playlist");
      return;
    }
    const currIdx = this.activeModel ? playlist.findIndex((m) => m.id === this.activeModel.id) : -1;
    if (scope === "standard" && !this._urlTour3dDisabled && currIdx >= 0 && currIdx === playlist.length - 1) {
      const target3dCid = this._getReady3dCycleId(this.activeCycle ? this.activeCycle.id : null);
      if (target3dCid) {
        window.location.href = this._build3dHref({ fromTour: true, targetCycleId: target3dCid });
        return;
      }
    }
    const nextIdx = currIdx >= 0 ? (currIdx + 1) % playlist.length : 0;
    const nextModel = playlist[nextIdx];

    this._preloadedNextTourKey = null;
    this.selectModel(nextModel.id, {
      fromTour: true,
      fitView: true,
      fitDurationMs: 1950,
      resetTimelineToStart: true,
    });

    this._showTourStageBanner(nextModel, nextIdx + 1, playlist.length, scope);

    if (this._tourPlayTimer) {
      clearTimeout(this._tourPlayTimer);
    }
    const expectedId = nextModel.id;
    this._tourPlayTimer = setTimeout(() => {
      this._tourPlayTimer = null;
      if (this.tourScope === scope && this.activeModel && this.activeModel.id === expectedId && this.timeline) {
        this.timeline.play();
      }
    }, 1250);
  }

  _showTourStageBanner(model, indexOneBased, totalCount, scope = "standard") {
    const banner = this.dom.tourBanner;
    if (!banner || !model) return;
    if (this._tourBannerTimer) clearTimeout(this._tourBannerTimer);
    if (this._tourBannerHideTimer) clearTimeout(this._tourBannerHideTimer);

    const fam = this._getModelFamilyMeta(model);
    banner.style.setProperty("--stage-color", fam.color);
    if (this.dom.tourBannerStep) {
      const icon =
        scope === "radionuclide" || fam.key === "radionuclide"
          ? "☢️"
          : scope === "oil_spill" || fam.key === "oil_spill"
          ? "🛢️"
          : fam.key === "roms"
          ? "🌊"
          : "🎬";
      this.dom.tourBannerStep.textContent = `${icon} ${indexOneBased}/${totalCount}`;
    }
    if (this.dom.tourBannerTitle) {
      this.dom.tourBannerTitle.textContent = model.name || fam.label;
    }
    if (this.dom.tourBannerBadge) {
      this.dom.tourBannerBadge.textContent = model.badge || this._formatGridSpacing(model.resolution_m);
    }

    banner.classList.remove("fade-out");
    banner.hidden = false;

    this._tourBannerTimer = setTimeout(() => {
      this._tourBannerTimer = null;
      banner.classList.add("fade-out");
      this._tourBannerHideTimer = setTimeout(() => {
        this._tourBannerHideTimer = null;
        banner.hidden = true;
      }, 340);
    }, 2600);
  }

  _hideTourStageBanner() {
    if (this._tourBannerTimer) {
      clearTimeout(this._tourBannerTimer);
      this._tourBannerTimer = null;
    }
    if (this._tourBannerHideTimer) {
      clearTimeout(this._tourBannerHideTimer);
      this._tourBannerHideTimer = null;
    }
    if (this.dom.tourBanner) {
      this.dom.tourBanner.classList.remove("fade-out");
      this.dom.tourBanner.hidden = true;
    }
  }

  _escapeHtml(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  _getModelFamilyMeta(model) {
    const rawFam = String((model && model.model_family) || "").toLowerCase();
    const idName = `${(model && model.id) || ""} ${(model && model.name) || ""}`.toLowerCase();
    let fam = rawFam;
    if (!fam || fam === "generic") {
      if (idName.includes("rn_") || idName.includes("radionuclide")) fam = "radionuclide";
      else if (idName.includes("oil_") || idName.includes("oil spill")) fam = "oil_spill";
      else if (idName.includes("roms_")) fam = "roms";
      else if (idName.includes("wrf")) fam = "wrf";
      else if (idName.includes("icon")) fam = "icon";
      else if (idName.includes("palm")) fam = "palm";
      else if (idName.includes("cams")) fam = "cams";
    }
    const table = {
      wrf: {
        key: "wrf",
        label: "WRF-Chem",
        color: "#38bdf8",
        glow: "rgba(56, 189, 248, 0.38)",
        fill: "rgba(56, 189, 248, 0.09)",
      },
      roms: {
        key: "roms",
        label: "ROMS Ocean",
        color: "#06b6d4",
        glow: "rgba(6, 182, 212, 0.38)",
        fill: "rgba(6, 182, 212, 0.09)",
      },
      icon: {
        key: "icon",
        label: "ICON-ART",
        color: "#f59e0b",
        glow: "rgba(245, 158, 11, 0.40)",
        fill: "rgba(245, 158, 11, 0.10)",
      },
      palm: {
        key: "palm",
        label: "PALM-4U",
        color: "#10b981",
        glow: "rgba(16, 185, 129, 0.42)",
        fill: "rgba(16, 185, 129, 0.13)",
      },
      cams: {
        key: "cams",
        label: "CAMS",
        color: "#a78bfa",
        glow: "rgba(167, 139, 250, 0.38)",
        fill: "rgba(167, 139, 250, 0.09)",
      },
      radionuclide: {
        key: "radionuclide",
        label: "☢ Radionuclide",
        color: "#f43f5e",
        glow: "rgba(244, 63, 94, 0.42)",
        fill: "rgba(244, 63, 94, 0.11)",
      },
      oil_spill: {
        key: "oil_spill",
        label: "🛢️ Oil Spill",
        color: "#d97706",
        glow: "rgba(217, 119, 6, 0.42)",
        fill: "rgba(217, 119, 6, 0.11)",
      },
    };
    return (
      table[fam] || {
        key: fam || "generic",
        label: "Forecast",
        color: "#cbd5e1",
        glow: "rgba(203, 213, 225, 0.32)",
        fill: "rgba(203, 213, 225, 0.08)",
      }
    );
  }

  _groupModelsByFamily(models) {
    const groupsMap = new Map();
    (models || []).forEach((m) => {
      const meta = this._getModelFamilyMeta(m);
      if (!groupsMap.has(meta.key)) {
        groupsMap.set(meta.key, { meta, models: [] });
      }
      groupsMap.get(meta.key).models.push(m);
    });

    const groups = Array.from(groupsMap.values());
    groups.forEach((group) => {
      group.models.sort((a, b) => {
        if (a.id === "oil_gulf_live_sar") return -1;
        if (b.id === "oil_gulf_live_sar") return 1;
        return (Number(b.resolution_m) || 0) - (Number(a.resolution_m) || 0);
      });
      const badgeCounts = new Map();
      group.models.forEach((m) => {
        const b = m.id === "oil_gulf_live_sar" ? "🛰️ Live SAR" : String(m.badge || m.short_name || m.id || "");
        badgeCounts.set(b, (badgeCounts.get(b) || 0) + 1);
      });
      group.chipLabels = new Map();
      group.models.forEach((m) => {
        if (m.id === "oil_gulf_live_sar") {
          group.chipLabels.set(m.id, "🛰️ Live SAR");
          return;
        }
        const b = String(m.badge || m.short_name || m.id || "");
        if ((badgeCounts.get(b) || 0) > 1) {
          const cleanName = String(m.name || m.id || "")
            .replace(/\(.*?\)/g, "")
            .trim()
            .split(/\s+/)
            .slice(-1)[0];
          group.chipLabels.set(m.id, cleanName ? `${b} ${cleanName}` : b);
        } else {
          group.chipLabels.set(m.id, b);
        }
      });
    });

    groups.sort((a, b) => {
      const rank = (k) => (k === "oil_spill" ? 2 : k === "radionuclide" ? 1 : 0);
      const ra = rank(a.meta.key);
      const rb = rank(b.meta.key);
      if (ra !== rb) return ra - rb;
      return (
        (Number(b.models[0] && b.models[0].resolution_m) || 0) -
        (Number(a.models[0] && a.models[0].resolution_m) || 0)
      );
    });
    return groups;
  }

  _getCompactRes(model) {
    const raw = (model && model.badge) || this._formatGridSpacing(model && model.resolution_m) || "";
    return String(raw).replace(/\s+(km|m)\b/gi, "$1").trim();
  }

  _getCleanModelLabel(model) {
    const fam = this._getModelFamilyMeta(model);
    const fullRes = String((model && model.badge) || this._formatGridSpacing(model && model.resolution_m) || "");
    const res = this._getCompactRes({ resolution_m: model && model.resolution_m, badge: fullRes });

    if (fam.key === "wrf") return { name: "WRF", res };
    if (fam.key === "roms") return { name: "ROMS", res };
    if (fam.key === "icon") return { name: "ICON", res };
    if (fam.key === "palm") return { name: "PALM", res };
    if (fam.key === "cams") return { name: "CAMS", res };
    if (fam.key === "radionuclide") {
      const rawName = String((model && model.name) || (model && model.id) || "");
      const site = rawName.includes("—")
        ? rawName.split("—")[1].replace(/\(.*?\)/g, "").trim()
        : rawName.replace(/radionuclide/gi, "").replace(/\(.*?\)/g, "").trim();
      return { name: site || "RN", res };
    }
    if (fam.key === "oil_spill") {
      if (model && model.id === "oil_gulf_live_sar") {
        return { name: "Live SAR", res };
      }
      const rawName = String((model && model.name) || (model && model.id) || "");
      const site = rawName.includes("—")
        ? rawName.split("—")[1].replace(/\(.*?\)/g, "").trim()
        : rawName.replace(/oil spill/gi, "").replace(/\(.*?\)/g, "").trim();
      return { name: site || "Oil", res };
    }
    const shortName = String((model && model.short_name) || (model && model.name) || "Model")
      .replace(/\(.*?\)/g, "")
      .trim();
    return { name: shortName, res };
  }

  _getDefaultSpeedForModel(model) {
    const fam = this._getModelFamilyMeta(model).key;
    const resM = Number(model && model.resolution_m);
    if (fam === "palm" || (fam !== "roms" && fam !== "oil_spill" && Number.isFinite(resM) && resM > 0 && resM <= 500)) {
      return 1.0;
    }
    return 6.0;
  }

  _getInlineModelCapacity() {
    const vw = window.innerWidth || 1280;
    if (vw >= 1360) return 4;
    if (vw >= 1060) return 3;
    if (vw >= 820) return 2;
    return 1;
  }

  _getOrderedModelsSplit() {
    const groups = this._modelGroups || [];
    const stdModels = [];
    const rnGroups = [];
    const oilGroups = [];
    groups.forEach((g) => {
      if (g.meta.key === "radionuclide") {
        rnGroups.push(g);
      } else if (g.meta.key === "oil_spill") {
        oilGroups.push(g);
      } else {
        stdModels.push(...g.models);
      }
    });
    const rnModels = rnGroups.flatMap((g) => g.models);
    const oilModels = oilGroups.flatMap((g) => g.models);
    return {
      stdModels,
      rnModels,
      rnGroup: rnGroups[0] || null,
      oilModels,
      oilGroup: oilGroups[0] || null,
      allModels: [...stdModels, ...rnModels, ...oilModels],
    };
  }

  openModelCatalog() {
    if (!this.dom.modelCatalogPopover || this._modelGroups.length === 0) return;
    this.isModelCatalogOpen = true;
    this._clearDomainPreview();
    this._renderModelCatalog();
    this.dom.modelCatalogPopover.hidden = false;
    this._syncModelSelectorUI();
  }

  closeModelCatalog() {
    if (!this.isModelCatalogOpen && (!this.dom.modelCatalogPopover || this.dom.modelCatalogPopover.hidden)) {
      return;
    }
    this.isModelCatalogOpen = false;
    if (this.dom.modelCatalogPopover) {
      this.dom.modelCatalogPopover.hidden = true;
    }
    this._clearDomainPreview();
    const trig = document.getElementById("btn-model-catalog");
    if (trig) trig.setAttribute("aria-expanded", "false");
  }

  toggleModelCatalog() {
    if (this.isModelCatalogOpen) {
      this.closeModelCatalog();
    } else {
      this.openModelCatalog();
    }
  }

  _selectModelFromUI(model, { closeCatalog = true } = {}) {
    this.disableTourMode("model-pill");
    this.autoModelMode = false;
    if (closeCatalog) {
      this.closeModelCatalog();
    }
    this._syncModelSelectorUI();
    const { needsFit, fitDurationMs } = this._evaluateModelFitForUI(model);
    this.selectModel(model.id, { fromAuto: false, fitView: needsFit, fitDurationMs });
  }

  _createModelChipButton(_group, m, { closeCatalog = false } = {}) {
    const fam = this._getModelFamilyMeta(m);
    const { name, res } = this._getCleanModelLabel(m);
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "windy-model-pill model-res-btn";
    btn.dataset.modelId = m.id;
    btn.dataset.family = fam.key;
    btn.style.setProperty("--family-color", fam.color);
    btn.innerHTML = `<span class="wm-name">${this._escapeHtml(name)}</span>${
      res ? `<span class="wm-res">${this._escapeHtml(res)}</span>` : ""
    }`;
    btn.title = m.name || `${name} ${res}`;

    const showModelPreview = () => {
      this._showDomainPreview({
        mode: "model",
        familyMeta: fam,
        models: [m],
      });
    };
    btn.addEventListener("mouseenter", showModelPreview);
    btn.addEventListener("focus", showModelPreview);
    btn.addEventListener("click", () => this._selectModelFromUI(m, { closeCatalog }));
    return btn;
  }

  _createRnDemoButton(group, { closeCatalog = false } = {}) {
    const rnTourBtn = document.createElement("button");
    rnTourBtn.type = "button";
    rnTourBtn.className = "windy-model-pill model-rn-tour-btn";
    rnTourBtn.dataset.family = "radionuclide";
    rnTourBtn.textContent = "☢ Demo";
    rnTourBtn.title = "Cycle radionuclide scenarios";
    const showRnTourPreview = () => {
      this._showDomainPreview({
        mode: "rn-tour",
        familyMeta: group.meta,
        models: this._getTourPlaylist("radionuclide"),
      });
    };
    rnTourBtn.addEventListener("mouseenter", showRnTourPreview);
    rnTourBtn.addEventListener("focus", showRnTourPreview);
    rnTourBtn.addEventListener("click", () => {
      if (closeCatalog) this.closeModelCatalog();
      if (this.tourScope === "radionuclide") {
        this.disableTourMode("rn-demo-btn");
      } else {
        this.enableTourMode("radionuclide", { restartFromFirst: false });
      }
    });
    return rnTourBtn;
  }

  _createOilDemoButton(group, { closeCatalog = false } = {}) {
    const oilTourBtn = document.createElement("button");
    oilTourBtn.type = "button";
    oilTourBtn.className = "windy-model-pill model-oil-tour-btn";
    oilTourBtn.dataset.family = "oil_spill";
    oilTourBtn.textContent = "🛢️ Demo";
    oilTourBtn.title = "Cycle 3D oil spill preparedness scenarios";
    const showOilTourPreview = () => {
      this._showDomainPreview({
        mode: "oil-tour",
        familyMeta: group.meta,
        models: this._getTourPlaylist("oil_spill"),
      });
    };
    oilTourBtn.addEventListener("mouseenter", showOilTourPreview);
    oilTourBtn.addEventListener("focus", showOilTourPreview);
    oilTourBtn.addEventListener("click", () => {
      if (closeCatalog) this.closeModelCatalog();
      if (this.tourScope === "oil_spill") {
        this.disableTourMode("oil-demo-btn");
      } else {
        this.enableTourMode("oil_spill", { restartFromFirst: false });
      }
    });
    return oilTourBtn;
  }

  _renderCompactModelBar() {
    if (!this.dom.modelPillsList) return;
    this.dom.modelPillsList.innerHTML = "";
    const { stdModels, allModels } = this._getOrderedModelsSplit();
    if (allModels.length === 0) return;

    const maxInline = this._getInlineModelCapacity();
    this._renderedInlineCap = maxInline;
    this._renderedBarModelId = this.activeModel ? this.activeModel.id : null;

    const pool = stdModels.length > 0 ? stdModels : allModels;
    const inlineModels = pool.slice(0, maxInline);
    if (
      this.activeModel &&
      !inlineModels.some((m) => m.id === this.activeModel.id)
    ) {
      if (inlineModels.length > 0) {
        inlineModels[inlineModels.length - 1] = this.activeModel;
      } else {
        inlineModels.push(this.activeModel);
      }
    }

    inlineModels.forEach((m) => {
      this.dom.modelPillsList.appendChild(
        this._createModelChipButton(null, m, { closeCatalog: false })
      );
    });

    const hiddenCount = Math.max(0, allModels.length - inlineModels.length);
    if (hiddenCount > 0) {
      const moreBtn = document.createElement("button");
      moreBtn.id = "btn-model-catalog";
      moreBtn.type = "button";
      moreBtn.className = "windy-more-btn";
      moreBtn.setAttribute("aria-haspopup", "dialog");
      moreBtn.setAttribute("aria-expanded", this.isModelCatalogOpen ? "true" : "false");
      moreBtn.textContent = `${hiddenCount} more…`;
      moreBtn.title = `Show all ${allModels.length} models`;
      moreBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        this.toggleModelCatalog();
      });
      this.dom.modelPillsList.appendChild(moreBtn);
    }
  }

  _renderModelCatalog() {
    const pop = this.dom.modelCatalogPopover;
    if (!pop) return;
    pop.innerHTML = "";
    const { stdModels, rnModels, rnGroup, oilModels, oilGroup } = this._getOrderedModelsSplit();

    if (stdModels.length > 0) {
      const grid = document.createElement("div");
      grid.className = "windy-catalog-grid";
      stdModels.forEach((m) => {
        grid.appendChild(this._createModelChipButton(null, m, { closeCatalog: true }));
      });
      pop.appendChild(grid);
    }

    if (rnModels.length > 0) {
      if (stdModels.length > 0) {
        const div = document.createElement("div");
        div.className = "windy-catalog-divider";
        pop.appendChild(div);
      }
      const rnGrid = document.createElement("div");
      rnGrid.className = "windy-catalog-grid";
      if (rnGroup) {
        rnGrid.appendChild(this._createRnDemoButton(rnGroup, { closeCatalog: true }));
      }
      rnModels.forEach((m) => {
        rnGrid.appendChild(this._createModelChipButton(rnGroup, m, { closeCatalog: true }));
      });
      pop.appendChild(rnGrid);
    }

    if (oilModels.length > 0) {
      if (stdModels.length > 0 || rnModels.length > 0) {
        const divOil = document.createElement("div");
        divOil.className = "windy-catalog-divider";
        pop.appendChild(divOil);
      }
      const oilGrid = document.createElement("div");
      oilGrid.className = "windy-catalog-grid";
      if (oilGroup) {
        oilGrid.appendChild(this._createOilDemoButton(oilGroup, { closeCatalog: true }));
      }
      oilModels.forEach((m) => {
        oilGrid.appendChild(this._createModelChipButton(oilGroup, m, { closeCatalog: true }));
      });
      pop.appendChild(oilGrid);
    }

    pop.addEventListener("mouseleave", () => {
      this._clearDomainPreview();
    });
  }

  _populateModels(models) {
    if (!this.dom.modelPillsList) return;
    this._clearDomainPreview();
    this._modelGroups = this._groupModelsByFamily(models);
    this._renderedBarModelId = null;
    this._renderedInlineCap = -1;
    this._renderCompactModelBar();
    this._renderModelCatalog();
    this._syncModelSelectorUI();
  }

  _syncModelSelectorUI() {
    if (this.dom.modelTourBtn) {
      this.dom.modelTourBtn.classList.toggle("active", this.tourScope === "standard");
    }
    if (this.dom.modelAutoBtn) {
      this.dom.modelAutoBtn.classList.toggle("active", !this.tourScope && this.autoModelMode);
    }
    if (this.dom.settingTourBtn) {
      this._updateToggleButtonUI(this.dom.settingTourBtn, this.tourScope === "standard");
    }
    if (this.dom.settingRnTourBtn) {
      this._updateToggleButtonUI(this.dom.settingRnTourBtn, this.tourScope === "radionuclide");
    }
    if (this.dom.settingOilTourBtn) {
      this._updateToggleButtonUI(this.dom.settingOilTourBtn, this.tourScope === "oil_spill");
    }
    if (!this.dom.modelPillsList || !this.activeCycle) return;

    const currentTs = this.timeline ? this.timeline.getCurrentTimestep() : null;
    const currentMs = currentTs ? Date.parse(currentTs.valid_time) : Number.NaN;
    const activeId = this.activeModel ? this.activeModel.id : null;

    if (
      activeId !== this._renderedBarModelId ||
      this._getInlineModelCapacity() !== this._renderedInlineCap
    ) {
      this._renderCompactModelBar();
    }

    const trig = document.getElementById("btn-model-catalog");
    if (trig) {
      trig.setAttribute("aria-expanded", this.isModelCatalogOpen ? "true" : "false");
      trig.classList.toggle("open", this.isModelCatalogOpen);
    }

    const containers = [this.dom.modelPillsList, this.dom.modelCatalogPopover].filter(Boolean);
    containers.forEach((root) => {
      root.querySelectorAll(".model-rn-tour-btn").forEach((btn) => {
        btn.classList.toggle("active", this.tourScope === "radionuclide");
      });
      root.querySelectorAll(".model-oil-tour-btn").forEach((btn) => {
        btn.classList.toggle("active", this.tourScope === "oil_spill");
      });

      root.querySelectorAll(".model-res-btn").forEach((btn) => {
        const mid = btn.dataset.modelId;
        const m = this.activeCycle.models.find((item) => item.id === mid);
        const isActive = Boolean(activeId && activeId === mid);
        btn.classList.toggle("active", isActive);

        let outOfRange = false;
        if (m && m.timesteps && m.timesteps.length > 0 && !Number.isNaN(currentMs)) {
          const t0 = Date.parse(m.timesteps[0].valid_time);
          const t1 = Date.parse(m.timesteps[m.timesteps.length - 1].valid_time);
          outOfRange = currentMs < t0 - 1800 * 1000 || currentMs > t1 + 1800 * 1000;
        }
        btn.classList.toggle("out-of-range", outOfRange && !isActive);
      });
    });

    if (this._previewState) {
      this._updatePreviewOverlay();
    }
  }

  _isRnCategory(cat) {
    return cat === "radionuclide" || cat === "rn_stakeholder";
  }

  _isOilCategory(cat) {
    return cat === "oil_spill" || cat === "oil_stakeholder";
  }

  _isOceanCategory(cat) {
    return cat === "ocean";
  }

  _resolvePreferredVariable(vars, preferredVarId, isRnModel, isOilModel = false, isOceanModel = false) {
    if (!Array.isArray(vars) || vars.length === 0) return null;
    const matchesDomainCategory = (cat) => {
      if (isRnModel) return this._isRnCategory(cat);
      if (isOilModel) return this._isOilCategory(cat);
      if (isOceanModel) return this._isOceanCategory(cat);
      return !this._isRnCategory(cat) && !this._isOilCategory(cat) && !this._isOceanCategory(cat);
    };
    const desired =
      preferredVarId ||
      (isRnModel
        ? this._preferredRnVarId
        : isOilModel
        ? this._preferredOilVarId
        : isOceanModel
        ? this._preferredOceanVarId
        : this._preferredAtmoVarId);
    if (desired) {
      const direct = vars.find((v) => v.id === desired && matchesDomainCategory(v.category));
      if (direct) return direct;
      if (!isRnModel && !isOilModel && !isOceanModel) {
        const synonymGroups = [
          ["sconc_dust", "pm25", "pm10", "dust_load", "dod550"],
          ["no2", "nox"],
        ];
        for (const group of synonymGroups) {
          if (group.includes(desired)) {
            for (const candId of group) {
              const found = vars.find((v) => v.id === candId);
              if (found) return found;
            }
          }
        }
      }
    }
    if (this.activeVariable && matchesDomainCategory(this.activeVariable.category)) {
      const currSame = vars.find((v) => v.id === this.activeVariable.id);
      if (currSame) return currSame;
    }
    const fallbacks = isRnModel
      ? ["rn_i131_sfc", "rn_i131_toa", "rn_iaea_screening", "rn_cs137_sfc"]
      : isOilModel
      ? ["oil_thickness_um", "oil_toa_hours", "oil_submerged_ppb", "oil_stranded_gm2"]
      : isOceanModel
      ? ["ocean_current", "ocean_sst", "ocean_ssh", "ocean_sss"]
      : ["wind10m", "pm25", "no2", "sconc_dust"];
    for (const fid of fallbacks) {
      const hit = vars.find((v) => v.id === fid);
      if (hit) return hit;
    }
    return vars[0];
  }

  selectModel(
    modelId,
    {
      fromAuto = false,
      fromTour = false,
      fitView = false,
      fitDurationMs = 1000,
      resetTimelineToStart = false,
      preferredVarId = null,
    } = {}
  ) {
    if (!this.activeCycle || !this.activeCycle.models) return;
    const modelIndex = this.activeCycle.models.findIndex((m) => m.id === modelId);
    const model = modelIndex >= 0 ? this.activeCycle.models[modelIndex] : this.activeCycle.models[0];
    if (!model) return;

    const targetUtc = this.timeline ? this.timeline.getPlayheadIso() : null;
    const wasSameModel = this.activeModel && this.activeModel.id === model.id;

    if (!wasSameModel && this.activeModel) {
      this.scalarLayer.beginModelTransition(fromTour ? 480 : fitView ? 340 : 200);
    }

    this._queuedPlayTimestep = null;
    this.activeModel = model;
    if (!wasSameModel) {
      this._closeRnSitesPopover();
      this._closeOilSitesPopover();
    }
    this.scalarLayer.setDomainOutline(modelIndex > 0);
    this.probe.setModelMeta(model);

    const famKey = this._getModelFamilyMeta(model).key;
    const isOilModel = famKey === "oil_spill";
    const isOceanModel = famKey === "roms";
    if (this.dom.oilParticlesToggleBtn) {
      this.dom.oilParticlesToggleBtn.hidden = !isOilModel;
    }
    if (!isOilModel && this.oilParticlesLayer) {
      this.oilParticlesLayer.clearData();
    }
    if (this.dom.canopyToggleBtn) {
      this.dom.canopyToggleBtn.hidden = !(model.canopy_3d && model.canopy_3d.url);
    }
    if (this.buildingsLayer) {
      this.buildingsLayer.setModel(model);
    }

    const isMicro = famKey !== "roms" && famKey !== "oil_spill" && Number(model.resolution_m) <= 250;
    const map = this.mapEngine.map;
    if (fitView && model.grid) {
      const camExtra =
        isMicro && this.showBuildings3D
          ? { pitch: 50, bearing: -15, duration: fitDurationMs, essential: true }
          : { pitch: 0, bearing: 0, duration: fitDurationMs, essential: true };
      this._fitBoundsSafe(model.grid, camExtra);
      this._autoTilted = isMicro && this.showBuildings3D;
    } else if (map) {
      if (isMicro && this.showBuildings3D) {
        if (map.getPitch() < 25 && map.getZoom() >= 12.5) {
          this._runProgrammaticCamera(() => map.easeTo({ pitch: 50, bearing: -15, duration: 750 }), 900);
        }
        this._autoTilted = true;
      } else if (!isMicro && this._autoTilted) {
        this._runProgrammaticCamera(() => map.easeTo({ pitch: 0, bearing: 0, duration: 650 }), 800);
        this._autoTilted = false;
      }
    }

    const vars = model.variables || [];
    this._populateVariables(vars);

    const isRnModel = famKey === "radionuclide";
    const activeVarObj = this._resolvePreferredVariable(vars, preferredVarId, isRnModel, isOilModel, isOceanModel);
    if (activeVarObj) {
      this.activeVariable = activeVarObj;
      this.probe.setVarConfig(activeVarObj);
      this._updateLegend(activeVarObj);
      this.dom.layerDock.querySelectorAll(".layer-btn").forEach((btn) => {
        btn.classList.toggle("active", btn.dataset.id === activeVarObj.id);
      });
    }

    this.timeline.setTimesteps(model.timesteps || [], false, this.activeCycle.init_time);
    this.timeline.setAutoDefaultSpeed(this._getDefaultSpeedForModel(model));
    if (resetTimelineToStart) {
      this.timeline.goTo(0, false);
    } else if (targetUtc) {
      this.timeline.syncToUtc(targetUtc, false);
    } else {
      this.timeline.goTo(0, false);
    }

    this._syncModelSelectorUI();

    const frameTs = this.timeline.getCurrentTimestep();
    if (frameTs) {
      this.loadTimestep(frameTs);
    }
    this.windParticles.respawnInView();

    if (fromAuto) {
      console.log(`[Dusty Earth] Auto-selected model: ${model.name} (${model.badge})`);
    } else if (fromTour) {
      console.log(`[Dusty Earth] Tour presenting model: ${model.name} (${model.badge})`);
    }
  }

  _isModelVisibleInViewport(model) {
    if (!model || !model.grid || !this.mapEngine.map) return true;
    const b = this.mapEngine.map.getBounds();
    if (!b) return true;
    const center = this.mapEngine.map.getCenter();
    const g = model.grid;

    if (center) {
      if (center.lng >= g.lon_min && center.lng <= g.lon_max && center.lat >= g.lat_min && center.lat <= g.lat_max) {
        return true;
      }
    }

    const vW = b.getEast() - b.getWest();
    const vH = b.getNorth() - b.getSouth();
    const oW = Math.max(0, Math.min(b.getEast(), g.lon_max) - Math.max(b.getWest(), g.lon_min));
    const oH = Math.max(0, Math.min(b.getNorth(), g.lat_max) - Math.max(b.getSouth(), g.lat_min));
    if (oW <= 0 || oH <= 0 || vW <= 0 || vH <= 0) return false;

    const viewFrac = (oW * oH) / (vW * vH);
    const gridArea = Math.max(1e-10, (g.lon_max - g.lon_min) * (g.lat_max - g.lat_min));
    const domFrac = (oW * oH) / gridArea;
    return viewFrac >= 0.28 || domFrac >= 0.65;
  }

  _getModelViewportFraction(model) {
    if (!model || !model.grid || !this.mapEngine.map) return 1.0;
    const b = this.mapEngine.map.getBounds();
    if (!b) return 1.0;
    const g = model.grid;
    const vW = b.getEast() - b.getWest();
    const vH = b.getNorth() - b.getSouth();
    const oW = Math.max(0, Math.min(b.getEast(), g.lon_max) - Math.max(b.getWest(), g.lon_min));
    const oH = Math.max(0, Math.min(b.getNorth(), g.lat_max) - Math.max(b.getSouth(), g.lat_min));
    if (oW <= 0 || oH <= 0 || vW <= 0 || vH <= 0) return 0.0;
    return (oW * oH) / (vW * vH);
  }

  _getViewportDomainFraction(model) {
    if (!model || !model.grid || !this.mapEngine.map) return 1.0;
    const b = this.mapEngine.map.getBounds();
    if (!b) return 1.0;
    const g = model.grid;
    const gW = g.lon_max - g.lon_min;
    const gH = g.lat_max - g.lat_min;
    if (gW <= 0 || gH <= 0) return 1.0;
    const oW = Math.max(0, Math.min(b.getEast(), g.lon_max) - Math.max(b.getWest(), g.lon_min));
    const oH = Math.max(0, Math.min(b.getNorth(), g.lat_max) - Math.max(b.getSouth(), g.lat_min));
    if (oW <= 0 || oH <= 0) return 0.0;
    return Math.min(1.0, (oW * oH) / (gW * gH));
  }

  _evaluateModelFitForUI(model) {
    const map = this.mapEngine && this.mapEngine.map;
    const g = model && model.grid;
    if (!map || !g) {
      return { needsFit: false, fitDurationMs: 1000 };
    }

    const famKey = this._getModelFamilyMeta(model).key;
    const isMicro = famKey !== "roms" && famKey !== "oil_spill" && Number(model.resolution_m) <= 250;
    const targetBearing = isMicro && this.showBuildings3D ? -15 : 0;

    if (typeof map.cameraForBounds === "function") {
      const targetCam = map.cameraForBounds(
        [
          [g.lon_min, g.lat_min],
          [g.lon_max, g.lat_max],
        ],
        { padding: 45, bearing: targetBearing }
      );
      if (targetCam && Number.isFinite(targetCam.zoom) && targetCam.center) {
        const currentZoom = map.getZoom();
        const zoomDelta = Math.abs(currentZoom - targetCam.zoom);
        const fitDurationMs = Math.round(Math.min(1450, Math.max(950, 850 + zoomDelta * 65)));

        if (zoomDelta > 0.65) {
          return { needsFit: true, fitDurationMs };
        }

        const currentCenter = map.getCenter();
        const gW = Math.max(1e-6, g.lon_max - g.lon_min);
        const gH = Math.max(1e-6, g.lat_max - g.lat_min);
        const tLng = typeof targetCam.center.lng === "number" ? targetCam.center.lng : targetCam.center[0];
        const tLat = typeof targetCam.center.lat === "number" ? targetCam.center.lat : targetCam.center[1];
        if (
          currentCenter &&
          Number.isFinite(tLng) &&
          Number.isFinite(tLat) &&
          (Math.abs(currentCenter.lng - tLng) / gW > 0.35 || Math.abs(currentCenter.lat - tLat) / gH > 0.35)
        ) {
          return { needsFit: true, fitDurationMs };
        }

        return { needsFit: false, fitDurationMs };
      }
    }

    const needsFit =
      !this._isModelVisibleInViewport(model) ||
      this._getModelViewportFraction(model) < 0.15 ||
      this._getViewportDomainFraction(model) < 0.55;
    return { needsFit, fitDurationMs: 1000 };
  }

  _formatGridSpacing(dxM) {
    const val = Number(dxM);
    if (!Number.isFinite(val) || val <= 0) return "";
    if (val >= 1000) {
      const km = val / 1000;
      return `${Math.abs(km - Math.round(km)) < 0.08 ? Math.round(km) : km.toFixed(1)} km`;
    }
    return `${Math.round(val)} m`;
  }

  _showDomainPreview(state) {
    if (!state || !Array.isArray(state.models) || state.models.length === 0) {
      this._clearDomainPreview();
      return;
    }
    this._previewState = state;
    this._updatePreviewOverlay();
  }

  _clearDomainPreview() {
    this._previewState = null;
    if (this.scalarLayer && typeof this.scalarLayer.clearPreviewDomains === "function") {
      this.scalarLayer.clearPreviewDomains();
    }
    if (this.dom.domainPreviewOverlay) {
      this.dom.domainPreviewOverlay.innerHTML = "";
    }
    if (this.dom.domainPreviewCard) {
      this.dom.domainPreviewCard.hidden = true;
      this.dom.domainPreviewCard.innerHTML = "";
    }
  }

  _updatePreviewOverlay() {
    const state = this._previewState;
    if (!state) return;

    const models = state.models || [];
    const isMulti = models.length > 1;
    const previewItems = [];

    models.forEach((m) => {
      if (!m || !m.grid) return;
      const g = m.grid;
      const fam = this._getModelFamilyMeta(m);
      previewItems.push({
        gridMeta: g,
        lineColor: fam.color,
        fillColor: isMulti ? "rgba(15, 23, 42, 0.04)" : fam.fill,
        glowColor: fam.glow,
        lineWidth: isMulti ? 1.8 : 2.4,
        glowWidth: isMulti ? 4.5 : 6.5,
      });
    });

    if (this.scalarLayer && typeof this.scalarLayer.setPreviewDomains === "function") {
      this.scalarLayer.setPreviewDomains(previewItems);
    }
    if (this.dom.domainPreviewOverlay) {
      this.dom.domainPreviewOverlay.innerHTML = "";
    }
    if (this.dom.domainPreviewCard) {
      this.dom.domainPreviewCard.hidden = true;
    }
  }

  _isModelTemporallyValid(model, utcIso) {
    if (!model || !model.timesteps || model.timesteps.length === 0) return false;
    if (!utcIso) return true;
    const ms = Date.parse(utcIso);
    if (Number.isNaN(ms)) return true;
    const t0 = Date.parse(model.timesteps[0].valid_time);
    const t1 = Date.parse(model.timesteps[model.timesteps.length - 1].valid_time);
    return ms >= t0 - 1800 * 1000 && ms <= t1 + 1800 * 1000;
  }

  _scheduleAutoModelEval(delayMs = 150) {
    if (this._autoEvalTimer) {
      clearTimeout(this._autoEvalTimer);
    }
    this._autoEvalTimer = setTimeout(() => {
      this._autoEvalTimer = null;
      this._evaluateAutoModel();
    }, delayMs);
  }

  _getAutoCandidateModels() {
    if (!this.activeCycle || !Array.isArray(this.activeCycle.models)) return [];
    const stdModels = this.activeCycle.models.filter((m) => {
      const k = this._getModelFamilyMeta(m).key;
      return k !== "radionuclide" && k !== "oil_spill";
    });
    if (stdModels.length <= 1) return stdModels;

    const activeFam = this.activeModel ? this._getModelFamilyMeta(this.activeModel).key : "wrf";
    let chain;
    if (activeFam === "icon") {
      chain = stdModels.filter((m) => this._getModelFamilyMeta(m).key === "icon");
    } else if (activeFam === "roms") {
      chain = stdModels.filter((m) => this._getModelFamilyMeta(m).key === "roms");
    } else {
      chain = stdModels.filter((m) => {
        const k = this._getModelFamilyMeta(m).key;
        return k === "wrf" || k === "palm" || k === "generic";
      });
    }
    return chain.length > 0 ? chain : stdModels;
  }

  _evaluateAutoModel() {
    this._syncModelSelectorUI();
    if (!this.autoModelMode || !this.activeCycle || !this.activeCycle.models || !this.mapEngine.map) {
      return;
    }
    const activeFamKey = this.activeModel ? this._getModelFamilyMeta(this.activeModel).key : "";
    if (activeFamKey === "radionuclide" || activeFamKey === "oil_spill") {
      return;
    }
    const models = this._getAutoCandidateModels();
    if (models.length <= 1) return;

    const zoom = this.mapEngine.map.getZoom();
    const currentTs = this.timeline ? this.timeline.getCurrentTimestep() : null;
    const targetUtc = currentTs ? currentTs.valid_time : null;
    const currentRes = this.activeModel ? this.activeModel.resolution_m : models[0].resolution_m;

    let chosen = models[0];
    for (let i = models.length - 1; i >= 1; i--) {
      const cand = models[i];
      const alreadyAtOrFiner = currentRes <= cand.resolution_m + 1e-3;
      const minZ = typeof cand.min_auto_zoom === "number" ? cand.min_auto_zoom : 7.0;
      const exitZ = typeof cand.exit_auto_zoom === "number" ? cand.exit_auto_zoom : Math.max(0, minZ - 0.5);
      const threshold = alreadyAtOrFiner ? exitZ : minZ;

      if (zoom >= threshold && this._isModelVisibleInViewport(cand) && this._isModelTemporallyValid(cand, targetUtc)) {
        chosen = cand;
        break;
      }
    }

    if (!this.activeModel || chosen.id !== this.activeModel.id) {
      this.selectModel(chosen.id, { fromAuto: true, fitView: false });
    }
  }

  _populateVariables(variables) {
    this.dom.layerDock.innerHTML = "";
    const icons = {
      pm25: "🔬",
      pm10: "🌫️",
      sconc_dust: "🌪️",
      dust_load: "🌫️",
      dod550: "☀️",
      no2: "🧪",
      nox: "🏭",
      o3: "⚡",
      so2: "🏭",
      co: "💨",
      co2: "🌍",
      ch4: "🔥",
      wind10m: "💨",
      t2m: "🌡️",
      precip_rate: "🌧️",
      precip_acc: "💧",
      cldfra: "☁️",
      swdown: "☀️",
      swnet: "🔆",
      // Stakeholder & IAEA emergency diagnostics
      rn_i131_toa: "⏱️",
      rn_cs137_toa: "⏱️",
      rn_i131_duration: "⏳",
      rn_iaea_screening: "🚨",
      rn_dose_thyroid_child: "🧒",
      rn_dose_effective_7d: "🛡️",
      rn_i131_leafy_oil7: "🥬",
      rn_cs137_leafy_oil7: "🥬",
      rn_i131_tic: "📈",
      rn_cs137_tic: "📈",
      rn_breakeven_release: "⚖️",
      // Physics diagnostics
      rn_i131_sfc: "☢️",
      rn_i131_col: "☢️",
      rn_i131_dep: "⚠️",
      rn_i131_ddep: "⬇️",
      rn_i131_wdep: "🌧️",
      rn_i131_upt: "🧫",
      rn_i131_gas_pct: "💨",
      rn_i131_coarse_pct: "🌪️",
      rn_cs137_sfc: "☢️",
      rn_cs137_col: "☢️",
      rn_cs137_dep: "⚠️",
      rn_cs137_coarse_pct: "🌪️",
      // 3D Oil Spill & ROMS Ocean diagnostics
      oil_toa_hours: "⏱️",
      oil_duration_hours: "⏳",
      oil_submerged_ppb: "💧",
      oil_beached_peak_gm2: "🏖️",
      oil_thickness_um: "🛢️",
      oil_sfc_mass_gm2: "🛢️",
      oil_stranded_gm2: "🏖️",
      oil_viscosity_pas: "🧪",
      ocean_sst: "🌡️",
      ocean_sss: "🧂",
      ocean_ssh: "🌊",
      ocean_current: "🌀",
    };

    const categoryMeta = [
      { key: "oil_stakeholder", label: "🚨 Oil Intake & Arrival", match: (c) => c === "oil_stakeholder" },
      { key: "oil_spill", label: "🛢️ Oil Slick & Fate", match: (c) => c === "oil_spill" },
      { key: "ocean", label: "🌊 Ocean (ROMS)", match: (c) => c === "ocean" },
      { key: "rn_stakeholder", label: "🚨 Emergency & Stakeholder", match: (c) => c === "rn_stakeholder" },
      { key: "radionuclide", label: "☢️ Radionuclide Physics", match: (c) => c === "radionuclide" },
      { key: "particulates", label: "Particulates & Dust", match: (c) => c === "aerosol" || c === "dust" },
      { key: "chemistry", label: "Trace Gases", match: (c) => c === "chemistry" },
      { key: "ghg", label: "GHGs", match: (c) => c === "ghg" },
      { key: "meteo", label: "Meteorology", match: (c) => c === "meteo" },
      { key: "solar", label: "Solar Energy", match: (c) => c === "solar" },
    ];

    if (!this.collapsedCategories) {
      this.collapsedCategories = new Set();
    }

    const createVarButton = (v) => {
      const btn = document.createElement("button");
      btn.className = `layer-btn${this.activeVariable && this.activeVariable.id === v.id ? " active" : ""}`;
      btn.dataset.id = v.id;
      btn.innerHTML = `
        <span style="display:flex;align-items:center;gap:0.4rem;">
          <span class="layer-icon">${icons[v.id] || "📊"}</span>
          <span>${v.short_name || v.name}</span>
        </span>
        <span class="layer-unit">${v.units}</span>
      `;
      btn.addEventListener("click", () => {
        this.disableTourMode("variable-select");
        this.selectVariable(v.id);
      });
      return btn;
    };

    const assignedIds = new Set();
    categoryMeta.forEach((cat) => {
      const groupVars = variables.filter((v) => cat.match(v.category));
      if (groupVars.length === 0) return;

      if (cat.key === "particulates") {
        const order = ["pm25", "pm10", "sconc_dust", "dust_load", "dod550"];
        groupVars.sort((a, b) => {
          const ia = order.indexOf(a.id);
          const ib = order.indexOf(b.id);
          return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
        });
      } else if (cat.key === "ghg") {
        const order = ["co2", "ch4"];
        groupVars.sort((a, b) => {
          const ia = order.indexOf(a.id);
          const ib = order.indexOf(b.id);
          return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
        });
      } else if (cat.key === "rn_stakeholder") {
        const order = [
          "rn_i131_toa",
          "rn_cs137_toa",
          "rn_i131_duration",
          "rn_iaea_screening",
          "rn_dose_thyroid_child",
          "rn_dose_effective_7d",
          "rn_i131_leafy_oil7",
          "rn_cs137_leafy_oil7",
          "rn_i131_tic",
          "rn_cs137_tic",
          "rn_breakeven_release",
        ];
        groupVars.sort((a, b) => {
          const ia = order.indexOf(a.id);
          const ib = order.indexOf(b.id);
          return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
        });
      } else if (cat.key === "ocean") {
        const order = ["ocean_current", "ocean_sst", "ocean_ssh", "ocean_sss"];
        groupVars.sort((a, b) => {
          const ia = order.indexOf(a.id);
          const ib = order.indexOf(b.id);
          return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
        });
      } else if (cat.key === "radionuclide") {
        const order = [
          "rn_i131_sfc",
          "rn_i131_col",
          "rn_i131_dep",
          "rn_i131_ddep",
          "rn_i131_wdep",
          "rn_i131_upt",
          "rn_i131_gas_pct",
          "rn_i131_coarse_pct",
          "rn_cs137_sfc",
          "rn_cs137_col",
          "rn_cs137_dep",
          "rn_cs137_coarse_pct",
        ];
        groupVars.sort((a, b) => {
          const ia = order.indexOf(a.id);
          const ib = order.indexOf(b.id);
          return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
        });
      }

      groupVars.forEach((v) => assignedIds.add(v.id));

      const section = document.createElement("div");
      const isCollapsed = this.collapsedCategories.has(cat.key);
      section.className = `layer-category-group${isCollapsed ? " collapsed" : ""}`;
      section.dataset.category = cat.key;

      const headerBtn = document.createElement("button");
      headerBtn.type = "button";
      headerBtn.className = "layer-category-header";
      headerBtn.innerHTML = `
        <span>${cat.label}</span>
        <span class="layer-category-chevron">&#x25BE;</span>
      `;
      headerBtn.addEventListener("click", () => {
        const nowCollapsed = section.classList.toggle("collapsed");
        if (nowCollapsed) {
          this.collapsedCategories.add(cat.key);
        } else {
          this.collapsedCategories.delete(cat.key);
        }
      });

      const itemsWrap = document.createElement("div");
      itemsWrap.className = "layer-category-items";
      groupVars.forEach((v) => itemsWrap.appendChild(createVarButton(v)));

      section.appendChild(headerBtn);
      section.appendChild(itemsWrap);
      this.dom.layerDock.appendChild(section);
    });

    const remaining = variables.filter((v) => !assignedIds.has(v.id));
    if (remaining.length > 0) {
      const section = document.createElement("div");
      section.className = "layer-category-group";
      const itemsWrap = document.createElement("div");
      itemsWrap.className = "layer-category-items";
      remaining.forEach((v) => itemsWrap.appendChild(createVarButton(v)));
      section.appendChild(itemsWrap);
      this.dom.layerDock.appendChild(section);
    }
  }

  selectVariable(varId) {
    if (!this.activeModel) return;
    const v = this.activeModel.variables.find((item) => item.id === varId);
    if (!v) return;

    const famLow = this._getModelFamilyMeta(this.activeModel).key;
    const isRnModel = famLow === "radionuclide" || this._isRnCategory(v.category);
    const isOilModel = famLow === "oil_spill" || this._isOilCategory(v.category);
    const isOceanModel = famLow === "roms" || this._isOceanCategory(v.category);
    if (isRnModel) {
      this._preferredRnVarId = v.id;
    } else if (isOilModel) {
      this._preferredOilVarId = v.id;
    } else if (isOceanModel) {
      this._preferredOceanVarId = v.id;
    } else {
      this._preferredAtmoVarId = v.id;
    }

    this._queuedPlayTimestep = null;
    this.activeVariable = v;
    this.probe.setVarConfig(v);

    this.dom.layerDock.querySelectorAll(".layer-btn").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.id === varId);
    });

    this._updateLegend(v);

    const currentTimestep = this.timeline.getCurrentTimestep();
    if (currentTimestep) {
      this.loadTimestep(currentTimestep);
    }
  }

  _formatCompactMetric(val) {
    const n = Number(val);
    if (!Number.isFinite(n) || n <= 0) return "0";
    if (n < 0.01 || n >= 1e4) return n.toExponential(1).replace("+", "");
    return n >= 100 ? n.toFixed(0) : n >= 10 ? n.toFixed(1) : n.toFixed(2);
  }

  _closeRnSitesPopover() {
    const pop = document.getElementById("rn-sites-popover");
    if (pop) pop.hidden = true;
    const btn = document.getElementById("btn-rn-sites");
    if (btn) btn.setAttribute("aria-expanded", "false");
  }

  _closeOilSitesPopover() {
    const pop = document.getElementById("oil-sites-popover");
    if (pop) pop.hidden = true;
    const btn = document.getElementById("btn-oil-sites");
    if (btn) btn.setAttribute("aria-expanded", "false");
  }

  _getOilWeatheringAtFrame(meta, frameIdx = null) {
    const wt = meta && meta.weathering_timeseries;
    if (!wt || !Array.isArray(wt.evaporated_pct) || wt.evaporated_pct.length === 0) {
      return null;
    }
    const maxIdx = wt.evaporated_pct.length - 1;
    const idx =
      typeof frameIdx === "number" && frameIdx >= 0
        ? Math.min(maxIdx, frameIdx)
        : this.timeline && typeof this.timeline.currentIndex === "number"
        ? Math.min(maxIdx, Math.max(0, this.timeline.currentIndex))
        : maxIdx;
    return {
      evap: Number(wt.evaporated_pct[idx] ?? 0),
      float: Number(wt.floating_pct[idx] ?? 0),
      subm: Number(wt.submerged_pct[idx] ?? 0),
      strand: Number(wt.stranded_pct[idx] ?? 0),
      emul: Number((wt.emulsion_water_pct && wt.emulsion_water_pct[idx]) ?? 0),
      visc: Number((wt.mean_viscosity_pas && wt.mean_viscosity_pas[idx]) ?? 0),
    };
  }

  _renderOilSitesPopover(meta) {
    const sarDetections = meta && Array.isArray(meta.sar_detections) ? meta.sar_detections : [];
    const receptors = meta && Array.isArray(meta.qatar_receptors) ? meta.qatar_receptors : [];
    if (!this.dom.legendDock || !meta || (receptors.length === 0 && sarDetections.length === 0)) {
      return null;
    }
    let pop = document.getElementById("oil-sites-popover");
    if (!pop) {
      pop = document.createElement("div");
      pop.id = "oil-sites-popover";
      pop.className = "rn-sites-popover";
      pop.setAttribute("role", "dialog");
      pop.setAttribute("aria-label", "Qatar Desalination Intakes & Oil Fate");
      pop.hidden = true;
      this.dom.legendDock.appendChild(pop);
    }

    const w = this._getOilWeatheringAtFrame(meta);
    const pillsHtml = w
      ? `<div class="oil-budget-pills">
          <span class="oil-budget-pill">Evap <b>${w.evap.toFixed(1)}%</b></span>
          <span class="oil-budget-pill">Float <b>${w.float.toFixed(1)}%</b></span>
          <span class="oil-budget-pill">Subm 2–12m <b>${w.subm.toFixed(1)}%</b></span>
          <span class="oil-budget-pill">Beached <b>${w.strand.toFixed(1)}%</b></span>
          <span class="oil-budget-pill">Mousse H₂O <b>${w.emul.toFixed(0)}%</b></span>
          <span class="oil-budget-pill">Visc <b>${this._formatCompactMetric(w.visc)}</b> Pa·s</span>
        </div>`
      : "";

    const sarSectionHtml =
      sarDetections.length > 0
        ? `<div class="rn-sites-table-wrap" style="max-height: 170px; margin-bottom: 8px;">
            <table class="rn-sites-table">
              <thead>
                <tr>
                  <th>Sentinel-1 Slick</th>
                  <th>Detected UTC</th>
                  <th>Area km²</th>
                  <th>Conf</th>
                  <th>Attribution / Oil</th>
                </tr>
              </thead>
              <tbody>
                ${sarDetections
                  .map((d) => {
                    const tsTxt = String(d.slick_timestamp || "").slice(5, 16).replace("T", " ") + "Z";
                    const confPct = `${Math.round(Number(d.machine_confidence || 0) * 100)}%`;
                    const btBadge = Array.isArray(d.backtrack_track) && d.backtrack_track.length >= 2 ? " ↩24h" : "";
                    return `<tr class="rn-site-row" data-lat="${d.centroid_lat}" data-lon="${d.centroid_lon}" data-zoom="9.8" title="Zoom to SAR slick #${this._escapeHtml(String(d.slick_id))}">
                      <td class="rn-site-name">#${this._escapeHtml(String(d.slick_id))}${btBadge}</td>
                      <td class="rn-num">${this._escapeHtml(tsTxt)}</td>
                      <td class="rn-num">${Number(d.area_km2 || 0).toFixed(2)}</td>
                      <td class="rn-num">${confPct}</td>
                      <td>${this._escapeHtml(d.attribution_label || d.oil_type || "")}</td>
                    </tr>`;
                  })
                  .join("")}
              </tbody>
            </table>
          </div>`
        : "";

    const rowsHtml = receptors
      .map((s) => {
        const toaTxt = s.toa_h != null ? `T+${s.toa_h}h` : "None";
        const thTxt = s.peak_thickness_um > 0 ? this._formatCompactMetric(s.peak_thickness_um) : "0";
        const sbTxt = s.peak_submerged_ppb > 0 ? this._formatCompactMetric(s.peak_submerged_ppb) : "0";
        const stTxt = s.peak_stranded_gm2 > 0 ? this._formatCompactMetric(s.peak_stranded_gm2) : "0";
        const risk = String(s.risk_band || "none").toLowerCase();
        const badgeCls =
          risk === "critical"
            ? "rn-band-act"
            : risk === "boom_skim"
            ? "rn-band-prepare"
            : risk === "intake_watch"
            ? "rn-band-monitor"
            : risk === "sheen"
            ? "rn-band-detectable"
            : "rn-band-none";
        const riskLabel =
          risk === "critical"
            ? "CRITICAL"
            : risk === "boom_skim"
            ? "Boom/Skim"
            : risk === "intake_watch"
            ? "Intake Watch"
            : risk === "sheen"
            ? "Sheen"
            : "Clear";
        return `<tr class="rn-site-row" data-lat="${s.lat}" data-lon="${s.lon}" title="Center map on ${this._escapeHtml(s.site)}">
          <td class="rn-site-name">${this._escapeHtml(s.site)}</td>
          <td class="rn-num">${toaTxt}</td>
          <td class="rn-num">${thTxt}</td>
          <td class="rn-num">${sbTxt}</td>
          <td class="rn-num">${stTxt}</td>
          <td><span class="rn-band-badge ${badgeCls}">${riskLabel}</span></td>
        </tr>`;
      })
      .join("");

    const modeTxt =
      meta.mode === "live_sar"
        ? `${sarDetections.length} Sentinel-1 SAR slick(s) · ${Number(meta.volume_m3 || 0).toFixed(0)} m³ est.`
        : meta.backtrack
        ? "Backward SAR Backtrack"
        : `${meta.volume_m3 || "?"} m³ / ${meta.duration_hours || "?"} h`;
    pop.innerHTML = `
      <div class="rn-sites-head">
        <div>
          <div class="rn-sites-title">🛢️ Qatar Desalination &amp; Coast · ${this._escapeHtml(meta.scenario_name || meta.scenario_id)}</div>
          <div class="rn-sites-sub">${this._escapeHtml(meta.oil_type || "")} · ${this._escapeHtml(modeTxt)}</div>
        </div>
        <button type="button" id="btn-oil-sites-close" class="rn-sites-close" aria-label="Close">&times;</button>
      </div>
      ${pillsHtml}
      ${sarSectionHtml}
      <div class="rn-sites-table-wrap">
        <table class="rn-sites-table">
          <thead>
            <tr>
              <th>Receptor / Intake</th>
              <th>TOA</th>
              <th>Peak µm</th>
              <th>2–12m ppb</th>
              <th>Beach g/m²</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
        </table>
      </div>
    `;

    const closeBtn = pop.querySelector("#btn-oil-sites-close");
    if (closeBtn) {
      closeBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        this._closeOilSitesPopover();
      });
    }
    pop.querySelectorAll(".rn-site-row").forEach((tr) => {
      tr.addEventListener("click", () => {
        const la = Number(tr.dataset.lat);
        const lo = Number(tr.dataset.lon);
        const targetZoom = tr.dataset.zoom ? Number(tr.dataset.zoom) : 9.2;
        if (this.mapEngine && this.mapEngine.map && Number.isFinite(la) && Number.isFinite(lo)) {
          this.disableTourMode("oil-site-focus");
          this._runProgrammaticCamera(() => {
            this.mapEngine.map.easeTo({
              center: [lo, la],
              zoom: Math.max(this.mapEngine.map.getZoom(), Number.isFinite(targetZoom) ? targetZoom : 9.2),
              duration: 700,
            });
          }, 900);
        }
      });
    });
    return pop;
  }

  _syncOilWeatheringSummary(frameIdx = null) {
    const oilEl = document.getElementById("legend-oil-summary");
    const meta = this.activeModel && this.activeModel.oil_meta;
    if (!oilEl || !meta) return;
    const textEl = oilEl.querySelector(".legend-rn-text");
    const w = this._getOilWeatheringAtFrame(meta, frameIdx);
    const arr = meta.first_qatar_arrival;
    const arrStr = arr ? `Qatar ${arr.site.split(" ")[0]} T+${arr.arrival_h}h` : "Offshore";
    if (textEl && w) {
      textEl.textContent = `${arrStr} · Evap ${w.evap.toFixed(0)}% · Float ${w.float.toFixed(0)}% · Subm ${w.subm.toFixed(0)}%`;
    }
    const pop = document.getElementById("oil-sites-popover");
    if (pop && !pop.hidden) {
      this._renderOilSitesPopover(meta);
    }
  }

  _renderRnSitesPopover(meta) {
    if (!this.dom.legendDock || !meta || !meta.stakeholder || !Array.isArray(meta.stakeholder.qatar_sites)) {
      return null;
    }
    let pop = document.getElementById("rn-sites-popover");
    if (!pop) {
      pop = document.createElement("div");
      pop.id = "rn-sites-popover";
      pop.className = "rn-sites-popover";
      pop.setAttribute("role", "dialog");
      pop.setAttribute("aria-label", "Qatar Receptor Stakeholder Summary");
      pop.hidden = true;
      this.dom.legendDock.appendChild(pop);
    }

    const st = meta.stakeholder;
    const plantLabel = meta.plant_name || meta.plant_id || "Scenario";
    const sites = st.qatar_sites;
    const rising = Array.isArray(st.rising_sites) ? st.rising_sites : [];
    const assessed = st.assessed_release_bq || {};
    const iRelTxt = assessed.I131 ? this._formatCompactMetric(assessed.I131) : "—";
    const cRelTxt = assessed.Cs137 ? this._formatCompactMetric(assessed.Cs137) : "—";

    const rowsHtml = sites
      .map((s) => {
        const toaTxt = s.i131_arrival_h != null ? `T+${s.i131_arrival_h}h` : "No arrival";
        const peakTxt = s.i131_peak_bq_m3 > 0 ? this._formatCompactMetric(s.i131_peak_bq_m3) : "0";
        const thyTxt = s.thyroid_child_msv > 0 ? this._formatCompactMetric(s.thyroid_child_msv) : "0";
        const effTxt = s.effective_7d_adult_msv > 0 ? this._formatCompactMetric(s.effective_7d_adult_msv) : "0";
        const band = String(s.iaea_band || "none").toLowerCase();
        const bandLabel =
          band === "act"
            ? "ACT"
            : band === "prepare"
            ? "Prepare"
            : band === "monitor"
            ? "Monitor"
            : band === "detectable"
            ? "Detect."
            : "None";
        const riseMark = s.i131_rising_at_end
          ? '<span class="rn-rise-mark" title="Concentration still rising at forecast end">↑</span>'
          : "";
        return `<tr class="rn-site-row" data-lat="${s.lat}" data-lon="${s.lon}" title="Center map on ${this._escapeHtml(s.site)}">
          <td class="rn-site-name">${this._escapeHtml(s.site)}${riseMark}</td>
          <td class="rn-num">${toaTxt}</td>
          <td class="rn-num">${peakTxt}</td>
          <td class="rn-num">${thyTxt}</td>
          <td class="rn-num">${effTxt}</td>
          <td><span class="rn-band-badge rn-band-${this._escapeHtml(band)}">${bandLabel}</span></td>
        </tr>`;
      })
      .join("");

    const warnHtml =
      rising.length > 0
        ? `<div class="rn-sites-warn">Note: I-131 rising at forecast end at ${this._escapeHtml(rising.join(", "))} (exposure/dose lower bound).</div>`
        : "";

    pop.innerHTML = `
      <div class="rn-sites-head">
        <div>
          <div class="rn-sites-title">☢️ Qatar Receptors · ${this._escapeHtml(plantLabel)}</div>
          <div class="rn-sites-sub">Assessed release: I-131 ${iRelTxt} Bq · Cs-137 ${cRelTxt} Bq (screening only)</div>
        </div>
        <button type="button" id="btn-rn-sites-close" class="rn-sites-close" aria-label="Close">&times;</button>
      </div>
      <div class="rn-sites-table-wrap">
        <table class="rn-sites-table">
          <thead>
            <tr>
              <th>Site</th>
              <th>I-131 TOA</th>
              <th>Peak Bq/m³</th>
              <th>Thy (1y) mSv</th>
              <th>Eff (7d) mSv</th>
              <th>IAEA</th>
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
        </table>
      </div>
      ${warnHtml}
    `;

    const closeBtn = pop.querySelector("#btn-rn-sites-close");
    if (closeBtn) {
      closeBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        this._closeRnSitesPopover();
      });
    }
    pop.querySelectorAll(".rn-site-row").forEach((tr) => {
      tr.addEventListener("click", () => {
        const la = Number(tr.dataset.lat);
        const lo = Number(tr.dataset.lon);
        if (this.mapEngine && this.mapEngine.map && Number.isFinite(la) && Number.isFinite(lo)) {
          this.disableTourMode("rn-site-focus");
          this._runProgrammaticCamera(() => {
            this.mapEngine.map.easeTo({
              center: [lo, la],
              zoom: Math.max(this.mapEngine.map.getZoom(), 7.8),
              duration: 700,
            });
          }, 900);
        }
      });
    });
    return pop;
  }

  _updateLegend(v) {
    const formatTick = (val) => {
      if (v.log_scale && val > 0 && (val < 0.01 || val >= 1e4)) {
        return val.toExponential(0).replace("+", "");
      }
      return String(val);
    };
    this.dom.legendTitle.textContent = v.short_name || v.name;
    this.dom.legendUnits.textContent = v.is_static
      ? v.log_scale
        ? `[${v.units}, log₁₀ summary]`
        : `[${v.units}, cycle summary]`
      : v.log_scale
      ? `[${v.units}, log₁₀]`
      : `[${v.units}]`;
    this.dom.legendMin.textContent = `${formatTick(v.vmin)} ${v.units}`;
    this.dom.legendMax.textContent = `${formatTick(v.vmax)} ${v.units}`;

    if (v.colormap && v.colormap.length > 0) {
      const parts = v.colormap.map((s) => {
        const [r, g, b, a] = s.color;
        const alpha = (a / 255).toFixed(2);
        return `rgba(${r}, ${g}, ${b}, ${alpha}) ${(s.stop * 100).toFixed(0)}%`;
      });
      this.dom.legendGradient.style.background = `linear-gradient(to right, ${parts.join(", ")})`;
    }

    if (this.dom.legendDock) {
      let rnEl = document.getElementById("legend-rn-summary");
      const meta = this.activeModel && this.activeModel.radionuclide_meta;
      if (meta && meta.nuclides) {
        if (!rnEl) {
          rnEl = document.createElement("div");
          rnEl.id = "legend-rn-summary";
          rnEl.className = "legend-rn-summary";
          this.dom.legendDock.appendChild(rnEl);
        }
        const st = meta.stakeholder;
        if (st && Array.isArray(st.qatar_sites) && st.qatar_sites.length > 0) {
          const firstArr = st.first_qatar_arrival;
          const firstTxt = firstArr
            ? `First Qatar: ${firstArr.site} (T+${firstArr.arrival_h}h)`
            : "No Qatar arrival in window";
          const worst = st.worst_qatar_site || {};
          const worstBand = worst.iaea_band && worst.iaea_band !== "none" ? ` · IAEA: ${worst.iaea_band.toUpperCase()}` : "";
          rnEl.innerHTML = `
            <span class="legend-rn-text">${this._escapeHtml(firstTxt + worstBand)}</span>
            <button type="button" id="btn-rn-sites" class="rn-sites-btn" aria-expanded="false">Qatar Sites (${st.qatar_sites.length}) ▾</button>
          `;
          this._renderRnSitesPopover(meta);
          const sitesBtn = rnEl.querySelector("#btn-rn-sites");
          if (sitesBtn) {
            sitesBtn.addEventListener("click", (e) => {
              e.stopPropagation();
              const pop = document.getElementById("rn-sites-popover");
              if (!pop) return;
              const willOpen = pop.hidden;
              pop.hidden = !willOpen;
              sitesBtn.setAttribute("aria-expanded", willOpen ? "true" : "false");
            });
          }
        } else {
          const i131 = meta.nuclides.I131 || {};
          const arrTxt = i131.doha_arrival_hour != null ? `T+${i131.doha_arrival_hour}h` : "none (0 Bq/m³)";
          const peakVal = Number(i131.doha_sfc_peak_bq_m3 || 0);
          const peakTxt = peakVal > 0 ? peakVal.toExponential(1) : "0";
          rnEl.textContent = `Hypothetical (${meta.plant_name || meta.plant_id}) · Doha I-131 arrival: ${arrTxt} · peak: ${peakTxt} Bq/m³`;
          this._closeRnSitesPopover();
        }
        rnEl.style.display = "flex";
      } else {
        if (rnEl) rnEl.style.display = "none";
        this._closeRnSitesPopover();
      }

      let oilEl = document.getElementById("legend-oil-summary");
      const oilMeta = this.activeModel && this.activeModel.oil_meta;
      if (oilMeta) {
        if (!oilEl) {
          oilEl = document.createElement("div");
          oilEl.id = "legend-oil-summary";
          oilEl.className = "legend-rn-summary";
          this.dom.legendDock.appendChild(oilEl);
        }
        const nSites = Array.isArray(oilMeta.qatar_receptors) ? oilMeta.qatar_receptors.length : 0;
        const sarList = Array.isArray(oilMeta.sar_detections) ? oilMeta.sar_detections : [];
        const isLiveSar = oilMeta.mode === "live_sar";
        const arr = oilMeta.first_qatar_arrival;
        const arrStr = arr ? `Qatar ${arr.site.split(" ")[0]} T+${arr.arrival_h}h` : "Offshore";
        const w = this._getOilWeatheringAtFrame(oilMeta);
        const budTxt = w
          ? `${arrStr} · Evap ${w.evap.toFixed(0)}% · Float ${w.float.toFixed(0)}% · Subm ${w.subm.toFixed(0)}%`
          : `${oilMeta.scenario_name || oilMeta.scenario_id}`;
        const summaryTxt = isLiveSar ? `🛰️ ${sarList.length} S1 SAR slicks · ${budTxt}` : budTxt;
        const hasPopover = nSites > 0 || sarList.length > 0;
        const btnLabel = isLiveSar
          ? `SAR & Intakes (${sarList.length}/${nSites}) ▾`
          : `Qatar Intakes (${nSites}) ▾`;
        oilEl.innerHTML = `
          <span class="legend-rn-text">${this._escapeHtml(summaryTxt)}</span>
          ${
            hasPopover
              ? `<button type="button" id="btn-oil-sites" class="oil-sites-btn" aria-expanded="false">${this._escapeHtml(btnLabel)}</button>`
              : ""
          }
        `;
        if (hasPopover) {
          this._renderOilSitesPopover(oilMeta);
          const oilBtn = oilEl.querySelector("#btn-oil-sites");
          if (oilBtn) {
            oilBtn.addEventListener("click", (e) => {
              e.stopPropagation();
              const pop = document.getElementById("oil-sites-popover");
              if (!pop) return;
              const willOpen = pop.hidden;
              pop.hidden = !willOpen;
              oilBtn.setAttribute("aria-expanded", willOpen ? "true" : "false");
            });
          }
        } else {
          this._closeOilSitesPopover();
        }
        oilEl.style.display = "flex";
      } else {
        if (oilEl) oilEl.style.display = "none";
        this._closeOilSitesPopover();
      }
    }
  }

  _getStreamlineField(timestep, model = this.activeModel) {
    if (!timestep || !timestep.files) return null;
    const famKey = model ? this._getModelFamilyMeta(model).key : "";
    const oc = timestep.files["ocean_current"];
    const wf = timestep.files["wind10m"];
    if (famKey === "roms" && oc && oc.u && oc.v) {
      return { entry: oc, vectorMode: "ocean" };
    }
    if (wf && wf.u && wf.v) {
      return { entry: wf, vectorMode: "wind" };
    }
    if (oc && oc.u && oc.v) {
      return { entry: oc, vectorMode: "ocean" };
    }
    return null;
  }

  _isTimestepCached(timestep) {
    if (!timestep || !this.activeVariable || !this.scalarLayer) return false;
    const varFiles = timestep.files && timestep.files[this.activeVariable.id];
    if (varFiles && varFiles.scalar && !this.scalarLayer.cache.has(varFiles.scalar)) {
      return false;
    }
    if (this.showWindOverlay && this.windParticles) {
      const sf = this._getStreamlineField(timestep, this.activeModel);
      if (sf) {
        if (!this.windParticles.cache.has(sf.entry.u) || !this.windParticles.cache.has(sf.entry.v)) {
          return false;
        }
      }
    }
    return true;
  }

  async loadTimestep(timestep) {
    if (!timestep || !this.activeModel || !this.activeVariable) return;

    const isPlaying = Boolean(this.timeline && this.timeline.isPlaying);
    const isCached = this._isTimestepCached(timestep);
    if (isPlaying && !isCached && this._renderInFlight) {
      this._queuedPlayTimestep = timestep;
      return;
    }

    this._queuedPlayTimestep = null;
    const ticket = ++this._timestepTicket;
    return this._renderTimestepNow(timestep, ticket);
  }

  async _renderTimestepNow(timestep, ticket) {
    this._renderInFlight = true;
    try {
      const gridMeta = this.activeModel.grid;
      const activeVar = this.activeVariable;
      const varFiles = timestep.files[activeVar.id];
      const streamline = this.showWindOverlay ? this._getStreamlineField(timestep, this.activeModel) : null;

      if (varFiles && varFiles.scalar) {
        try {
          await this.scalarLayer.loadBuffer(varFiles.scalar, varFiles);
          if (ticket !== this._timestepTicket) return;
          await this.scalarLayer.setField(varFiles, gridMeta, activeVar);
        } catch (err) {
          if (ticket !== this._timestepTicket) return;
          console.warn("[Dusty Earth] Failed to load scalar frame:", err);
        }
      } else {
        this.scalarLayer.clear();
      }

      if (ticket !== this._timestepTicket) return;

      if (this.oilParticlesLayer) {
        const famKey = String(this.activeModel.model_family || "").toLowerCase();
        const opEntry = famKey === "oil_spill" ? timestep.files && timestep.files["oil_particles"] : null;
        const sarUrl =
          famKey === "oil_spill"
            ? this.activeModel.sar_polygons_url || (this.activeModel.oil_meta && this.activeModel.oil_meta.sar_polygons_url) || null
            : null;
        if (famKey === "oil_spill" && ((opEntry && opEntry.bin) || sarUrl)) {
          try {
            await this.oilParticlesLayer.setFrame(
              opEntry || null,
              this.activeModel.oil_meta,
              sarUrl,
              timestep.valid_time
            );
            if (ticket !== this._timestepTicket) return;
          } catch (err) {
            if (ticket !== this._timestepTicket) return;
            console.warn("[Dusty Earth] Failed to load oil particle frame:", err);
          }
        } else {
          this.oilParticlesLayer.clearData();
        }
      }
      if (this.activeModel && this.activeModel.oil_meta) {
        this._syncOilWeatheringSummary(this.timeline ? this.timeline.currentIndex : null);
      }

      const isHighFreqPlay = Boolean(
        this.timeline &&
        this.timeline.isPlaying &&
        this.timeline.getStepIntervalSeconds() <= 120
      );
      const nowMs = performance.now();
      const allowWindTick = !isHighFreqPlay || (nowMs - (this._lastWindUpdateMs || 0) >= 90);

      if (this.showWindOverlay && allowWindTick) {
        if (streamline) {
          const wf = streamline.entry;
          try {
            await Promise.all([
              this.windParticles.loadBuffer(wf.u, wf, "u"),
              this.windParticles.loadBuffer(wf.v, wf, "v"),
            ]);
            if (ticket !== this._timestepTicket) return;
            this._lastWindUpdateMs = performance.now();
            await this.windParticles.setWindField(wf, gridMeta, streamline.vectorMode);
          } catch (err) {
            if (ticket !== this._timestepTicket) return;
            console.warn("[Dusty Earth] Failed to load streamline vector field:", err);
          }
        } else {
          this.windParticles.stop();
          this.windParticles.clear();
        }
      }

      if (ticket === this._timestepTicket) {
        this._preloadUpcomingFrames();
      }
    } finally {
      if (ticket === this._timestepTicket) {
        this._renderInFlight = false;
        const queued = this._queuedPlayTimestep;
        if (queued && this.activeModel && this.activeVariable) {
          this._queuedPlayTimestep = null;
          const nextTicket = ++this._timestepTicket;
          void this._renderTimestepNow(queued, nextTicket);
        }
      }
    }
  }

  _preloadUpcomingFrames() {
    if (!this.timeline || !this.timeline.timesteps || !this.activeVariable || !this.activeModel) return;
    const timesteps = this.timeline.timesteps;
    if (timesteps.length <= 1) return;

    const activeFetches =
      (this.scalarLayer.inFlight ? this.scalarLayer.inFlight.size : 0) +
      (this.windParticles && this.windParticles.inFlight ? this.windParticles.inFlight.size : 0);
    if (activeFetches >= 4) return;

    const curr = this.timeline.currentIndex;
    const grid = this.activeModel.grid || {};
    const cells = (grid.nx || 0) * (grid.ny || 0);
    const dtSec = Math.max(1, this.timeline.getStepIntervalSeconds());
    const stride = this.timeline.isPlaying
      ? Math.max(1, Math.round((this.timeline.getEffectiveSimSecondsPerRealSec() * 0.045) / dtSec))
      : 1;
    const lookahead = cells > 1_000_000 ? 3 : 6;

    for (let k = 1; k <= lookahead; k++) {
      const idx = (curr + k * stride) % timesteps.length;
      const ts = timesteps[idx];
      const vf = ts.files[this.activeVariable.id];
      if (vf && vf.scalar) {
        this.scalarLayer.loadBuffer(vf.scalar, vf).catch(() => {});
      }
      const opf = ts.files["oil_particles"];
      if (opf && opf.bin && this.oilParticlesLayer) {
        this.oilParticlesLayer.loadBuffer(opf.bin).catch(() => {});
      }
      if (k <= 3 && this.showWindOverlay) {
        const sf = this._getStreamlineField(ts, this.activeModel);
        if (sf) {
          this.windParticles.loadBuffer(sf.entry.u, sf.entry, "u").catch(() => {});
          this.windParticles.loadBuffer(sf.entry.v, sf.entry, "v").catch(() => {});
        }
      }
    }

    if (this.tourScope && curr >= Math.floor(timesteps.length * 0.85)) {
      const playlist = this._getTourPlaylist(this.tourScope);
      const cIdx = playlist.findIndex((m) => m.id === this.activeModel.id);
      if (cIdx >= 0 && playlist.length > 1) {
        const nextModel = playlist[(cIdx + 1) % playlist.length];
        const key = `${this.tourScope}:${nextModel.id}`;
        if (this._preloadedNextTourKey !== key && nextModel.timesteps && nextModel.timesteps.length > 0) {
          this._preloadedNextTourKey = key;
          const nextTs0 = nextModel.timesteps[0];
          const nextFamKey = this._getModelFamilyMeta(nextModel).key;
          const nextVar = this._resolvePreferredVariable(
            nextModel.variables || [],
            null,
            nextFamKey === "radionuclide",
            nextFamKey === "oil_spill",
            nextFamKey === "roms"
          );
          if (nextTs0 && nextTs0.files) {
            const nvf = nextVar ? nextTs0.files[nextVar.id] : null;
            if (nvf && nvf.scalar) {
              this.scalarLayer.loadBuffer(nvf.scalar, nvf).catch(() => {});
            }
            const nopf = nextTs0.files["oil_particles"];
            if (nopf && nopf.bin && this.oilParticlesLayer) {
              this.oilParticlesLayer.loadBuffer(nopf.bin).catch(() => {});
            }
            const nsf = this._getStreamlineField(nextTs0, nextModel);
            if (this.showWindOverlay && nsf) {
              this.windParticles.loadBuffer(nsf.entry.u, nsf.entry, "u").catch(() => {});
              this.windParticles.loadBuffer(nsf.entry.v, nsf.entry, "v").catch(() => {});
            }
          }
        }
      }
    }
  }

  _bindEvents() {
    this.dom.cycleSelect.addEventListener("change", (e) => {
      this._urlPinnedCycleId = null;
      this.disableTourMode("cycle-select");
      this.selectCycle(e.target.value, { tourScope: null });
    });

    if (this.dom.modelTourBtn) {
      this.dom.modelTourBtn.addEventListener("click", () => {
        this.closeModelCatalog();
        if (this.tourScope === "standard") {
          this.disableTourMode("tour-btn");
        } else {
          this.enableTourMode("standard", { restartFromFirst: false });
        }
      });
      const showTourPreview = () => {
        if (this.isModelCatalogOpen || !this.activeCycle || !this.activeCycle.models) return;
        this._showDomainPreview({
          mode: "tour",
          models: this._getTourPlaylist("standard"),
        });
      };
      this.dom.modelTourBtn.addEventListener("mouseenter", showTourPreview);
      this.dom.modelTourBtn.addEventListener("focus", showTourPreview);
    }

    if (this.dom.modelAutoBtn) {
      this.dom.modelAutoBtn.addEventListener("click", () => {
        this.closeModelCatalog();
        this.disableTourMode("auto-btn");
        this.autoModelMode = true;
        this._syncModelSelectorUI();
        this._evaluateAutoModel();
      });
      const showAutoPreview = () => {
        if (this.isModelCatalogOpen || !this.activeCycle || !this.activeCycle.models) return;
        this._showDomainPreview({
          mode: "auto",
          models: this._getAutoCandidateModels(),
        });
      };
      this.dom.modelAutoBtn.addEventListener("mouseenter", showAutoPreview);
      this.dom.modelAutoBtn.addEventListener("focus", showAutoPreview);
    }

    if (this.dom.modelSelectorBar) {
      this.dom.modelSelectorBar.addEventListener("mouseleave", () => {
        if (!this.isModelCatalogOpen) this._clearDomainPreview();
      });
      this.dom.modelSelectorBar.addEventListener("focusout", (e) => {
        if (!this.isModelCatalogOpen && (!e.relatedTarget || !this.dom.modelSelectorBar.contains(e.relatedTarget))) {
          this._clearDomainPreview();
        }
      });
    }

    document.addEventListener("pointerdown", (e) => {
      if (this.isModelCatalogOpen && this.dom.modelSelectorWrap && !this.dom.modelSelectorWrap.contains(e.target)) {
        this.closeModelCatalog();
      }
      const rnPop = document.getElementById("rn-sites-popover");
      const rnBtn = document.getElementById("btn-rn-sites");
      if (
        rnPop &&
        !rnPop.hidden &&
        !rnPop.contains(e.target) &&
        (!rnBtn || !rnBtn.contains(e.target))
      ) {
        this._closeRnSitesPopover();
      }
      const oilPop = document.getElementById("oil-sites-popover");
      const oilBtn = document.getElementById("btn-oil-sites");
      if (
        oilPop &&
        !oilPop.hidden &&
        !oilPop.contains(e.target) &&
        (!oilBtn || !oilBtn.contains(e.target))
      ) {
        this._closeOilSitesPopover();
      }
    });

    let resizeTimer = null;
    window.addEventListener("resize", () => {
      if (resizeTimer) clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => {
        resizeTimer = null;
        if (this._getInlineModelCapacity() !== this._renderedInlineCap && this._modelGroups.length > 0) {
          this._renderCompactModelBar();
          this._syncModelSelectorUI();
        }
      }, 60);
    });

    this.dom.windToggleBtn.addEventListener("click", () => {
      this.showWindOverlay = !this.showWindOverlay;
      this._updateToggleButtonUI(this.dom.windToggleBtn, this.showWindOverlay);
      this.windParticles.setVisible(this.showWindOverlay);
      if (this.showWindOverlay && this.activeModel) {
        const currentTimestep = this.timeline.getCurrentTimestep();
        const sf = this._getStreamlineField(currentTimestep, this.activeModel);
        if (sf) {
          this.windParticles.setWindField(sf.entry, this.activeModel.grid, sf.vectorMode);
        }
      }
    });

    if (this.dom.oilParticlesToggleBtn) {
      this.dom.oilParticlesToggleBtn.addEventListener("click", () => {
        this.showOilParticles = !this.showOilParticles;
        this._updateToggleButtonUI(this.dom.oilParticlesToggleBtn, this.showOilParticles);
        if (this.oilParticlesLayer) {
          this.oilParticlesLayer.setVisible(this.showOilParticles);
        }
      });
    }

    if (this.dom.buildingsToggleBtn) {
      this.dom.buildingsToggleBtn.addEventListener("click", () => {
        this.showBuildings3D = !this.showBuildings3D;
        this._updateToggleButtonUI(this.dom.buildingsToggleBtn, this.showBuildings3D);
        if (this.buildingsLayer) {
          this.buildingsLayer.setBuildingsVisible(this.showBuildings3D);
        }
        const map = this.mapEngine.map;
        if (map) {
          if (this.showBuildings3D && map.getZoom() >= 12.5 && map.getPitch() < 20) {
            this._runProgrammaticCamera(() => map.easeTo({ pitch: 50, bearing: -15, duration: 650 }), 800);
            this._autoTilted = true;
          } else if (!this.showBuildings3D && map.getPitch() > 0) {
            this._runProgrammaticCamera(() => map.easeTo({ pitch: 0, bearing: 0, duration: 550 }), 700);
            this._autoTilted = false;
          }
        }
      });
    }

    if (this.dom.canopyToggleBtn) {
      this.dom.canopyToggleBtn.addEventListener("click", () => {
        this.showCanopy3D = !this.showCanopy3D;
        this._updateToggleButtonUI(this.dom.canopyToggleBtn, this.showCanopy3D);
        if (this.buildingsLayer) {
          this.buildingsLayer.setCanopyVisible(this.showCanopy3D);
        }
      });
    }

    this.dom.settingsBtn.addEventListener("click", () => {
      this.dom.settingsPanel.classList.toggle("open");
    });
    this.dom.settingsClose.addEventListener("click", () => {
      this.dom.settingsPanel.classList.remove("open");
    });

    if (this.dom.settingTourBtn) {
      this.dom.settingTourBtn.addEventListener("click", () => {
        if (this.tourScope === "standard") {
          this.disableTourMode("settings-tour");
        } else {
          this.enableTourMode("standard", { restartFromFirst: false });
        }
      });
    }

    if (this.dom.settingRnTourBtn) {
      this.dom.settingRnTourBtn.addEventListener("click", () => {
        if (this.tourScope === "radionuclide") {
          this.disableTourMode("settings-rn-tour");
        } else {
          this.enableTourMode("radionuclide", { restartFromFirst: false });
        }
      });
    }

    if (this.dom.settingOilTourBtn) {
      this.dom.settingOilTourBtn.addEventListener("click", () => {
        if (this.tourScope === "oil_spill") {
          this.disableTourMode("settings-oil-tour");
        } else {
          this.enableTourMode("oil_spill", { restartFromFirst: false });
        }
      });
    }

    if (this.dom.settingTourIdleSelect) {
      this.dom.settingTourIdleSelect.addEventListener("change", (e) => {
        this.setTourIdleTimeout(Number(e.target.value));
      });
    }

    ["pointerdown", "keydown", "touchstart", "click"].forEach((evtName) => {
      window.addEventListener(evtName, () => this._recordUserActivity(true), { capture: true, passive: true });
    });
    ["input", "change"].forEach((evtName) => {
      document.addEventListener(evtName, () => this._recordUserActivity(true), { capture: true, passive: true });
    });
    ["wheel", "touchmove"].forEach((evtName) => {
      window.addEventListener(evtName, () => this._recordUserActivity(false), { capture: true, passive: true });
    });
    window.addEventListener(
      "pointermove",
      (e) => {
        if (!this._lastPointerPos) {
          this._lastPointerPos = { x: e.clientX, y: e.clientY };
          return;
        }
        const dx = e.clientX - this._lastPointerPos.x;
        const dy = e.clientY - this._lastPointerPos.y;
        if (Math.hypot(dx, dy) >= 4) {
          this._lastPointerPos = { x: e.clientX, y: e.clientY };
          this._recordUserActivity(false);
        }
      },
      { capture: true, passive: true }
    );
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible" && this._pendingIdleTourResume) {
        this._onIdleTourTimeout();
      }
    });

    this.dom.particleCountSlider.addEventListener("input", (e) => {
      const val = Number(e.target.value);
      this.dom.particleCountVal.textContent = String(val);
      this.windParticles.setDensity(val);
    });

    this.dom.particleSpeedSlider.addEventListener("input", (e) => {
      const val = Number(e.target.value);
      this.dom.particleSpeedVal.textContent = `${val}x`;
      this.windParticles.setSpeed(val * 0.00035);
    });

    if (this.dom.fieldOpacitySlider) {
      this.dom.fieldOpacitySlider.addEventListener("input", (e) => {
        const val = Number(e.target.value);
        if (this.dom.fieldOpacityVal) {
          this.dom.fieldOpacityVal.textContent = `${Math.round(val * 100)}%`;
        }
        if (this.scalarLayer) {
          this.scalarLayer.setOpacity(val);
        }
      });
    }

    if (this.dom.bldgOpacitySlider) {
      this.dom.bldgOpacitySlider.addEventListener("input", (e) => {
        const val = Number(e.target.value);
        if (this.dom.bldgOpacityVal) {
          this.dom.bldgOpacityVal.textContent = `${Math.round(val * 100)}%`;
        }
        if (this.buildingsLayer) {
          this.buildingsLayer.setBuildingOpacity(val);
        }
      });
    }

    if (this.dom.labelsToggleBtn) {
      this.dom.labelsToggleBtn.addEventListener("click", () => {
        this.showMapLabels = !this.showMapLabels;
        this._updateToggleButtonUI(this.dom.labelsToggleBtn, this.showMapLabels);
        if (this.mapEngine) {
          this.mapEngine.setLabelsVisible(this.showMapLabels);
        }
      });
    }

    const openModal = () => this.openModelInfoModal();
    const closeModal = () => this.closeModelInfoModal();

    if (this.dom.modelInfoBtn) {
      this.dom.modelInfoBtn.addEventListener("click", openModal);
    }
    [this.dom.attrLeadTrigger, this.dom.attrInfoTrigger].forEach((trigger) => {
      if (!trigger) return;
      trigger.addEventListener("click", openModal);
      trigger.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          openModal();
        }
      });
    });
    if (this.dom.modelInfoClose) {
      this.dom.modelInfoClose.addEventListener("click", closeModal);
    }
    if (this.dom.modelInfoBackdrop) {
      this.dom.modelInfoBackdrop.addEventListener("click", (e) => {
        if (e.target === this.dom.modelInfoBackdrop) {
          closeModal();
        }
      });
    }
    if (this.dom.copyCitationBtn) {
      this.dom.copyCitationBtn.addEventListener("click", () => this.copyCitation());
    }

    window.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        if (this.buildingsLayer && this.buildingsLayer.popup) {
          e.preventDefault();
          this.buildingsLayer.closePopup();
          return;
        }
        if (this.dom.modelInfoBackdrop && this.dom.modelInfoBackdrop.classList.contains("open")) {
          e.preventDefault();
          this.closeModelInfoModal();
          return;
        }
        if (this.dom.settingsPanel && this.dom.settingsPanel.classList.contains("open")) {
          e.preventDefault();
          this.dom.settingsPanel.classList.remove("open");
          return;
        }
        const rnPop = document.getElementById("rn-sites-popover");
        if (rnPop && !rnPop.hidden) {
          e.preventDefault();
          this._closeRnSitesPopover();
          return;
        }
        const oilPop = document.getElementById("oil-sites-popover");
        if (oilPop && !oilPop.hidden) {
          e.preventDefault();
          this._closeOilSitesPopover();
          return;
        }
        if (this.isModelCatalogOpen) {
          e.preventDefault();
          this.closeModelCatalog();
          return;
        }
        if (this.timeline && this.timeline.isSpeedPopoverOpen) {
          e.preventDefault();
          this.timeline.closeSpeedPopover();
          return;
        }
      }

      if (document.activeElement && document.activeElement.tagName === "INPUT") return;

      const dtSec = this.timeline ? this.timeline.getStepIntervalSeconds() : 3600;
      const hourStepCount = e.shiftKey && dtSec < 3600 ? Math.max(1, Math.round(3600 / dtSec)) : 1;

      switch (e.key) {
        case " ":
        case "Spacebar":
          e.preventDefault();
          if (
            document.activeElement &&
            document.activeElement.tagName === "BUTTON" &&
            document.activeElement !== this.dom.playBtn
          ) {
            document.activeElement.blur();
          }
          if (this.tourScope) this.disableTourMode("hotkey-space");
          this.timeline.togglePlay();
          break;
        case "ArrowLeft":
          e.preventDefault();
          if (this.tourScope) this.disableTourMode("hotkey-arrow-left");
          this.timeline.pause();
          this.timeline.step(-hourStepCount);
          break;
        case "ArrowRight":
          e.preventDefault();
          if (this.tourScope) this.disableTourMode("hotkey-arrow-right");
          this.timeline.pause();
          this.timeline.step(hourStepCount);
          break;
        case "ArrowUp":
          e.preventDefault();
          this.disableTourMode("variable-key");
          this._switchVariableOffset(-1);
          break;
        case "ArrowDown":
          e.preventDefault();
          this.disableTourMode("variable-key");
          this._switchVariableOffset(1);
          break;
        case "Home":
          e.preventDefault();
          if (this.tourScope) this.disableTourMode("hotkey-home");
          this.timeline.first();
          break;
        case "End":
          e.preventDefault();
          if (this.tourScope) this.disableTourMode("hotkey-end");
          this.timeline.last();
          break;
        case "w":
        case "W":
          e.preventDefault();
          this.dom.windToggleBtn.click();
          break;
        case "o":
        case "O":
          if (this.dom.oilParticlesToggleBtn && !this.dom.oilParticlesToggleBtn.hidden) {
            e.preventDefault();
            this.dom.oilParticlesToggleBtn.click();
          }
          break;
        case "b":
        case "B":
          if (this.dom.buildingsToggleBtn) {
            e.preventDefault();
            this.dom.buildingsToggleBtn.click();
          }
          break;
        case "t":
        case "T":
          if (this.dom.canopyToggleBtn && !this.dom.canopyToggleBtn.hidden) {
            e.preventDefault();
            this.dom.canopyToggleBtn.click();
          }
          break;
        case "l":
        case "L":
          e.preventDefault();
          if (this.tourScope) this.disableTourMode("hotkey-loop");
          this.timeline.toggleLoopMode();
          break;
        case "p":
        case "P":
          e.preventDefault();
          if (this.tourScope) {
            this.disableTourMode("hotkey-p");
          } else {
            this.enableTourMode("standard", { restartFromFirst: false });
          }
          break;
        case "m":
        case "M":
          if (this.dom.labelsToggleBtn) {
            e.preventDefault();
            this.dom.labelsToggleBtn.click();
          }
          break;
        case "[":
          e.preventDefault();
          if (this.timeline) this.timeline.stepSpeed(-1, { fromUser: true });
          break;
        case "]":
          e.preventDefault();
          if (this.timeline) this.timeline.stepSpeed(1, { fromUser: true });
          break;
        case "i":
        case "I":
          e.preventDefault();
          this.toggleModelInfoModal();
          break;
        case "3":
          if (!e.ctrlKey && !e.metaKey && !e.altKey && this.dom.open3dBtn) {
            e.preventDefault();
            window.location.href = this.dom.open3dBtn.href;
          }
          break;
      }
    });
  }

  openModelInfoModal() {
    if (!this.dom.modelInfoBackdrop) return;
    this.dom.modelInfoBackdrop.classList.add("open");
    this.dom.modelInfoBackdrop.setAttribute("aria-hidden", "false");
  }

  closeModelInfoModal() {
    if (!this.dom.modelInfoBackdrop) return;
    this.dom.modelInfoBackdrop.classList.remove("open");
    this.dom.modelInfoBackdrop.setAttribute("aria-hidden", "true");
  }

  toggleModelInfoModal() {
    if (!this.dom.modelInfoBackdrop) return;
    if (this.dom.modelInfoBackdrop.classList.contains("open")) {
      this.closeModelInfoModal();
    } else {
      this.openModelInfoModal();
    }
  }

  async copyCitation() {
    if (!this.dom.citationText || !this.dom.copyCitationBtn) return;
    const text = this.dom.citationText.textContent.trim();
    const btn = this.dom.copyCitationBtn;

    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
      } else {
        const ta = document.createElement("textarea");
        ta.value = text;
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        document.execCommand("copy");
        document.body.removeChild(ta);
      }
      btn.textContent = "Copied!";
      btn.classList.add("copied");
      if (this._copyTimeout) clearTimeout(this._copyTimeout);
      this._copyTimeout = setTimeout(() => {
        btn.textContent = "Copy Citation";
        btn.classList.remove("copied");
      }, 2000);
    } catch (err) {
      console.warn("[Dusty Earth] Clipboard copy failed:", err);
    }
  }

  _switchVariableOffset(offset) {
    if (!this.activeModel || !this.activeModel.variables) return;
    const vars = this.activeModel.variables;
    const currIdx = vars.findIndex((v) => v.id === this.activeVariable.id);
    const nextIdx = (currIdx + offset + vars.length) % vars.length;
    this.selectVariable(vars[nextIdx].id);
  }
}

window.addEventListener("DOMContentLoaded", () => {
  const app = new DustyApp();
  window.dustyApp = app;
  app.init().catch((err) => console.error("Initialization failed:", err));
});
