/**
 * Timeline & Animation Transport Controller for Dusty Earth.
 * Supports sub-hourly (e.g., 15-min WRF, 1-min PALM-4U) and hourly model outputs
 * with UTC valid-time matching across resolution switches.
 */

const DAYS_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MIN_SPEED_HPS = 0.25;
const MAX_SPEED_HPS = 12.0;
const SPEED_STEPS = [0.25, 0.5, 1, 1.5, 2, 3, 4, 6, 8, 12];

export class TimelineController {
  constructor(domElements) {
    this.dom = domElements;
    this.timesteps = [];
    this.timestepEpochMs = [];
    this.initTime = null;
    this.currentIndex = 0;
    this.playheadMs = 0;
    this.isPlaying = false;
    this.simHoursPerSec = 6.0; // Constant physical speed across 1h / 15m / 10m / 1m cadences
    this.fps = this.simHoursPerSec;
    this.userPinnedSpeed = false;
    this.loopMode = "repeat"; // "repeat" | "bounce"
    this.bounceDir = 1;
    this.tourModeActive = false;
    this.useLocalTime = true; // Qatar AST (UTC+3); click valid clock to toggle UTC
    this.isSpeedPopoverOpen = false;
    this._lastSpeedWheelMs = 0;
    this._lastTicksWidthBucket = -1;

    this.timerId = null;
    this.lastTickTime = 0;
    this.onFrameChangeCallbacks = [];
    this.onSequenceEndCallbacks = [];
    this.onUserTransportCallbacks = [];

    this._bindEvents();
  }

  setTimesteps(timesteps, preserveIndex = true, initTime = null) {
    this.timesteps = timesteps || [];
    this.initTime = initTime || (this.timesteps[0] ? this.timesteps[0].valid_time : null);
    const baseDate = this.initTime ? this._parseUtcDate(this.initTime) : null;
    const baseMs = baseDate ? baseDate.getTime() : 0;
    this.timestepEpochMs = this.timesteps.map((ts, idx) => {
      const d = this._parseUtcDate(ts && ts.valid_time);
      if (d) return d.getTime();
      const leadSec = ts && typeof ts.lead_seconds === "number" ? ts.lead_seconds : idx * 3600;
      return baseMs + leadSec * 1000;
    });

    if (!preserveIndex || this.currentIndex >= this.timesteps.length) {
      this.currentIndex = 0;
      this.bounceDir = 1;
    }
    this.playheadMs = this.timestepEpochMs[this.currentIndex] ?? 0;

    const maxIdx = Math.max(0, this.timesteps.length - 1);
    this.dom.slider.min = 0;
    this.dom.slider.max = maxIdx;
    this.dom.slider.value = this.currentIndex;

    this._updateStepButtonTitles();
    this._updateSpeedLabel();
    this._buildTicks();
    this.updateUI();
  }

  getStepIntervalSeconds() {
    if (this.timestepEpochMs.length < 2) return 3600;
    const deltas = [];
    for (let i = 1; i < Math.min(this.timestepEpochMs.length, 10); i++) {
      const diff = (this.timestepEpochMs[i] - this.timestepEpochMs[i - 1]) / 1000;
      if (diff > 0) deltas.push(diff);
    }
    if (deltas.length === 0) return 3600;
    deltas.sort((a, b) => a - b);
    return Math.round(deltas[Math.floor(deltas.length / 2)]);
  }

  getTotalSpanSeconds() {
    if (this.timestepEpochMs.length < 2) return 0;
    return Math.max(
      0,
      (this.timestepEpochMs[this.timestepEpochMs.length - 1] - this.timestepEpochMs[0]) / 1000
    );
  }

  getEffectiveSimSecondsPerRealSec() {
    const base = this.simHoursPerSec * 3600;
    const totalSpanSec = this.getTotalSpanSeconds();
    if (totalSpanSec > 0 && totalSpanSec < 1800) {
      const dtSec = Math.max(1, this.getStepIntervalSeconds());
      return Math.min(base, Math.max(dtSec, totalSpanSec / 2.5) * (this.simHoursPerSec / 3.0));
    }
    return base;
  }

  _formatIntervalLabel(dtSec) {
    if (dtSec >= 3600 && dtSec % 3600 === 0) {
      return `${dtSec / 3600}h`;
    }
    if (dtSec >= 60) {
      return `${Math.round(dtSec / 60)}m`;
    }
    return `${dtSec}s`;
  }

  _updateStepButtonTitles() {
    const stepLabel = this._formatIntervalLabel(this.getStepIntervalSeconds());
    if (this.dom.prevBtn) {
      this.dom.prevBtn.title = `Step -${stepLabel} (Left Arrow | Shift: -1h)`;
    }
    if (this.dom.nextBtn) {
      this.dom.nextBtn.title = `Step +${stepLabel} (Right Arrow | Shift: +1h)`;
    }
  }

  _hoursToSliderPos(hoursPerSec) {
    const h = Math.max(MIN_SPEED_HPS, Math.min(MAX_SPEED_HPS, Number(hoursPerSec) || 6.0));
    const norm = Math.log(h / MIN_SPEED_HPS) / Math.log(MAX_SPEED_HPS / MIN_SPEED_HPS);
    return Math.round(100 * Math.max(0, Math.min(1, norm)));
  }

  _sliderPosToHours(pos) {
    const p = Math.max(0, Math.min(100, Number(pos) || 0));
    const raw = MIN_SPEED_HPS * Math.pow(MAX_SPEED_HPS / MIN_SPEED_HPS, p / 100);
    const snapped =
      raw < 1.0
        ? Math.round(raw * 20) / 20
        : raw < 4.0
        ? Math.round(raw * 4) / 4
        : Math.round(raw * 2) / 2;
    return Math.max(MIN_SPEED_HPS, Math.min(MAX_SPEED_HPS, snapped));
  }

  _formatHoursRate(hoursPerSec) {
    const h = Number(hoursPerSec);
    if (Math.abs(h - Math.round(h)) < 1e-6) {
      return `${Math.round(h)}h/s`;
    }
    return `${Number(h.toFixed(2))}h/s`;
  }

  stepSpeed(dir, { fromUser = true } = {}) {
    const cur = this.simHoursPerSec;
    if (dir < 0) {
      for (let i = SPEED_STEPS.length - 1; i >= 0; i--) {
        if (SPEED_STEPS[i] < cur - 0.05) {
          this.setSpeedHoursPerSec(SPEED_STEPS[i], { fromUser });
          return;
        }
      }
      this.setSpeedHoursPerSec(SPEED_STEPS[0], { fromUser });
      return;
    }
    for (let i = 0; i < SPEED_STEPS.length; i++) {
      if (SPEED_STEPS[i] > cur + 0.05) {
        this.setSpeedHoursPerSec(SPEED_STEPS[i], { fromUser });
        return;
      }
    }
    this.setSpeedHoursPerSec(SPEED_STEPS[SPEED_STEPS.length - 1], { fromUser });
  }

  openSpeedPopover() {
    if (!this.dom.speedPopover) return;
    this.isSpeedPopoverOpen = true;
    this.dom.speedPopover.hidden = false;
    if (this.dom.speedBadgeBtn) {
      this.dom.speedBadgeBtn.setAttribute("aria-expanded", "true");
      this.dom.speedBadgeBtn.classList.add("open");
    }
  }

  closeSpeedPopover() {
    if (!this.dom.speedPopover) return;
    this.isSpeedPopoverOpen = false;
    this.dom.speedPopover.hidden = true;
    if (this.dom.speedBadgeBtn) {
      this.dom.speedBadgeBtn.setAttribute("aria-expanded", "false");
      this.dom.speedBadgeBtn.classList.remove("open");
    }
  }

  toggleSpeedPopover() {
    if (this.isSpeedPopoverOpen) {
      this.closeSpeedPopover();
    } else {
      this.openSpeedPopover();
    }
  }

  _updateSpeedLabel() {
    const effSimRate = this.getEffectiveSimSecondsPerRealSec();
    const valStr =
      effSimRate < 900
        ? `${Number((effSimRate / 60).toFixed(1))}m/s`
        : this._formatHoursRate(effSimRate / 3600);
    if (this.dom.fpsValue) {
      this.dom.fpsValue.textContent = valStr;
    }
    const dtSec = Math.max(1, this.getStepIntervalSeconds());
    const effFps = Math.min(60, effSimRate / dtSec);
    const stepLabel = this._formatIntervalLabel(dtSec);
    const tip = `Playback speed: ${valStr} (~${effFps.toFixed(1)} fps @ ${stepLabel} output)`;

    if (this.dom.fpsSlider) {
      this.dom.fpsSlider.value = String(this._hoursToSliderPos(this.simHoursPerSec));
      this.dom.fpsSlider.title = tip;
    }
    if (this.dom.speedBadgeBtn) {
      this.dom.speedBadgeBtn.title = `${tip} · Click for presets & slider · Scroll wheel or [ / ]`;
    }
    if (this.dom.speedFpsHint) {
      this.dom.speedFpsHint.textContent = `~${effFps.toFixed(1)} fps @ ${stepLabel}`;
    }
    if (this.dom.speedPresets) {
      this.dom.speedPresets.querySelectorAll(".speed-preset-btn").forEach((btn) => {
        const sp = Number(btn.dataset.speed);
        btn.classList.toggle("active", Math.abs(sp - this.simHoursPerSec) < 0.04);
      });
    }
    if (this.dom.speedDownBtn) {
      this.dom.speedDownBtn.disabled = this.simHoursPerSec <= MIN_SPEED_HPS + 0.01;
    }
    if (this.dom.speedUpBtn) {
      this.dom.speedUpBtn.disabled = this.simHoursPerSec >= MAX_SPEED_HPS - 0.01;
    }
  }

  _findNearestIndexMs(targetMs) {
    if (this.timestepEpochMs.length === 0) return 0;
    let bestIdx = 0;
    let bestDist = Infinity;
    for (let i = 0; i < this.timestepEpochMs.length; i++) {
      const dist = Math.abs(this.timestepEpochMs[i] - targetMs);
      if (dist < bestDist) {
        bestDist = dist;
        bestIdx = i;
      }
    }
    return bestIdx;
  }

  _findStepIndexForPlayhead(targetMs, dir = 1) {
    const n = this.timestepEpochMs.length;
    if (n === 0) return 0;
    if (dir < 0) {
      for (let i = 0; i < n; i++) {
        if (this.timestepEpochMs[i] >= targetMs - 1) return i;
      }
      return n - 1;
    }
    let idx = 0;
    for (let i = 0; i < n; i++) {
      if (this.timestepEpochMs[i] <= targetMs + 1) {
        idx = i;
      } else {
        break;
      }
    }
    return idx;
  }

  findNearestIndexForUtc(targetIso) {
    if (!targetIso || this.timesteps.length === 0) return 0;
    const targetDate = this._parseUtcDate(targetIso);
    if (!targetDate) return 0;
    return this._findNearestIndexMs(targetDate.getTime());
  }

  getPlayheadIso() {
    if (this.timestepEpochMs.length > 0 && Number.isFinite(this.playheadMs) && this.playheadMs > 0) {
      return new Date(this.playheadMs).toISOString();
    }
    const cur = this.getCurrentTimestep();
    return cur ? cur.valid_time : null;
  }

  syncToUtc(targetIso, notify = false) {
    if (this.timesteps.length === 0) return;
    const targetDate = this._parseUtcDate(targetIso);
    if (!targetDate) {
      this.goTo(0, notify, false);
      return;
    }
    const targetMs = targetDate.getTime();
    const idx = this._findNearestIndexMs(targetMs);
    const tFirst = this.timestepEpochMs[0];
    const tLast = this.timestepEpochMs[this.timestepEpochMs.length - 1];
    const dtMs = Math.max(1, this.getStepIntervalSeconds()) * 1000;
    if (targetMs >= tFirst - dtMs && targetMs <= tLast + dtMs) {
      this.playheadMs = Math.min(tLast, Math.max(tFirst, targetMs));
      this.goTo(idx, notify, true);
    } else {
      this.goTo(idx, notify, false);
    }
  }

  onFrameChange(callback) {
    this.onFrameChangeCallbacks.push(callback);
  }

  onSequenceEnd(callback) {
    this.onSequenceEndCallbacks.push(callback);
  }

  onUserTransport(callback) {
    this.onUserTransportCallbacks.push(callback);
  }

  _notifyUserTransport(action) {
    for (const cb of this.onUserTransportCallbacks) {
      cb(action);
    }
  }

  _updateLoopButtonUI() {
    if (!this.dom.loopBtn) return;
    if (this.loopMode === "bounce") {
      this.dom.loopBtn.innerHTML = "&#x21C4;";
      this.dom.loopBtn.title = "Bounce forecast (L)";
    } else {
      this.dom.loopBtn.innerHTML = "&#x21BB;";
      this.dom.loopBtn.title = "Repeat forecast (L)";
    }
  }

  setTourMode(active) {
    this.tourModeActive = Boolean(active);
    this.bounceDir = 1;
    if (this.dom.loopBtn) {
      this.dom.loopBtn.hidden = this.tourModeActive;
      if (!this.tourModeActive) {
        this._updateLoopButtonUI();
      }
    }
    this._updateSpeedLabel();
  }

  _notifyChange() {
    const current = this.getCurrentTimestep();
    for (const cb of this.onFrameChangeCallbacks) {
      cb(current, this.currentIndex);
    }
  }

  getCurrentTimestep() {
    if (this.timesteps.length === 0) return null;
    return this.timesteps[this.currentIndex] || this.timesteps[0];
  }

  goTo(index, notify = true, preservePlayhead = false) {
    if (this.timesteps.length === 0) return;
    const clamped = Math.max(0, Math.min(this.timesteps.length - 1, index));
    if (this.currentIndex === clamped && !notify) {
      if (!preservePlayhead && this.timestepEpochMs[clamped] !== undefined) {
        this.playheadMs = this.timestepEpochMs[clamped];
      }
      return;
    }

    this.currentIndex = clamped;
    if (!preservePlayhead && this.timestepEpochMs[clamped] !== undefined) {
      this.playheadMs = this.timestepEpochMs[clamped];
    }
    this.updateUI();
    if (notify) {
      this._notifyChange();
    }
  }

  step(delta) {
    if (this.timesteps.length <= 1) return;

    if (this.loopMode === "bounce") {
      let next = this.currentIndex + delta * this.bounceDir;
      if (next >= this.timesteps.length) {
        this.bounceDir = -1;
        next = Math.max(0, this.timesteps.length - 2);
      } else if (next < 0) {
        this.bounceDir = 1;
        next = Math.min(this.timesteps.length - 1, 1);
      }
      this.goTo(next);
    } else {
      const next = (this.currentIndex + delta + this.timesteps.length) % this.timesteps.length;
      this.goTo(next);
    }
  }

  first() {
    this.bounceDir = 1;
    this.goTo(0);
  }

  last() {
    this.goTo(Math.max(0, this.timesteps.length - 1));
  }

  play() {
    if (this.timesteps.length <= 1) return;
    if (this.timerId !== null) {
      cancelAnimationFrame(this.timerId);
      this.timerId = null;
    }
    this.isPlaying = true;
    this.dom.playBtn.classList.add("playing");
    this.dom.playIcon.innerHTML = "&#x23F8;";
    this.dom.playLabel.textContent = "Pause";
    if (!Number.isFinite(this.playheadMs) || this.playheadMs <= 0) {
      this.playheadMs = this.timestepEpochMs[this.currentIndex] ?? 0;
    }
    this.lastTickTime = performance.now();
    this.timerId = requestAnimationFrame((t) => this._tick(t));
  }

  pause() {
    this.isPlaying = false;
    this.dom.playBtn.classList.remove("playing");
    this.dom.playIcon.innerHTML = "&#x25B6;";
    this.dom.playLabel.textContent = "Play";
    if (this.timerId !== null) {
      cancelAnimationFrame(this.timerId);
      this.timerId = null;
    }
  }

  togglePlay() {
    if (this.isPlaying) {
      this.pause();
    } else {
      this.play();
    }
  }

  toggleLoopMode() {
    this.loopMode = this.loopMode === "repeat" ? "bounce" : "repeat";
    this.bounceDir = 1;
    this._updateLoopButtonUI();
  }

  setSpeedHoursPerSec(hoursPerSec, { fromUser = false } = {}) {
    this.simHoursPerSec = Math.max(0.25, Math.min(12.0, Number(hoursPerSec) || 6.0));
    this.fps = this.simHoursPerSec;
    if (fromUser) {
      this.userPinnedSpeed = true;
    }
    this._updateSpeedLabel();
  }

  setAutoDefaultSpeed(hoursPerSec) {
    if (this.userPinnedSpeed) return;
    this.setSpeedHoursPerSec(hoursPerSec, { fromUser: false });
  }

  setFps(val) {
    this.setSpeedHoursPerSec(val, { fromUser: true });
  }

  _tick(timestamp) {
    if (!this.isPlaying) return;
    const dtRealSec = Math.min(0.25, Math.max(0, (timestamp - this.lastTickTime) / 1000));
    this.lastTickTime = timestamp;

    if (this.timestepEpochMs.length >= 2) {
      const tFirst = this.timestepEpochMs[0];
      const tLast = this.timestepEpochMs[this.timestepEpochMs.length - 1];
      if (tLast > tFirst) {
        const simSecPerReal = this.getEffectiveSimSecondsPerRealSec();
        if (this.tourModeActive) {
          this.playheadMs += dtRealSec * simSecPerReal * 1000;
          const dtMs = Math.max(1, this.getStepIntervalSeconds()) * 1000;
          if (this.playheadMs >= tLast + dtMs) {
            this.currentIndex = this.timesteps.length - 1;
            this.playheadMs = tLast;
            this.updateUI();
            this.pause();
            for (const cb of this.onSequenceEndCallbacks) {
              cb();
            }
            return;
          }
          if (this.playheadMs < tFirst) {
            this.playheadMs = tFirst;
          }
        } else {
          this.playheadMs += dtRealSec * simSecPerReal * 1000 * this.bounceDir;

          if (this.loopMode === "bounce") {
            if (this.playheadMs >= tLast) {
              this.playheadMs = Math.max(tFirst, tLast - (this.playheadMs - tLast));
              this.bounceDir = -1;
            } else if (this.playheadMs <= tFirst) {
              this.playheadMs = Math.min(tLast, tFirst + (tFirst - this.playheadMs));
              this.bounceDir = 1;
            }
          } else {
            const dtMs = Math.max(1, this.getStepIntervalSeconds()) * 1000;
            const cycleSpan = (tLast - tFirst) + dtMs;
            if (this.playheadMs >= tLast + dtMs) {
              this.playheadMs = tFirst + ((this.playheadMs - tFirst) % cycleSpan);
            } else if (this.playheadMs < tFirst) {
              this.playheadMs = tFirst;
            }
          }
        }

        const clampedMs = Math.min(tLast, Math.max(tFirst, this.playheadMs));
        const targetIdx = this._findStepIndexForPlayhead(clampedMs, this.tourModeActive ? 1 : this.bounceDir);
        if (targetIdx !== this.currentIndex) {
          this.goTo(targetIdx, true, true);
        }
      }
    }

    this.timerId = requestAnimationFrame((t) => this._tick(t));
  }

  _parseUtcDate(isoStr) {
    if (!isoStr) return null;
    const normalized = isoStr.endsWith("Z") || /[+-]\d{2}:\d{2}$/.test(isoStr) ? isoStr : `${isoStr}Z`;
    const d = new Date(normalized);
    return Number.isNaN(d.getTime()) ? null : d;
  }

  _shiftDisplayDate(utcDate) {
    return this.useLocalTime ? new Date(utcDate.getTime() + 3 * 3600 * 1000) : utcDate;
  }

  _formatValidHeaderHtml(isoStr) {
    const rawDate = this._parseUtcDate(isoStr);
    if (!rawDate) {
      const raw = isoStr ? isoStr.replace("T", " ").replace("Z", "") : "--";
      return `<span class="valid-time-text">${raw}</span>`;
    }
    const d = this._shiftDisplayDate(rawDate);
    const dow = DAYS_SHORT[d.getUTCDay()];
    const day = String(d.getUTCDate()).padStart(2, "0");
    const mon = MONTHS_SHORT[d.getUTCMonth()];
    const hh = String(d.getUTCHours()).padStart(2, "0");
    const mm = String(d.getUTCMinutes()).padStart(2, "0");
    const tz = this.useLocalTime ? "AST" : "UTC";

    return `<span class="valid-time-text">${dow} ${day} ${mon} &middot; ${hh}:${mm}</span><span class="valid-tz-tag">${tz}</span>`;
  }

  _formatTickDateLabel(isoStr, includeHour = false, includeMinutes = false, spanHours = 0) {
    const rawDate = this._parseUtcDate(isoStr);
    if (!rawDate) return "--";
    const d = this._shiftDisplayDate(rawDate);
    const dow = DAYS_SHORT[d.getUTCDay()];
    const day = String(d.getUTCDate()).padStart(2, "0");
    const hh = d.getUTCHours();
    const mm = d.getUTCMinutes();
    if (includeMinutes || mm !== 0) {
      return `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}`;
    }
    if (includeHour && spanHours < 48) {
      return hh === 0 ? `${dow} ${day}` : `${String(hh).padStart(2, "0")}:00`;
    }
    if (includeHour || hh !== 0) {
      return `${dow} ${day} ${String(hh).padStart(2, "0")}:00`;
    }
    return `${dow} ${day}`;
  }

  updateUI() {
    const current = this.getCurrentTimestep();
    if (!current) return;

    this.dom.slider.value = this.currentIndex;

    if (this.dom.validTime) {
      this.dom.validTime.innerHTML = this._formatValidHeaderHtml(current.valid_time);
    }

    if (this.dom.ticksContainer && this.dom.ticksContainer.children.length > 0) {
      const tickEls = Array.from(this.dom.ticksContainer.children);
      let nearestEl = tickEls[0];
      let minDist = Infinity;

      for (const el of tickEls) {
        const idx = Number(el.dataset.index);
        const dist = Math.abs(idx - this.currentIndex);
        if (dist < minDist) {
          minDist = dist;
          nearestEl = el;
        }
      }

      for (const el of tickEls) {
        const idx = Number(el.dataset.index);
        el.classList.toggle("active", el === nearestEl);
        el.classList.toggle("exact", idx === this.currentIndex);
      }
    }
  }

  _buildTicks() {
    if (!this.dom.ticksContainer) return;
    this.dom.ticksContainer.innerHTML = "";
    if (this.timesteps.length === 0) return;

    const n = this.timesteps.length;
    const firstDate = this._parseUtcDate(this.timesteps[0].valid_time);
    const lastDate = this._parseUtcDate(this.timesteps[n - 1].valid_time);
    const spanHours =
      firstDate && lastDate
        ? (lastDate.getTime() - firstDate.getTime()) / (3600 * 1000)
        : n - 1;

    let selectedIndices = [];
    let showHourOnTicks = false;
    const showMinutesOnTicks = spanHours > 0 && spanHours < 3;

    if (firstDate && lastDate && spanHours >= 48) {
      const zeroLocalIndices = [];
      const synoptic12hIndices = [];

      for (let i = 0; i < n; i++) {
        const rawD = this._parseUtcDate(this.timesteps[i].valid_time);
        if (!rawD) continue;
        const d = this._shiftDisplayDate(rawD);
        if (d.getUTCMinutes() === 0 && d.getUTCHours() === 0) {
          zeroLocalIndices.push(i);
        }
        if (d.getUTCMinutes() === 0 && (d.getUTCHours() === 0 || d.getUTCHours() === 12)) {
          synoptic12hIndices.push(i);
        }
      }

      if (zeroLocalIndices.length >= 4) {
        selectedIndices = zeroLocalIndices;
      } else if (synoptic12hIndices.length >= 4) {
        selectedIndices = synoptic12hIndices;
        showHourOnTicks = true;
      }
    } else if (firstDate && lastDate && spanHours >= 6 && spanHours < 48) {
      const synoptic3hIndices = [];
      for (let i = 0; i < n; i++) {
        const rawD = this._parseUtcDate(this.timesteps[i].valid_time);
        if (!rawD) continue;
        const d = this._shiftDisplayDate(rawD);
        if (d.getUTCMinutes() === 0 && d.getUTCHours() % 3 === 0) {
          synoptic3hIndices.push(i);
        }
      }
      if (synoptic3hIndices.length >= 4) {
        selectedIndices = synoptic3hIndices;
        showHourOnTicks = true;
      }
    }

    if (selectedIndices.length < 3) {
      showHourOnTicks = true;
      const maxTicks = 9;
      const step = Math.max(1, Math.ceil((n - 1) / (maxTicks - 1)));
      const tickSet = new Set();
      for (let i = 0; i < n; i += step) {
        tickSet.add(i);
      }
      tickSet.add(n - 1);
      selectedIndices = Array.from(tickSet).sort((a, b) => a - b);
    } else {
      const edgeGap = Math.max(3, Math.round(n / 18));
      if (selectedIndices[0] !== 0) {
        if (selectedIndices[0] >= edgeGap) {
          selectedIndices.unshift(0);
        } else {
          selectedIndices[0] = 0;
        }
      }
      const lastTickIdx = selectedIndices[selectedIndices.length - 1];
      if (lastTickIdx !== n - 1) {
        if (n - 1 - lastTickIdx >= edgeGap) {
          selectedIndices.push(n - 1);
        } else {
          selectedIndices[selectedIndices.length - 1] = n - 1;
        }
      }
    }

    const availWidth = (this.dom.ticksContainer && this.dom.ticksContainer.clientWidth) || 720;
    const maxAllowedTicks = Math.max(3, Math.min(9, Math.floor(availWidth / 92)));
    if (selectedIndices.length > maxAllowedTicks) {
      const reduced = new Set([selectedIndices[0], selectedIndices[selectedIndices.length - 1]]);
      for (let k = 1; k < maxAllowedTicks - 1; k++) {
        const pick = Math.round((k * (selectedIndices.length - 1)) / (maxAllowedTicks - 1));
        reduced.add(selectedIndices[pick]);
      }
      selectedIndices = Array.from(reduced).sort((a, b) => a - b);
    }

    selectedIndices.forEach((idx) => {
      const step = this.timesteps[idx];
      const dateLabel = this._formatTickDateLabel(
        step.valid_time,
        showHourOnTicks,
        showMinutesOnTicks,
        spanHours
      );

      const span = document.createElement("span");
      span.className = `timeline-tick${idx === this.currentIndex ? " active" : ""}`;
      span.dataset.index = String(idx);
      span.textContent = dateLabel;
      span.title = dateLabel;
      span.addEventListener("click", () => {
        this._notifyUserTransport("tick");
        this.pause();
        this.goTo(idx);
      });
      this.dom.ticksContainer.appendChild(span);
    });
  }

  _bindEvents() {
    this.dom.playBtn.addEventListener("click", () => {
      this._notifyUserTransport("play-btn");
      this.togglePlay();
    });
    this.dom.prevBtn.addEventListener("click", () => {
      this._notifyUserTransport("prev");
      this.pause();
      this.step(-1);
    });
    this.dom.nextBtn.addEventListener("click", () => {
      this._notifyUserTransport("next");
      this.pause();
      this.step(1);
    });
    this.dom.firstBtn.addEventListener("click", () => {
      this._notifyUserTransport("first");
      this.pause();
      this.first();
    });
    this.dom.lastBtn.addEventListener("click", () => {
      this._notifyUserTransport("last");
      this.pause();
      this.last();
    });

    this.dom.slider.addEventListener("input", (e) => {
      this._notifyUserTransport("scrub");
      this.pause();
      this.goTo(Number(e.target.value));
    });

    this.dom.loopBtn.addEventListener("click", () => {
      this._notifyUserTransport("loop");
      this.toggleLoopMode();
    });

    this.dom.fpsSlider.addEventListener("input", (e) => {
      this.setSpeedHoursPerSec(this._sliderPosToHours(Number(e.target.value)), { fromUser: true });
    });

    if (this.dom.speedDownBtn) {
      this.dom.speedDownBtn.addEventListener("click", () => this.stepSpeed(-1, { fromUser: true }));
    }
    if (this.dom.speedUpBtn) {
      this.dom.speedUpBtn.addEventListener("click", () => this.stepSpeed(1, { fromUser: true }));
    }
    if (this.dom.speedBadgeBtn) {
      this.dom.speedBadgeBtn.addEventListener("click", () => this.toggleSpeedPopover());
    }
    if (this.dom.validTime) {
      const toggleTz = () => {
        this.useLocalTime = !this.useLocalTime;
        this._buildTicks();
        this.updateUI();
      };
      this.dom.validTime.addEventListener("click", toggleTz);
      this.dom.validTime.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          e.stopPropagation();
          toggleTz();
        }
      });
    }

    if (this.dom.speedPresets) {
      this.dom.speedPresets.querySelectorAll(".speed-preset-btn").forEach((btn) => {
        btn.addEventListener("click", () => {
          const sp = Number(btn.dataset.speed);
          if (Number.isFinite(sp) && sp > 0) {
            this.setSpeedHoursPerSec(sp, { fromUser: true });
            this.closeSpeedPopover();
          }
        });
      });
    }
    if (this.dom.speedControlWrap) {
      this.dom.speedControlWrap.addEventListener(
        "wheel",
        (e) => {
          e.preventDefault();
          const now = performance.now();
          if (now - this._lastSpeedWheelMs < 45) return;
          this._lastSpeedWheelMs = now;
          if (e.deltaY !== 0) {
            this.stepSpeed(e.deltaY < 0 ? 1 : -1, { fromUser: true });
          }
        },
        { passive: false }
      );
    }

    document.addEventListener("pointerdown", (e) => {
      if (!this.isSpeedPopoverOpen) return;
      if (this.dom.speedControlWrap && !this.dom.speedControlWrap.contains(e.target)) {
        this.closeSpeedPopover();
      }
    });

    if (typeof ResizeObserver !== "undefined" && this.dom.ticksContainer) {
      this._ticksResizeObserver = new ResizeObserver((entries) => {
        const entry = entries[0];
        if (!entry) return;
        const bucket = Math.floor(entry.contentRect.width / 80);
        if (bucket !== this._lastTicksWidthBucket) {
          this._lastTicksWidthBucket = bucket;
          if (this.timesteps.length > 0) {
            this._buildTicks();
            this.updateUI();
          }
        }
      });
      this._ticksResizeObserver.observe(this.dom.ticksContainer);
    }

    this._updateSpeedLabel();
  }
}
