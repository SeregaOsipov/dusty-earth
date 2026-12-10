/**
 * Interactive Lagrangian Super-Particle Cloud Overlay for Dusty Earth (OpenOil / OpenDrift).
 * Renders discrete oil parcels over MapLibre GL JS colored by physical state:
 *   0 = floating surface slick (dark crude core + amber rim)
 *   1 = submerged water-column droplets (glowing cyan-blue, 2-12 m intake depth)
 *   2 = stranded shoreline oil (crimson coastal marker)
 */

export class OilParticlesLayer {
  constructor(canvas, mapEngine) {
    this.canvas = canvas;
    this.ctx = canvas ? canvas.getContext("2d") : null;
    this.mapEngine = mapEngine;

    this.visible = true;
    this.currentData = null; // Float32Array [lon, lat, depth_m, state, mass_kg (, origin_marker)] * N
    this.stride = 5;
    this.sourceCoords = null; // { lon, lat, label }
    this.sarGeojson = null;
    this.sarSlicksByMarker = new Map();
    this.currentValidTimeMs = null;
    this.cache = new Map();
    this.inFlight = new Map();
    this._sarCache = new Map();
    this.maxCacheEntries = 180;
  }

  setVisible(visible) {
    this.visible = Boolean(visible);
    if (!this.visible) {
      this.clear();
    } else {
      this.render();
    }
  }

  setSourceMeta(oilMeta) {
    this.sarSlicksByMarker.clear();
    if (oilMeta && Array.isArray(oilMeta.sar_detections)) {
      oilMeta.sar_detections.forEach((d) => {
        if (d && Number.isFinite(Number(d.origin_marker))) {
          this.sarSlicksByMarker.set(Number(d.origin_marker), d);
        }
      });
    }
    if (
      oilMeta &&
      oilMeta.mode !== "live_sar" &&
      Number.isFinite(Number(oilMeta.source_lon)) &&
      Number.isFinite(Number(oilMeta.source_lat))
    ) {
      this.sourceCoords = {
        lon: Number(oilMeta.source_lon),
        lat: Number(oilMeta.source_lat),
        label: oilMeta.scenario_name || oilMeta.scenario_id || "Spill Source",
      };
    } else {
      this.sourceCoords = null;
    }
  }

  clearData() {
    this.currentData = null;
    this.sourceCoords = null;
    this.sarGeojson = null;
    this.sarSlicksByMarker.clear();
    this.currentValidTimeMs = null;
    this.clear();
  }

  async loadSarPolygons(url) {
    if (!url) return null;
    if (this._sarCache.has(url)) {
      return this._sarCache.get(url);
    }
    const res = await fetch(url);
    if (!res.ok) {
      throw new Error(`Failed to fetch SAR polygons GeoJSON: ${res.status} (${url})`);
    }
    const fc = await res.json();
    this._sarCache.set(url, fc);
    return fc;
  }

  clear() {
    if (!this.ctx || !this.canvas) return;
    this.ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
  }

  async loadBuffer(url) {
    if (!url) return null;
    if (this.cache.has(url)) {
      const hit = this.cache.get(url);
      this.cache.delete(url);
      this.cache.set(url, hit);
      return hit;
    }
    if (this.inFlight.has(url)) {
      return this.inFlight.get(url);
    }

    const promise = (async () => {
      const res = await fetch(url);
      if (!res.ok) {
        throw new Error(`Failed to fetch oil particle frame: ${res.status} (${url})`);
      }
      const buf = await res.arrayBuffer();
      const f32 = new Float32Array(buf);
      while (this.cache.size >= this.maxCacheEntries) {
        const oldest = this.cache.keys().next().value;
        if (oldest === undefined) break;
        this.cache.delete(oldest);
      }
      this.cache.set(url, f32);
      return f32;
    })().finally(() => {
      this.inFlight.delete(url);
    });

    this.inFlight.set(url, promise);
    return promise;
  }

  async setFrame(particleEntry, oilMeta = null, sarPolygonsUrl = null, validTimeIso = null) {
    this.setSourceMeta(oilMeta);
    this.currentValidTimeMs = validTimeIso ? Date.parse(validTimeIso) : null;

    if (sarPolygonsUrl) {
      try {
        this.sarGeojson = await this.loadSarPolygons(sarPolygonsUrl);
        if (this.sarGeojson && Array.isArray(this.sarGeojson.features)) {
          this.sarGeojson.features.forEach((feat) => {
            const props = feat && feat.properties;
            if (props && Number.isFinite(Number(props.origin_marker))) {
              const om = Number(props.origin_marker);
              const existing = this.sarSlicksByMarker.get(om) || {};
              this.sarSlicksByMarker.set(om, { ...props, ...existing });
            }
          });
        }
      } catch (err) {
        console.warn("[Dusty Earth] Failed loading SAR polygons GeoJSON:", err);
        this.sarGeojson = null;
      }
    } else {
      this.sarGeojson = null;
    }

    if (!particleEntry || !particleEntry.bin) {
      this.currentData = null;
      this.render();
      return;
    }
    this.stride = Number(particleEntry.stride) || 5;
    this.currentData = await this.loadBuffer(particleEntry.bin);
    this.render();
  }

  _drawRingPath(ctx, ring) {
    if (!Array.isArray(ring) || ring.length < 3) return false;
    let moved = false;
    for (let i = 0; i < ring.length; i++) {
      const coord = ring[i];
      if (!coord || coord.length < 2) continue;
      const pt = this.mapEngine.project(Number(coord[0]), Number(coord[1]));
      if (!moved) {
        ctx.moveTo(pt.x, pt.y);
        moved = true;
      } else {
        ctx.lineTo(pt.x, pt.y);
      }
    }
    if (moved) ctx.closePath();
    return moved;
  }

  _renderSarPolygons(ctx) {
    if (!this.sarGeojson || !Array.isArray(this.sarGeojson.features)) return;
    const zoom = typeof this.mapEngine.map.getZoom === "function" ? this.mapEngine.map.getZoom() : 7.0;

    for (const feat of this.sarGeojson.features) {
      if (!feat || !feat.geometry) continue;
      const props = feat.properties || {};
      const geom = feat.geometry;
      const rings = [];
      if (geom.type === "Polygon" && Array.isArray(geom.coordinates)) {
        if (geom.coordinates[0]) rings.push(geom.coordinates[0]);
      } else if (geom.type === "MultiPolygon" && Array.isArray(geom.coordinates)) {
        for (const poly of geom.coordinates) {
          if (Array.isArray(poly) && poly[0]) rings.push(poly[0]);
        }
      }
      if (rings.length === 0) continue;

      const tsMs = props.slick_timestamp ? Date.parse(props.slick_timestamp) : NaN;
      const isActive =
        !Number.isFinite(tsMs) ||
        !Number.isFinite(this.currentValidTimeMs) ||
        tsMs <= this.currentValidTimeMs + 1800 * 1000;

      ctx.save();
      if (isActive) {
        ctx.strokeStyle = "rgba(56, 189, 248, 0.92)";
        ctx.fillStyle = "rgba(56, 189, 248, 0.14)";
        ctx.lineWidth = 1.5;
      } else {
        ctx.strokeStyle = "rgba(148, 163, 184, 0.48)";
        ctx.fillStyle = "rgba(148, 163, 184, 0.05)";
        ctx.lineWidth = 1.0;
        ctx.setLineDash([3, 3]);
      }

      ctx.beginPath();
      let drewAny = false;
      for (const ring of rings) {
        if (this._drawRingPath(ctx, ring)) drewAny = true;
      }
      if (drewAny) {
        ctx.fill();
        ctx.stroke();
      }
      ctx.restore();

      const om = props.origin_marker;
      const metaRec = om != null ? this.sarSlicksByMarker.get(Number(om)) : null;
      const bt = (props.backtrack_track && Array.isArray(props.backtrack_track) ? props.backtrack_track : null) ||
        (metaRec && Array.isArray(metaRec.backtrack_track) ? metaRec.backtrack_track : null);

      if (bt && bt.length >= 2) {
        ctx.save();
        ctx.strokeStyle = "rgba(244, 114, 182, 0.88)";
        ctx.lineWidth = 1.4;
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        bt.forEach((p, idx) => {
          const pt = this.mapEngine.project(Number(p.lon), Number(p.lat));
          if (idx === 0) ctx.moveTo(pt.x, pt.y);
          else ctx.lineTo(pt.x, pt.y);
        });
        ctx.stroke();
        const originPt = this.mapEngine.project(Number(bt[bt.length - 1].lon), Number(bt[bt.length - 1].lat));
        ctx.setLineDash([]);
        ctx.fillStyle = "rgba(244, 114, 182, 0.92)";
        ctx.beginPath();
        ctx.arc(originPt.x, originPt.y, 3.0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      if (zoom >= 7.2 && Number.isFinite(Number(props.centroid_lon)) && Number.isFinite(Number(props.centroid_lat))) {
        const cPt = this.mapEngine.project(Number(props.centroid_lon), Number(props.centroid_lat));
        if (cPt.x >= 0 && cPt.y >= 0 && cPt.x <= window.innerWidth && cPt.y <= window.innerHeight) {
          ctx.save();
          ctx.font = "600 10px ui-monospace, SFMono-Regular, Menlo, monospace";
          ctx.fillStyle = isActive ? "rgba(224, 242, 254, 0.95)" : "rgba(148, 163, 184, 0.75)";
          ctx.strokeStyle = "rgba(15, 23, 42, 0.85)";
          ctx.lineWidth = 2.5;
          const lbl = `#${props.slick_id || ""}`;
          ctx.strokeText(lbl, cPt.x + 6, cPt.y - 4);
          ctx.fillText(lbl, cPt.x + 6, cPt.y - 4);
          ctx.restore();
        }
      }
    }
  }

  _pointInRing(lon, lat, ring) {
    if (!Array.isArray(ring) || ring.length < 3) return false;
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const xi = Number(ring[i][0]);
      const yi = Number(ring[i][1]);
      const xj = Number(ring[j][0]);
      const yj = Number(ring[j][1]);
      const intersect = (yi > lat) !== (yj > lat) && lon < ((xj - xi) * (lat - yi)) / (yj - yi + 1e-18) + xi;
      if (intersect) inside = !inside;
    }
    return inside;
  }

  sampleSarPolygonAt(lon, lat) {
    if (!this.visible || !this.sarGeojson || !Array.isArray(this.sarGeojson.features)) {
      return null;
    }
    for (const feat of this.sarGeojson.features) {
      if (!feat || !feat.geometry) continue;
      const g = feat.geometry;
      let hit = false;
      if (g.type === "Polygon" && Array.isArray(g.coordinates) && g.coordinates[0]) {
        hit = this._pointInRing(lon, lat, g.coordinates[0]);
      } else if (g.type === "MultiPolygon" && Array.isArray(g.coordinates)) {
        for (const poly of g.coordinates) {
          if (Array.isArray(poly) && poly[0] && this._pointInRing(lon, lat, poly[0])) {
            hit = true;
            break;
          }
        }
      }
      if (hit) {
        const props = feat.properties || {};
        const om = props.origin_marker;
        const det = om != null ? this.sarSlicksByMarker.get(Number(om)) : null;
        return det ? { ...props, ...det } : props;
      }
    }
    return null;
  }

  render() {
    if (!this.ctx || !this.canvas || !this.mapEngine || !this.mapEngine.map) return;
    this.clear();
    if (!this.visible) return;

    const ctx = this.ctx;
    this._renderSarPolygons(ctx);
    const data = this.currentData;
    const stride = this.stride || 5;

    if (data && data.length >= stride) {
      const n = Math.floor(data.length / stride);
      const floatingPts = [];
      const submergedPts = [];
      const strandedPts = [];

      for (let i = 0; i < n; i++) {
        const off = i * stride;
        const lon = data[off];
        const lat = data[off + 1];
        const state = Math.round(data[off + 3]);
        const massKg = data[off + 4];
        if (!Number.isFinite(lon) || !Number.isFinite(lat)) continue;

        const pt = this.mapEngine.project(lon, lat);
        if (
          pt.x < -12 ||
          pt.y < -12 ||
          pt.x > window.innerWidth + 12 ||
          pt.y > window.innerHeight + 12
        ) {
          continue;
        }
        const r = Math.max(2.0, Math.min(4.6, 1.8 + 0.55 * Math.log10(Math.max(1.0, massKg))));
        if (state === 1) {
          submergedPts.push(pt.x, pt.y, r);
        } else if (state === 2) {
          strandedPts.push(pt.x, pt.y, r + 0.4);
        } else if (state === 0) {
          floatingPts.push(pt.x, pt.y, r);
        }
      }

      // 1. Submerged entrained water-column droplets (2-12 m)
      if (submergedPts.length > 0) {
        ctx.fillStyle = "rgba(34, 211, 238, 0.58)";
        ctx.strokeStyle = "rgba(186, 230, 253, 0.85)";
        ctx.lineWidth = 0.85;
        for (let i = 0; i < submergedPts.length; i += 3) {
          ctx.beginPath();
          ctx.arc(submergedPts[i], submergedPts[i + 1], submergedPts[i + 2], 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        }
      }

      // 2. Floating surface slick super-particles
      if (floatingPts.length > 0) {
        ctx.fillStyle = "rgba(24, 24, 27, 0.88)";
        ctx.strokeStyle = "rgba(245, 158, 11, 0.92)";
        ctx.lineWidth = 1.05;
        for (let i = 0; i < floatingPts.length; i += 3) {
          ctx.beginPath();
          ctx.arc(floatingPts[i], floatingPts[i + 1], floatingPts[i + 2], 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        }
      }

      // 3. Stranded coastal oil parcels
      if (strandedPts.length > 0) {
        ctx.fillStyle = "rgba(244, 63, 94, 0.92)";
        ctx.strokeStyle = "rgba(255, 241, 242, 0.88)";
        ctx.lineWidth = 0.9;
        for (let i = 0; i < strandedPts.length; i += 3) {
          const x = strandedPts[i];
          const y = strandedPts[i + 1];
          const d = strandedPts[i + 2];
          ctx.beginPath();
          ctx.moveTo(x, y - d);
          ctx.lineTo(x + d, y);
          ctx.lineTo(x, y + d);
          ctx.lineTo(x - d, y);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
        }
      }
    }

    // Source origin reticle
    if (this.sourceCoords) {
      const sPt = this.mapEngine.project(this.sourceCoords.lon, this.sourceCoords.lat);
      if (
        sPt.x >= -20 &&
        sPt.y >= -20 &&
        sPt.x <= window.innerWidth + 20 &&
        sPt.y <= window.innerHeight + 20
      ) {
        ctx.save();
        ctx.strokeStyle = "#fbbf24";
        ctx.fillStyle = "rgba(217, 119, 6, 0.35)";
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.arc(sPt.x, sPt.y, 7, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(sPt.x - 10, sPt.y);
        ctx.lineTo(sPt.x + 10, sPt.y);
        ctx.moveTo(sPt.x, sPt.y - 10);
        ctx.lineTo(sPt.x, sPt.y + 10);
        ctx.stroke();
        ctx.restore();
      }
    }
  }

  sampleNearest(lon, lat, maxPixelRadius = 14) {
    if (!this.visible || !this.currentData || !this.mapEngine || !this.mapEngine.map) {
      return null;
    }
    const cursorPt = this.mapEngine.project(lon, lat);
    const data = this.currentData;
    const stride = this.stride || 5;
    const n = Math.floor(data.length / stride);
    let best = null;
    let bestD2 = maxPixelRadius * maxPixelRadius;

    for (let i = 0; i < n; i++) {
      const off = i * stride;
      const pLon = data[off];
      const pLat = data[off + 1];
      if (!Number.isFinite(pLon) || !Number.isFinite(pLat)) continue;
      if (Math.abs(pLon - lon) > 0.25 || Math.abs(pLat - lat) > 0.25) continue;
      const pt = this.mapEngine.project(pLon, pLat);
      const dx = pt.x - cursorPt.x;
      const dy = pt.y - cursorPt.y;
      const d2 = dx * dx + dy * dy;
      if (d2 <= bestD2) {
        bestD2 = d2;
        const originMarker = stride >= 6 ? Math.round(data[off + 5]) : null;
        best = {
          depth_m: data[off + 2],
          state: Math.round(data[off + 3]),
          mass_kg: data[off + 4],
          origin_marker: originMarker,
          sar_slick: originMarker !== null ? this.sarSlicksByMarker.get(originMarker) || null : null,
          distPx: Math.sqrt(d2),
        };
      }
    }
    return best;
  }
}
