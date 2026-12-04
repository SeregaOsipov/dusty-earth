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
    this.currentData = null; // Float32Array [lon, lat, depth_m, state, mass_kg] * N
    this.stride = 5;
    this.sourceCoords = null; // { lon, lat, label }
    this.cache = new Map();
    this.inFlight = new Map();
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
    if (
      oilMeta &&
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
    this.clear();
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

  async setFrame(particleEntry, oilMeta = null) {
    this.setSourceMeta(oilMeta);
    if (!particleEntry || !particleEntry.bin) {
      this.currentData = null;
      this.clear();
      return;
    }
    this.stride = Number(particleEntry.stride) || 5;
    this.currentData = await this.loadBuffer(particleEntry.bin);
    this.render();
  }

  render() {
    if (!this.ctx || !this.canvas || !this.mapEngine || !this.mapEngine.map) return;
    this.clear();
    if (!this.visible) return;

    const ctx = this.ctx;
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
        best = {
          depth_m: data[off + 2],
          state: Math.round(data[off + 3]),
          mass_kg: data[off + 4],
          distPx: Math.sqrt(d2),
        };
      }
    }
    return best;
  }
}
