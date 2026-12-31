"use strict";

/* =========================================================================
   STUDYHUB ULTIMATE — TIỆN ÍCH CỐT LÕI & BẢO MẬT ĐẦU VÀO
   ========================================================================= */
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

function esc(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function uid(prefix = "id") {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

function icon(name) {
  return ICON_SVG[name] || "";
}

function toast(message, kind = "info") {
  const region = $("#toastRegion");
  if (!region || AppLifecycle.status === "SLEEP") return;
  const el = document.createElement("div");
  el.className = `toast ${kind}`;
  el.textContent = message;
  region.appendChild(el);
  AppLifecycle.registerTimeout(() => el.remove(), 3200, "app", "toast");
}

function formatMs(ms) {
  const totalSec = Math.max(0, Math.ceil(ms / 1000));
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

function daysUntil(isoDate) {
  if (!isoDate) return 0;
  const todayIso = localDateKey();
  const target = new Date(`${isoDate}T00:00:00+07:00`);
  const today = new Date(`${todayIso}T00:00:00+07:00`);
  if (Number.isNaN(target.getTime())) return 0;
  return Math.max(0, Math.round((target - today) / 86400000));
}

function todayWeekIndex() {
  const todayIso = localDateKey();
  const dt = new Date(`${todayIso}T12:00:00+07:00`);
  return (dt.getDay() + 6) % 7; // 0 = T2 ... 6 = CN
}

function getCurrentWeekDates() {
  const todayIdx = todayWeekIndex();
  const todayIso = localDateKey();
  const list = [];
  for (let i = 0; i < 7; i++) {
    list.push(addDaysKey(i - todayIdx, todayIso));
  }
  return list;
}

function getRecentDaysMinutes(count = 7) {
  const todayIso = localDateKey();
  const out = [];
  for (let i = count - 1; i >= 0; i--) {
    const key = addDaysKey(-i, todayIso);
    out.push({ key, label: formatDateVN(key).slice(0, 5), minutes: Number(state.activityLog[key] || 0) });
  }
  return out;
}

function computeStreak(activityLog) {
  let streak = 0;
  const todayKey = localDateKey();
  let offset = (activityLog[todayKey] || 0) > 0 ? 0 : -1;
  while ((activityLog[addDaysKey(offset, todayKey)] || 0) > 0 && streak < 3650) {
    streak++;
    offset--;
  }
  return streak;
}

function throttle(fn, waitMs) {
  let last = 0;
  return (...args) => {
    const now = Date.now();
    if (now - last >= waitMs) {
      last = now;
      fn(...args);
    }
  };
}

function recordActivity(type, text) {
  state.recentActivity.unshift({
    id: uid("act"),
    type,
    text: VALIDATORS.cleanText(text, 180),
    at: formatDateTimeVN()
  });
  if (state.recentActivity.length > 40) state.recentActivity.length = 40;
}

function normalizeUserUrl(raw) {
  const trimmed = String(raw || "").trim();
  if (!trimmed) return "";
  const withScheme = /^[a-z][a-z0-9+-]*:/i.test(trimmed) ? trimmed : `https://${trimmed}`;
  return VALIDATORS.safeUrl(withScheme);
}

/* =========================================================================
   GLOBAL APP LIFECYCLE MANAGER — BỘ ĐIỀU KHIỂN VÒNG ĐỜI DUY NHẤT
   ACTIVE -> (không tương tác 10 phút / ẩn tab >= 10 phút) -> IDLE -> SLEEP
   ========================================================================= */
const AppLifecycle = {
  status: "ACTIVE",
  hiddenAt: null,
  lastActivityAt: Date.now(),
  _initialized: false,
  _idleTimerId: null,
  _waking: false,
  _sleepHooks: new Set(),
  _wakeHooks: new Set(),
  _viewCleanups: new Set(),
  _intervals: new Map(),
  _timeouts: new Map(),
  _rafs: new Map(),
  _aborts: new Set(),
  _media: new Set(),
  _workers: new Set(),
  _sockets: new Set(),
  _objectUrls: new Map(),

  init() {
    if (this._initialized) return;
    this._initialized = true;

    const markActive = throttle(() => {
      if (this.status === "SLEEP") return;
      this.lastActivityAt = Date.now();
      if (this.status === "IDLE") {
        this.status = "ACTIVE";
        this.syncIndicator();
      }
      this.resetIdleTimer();
    }, 1000);

    ["pointerdown", "keydown", "wheel", "touchstart", "scroll"].forEach((evt) => {
      window.addEventListener(evt, markActive, { passive: true, capture: true });
    });

    document.addEventListener("visibilitychange", () => {
      if (document.hidden) {
        this.hiddenAt = Date.now();
        Store.flush();
        this.pauseNonEssentialTicks();
        this.resetIdleTimer();
      } else {
        const awayMs = this.hiddenAt ? Date.now() - this.hiddenAt : 0;
        this.hiddenAt = null;
        if (this.status === "SLEEP" || awayMs >= APP_CONFIG.IDLE_SLEEP_MS) {
          if (this.status !== "SLEEP") this.enterSleep("Ẩn tab quá 10 phút");
          this.wakeUp("Quay lại tab");
        } else {
          this.lastActivityAt = Date.now();
          this.resetIdleTimer();
          FocusEngine.syncFromTimestamp();
          FocusEngine.ensureTicker();
        }
      }
    });

    window.addEventListener("pagehide", () => {
      Store.flush();
      this.releaseAll(true);
      MediaDB.close();
    });

    window.addEventListener("beforeunload", () => {
      Store.flush();
    });

    window.addEventListener("pageshow", (event) => {
      if (event.persisted) {
        this.wakeUp("Khôi phục từ bộ nhớ trình duyệt");
      }
    });

    this.syncIndicator();
    this.resetIdleTimer();
  },

  resetIdleTimer() {
    if (this._idleTimerId !== null) {
      clearTimeout(this._idleTimerId);
      this._idleTimerId = null;
    }
    if (this.status === "SLEEP") return;
    this._idleTimerId = setTimeout(() => {
      const inactiveMs = Date.now() - this.lastActivityAt;
      if (inactiveMs >= APP_CONFIG.IDLE_SLEEP_MS || document.hidden) {
        this.enterIdle(document.hidden ? "Ẩn tab đủ 10 phút" : "Không tương tác 10 phút");
      } else {
        this.resetIdleTimer();
      }
    }, APP_CONFIG.IDLE_SLEEP_MS);
  },

  registerInterval(fn, ms, scope = "view", tag = "interval") {
    if (this.status === "SLEEP") return null;
    const id = setInterval(fn, ms);
    this._intervals.set(id, { scope, tag });
    return id;
  },
  clearIntervalById(id) {
    if (id == null) return;
    clearInterval(id);
    this._intervals.delete(id);
  },
  registerTimeout(fn, ms, scope = "view", tag = "timeout") {
    if (this.status === "SLEEP") return null;
    let id;
    id = setTimeout(() => {
      this._timeouts.delete(id);
      if (this.status !== "SLEEP") fn();
    }, ms);
    this._timeouts.set(id, { scope, tag });
    return id;
  },
  registerRaf(fn, scope = "view", tag = "raf") {
    if (this.status === "SLEEP") return null;
    let id;
    id = requestAnimationFrame((ts) => {
      this._rafs.delete(id);
      if (this.status !== "SLEEP") fn(ts);
    });
    this._rafs.set(id, { scope, tag });
    return id;
  },
  registerAbort(tag = "request") {
    const ctrl = new AbortController();
    ctrl._tag = tag;
    this._aborts.add(ctrl);
    return ctrl;
  },
  registerMedia(node) {
    if (node) this._media.add(node);
    return node;
  },
  registerWorker(worker) {
    if (worker) this._workers.add(worker);
    return worker;
  },
  registerSocket(ws) {
    if (ws) this._sockets.add(ws);
    return ws;
  },
  registerObjectUrl(url, scope = "view") {
    if (url) this._objectUrls.set(url, scope);
    return url;
  },
  revokeObjectUrl(url) {
    if (!url) return;
    try { URL.revokeObjectURL(url); } catch { /* noop */ }
    this._objectUrls.delete(url);
  },
  onViewCleanup(fn) {
    if (typeof fn === "function") this._viewCleanups.add(fn);
  },
  onSleep(fn) {
    if (typeof fn === "function") this._sleepHooks.add(fn);
  },
  onWake(fn) {
    if (typeof fn === "function") this._wakeHooks.add(fn);
  },

  pauseNonEssentialTicks() {
    for (const [id, meta] of this._intervals.entries()) {
      if (meta.tag === "focus-tick") {
        clearInterval(id);
        this._intervals.delete(id);
      }
    }
    FocusEngine.tickId = null;
    for (const [id] of this._rafs.entries()) {
      cancelAnimationFrame(id);
      this._rafs.delete(id);
    }
  },

  cleanupView() {
    for (const fn of this._viewCleanups) {
      try { fn(); } catch { /* isolate */ }
    }
    this._viewCleanups.clear();

    for (const [id, meta] of this._intervals.entries()) {
      if (meta.scope === "view") {
        clearInterval(id);
        this._intervals.delete(id);
      }
    }
    for (const [id, meta] of this._timeouts.entries()) {
      if (meta.scope === "view") {
        clearTimeout(id);
        this._timeouts.delete(id);
      }
    }
    for (const [id, meta] of this._rafs.entries()) {
      if (meta.scope === "view") {
        cancelAnimationFrame(id);
        this._rafs.delete(id);
      }
    }
    for (const [url, scope] of this._objectUrls.entries()) {
      if (scope === "view") this.revokeObjectUrl(url);
    }
  },

  releaseAll(includePersistentUrls = true) {
    if (this._idleTimerId !== null) {
      clearTimeout(this._idleTimerId);
      this._idleTimerId = null;
    }
    for (const [id] of this._intervals.entries()) clearInterval(id);
    this._intervals.clear();
    FocusEngine.tickId = null;
    for (const [id] of this._timeouts.entries()) clearTimeout(id);
    this._timeouts.clear();
    for (const [id] of this._rafs.entries()) cancelAnimationFrame(id);
    this._rafs.clear();
    for (const ctrl of this._aborts) {
      try { ctrl.abort(); } catch { /* noop */ }
    }
    this._aborts.clear();
    for (const m of this._media) {
      try {
        if (typeof m.pause === "function") m.pause();
        if (typeof m.close === "function") m.close();
      } catch { /* noop */ }
    }
    this._media.clear();
    for (const ws of this._sockets) {
      try { ws.close(); } catch { /* noop */ }
    }
    this._sockets.clear();
    for (const w of this._workers) {
      try { w.terminate(); } catch { /* noop */ }
    }
    this._workers.clear();
    for (const [url, scope] of this._objectUrls.entries()) {
      if (includePersistentUrls || scope === "view") {
        try { URL.revokeObjectURL(url); } catch { /* noop */ }
        this._objectUrls.delete(url);
      }
    }
  },

  enterIdle(reason = "Không tương tác 10 phút") {
    if (this.status === "SLEEP") return;
    this.status = "IDLE";
    this.syncIndicator();
    this.enterSleep(reason);
  },

  enterSleep(reason = "Thủ công") {
    if (this.status === "SLEEP") return;
    closePalette();
    Store.flush();
    for (const fn of this._sleepHooks) {
      try { fn(reason); } catch { /* isolate */ }
    }
    this.cleanupView();
    this.releaseAll(true);
    MediaDB.close();

    this.status = "SLEEP";
    state.diagnostics.sleepCycles = (state.diagnostics.sleepCycles || 0) + 1;
    state.diagnostics.lastSleepReason = reason;
    state.diagnostics.lastSleepAt = formatDateTimeVN();
    StorageAdapter.save(state);

    this.syncIndicator();
    const overlay = $("#sleepOverlay");
    if (overlay) {
      $("#sleepStatsText").textContent =
        `Timer nền: 0 · rAF: 0 · Object URL: 0 · Chu kỳ #${state.diagnostics.sleepCycles} (${reason})`;
      overlay.classList.remove("hidden");
      $("#wakeBtn")?.focus();
    }
  },

  async wakeUp(reason = "Người dùng đánh thức") {
    if (this._waking) return;
    this._waking = true;
    const banner = $("#wakeBanner");
    if (banner) banner.classList.remove("hidden");

    const overlay = $("#sleepOverlay");
    if (overlay) overlay.classList.add("hidden");

    this.status = "ACTIVE";
    this.lastActivityAt = Date.now();
    this.syncIndicator();

    await AvatarService.hydrate();
    FocusEngine.syncFromTimestamp();
    FocusEngine.ensureTicker();

    for (const fn of this._wakeHooks) {
      try { fn(reason); } catch { /* isolate */ }
    }

    renderSidebar();
    renderView();
    this.resetIdleTimer();

    this.registerTimeout(() => {
      if (banner) banner.classList.add("hidden");
    }, 350, "app", "wake-banner");
    this._waking = false;
  },

  syncIndicator() {
    document.documentElement.dataset.lifecycle = this.status.toLowerCase();
    const label = $("#lifecycleLabel");
    if (!label) return;
    if (this.status === "SLEEP") label.textContent = "Đang nghỉ ngơi";
    else if (this.status === "IDLE") label.textContent = "Tạm nghỉ";
    else label.textContent = "Đang hoạt động";
  },

  diagnostics() {
    return {
      status: this.status === "SLEEP" ? "Đang ngủ (SLEEP)" : this.status === "IDLE" ? "Tạm nghỉ (IDLE)" : "Đang hoạt động (ACTIVE)",
      intervals: this._intervals.size,
      timeouts: this._timeouts.size,
      rafs: this._rafs.size,
      aborts: this._aborts.size,
      objectUrls: this._objectUrls.size,
      media: this._media.size,
      sleepCycles: state.diagnostics.sleepCycles || 0,
      lastSleepReason: state.diagnostics.lastSleepReason || "Chưa có",
      lastSleepAt: state.diagnostics.lastSleepAt || "Chưa có"
    };
  }
};

/* =========================================================================
   KHO TRẠNG THÁI & LƯU TỰ ĐỘNG (DEBOUNCE + FLUSH)
   ========================================================================= */
let state = StorageAdapter.load();

const Store = {
  _saveTimer: null,
  _dirty: false,

  markDirty() {
    this._dirty = true;
    if (this._saveTimer) clearTimeout(this._saveTimer);
    this._saveTimer = setTimeout(() => this.flush(), APP_CONFIG.AUTOSAVE_DEBOUNCE_MS);
  },

  flush() {
    if (this._saveTimer) {
      clearTimeout(this._saveTimer);
      this._saveTimer = null;
    }
    if (!this._dirty) return;
    state.profile.streak = computeStreak(state.activityLog);
    const res = StorageAdapter.save(state);
    this._dirty = false;
    if (!res.ok) {
      toast(`Không thể lưu dữ liệu (${res.error}). Hãy xuất tệp JSON sao lưu ngay!`, "error");
    }
    updateTopbarMeta();
  },

  saveNow() {
    this._dirty = true;
    this.flush();
  }
};

/* =========================================================================
   QUẢN LÝ ẢNH ĐẠI DIỆN (INDEXEDDB + NÉN 160PX + KHÔNG RÒ RỈ OBJECT URL)
   ========================================================================= */
const AvatarService = {
  currentUrl: null,

  async hydrate() {
    if (this.currentUrl && this.currentUrl.startsWith("blob:")) {
      AppLifecycle.revokeObjectUrl(this.currentUrl);
    }
    this.currentUrl = null;
    if (state.profile.hasAvatar) {
      const blob = await MediaDB.get("avatars", "current");
      if (blob instanceof Blob && AppLifecycle.status !== "SLEEP") {
        this.currentUrl = AppLifecycle.registerObjectUrl(URL.createObjectURL(blob), "persistent");
      } else if (state.profile.avatarFallback) {
        this.currentUrl = state.profile.avatarFallback;
      }
    }
    this.paintAll();
  },

  async saveFile(file) {
    if (!file) return;
    if (!["image/png", "image/jpeg", "image/webp"].includes(file.type)) {
      toast("Chỉ hỗ trợ ảnh định dạng PNG, JPG hoặc WebP.", "error");
      return;
    }
    if (file.size > APP_CONFIG.MAX_AVATAR_BYTES) {
      toast("Ảnh vượt quá 5MB. Hãy chọn tệp nhẹ hơn.", "error");
      return;
    }
    const tempUrl = AppLifecycle.registerObjectUrl(URL.createObjectURL(file), "view");
    try {
      const img = await new Promise((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = reject;
        el.src = tempUrl;
      });
      const maxD = APP_CONFIG.MAX_AVATAR_DIM;
      const scale = Math.min(1, maxD / Math.max(img.naturalWidth, img.naturalHeight));
      const w = Math.max(1, Math.round(img.naturalWidth * scale));
      const h = Math.max(1, Math.round(img.naturalHeight * scale));
      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d");
      ctx.drawImage(img, 0, 0, w, h);

      let blob = await new Promise((r) => canvas.toBlob(r, "image/webp", 0.82));
      if (!blob) blob = await new Promise((r) => canvas.toBlob(r, "image/jpeg", 0.82));
      const dataUrl = canvas.toDataURL("image/webp", 0.72);
      const idbOk = blob ? await MediaDB.put("avatars", "current", blob) : false;

      state.profile.hasAvatar = true;
      state.profile.avatarFallback = idbOk ? "" : (dataUrl.length < 32000 ? dataUrl : "");
      state.profile.avatarUpdatedAt = formatDateTimeVN();
      recordActivity("profile", "Cập nhật ảnh đại diện cá nhân");
      Store.saveNow();

      await this.hydrate();
      toast("Đã cập nhật ảnh đại diện!", "success");
    } catch {
      toast("Không thể xử lý tệp ảnh này.", "error");
    } finally {
      AppLifecycle.revokeObjectUrl(tempUrl);
    }
  },

  async remove() {
    await MediaDB.del("avatars", "current");
    if (this.currentUrl && this.currentUrl.startsWith("blob:")) {
      AppLifecycle.revokeObjectUrl(this.currentUrl);
    }
    this.currentUrl = null;
    state.profile.hasAvatar = false;
    state.profile.avatarFallback = "";
    state.profile.avatarUpdatedAt = null;
    Store.saveNow();
    this.paintAll();
    toast("Đã khôi phục ảnh đại diện mặc định.");
  },

  paintElement(el) {
    if (!el) return;
    const initial = (state.profile.name || "H").trim().charAt(0).toUpperCase();
    if (this.currentUrl) {
      el.innerHTML = `<img src="${esc(this.currentUrl)}" alt="Ảnh đại diện của ${esc(state.profile.name)}" />`;
    } else {
      el.textContent = initial;
    }
  },

  paintAll() {
    ["#sidebarAvatar", "#topbarAvatar", "#profileAvatarPreview", "#heroAvatarPreview"].forEach((sel) => {
      this.paintElement($(sel));
    });
  }
};

/* =========================================================================
   TRUNG TÂM TẬP TRUNG — NEO THEO TIMESTAMP THỰC (KHÔNG LỆCH KHI NGỦ / ẨN TAB)
   ========================================================================= */
const FocusEngine = {
  tickId: null,
  zenMode: false,

  modeDurationMs(mode) {
    const f = state.focus;
    if (mode === "short") return f.shortMin * 60000;
    if (mode === "long") return f.longMin * 60000;
    return f.focusMin * 60000;
  },

  resetDayIfNeeded() {
    const today = localDateKey();
    if (state.focus.lastSessionDate !== today) {
      state.focus.sessionsToday = 0;
      state.focus.lastSessionDate = today;
    }
  },

  applyPreset(preset) {
    const f = state.focus;
    f.preset = preset;
    if (preset === "pomodoro") {
      f.focusMin = 25;
      f.shortMin = 5;
      f.longMin = 15;
    } else if (preset === "deep") {
      f.focusMin = 50;
      f.shortMin = 10;
      f.longMin = 20;
    }
    this.reset("focus");
  },

  start() {
    const f = state.focus;
    if (f.running) return;
    this.resetDayIfNeeded();
    if (f.remainingMs <= 1000) f.remainingMs = this.modeDurationMs(f.mode);
    f.running = true;
    f.sessionId = uid("ses");
    f.endAt = Date.now() + f.remainingMs;
    Store.saveNow();
    this.ensureTicker();
    this.paintClock();
  },

  pause() {
    const f = state.focus;
    if (!f.running) return;
    this.syncFromTimestamp();
    f.running = false;
    f.endAt = null;
    this.stopTicker();
    Store.saveNow();
    this.paintClock();
  },

  reset(mode = state.focus.mode) {
    const f = state.focus;
    this.stopTicker();
    f.mode = mode;
    f.running = false;
    f.endAt = null;
    f.sessionId = null;
    f.remainingMs = this.modeDurationMs(mode);
    Store.saveNow();
    this.paintClock();
  },

  completeNow() {
    const f = state.focus;
    if (!f.sessionId) f.sessionId = uid("ses");
    this.finishSession();
  },

  syncFromTimestamp() {
    const f = state.focus;
    if (!f.running || !f.endAt) return;
    f.remainingMs = Math.max(0, f.endAt - Date.now());
    if (f.remainingMs === 0) {
      this.finishSession();
    }
  },

  finishSession() {
    const f = state.focus;
    this.resetDayIfNeeded();
    const sid = f.sessionId || uid("ses");
    f.running = false;
    f.endAt = null;
    this.stopTicker();

    if (f.loggedSessionId !== sid) {
      f.loggedSessionId = sid;
      if (f.mode === "focus") {
        const mins = Math.max(1, Math.round(f.focusMin));
        const today = localDateKey();
        const sub = subjectById(f.currentSubjectId);
        const task = state.tasks.find((t) => t.id === f.currentTaskId);

        f.sessionsToday = (f.sessionsToday || 0) + 1;
        f.sessionsTotal = (f.sessionsTotal || 0) + 1;
        state.activityLog[today] = (state.activityLog[today] || 0) + mins;

        state.focusHistory.unshift({
          id: sid,
          subjectId: f.currentSubjectId || "",
          subjectName: sub.name,
          taskText: task ? task.text : "",
          minutes: mins,
          preset: f.preset === "deep" ? "Deep Work" : f.preset === "custom" ? "Tùy chỉnh" : "Pomodoro",
          at: formatDateTimeVN()
        });
        if (state.focusHistory.length > 100) state.focusHistory.length = 100;

        recordActivity("focus", `Hoàn thành ${mins} phút tập trung (${sub.name})`);
        toast(`Hoàn thành ${mins} phút tập trung! Đã cộng vào thống kê hôm nay.`, "success");
      } else {
        toast("Hết giờ nghỉ ngơi, sẵn sàng quay lại học nhé!");
      }
      if (f.soundEnabled && AppLifecycle.status === "ACTIVE" && !document.hidden) {
        this.playChime();
      }
    }

    f.remainingMs = this.modeDurationMs(f.mode);
    Store.saveNow();
    if (currentView === "focus" || currentView === "dashboard") renderView();
    else this.paintClock();
  },

  playChime() {
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      const ctx = AppLifecycle.registerMedia(new AC());
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.value = 660;
      gain.gain.setValueAtTime(0.08, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.45);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.46);
      AppLifecycle.registerTimeout(() => {
        try { ctx.close(); } catch { /* noop */ }
      }, 600, "app", "audio-close");
    } catch { /* im lặng nếu trình duyệt chặn tự phát */ }
  },

  ensureTicker() {
    if (!state.focus.running || AppLifecycle.status === "SLEEP" || document.hidden) return;
    if (this.tickId !== null) return;
    this.tickId = AppLifecycle.registerInterval(() => {
      if (AppLifecycle.status === "SLEEP" || document.hidden) {
        this.stopTicker();
        return;
      }
      this.syncFromTimestamp();
      this.paintClock();
    }, 500, "app", "focus-tick");
  },

  stopTicker() {
    if (this.tickId !== null) {
      AppLifecycle.clearIntervalById(this.tickId);
      this.tickId = null;
    }
  },

  paintClock() {
    const f = state.focus;
    const text = formatMs(f.remainingMs);
    const pill = $("#miniFocusPill");
    const pillTime = $("#miniFocusTime");
    if (pill && pillTime) {
      pill.classList.toggle("hidden", !f.running);
      pillTime.textContent = text;
    }
    const clock = $("#focusClockText");
    if (clock) clock.textContent = text;
    const homeClock = $("#homePomoClock");
    if (homeClock) homeClock.textContent = text;
    const homeToggle = $("#homePomoToggleBtn");
    if (homeToggle) homeToggle.textContent = f.running ? "Tạm dừng" : "Bắt đầu";

    const ring = $("#focusRingFg");
    if (ring) {
      const total = this.modeDurationMs(f.mode);
      const pct = total > 0 ? Math.min(1, Math.max(0, 1 - f.remainingMs / total)) : 0;
      const circumference = 2 * Math.PI * 94;
      ring.style.strokeDasharray = String(circumference);
      ring.style.strokeDashoffset = String(circumference * (1 - pct));
    }
    const toggleBtn = $("#focusToggleBtn");
    if (toggleBtn) toggleBtn.textContent = f.running ? "Tạm dừng" : "Bắt đầu";
  }
};

/* =========================================================================
   TRẠNG THÁI GIAO DIỆN & ĐIỀU HƯỚNG (HASH ROUTING)
   ========================================================================= */
let currentView = "dashboard";
let homeEditMode = false;
let draggedWidgetId = null;

let plannerTab = "daily";
let plannerFilter = "all";
let plannerQuery = "";
let plannerLimit = APP_CONFIG.PAGE_BATCH;
let monthOffset = 0;

let expandedSubjectId = null;
let editingSubjectId = null;

let libraryTab = "note";
let libraryQuery = "";
let libraryTagFilter = "";
let libraryLimit = APP_CONFIG.PAGE_BATCH;
let activeNoteId = null;
let activePdfUrl = null;
let activePdfTitle = "";

let linksQuery = "";
let linksCatFilter = "all";

let activeDeckId = null;
let deckMode = "review";
let cardFlipped = false;

let cppLevelFilter = "all";
let errorQuery = "";
let goalsTab = "goals";
let goalHorizonFilter = "all";
let analyticsRange = "week";

let cmdSelected = 0;
let cmdCurrentHits = [];

function subjectById(id) {
  return state.subjects.find((s) => s.id === id) || { id: "", name: "Chung", color: "#4F46E5" };
}

function parseHashView() {
  const raw = location.hash.replace(/^#/, "").trim();
  const valid = NAV_GROUPS.flatMap((g) => g.items.map((i) => i.id));
  return valid.includes(raw) ? raw : "dashboard";
}

function navigate(view) {
  if (AppLifecycle.status === "SLEEP") return;
  if (currentView === view && location.hash === `#${view}`) return;
  Store.flush();
  AppLifecycle.cleanupView();
  activePdfUrl = null;
  activePdfTitle = "";
  if (view !== "focus" && FocusEngine.zenMode) {
    FocusEngine.zenMode = false;
    $("#appShell").classList.remove("focus-zen");
  }
  currentView = view;
  if (location.hash !== `#${view}`) location.hash = view;
  closeMobileSidebar();
  renderSidebar();
  renderView();
  const main = $("#viewContainer");
  if (main) main.scrollTop = 0;
}

function applyUiPrefs() {
  document.documentElement.dataset.theme = state.ui.theme === "light" ? "light" : "dark";
  document.documentElement.dataset.motion = state.ui.reducedMotion ? "reduced" : "normal";
  $("#appShell").classList.toggle("sidebar-collapsed", Boolean(state.ui.sidebarCollapsed));
  const themeBtn = $("#themeToggleBtn");
  if (themeBtn) {
    themeBtn.innerHTML = icon(state.ui.theme === "light" ? "moon" : "sun");
  }
}

function countDueFlashcards() {
  const today = localDateKey();
  return state.flashcards.reduce((sum, deck) => {
    return sum + (deck.cards || []).filter((c) => !c.nextReview || c.nextReview <= today).length;
  }, 0);
}

function renderSidebar() {
  const openTasks = state.tasks.filter((t) => !t.done).length;
  const dueCards = countDueFlashcards();
  $("#sidebarNav").innerHTML = NAV_GROUPS.map((group) => `
    <div class="nav-section">
      <div class="nav-label">${esc(group.label)}</div>
      ${group.items.map((item) => {
        let badge = "";
        if (item.id === "planner" && openTasks > 0) badge = `<span class="nav-badge">${openTasks}</span>`;
        if (item.id === "flashcards" && dueCards > 0) badge = `<span class="nav-badge">${dueCards}</span>`;
        return `
          <button class="nav-item ${currentView === item.id ? "active" : ""}" data-action="navigate" data-view="${item.id}" title="${esc(item.label)}">
            ${icon(item.icon)}
            <span class="nav-text">${esc(item.label)}</span>
            ${badge}
          </button>
        `;
      }).join("")}
    </div>
  `).join("");
}

function updateTopbarMeta() {
  const streak = computeStreak(state.activityLog);
  state.profile.streak = streak;
  $("#streakBadge").textContent = `🔥 ${streak} ngày`;
  $("#sidebarName").textContent = state.profile.name || "Người học";
  $("#sidebarHandle").textContent = `@${state.profile.handle || "studyhub"}`;
  AvatarService.paintAll();
}

function renderView() {
  const container = $("#viewContainer");
  if (!container || AppLifecycle.status === "SLEEP") return;
  try {
    let html = "";
    switch (currentView) {
      case "dashboard": html = viewDashboard(); break;
      case "planner": html = viewPlanner(); break;
      case "subjects": html = viewSubjects(); break;
      case "library": html = viewLibrary(); break;
      case "links": html = viewLinks(); break;
      case "flashcards": html = viewFlashcards(); break;
      case "cpp": html = viewCpp(); break;
      case "errors": html = viewErrors(); break;
      case "analytics": html = viewAnalytics(); break;
      case "goals": html = viewGoals(); break;
      case "focus": html = viewFocus(); break;
      case "countdown": html = viewCountdown(); break;
      case "profile": html = viewProfile(); break;
      case "settings": html = viewSettings(); break;
      default: html = viewDashboard();
    }
    container.innerHTML = html;
    if (currentView === "focus" || currentView === "dashboard") FocusEngine.paintClock();
    if (currentView === "profile" || currentView === "dashboard") AvatarService.paintAll();
  } catch (err) {
    container.innerHTML = `
      <div class="card">
        <h2 class="card-title">Không thể hiển thị phân hệ này</h2>
        <p class="page-sub" style="margin:8px 0 14px">${esc(err && err.message ? err.message : "Đã xảy ra lỗi không xác định")}</p>
        <button class="btn btn-primary" data-action="navigate" data-view="dashboard">Quay về Tổng quan</button>
      </div>
    `;
  }
}

/* =========================================================================
   BIỂU ĐỒ SVG & BẢN ĐỒ NHIỆT (TÍNH 100% TỪ DỮ LIỆU THỰC)
   ========================================================================= */
function renderMinutesBarSvg(mode = "week") {
  const todayIso = localDateKey();
  let barsData = [];

  if (mode === "month") {
    const days30 = getRecentDaysMinutes(30);
    for (let w = 0; w < 5; w++) {
      const slice = days30.slice(w * 6, w * 6 + 6);
      const sum = slice.reduce((a, b) => a + b.minutes, 0);
      const label = slice.length ? `${slice[0].label}` : "";
      barsData.push({ label, minutes: sum, isCurrent: w === 4 });
    }
  } else {
    const weekDates = getCurrentWeekDates();
    barsData = weekDates.map((key, idx) => ({
      label: DAYS_VN[idx],
      minutes: Number(state.activityLog[key] || 0),
      isCurrent: key === todayIso
    }));
  }

  const maxV = Math.max(...barsData.map((b) => b.minutes), 60);
  const w = 440;
  const h = 165;
  const padB = 26;
  const slot = w / barsData.length;

  const bars = barsData.map((b, i) => {
    const bh = Math.max(4, Math.round((b.minutes / maxV) * (h - padB - 24)));
    const x = Math.round(i * slot + slot * 0.22);
    const bw = Math.round(slot * 0.56);
    const y = h - padB - bh;
    const fill = b.isCurrent ? "var(--primary)" : "var(--border-strong)";
    return `
      <rect x="${x}" y="${y}" width="${bw}" height="${bh}" rx="5" fill="${fill}" />
      <text x="${x + bw / 2}" y="${y - 5}" text-anchor="middle" fill="var(--text-secondary)" font-size="10">${b.minutes}p</text>
      <text x="${x + bw / 2}" y="${h - 8}" text-anchor="middle" fill="${b.isCurrent ? "var(--text-primary)" : "var(--text-secondary)"}" font-size="11" font-weight="${b.isCurrent ? 700 : 500}">${esc(b.label)}</text>
    `;
  }).join("");

  return `<svg class="bar-chart" viewBox="0 0 ${w} ${h}" role="img" aria-label="Biểu đồ thời gian học">${bars}</svg>`;
}

function renderHeatmap() {
  const todayIso = localDateKey();
  const cols = [];
  for (let w = 0; w < 12; w++) {
    const cells = [];
    for (let d = 0; d < 7; d++) {
      const offset = -((11 - w) * 7 + (6 - d));
      const key = addDaysKey(offset, todayIso);
      const mins = Number(state.activityLog[key] || 0);
      const lvl = mins === 0 ? 0 : mins < 45 ? 1 : mins < 90 ? 2 : mins < 180 ? 3 : 4;
      cells.push(`<div class="heat-cell ${lvl ? "heat-" + lvl : ""}" title="${formatDateVN(key)}: ${mins} phút"></div>`);
    }
    cols.push(`<div class="heatmap-col">${cells.join("")}</div>`);
  }
  return `<div class="heatmap-grid" aria-label="Lịch hoạt động 12 tuần">${cols.join("")}</div>`;
}

/* =========================================================================
   1. TRANG CHỦ TÙY CHỈNH (CUSTOMIZABLE HOME DASHBOARD)
   ========================================================================= */
function renderHomeWidgetBody(widgetId) {
  const todayIso = localDateKey();
  const todayIdx = todayWeekIndex();
  const todayMins = Number(state.activityLog[todayIso] || 0);
  const openTasks = state.tasks.filter((t) => !t.done);
  const doneTasks = state.tasks.length - openTasks.length;
  const daysLeft = daysUntil(state.profile.examDate);

  switch (widgetId) {
    case "hero":
      return `
        <div class="hero-banner">
          <div class="row-between">
            <div class="row" style="gap:14px">
              ${state.homeLayout.showAvatarInHero ? `<button class="avatar avatar-md avatar-btn" id="heroAvatarPreview" data-action="navigate" data-view="profile" aria-label="Mở hồ sơ cá nhân"></button>` : ""}
              <div>
                <h1 class="page-title">Xin chào, ${esc(state.profile.name)}</h1>
                <p class="page-sub">${esc(state.profile.grade)} · Hôm nay ${formatDateVN(todayIso)} · Đã học ${todayMins} phút</p>
                ${state.profile.mainGoal ? `<div class="hero-goal-pill">🎯 Mục tiêu chính: ${esc(state.profile.mainGoal)}</div>` : ""}
              </div>
            </div>
            <div class="row">
              <button class="btn" data-action="quick-add-task">${icon("plus")} Thêm nhiệm vụ</button>
              <button class="btn btn-primary" data-action="start-focus-now">${icon("focus")} Bắt đầu học</button>
            </div>
          </div>
        </div>
      `;

    case "kpis": {
      const targetHours = state.subjects.reduce((s, x) => s + Number(x.hours || 0), 0) || 1;
      const todayPct = Math.min(100, Math.round((todayMins / (targetHours * 60)) * 100));
      const dueCards = countDueFlashcards();
      return `
        <div class="grid-kpi-home">
          <div class="card">
            <div class="kpi-label">Tiến độ hôm nay</div>
            <div class="kpi-value">${todayMins} phút</div>
            <div class="kpi-meta">${todayPct}% mục tiêu (${targetHours} giờ/ngày)</div>
            <div class="progress-track"><div class="progress-fill" style="width:${todayPct}%"></div></div>
          </div>
          <div class="card">
            <div class="kpi-label">Đếm ngược kỳ thi</div>
            <div class="kpi-value kpi-accent">${daysLeft} ngày</div>
            <div class="kpi-meta">${formatDateVN(state.profile.examDate)}</div>
          </div>
          <div class="card">
            <div class="kpi-label">Nhiệm vụ hoàn thành</div>
            <div class="kpi-value">${doneTasks}/${state.tasks.length}</div>
            <div class="progress-track"><div class="progress-fill" style="width:${state.tasks.length ? Math.round((doneTasks / state.tasks.length) * 100) : 0}%"></div></div>
          </div>
          <div class="card">
            <div class="kpi-label">Chuỗi ngày &amp; Flashcard</div>
            <div class="kpi-value">🔥 ${state.profile.streak} ngày</div>
            <div class="kpi-meta">${dueCards > 0 ? `${dueCards} thẻ cần ôn hôm nay` : "Đã ôn xong thẻ hôm nay"}</div>
          </div>
        </div>
      `;
    }

    case "tasks":
      return `
        <div class="card">
          <div class="card-head">
            <h2 class="card-title">Nhiệm vụ cần hoàn thành</h2>
            <button class="btn btn-sm" data-action="navigate" data-view="planner">Mở kế hoạch</button>
          </div>
          ${openTasks.slice(0, 5).map(renderTaskRow).join("") || `<div class="empty-state"><strong>Tuyệt vời! Bạn đã hoàn thành hết nhiệm vụ.</strong></div>`}
        </div>
      `;

    case "schedule": {
      const todaySched = state.schedule.filter((s) => Number(s.day) === todayIdx).sort((a, b) => a.time.localeCompare(b.time));
      return `
        <div class="card">
          <div class="card-head">
            <h2 class="card-title">Lịch học hôm nay (${DAYS_VN[todayIdx]})</h2>
            <button class="btn btn-sm" data-action="navigate" data-view="planner" data-tab="weekly">Xem lịch tuần</button>
          </div>
          ${todaySched.length ? todaySched.map((sc) => {
            const sub = subjectById(sc.subjectId);
            return `<div class="schedule-chip" style="border-left-color:${esc(sub.color)}"><div><strong>${esc(sc.time)}</strong> · ${esc(sc.title)}<div class="item-meta">${esc(sub.name)}</div></div></div>`;
          }).join("") : `<div class="empty-state"><strong>Chưa xếp lịch cho hôm nay</strong>Thêm khung giờ trong Kế hoạch học tập.</div>`}
        </div>
      `;
    }

    case "subjects":
      return `
        <div class="card">
          <div class="card-head">
            <h2 class="card-title">Môn học đang theo đuổi</h2>
            <button class="btn btn-sm" data-action="navigate" data-view="subjects">Quản lý</button>
          </div>
          <div class="stack">
            ${state.subjects.slice(0, 5).map((s) => {
              const tps = s.topics || [];
              const done = tps.filter((t) => t.done).length;
              const pct = tps.length ? Math.round((done / tps.length) * 100) : 0;
              return `
                <div>
                  <div class="row-between" style="font-size:12.5px">
                    <span style="font-weight:500">${esc(s.name)}</span>
                    <span class="kpi-meta">${done}/${tps.length} chuyên đề (${pct}%)</span>
                  </div>
                  <div class="progress-track"><div class="progress-fill" style="width:${pct}%;background:${esc(s.color)}"></div></div>
                </div>
              `;
            }).join("")}
          </div>
        </div>
      `;

    case "weeklyGoals": {
      const weekGoals = state.goals.filter((g) => g.horizon === "week" || g.horizon === "day").slice(0, 3);
      const list = weekGoals.length ? weekGoals : state.goals.slice(0, 3);
      return `
        <div class="card">
          <div class="card-head">
            <h2 class="card-title">Mục tiêu tuần &amp; Thói quen</h2>
            <button class="btn btn-sm" data-action="navigate" data-view="goals">Chi tiết</button>
          </div>
          <div class="stack">
            ${list.map((g) => `
              <div>
                <div class="row-between" style="font-size:12.5px"><span>${esc(g.text)}</span><span class="kpi-meta">${g.progress}%</span></div>
                <div class="progress-track"><div class="progress-fill" style="width:${g.progress}%"></div></div>
              </div>
            `).join("") || `<div class="item-meta">Chưa có mục tiêu tuần.</div>`}
            ${state.habits.slice(0, 2).map((h) => {
              const doneToday = (h.completedDates || []).includes(todayIso);
              return `
                <label class="list-item ${doneToday ? "done" : ""}" style="cursor:pointer;margin-bottom:0">
                  <span class="check-wrap">
                    <input type="checkbox" ${doneToday ? "checked" : ""} data-change="toggle-habit" data-id="${esc(h.id)}" />
                    <span class="item-title" style="font-size:13px">${esc(h.title)}</span>
                  </span>
                  <span class="badge ${doneToday ? "badge-low" : "badge-neutral"}">${doneToday ? "Đã xong" : "Hôm nay"}</span>
                </label>
              `;
            }).join("")}
          </div>
        </div>
      `;
    }

    case "weeklyChart": {
      const weekSum = getCurrentWeekDates().reduce((sum, k) => sum + Number(state.activityLog[k] || 0), 0);
      return `
        <div class="card">
          <div class="card-head">
            <h2 class="card-title">Thống kê thời gian học tuần này (${(weekSum / 60).toFixed(1)} giờ)</h2>
            <button class="btn btn-sm" data-action="navigate" data-view="analytics">Xem thống kê</button>
          </div>
          ${renderMinutesBarSvg("week")}
        </div>
      `;
    }

    case "pomodoro":
      return `
        <div class="card" style="text-align:center">
          <div class="card-head">
            <h2 class="card-title">Pomodoro nhanh</h2>
            <button class="btn btn-sm" data-action="navigate" data-view="focus">Mở rộng</button>
          </div>
          <div style="font-size:38px;font-weight:800;font-variant-numeric:tabular-nums;margin:8px 0" id="homePomoClock">${formatMs(state.focus.remainingMs)}</div>
          <div class="kpi-meta" style="margin-bottom:12px">Hôm nay: ${state.focus.sessionsToday} phiên</div>
          <div class="row" style="justify-content:center">
            <button class="btn btn-primary btn-sm" id="homePomoToggleBtn" data-action="focus-toggle">${state.focus.running ? "Tạm dừng" : "Bắt đầu"}</button>
            <button class="btn btn-sm" data-action="focus-reset">Đặt lại</button>
          </div>
        </div>
      `;

    case "quickNote": {
      let note = state.library.find((x) => x.type === "note" && x.pinned) || state.library.find((x) => x.type === "note");
      if (!note) {
        note = { id: uid("note"), type: "note", title: "Ghi chú nhanh trang chủ", category: "Chung", tags: ["nhanh"], content: "", pinned: true, updatedAt: todayIso };
        state.library.unshift(note);
        Store.markDirty();
      }
      return `
        <div class="card">
          <div class="card-head">
            <h2 class="card-title">Ghi chú nhanh: ${esc(note.title)}</h2>
            <button class="btn btn-sm" data-action="navigate" data-view="library">Thư viện</button>
          </div>
          <textarea class="textarea" rows="6" data-input="edit-note-body" data-id="${esc(note.id)}" placeholder="Ghi nhanh ý tưởng hoặc công thức (tự lưu sau 400ms)...">${esc(note.content || "")}</textarea>
        </div>
      `;
    }

    case "recentActivity":
      return `
        <div class="card">
          <div class="card-head">
            <h2 class="card-title">Hoạt động gần đây</h2>
            <span class="kpi-meta">${state.recentActivity.length} mục gần nhất</span>
          </div>
          ${state.recentActivity.slice(0, 6).map((a) => `
            <div class="list-item">
              <div class="item-title" style="font-size:13px">${esc(a.text)}</div>
              <span class="kpi-meta" style="white-space:nowrap">${esc(a.at)}</span>
            </div>
          `).join("") || `<div class="empty-state"><strong>Chưa có hoạt động gần đây</strong></div>`}
        </div>
      `;

    default:
      return "";
  }
}

function viewDashboard() {
  const layout = state.homeLayout;
  const visibleWidgets = layout.widgets.filter((w) => w.visible);
  const gridClass = layout.density === "single" ? "layout-single" : layout.density === "compact" ? "layout-compact" : "";

  return `
    <div class="home-toolbar">
      <div>
        <span class="kpi-meta">Không gian học tập cá nhân · ${formatDateVN(localDateKey())}</span>
      </div>
      <div class="row">
        <button class="btn btn-sm ${homeEditMode ? "btn-primary" : ""}" data-action="toggle-home-edit">
          ${icon("edit")} ${homeEditMode ? "Lưu & Hoàn tất" : "Chỉnh sửa trang chủ"}
        </button>
      </div>
    </div>

    ${homeEditMode ? `
      <div class="edit-panel">
        <div class="row-between" style="margin-bottom:10px">
          <div>
            <strong style="font-size:14px">Tùy chỉnh bố cục trang chủ</strong>
            <div class="kpi-meta">Bật/tắt khu vực, dùng mũi tên hoặc kéo thả thẻ bên dưới để sắp xếp. Widget ẩn sẽ không tạo tác vụ nền.</div>
          </div>
          <div class="row">
            <select class="select" data-change="home-density" aria-label="Chọn mật độ bố cục">
              <option value="balanced" ${layout.density === "balanced" ? "selected" : ""}>Bố cục: 2 cột cân đối</option>
              <option value="compact" ${layout.density === "compact" ? "selected" : ""}>Bố cục: Gọn gàng</option>
              <option value="single" ${layout.density === "single" ? "selected" : ""}>Bố cục: 1 cột tập trung</option>
            </select>
            <label class="row" style="font-size:12.5px;cursor:pointer">
              <input type="checkbox" ${layout.showAvatarInHero ? "checked" : ""} data-change="home-hero-avatar" /> Hiện ảnh đại diện
            </label>
            <button class="btn btn-sm btn-danger" data-action="reset-home-layout">Khôi phục mặc định</button>
          </div>
        </div>
        <div class="widget-toggle-grid">
          ${layout.widgets.map((w, idx) => `
            <div class="widget-toggle-item">
              <label>
                <input type="checkbox" ${w.visible ? "checked" : ""} data-change="toggle-widget" data-id="${esc(w.id)}" />
                <span>${esc(w.label)}</span>
              </label>
              <div class="row" style="gap:3px">
                <button class="icon-btn" style="width:24px;height:24px" data-action="move-widget" data-id="${esc(w.id)}" data-dir="-1" ${idx === 0 ? "disabled" : ""} aria-label="Đưa lên">${icon("up")}</button>
                <button class="icon-btn" style="width:24px;height:24px" data-action="move-widget" data-id="${esc(w.id)}" data-dir="1" ${idx === layout.widgets.length - 1 ? "disabled" : ""} aria-label="Đưa xuống">${icon("down")}</button>
              </div>
            </div>
          `).join("")}
        </div>
      </div>
    ` : ""}

    <div class="home-grid ${gridClass}" id="homeGrid">
      ${visibleWidgets.length ? visibleWidgets.map((w) => `
        <section class="home-widget ${w.span === 2 ? "span-2" : ""} ${homeEditMode ? "editing" : ""}"
          data-widget-id="${esc(w.id)}" ${homeEditMode ? 'draggable="true"' : ""}>
          ${homeEditMode ? `
            <div class="widget-edit-bar">
              <span>☰ ${esc(w.label)}</span>
              <div class="row" style="gap:4px">
                <button class="btn btn-sm" data-action="move-widget" data-id="${esc(w.id)}" data-dir="-1">Lên</button>
                <button class="btn btn-sm" data-action="move-widget" data-id="${esc(w.id)}" data-dir="1">Xuống</button>
                <button class="btn btn-sm btn-danger" data-action="hide-widget" data-id="${esc(w.id)}">Ẩn</button>
              </div>
            </div>
          ` : ""}
          ${renderHomeWidgetBody(w.id)}
        </section>
      `).join("") : `<div class="card span-2 empty-state"><strong>Trang chủ đang ẩn toàn bộ khu vực</strong>Bấm "Chỉnh sửa trang chủ" để bật lại các mục bạn cần.</div>`}
    </div>
  `;
}

/* =========================================================================
   2. KẾ HOẠCH HỌC TẬP (NGÀY / TUẦN / THÁNG / LỊCH SỬ & LẶP LẠI)
   ========================================================================= */
function renderTaskRow(t) {
  const sub = subjectById(t.subjectId);
  const pClass = t.priority === "high" ? "badge-high" : t.priority === "low" ? "badge-low" : "badge-med";
  const pText = t.priority === "high" ? "Cao" : t.priority === "low" ? "Thấp" : "Vừa";
  const repText = t.repeat === "daily" ? " · Lặp hằng ngày" : t.repeat === "weekly" ? " · Lặp hằng tuần" : "";
  return `
    <div class="list-item ${t.done ? "done" : ""}">
      <label class="check-wrap">
        <input type="checkbox" ${t.done ? "checked" : ""} data-change="toggle-task" data-id="${esc(t.id)}" />
        <div>
          <div class="item-title">${esc(t.text)}</div>
          <div class="item-meta">${esc(sub.name)}${t.deadline ? ` · Hạn: ${formatDateVN(t.deadline)}` : ""}${repText}</div>
        </div>
      </label>
      <div class="row">
        <span class="badge ${pClass}">${pText}</span>
        <button class="icon-btn" data-action="delete-task" data-id="${esc(t.id)}" aria-label="Xóa nhiệm vụ">${icon("trash")}</button>
      </div>
    </div>
  `;
}

function renderPlannerListContent() {
  if (plannerTab === "history") {
    const hist = state.taskHistory.slice(0, plannerLimit);
    if (!hist.length) return `<div class="empty-state"><strong>Chưa có lịch sử hoàn thành</strong>Hoàn thành nhiệm vụ để hệ thống tự ghi nhận.</div>`;
    return `
      <div class="row-between" style="margin-bottom:10px">
        <span class="kpi-meta">Tổng cộng ${state.taskHistory.length} nhiệm vụ đã hoàn thành</span>
        <button class="btn btn-sm btn-danger" data-action="clear-task-history">Xóa lịch sử</button>
      </div>
      ${hist.map((h) => `
        <div class="list-item done">
          <div>
            <div class="item-title">${esc(h.text)}</div>
            <div class="item-meta">${esc(h.completedAt)} · ${esc(subjectById(h.subjectId).name)}</div>
          </div>
          <span class="badge badge-low">Hoàn thành</span>
        </div>
      `).join("")}
      ${state.taskHistory.length > plannerLimit ? `<div style="margin-top:10px;text-align:center"><button class="btn" data-action="more-planner">Xem thêm (${state.taskHistory.length - plannerLimit})</button></div>` : ""}
    `;
  }

  const q = plannerQuery.trim().toLowerCase();
  let items = state.tasks.filter((t) => !q || (t.text + " " + subjectById(t.subjectId).name).toLowerCase().includes(q));
  if (plannerFilter === "open") items = items.filter((t) => !t.done);
  if (plannerFilter === "done") items = items.filter((t) => t.done);
  if (plannerFilter === "high") items = items.filter((t) => t.priority === "high");
  if (plannerFilter === "repeat") items = items.filter((t) => t.repeat !== "none");

  const slice = items.slice(0, plannerLimit);
  if (!slice.length) return `<div class="empty-state"><strong>Không có nhiệm vụ phù hợp</strong>Thêm nhiệm vụ mới hoặc đổi bộ lọc.</div>`;
  return slice.map(renderTaskRow).join("") + (items.length > plannerLimit ? `<div style="margin-top:10px;text-align:center"><button class="btn" data-action="more-planner">Tải thêm (${items.length - plannerLimit})</button></div>` : "");
}

function renderMonthCalendar() {
  const todayIso = localDateKey();
  const base = new Date(`${todayIso}T12:00:00+07:00`);
  base.setDate(1);
  base.setMonth(base.getMonth() + monthOffset);
  const year = base.getFullYear();
  const month = base.getMonth();
  const firstDow = (base.getDay() + 6) % 7; // Mon=0
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const prevDays = new Date(year, month, 0).getDate();

  const tasksByDate = new Map();
  state.tasks.forEach((t) => {
    if (!t.deadline) return;
    if (!tasksByDate.has(t.deadline)) tasksByDate.set(t.deadline, []);
    tasksByDate.get(t.deadline).push(t);
  });

  const cells = [];
  for (let i = 0; i < 42; i++) {
    let dayNum, m = month, y = year, other = false;
    if (i < firstDow) {
      dayNum = prevDays - firstDow + i + 1;
      m = month - 1;
      if (m < 0) { m = 11; y--; }
      other = true;
    } else if (i >= firstDow + daysInMonth) {
      dayNum = i - firstDow - daysInMonth + 1;
      m = month + 1;
      if (m > 11) { m = 0; y++; }
      other = true;
    } else {
      dayNum = i - firstDow + 1;
    }
    const iso = `${y}-${String(m + 1).padStart(2, "0")}-${String(dayNum).padStart(2, "0")}`;
    const list = tasksByDate.get(iso) || [];
    cells.push(`
      <div class="month-cell ${other ? "other-month" : ""} ${iso === todayIso ? "today" : ""}">
        <span class="month-day-num">${dayNum}</span>
        ${list.slice(0, 2).map((t) => `<span class="month-pill" style="border-left-color:${esc(subjectById(t.subjectId).color)}" title="${esc(t.text)}">${t.done ? "✓ " : ""}${esc(t.text)}</span>`).join("")}
        ${list.length > 2 ? `<span class="item-meta">+${list.length - 2} việc</span>` : ""}
      </div>
    `);
  }

  return `
    <div class="card">
      <div class="card-head">
        <h2 class="card-title">Lịch tháng ${String(month + 1).padStart(2, "0")}/${year}</h2>
        <div class="row">
          <button class="btn btn-sm" data-action="month-shift" data-delta="-1">Tháng trước</button>
          <button class="btn btn-sm" data-action="month-shift" data-delta="0">Tháng này</button>
          <button class="btn btn-sm" data-action="month-shift" data-delta="1">Tháng sau</button>
        </div>
      </div>
      <div class="month-header-grid">${DAYS_VN.map((d) => `<div>${d}</div>`).join("")}</div>
      <div class="month-grid">${cells.join("")}</div>
    </div>
  `;
}

function viewPlanner() {
  const todayIdx = todayWeekIndex();
  return `
    <div class="page-header">
      <div>
        <h1 class="page-title">Kế hoạch học tập</h1>
        <p class="page-sub">Quản lý nhiệm vụ, hạn chót, lặp lại định kỳ, lịch tuần và lịch tháng.</p>
      </div>
      ${plannerTab === "daily" ? `<input class="input" value="${esc(plannerQuery)}" data-input="search-planner" placeholder="Tìm nhiệm vụ hoặc môn..." />` : ""}
    </div>

    <div class="tabs" role="tablist">
      <button class="tab-btn ${plannerTab === "daily" ? "active" : ""}" data-action="planner-tab" data-tab="daily">Nhiệm vụ &amp; Ngày</button>
      <button class="tab-btn ${plannerTab === "weekly" ? "active" : ""}" data-action="planner-tab" data-tab="weekly">Lịch tuần</button>
      <button class="tab-btn ${plannerTab === "monthly" ? "active" : ""}" data-action="planner-tab" data-tab="monthly">Lịch tháng</button>
      <button class="tab-btn ${plannerTab === "history" ? "active" : ""}" data-action="planner-tab" data-tab="history">Lịch sử (${state.taskHistory.length})</button>
    </div>

    ${plannerTab === "weekly" ? `
      <div class="card" style="margin-bottom:14px">
        <form class="row" data-submit="add-schedule">
          <select name="day" class="select">${DAYS_VN.map((d, i) => `<option value="${i}" ${i === todayIdx ? "selected" : ""}>${d}</option>`).join("")}</select>
          <input name="time" type="time" class="input" value="19:00" required />
          <input name="title" class="input grow" placeholder="Nội dung buổi học..." required />
          <select name="subjectId" class="select">${state.subjects.map((s) => `<option value="${esc(s.id)}">${esc(s.name)}</option>`).join("")}</select>
          <button type="submit" class="btn btn-primary">${icon("plus")} Thêm lịch</button>
        </form>
      </div>
      <div class="week-grid">
        ${DAYS_VN.map((d, idx) => {
          const dayItems = state.schedule.filter((s) => Number(s.day) === idx).sort((a, b) => a.time.localeCompare(b.time));
          return `
            <div class="day-col ${idx === todayIdx ? "today" : ""}">
              <h4><span>${d}</span>${idx === todayIdx ? `<span class="badge">Hôm nay</span>` : ""}</h4>
              ${dayItems.length ? dayItems.map((sc) => {
                const sub = subjectById(sc.subjectId);
                return `
                  <div class="schedule-chip" style="border-left-color:${esc(sub.color)}">
                    <div><strong>${esc(sc.time)}</strong> ${esc(sc.title)}<div class="item-meta">${esc(sub.name)}</div></div>
                    <button class="icon-btn" style="width:22px;height:22px" data-action="delete-schedule" data-id="${esc(sc.id)}" aria-label="Xóa buổi">${icon("trash")}</button>
                  </div>`;
              }).join("") : `<div class="item-meta">Trống</div>`}
            </div>
          `;
        }).join("")}
      </div>
    ` : plannerTab === "monthly" ? renderMonthCalendar() : `
      ${plannerTab === "daily" ? `
        <div class="card" style="margin-bottom:14px">
          <form class="row" data-submit="add-task">
            <input name="text" id="newTaskInput" class="input grow" placeholder="Nhập nhiệm vụ cần làm..." required />
            <select name="subjectId" class="select">${state.subjects.map((s) => `<option value="${esc(s.id)}">${esc(s.name)}</option>`).join("")}</select>
            <select name="priority" class="select">
              <option value="high">Ưu tiên Cao</option>
              <option value="medium" selected>Ưu tiên Vừa</option>
              <option value="low">Ưu tiên Thấp</option>
            </select>
            <select name="repeat" class="select" title="Lặp lại">
              <option value="none">Không lặp</option>
              <option value="daily">Lặp hằng ngày</option>
              <option value="weekly">Lặp hằng tuần</option>
            </select>
            <input name="deadline" type="date" class="input" value="${localDateKey()}" />
            <button type="submit" class="btn btn-primary">${icon("plus")} Thêm</button>
          </form>
        </div>
        <div class="row" style="margin-bottom:12px">
          ${[["all", "Tất cả"], ["open", "Đang làm"], ["high", "Ưu tiên cao"], ["repeat", "Lặp lại"], ["done", "Đã xong"]].map(([k, label]) => `
            <button class="btn btn-sm ${plannerFilter === k ? "btn-primary" : ""}" data-action="planner-filter" data-filter="${k}">${label}</button>
          `).join("")}
        </div>
      ` : ""}
      <div class="card" id="plannerListArea">${renderPlannerListContent()}</div>
    `}
  `;
}

/* =========================================================================
   3. MÔN HỌC (THÊM / SỬA / XÓA / CHUYÊN ĐỀ / LIÊN KẾT TÀI LIỆU)
   ========================================================================= */
function viewSubjects() {
  return `
    <div class="page-header">
      <div>
        <h1 class="page-title">Môn học</h1>
        <p class="page-sub">Thêm, chỉnh sửa, quản lý chuyên đề, màu nhận diện và tài liệu liên kết theo từng môn.</p>
      </div>
    </div>

    <div class="card" style="margin-bottom:16px">
      <form class="row" data-submit="add-subject">
        <input name="name" class="input grow" placeholder="Tên môn học mới..." required />
        <input name="hours" type="number" step="0.5" min="0.5" max="12" value="1" class="input" style="width:92px" title="Giờ mục tiêu mỗi ngày" />
        <input name="color" type="color" value="#4F46E5" class="input" style="width:46px;padding:3px" aria-label="Màu nhận diện môn" />
        <input name="note" class="input grow" placeholder="Ghi chú ngắn về lộ trình..." />
        <button type="submit" class="btn btn-primary">${icon("plus")} Thêm môn</button>
      </form>
    </div>

    <div class="grid-2">
      ${state.subjects.map((s) => {
        const topics = s.topics || [];
        const done = topics.filter((t) => t.done).length;
        const pct = topics.length ? Math.round((done / topics.length) * 100) : 0;
        const isOpen = expandedSubjectId === s.id;
        const isEditing = editingSubjectId === s.id;
        const linkedDocs = state.library.filter((l) => (l.category || "").toLowerCase() === s.name.toLowerCase()).length;

        return `
          <div class="card" style="border-top:3px solid ${esc(s.color)}">
            ${isEditing ? `
              <form class="stack" data-submit="edit-subject" data-id="${esc(s.id)}">
                <div class="row">
                  <input name="name" class="input grow" value="${esc(s.name)}" required />
                  <input name="hours" type="number" step="0.5" min="0.5" max="12" class="input" style="width:82px" value="${s.hours}" />
                  <input name="color" type="color" class="input" style="width:46px;padding:3px" value="${esc(s.color)}" />
                </div>
                <input name="note" class="input" value="${esc(s.note)}" placeholder="Ghi chú môn học..." />
                <div class="row">
                  <button type="submit" class="btn btn-sm btn-primary">Lưu thay đổi</button>
                  <button type="button" class="btn btn-sm" data-action="cancel-edit-subject">Hủy</button>
                </div>
              </form>
            ` : `
              <div class="card-head">
                <div>
                  <h2 class="card-title">${esc(s.name)}</h2>
                  <div class="item-meta">${esc(s.note || "Chưa có ghi chú")} · ${s.hours} giờ/ngày · ${linkedDocs} tài liệu</div>
                </div>
                <div class="row">
                  <button class="btn btn-sm" data-action="open-subject-docs" data-name="${esc(s.name)}">Tài liệu</button>
                  <button class="btn btn-sm" data-action="toggle-subject-expand" data-id="${esc(s.id)}">${isOpen ? "Thu gọn" : `Chuyên đề (${topics.length})`}</button>
                  <button class="icon-btn" data-action="start-edit-subject" data-id="${esc(s.id)}" aria-label="Sửa môn học">${icon("edit")}</button>
                  <button class="icon-btn" data-action="delete-subject" data-id="${esc(s.id)}" aria-label="Xóa môn học">${icon("trash")}</button>
                </div>
              </div>
            `}
            <div class="row-between" style="font-size:12px;margin-top:8px">
              <span class="kpi-meta">${done}/${topics.length} chuyên đề đã hoàn thành</span>
              <strong style="color:var(--primary-text)">${pct}%</strong>
            </div>
            <div class="progress-track"><div class="progress-fill" style="width:${pct}%;background:${esc(s.color)}"></div></div>

            ${isOpen ? `
              <div class="divider"></div>
              <div class="stack" style="margin-bottom:10px">
                ${topics.length ? topics.map((tp) => `
                  <div class="list-item ${tp.done ? "done" : ""}">
                    <label class="check-wrap">
                      <input type="checkbox" ${tp.done ? "checked" : ""} data-change="toggle-topic" data-sid="${esc(s.id)}" data-tid="${esc(tp.id)}" />
                      <span class="item-title">${esc(tp.title)}</span>
                    </label>
                    <div class="row">
                      <span class="badge badge-neutral">${esc(tp.level)}</span>
                      <button class="icon-btn" style="width:26px;height:26px" data-action="delete-topic" data-sid="${esc(s.id)}" data-tid="${esc(tp.id)}" aria-label="Xóa chuyên đề">${icon("trash")}</button>
                    </div>
                  </div>
                `).join("") : `<div class="item-meta">Chưa có chuyên đề nào.</div>`}
              </div>
              <form class="row" data-submit="add-topic" data-sid="${esc(s.id)}">
                <input name="title" class="input grow" placeholder="Thêm chuyên đề mới..." required />
                <select name="level" class="select">
                  <option value="Cơ bản">Cơ bản</option>
                  <option value="Trung bình">Trung bình</option>
                  <option value="Nâng cao">Nâng cao</option>
                </select>
                <button type="submit" class="btn btn-sm btn-primary">Thêm</button>
              </form>
            ` : ""}
          </div>
        `;
      }).join("")}
    </div>
  `;
}

/* =========================================================================
   4. THƯ VIỆN KIẾN THỨC (GHI CHÚ, CÔNG THỨC, PDF, BOOKMARK, THẺ & GHIM)
   ========================================================================= */
function renderLibraryListHtml() {
  const q = libraryQuery.trim().toLowerCase();
  const tagF = libraryTagFilter.trim().toLowerCase();

  const filtered = state.library
    .filter((i) => i.type === libraryTab)
    .filter((i) => !tagF || (i.tags || []).includes(tagF))
    .filter((i) => !q || (i.title + " " + (i.category || "") + " " + (i.content || "") + " " + (i.url || "") + " " + (i.tags || []).join(" ")).toLowerCase().includes(q))
    .sort((a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)));

  if (!filtered.length) {
    return `<div class="empty-state"><strong>Chưa có nội dung phù hợp</strong>Tạo mới ở biểu mẫu bên trên hoặc xóa bộ lọc tìm kiếm.</div>`;
  }

  const items = filtered.slice(0, libraryLimit);
  const renderTags = (tags) => (tags && tags.length)
    ? `<div class="tag-row">${tags.map((tg) => `<button type="button" class="tag-chip" data-action="filter-lib-tag" data-tag="${esc(tg)}">#${esc(tg)}</button>`).join("")}</div>`
    : "";

  let body = "";
  if (libraryTab === "note") {
    const selected = state.library.find((n) => n.id === activeNoteId && n.type === "note") || items[0];
    activeNoteId = selected ? selected.id : null;
    body = `
      <div class="grid-2">
        <div class="stack">
          ${items.map((n) => `
            <div class="list-item" style="cursor:pointer;${n.id === activeNoteId ? "border-color:var(--primary)" : ""}" data-action="select-note" data-id="${esc(n.id)}">
              <div style="min-width:0">
                <div class="item-title">${n.pinned ? "📌 " : ""}${esc(n.title)}</div>
                <div class="item-meta">${esc(n.category || "Chung")} · ${formatDateVN(n.updatedAt || "")}</div>
                ${renderTags(n.tags)}
              </div>
              <button class="icon-btn" data-action="delete-library" data-id="${esc(n.id)}" aria-label="Xóa ghi chú">${icon("trash")}</button>
            </div>
          `).join("")}
        </div>
        <div class="card">
          ${selected ? `
            <div class="row-between" style="margin-bottom:8px">
              <input class="input grow" value="${esc(selected.title)}" data-input="edit-note-title" data-id="${esc(selected.id)}" aria-label="Tiêu đề ghi chú" />
              <button class="btn btn-sm" data-action="toggle-lib-pin" data-id="${esc(selected.id)}">${selected.pinned ? "Bỏ ghim" : "Ghim"}</button>
            </div>
            <input class="input" style="width:100%;margin-bottom:8px" value="${esc((selected.tags || []).join(", "))}" data-input="edit-note-tags" data-id="${esc(selected.id)}" placeholder="Thẻ phân loại (cách nhau bằng dấu phẩy)..." />
            <textarea class="textarea" rows="12" data-input="edit-note-body" data-id="${esc(selected.id)}" aria-label="Nội dung ghi chú" placeholder="Viết ghi chú (tự lưu sau 400ms)...">${esc(selected.content || "")}</textarea>
          ` : `<div class="empty-state">Chọn hoặc tạo ghi chú mới.</div>`}
        </div>
      </div>
    `;
  } else if (libraryTab === "formula") {
    body = `<div class="grid-2">${items.map((f) => `
      <div class="card">
        <div class="card-head">
          <div>
            <h3 class="card-title">${f.pinned ? "📌 " : ""}${esc(f.title)}</h3>
            <span class="badge badge-neutral">${esc(f.category || "Chung")}</span>
          </div>
          <div class="row">
            <button class="btn btn-sm" data-action="toggle-lib-pin" data-id="${esc(f.id)}">${f.pinned ? "Bỏ ghim" : "Ghim"}</button>
            <button class="btn btn-sm" data-action="copy-text" data-text="${esc(f.content || "")}">${icon("copy")} Chép</button>
            <button class="icon-btn" data-action="delete-library" data-id="${esc(f.id)}" aria-label="Xóa công thức">${icon("trash")}</button>
          </div>
        </div>
        <pre class="formula-box">${esc(f.content || "")}</pre>
        ${renderTags(f.tags)}
      </div>
    `).join("")}</div>`;
  } else if (libraryTab === "pdf") {
    body = `
      ${activePdfUrl ? `
        <div class="card" style="margin-bottom:14px">
          <div class="card-head">
            <h3 class="card-title">Đang xem: ${esc(activePdfTitle)}</h3>
            <div class="row">
              <a class="btn btn-sm btn-primary" href="${esc(activePdfUrl)}" target="_blank" rel="noopener">Mở tab mới ↗</a>
              <button class="btn btn-sm" data-action="close-pdf">Đóng &amp; giải phóng RAM</button>
            </div>
          </div>
          <iframe class="pdf-preview" src="${esc(activePdfUrl)}" title="Xem trước tài liệu PDF"></iframe>
        </div>
      ` : ""}
      <div class="grid-2">${items.map((p) => `
        <div class="card">
          <div class="card-head">
            <div>
              <h3 class="card-title">${p.pinned ? "📌 " : ""}${esc(p.title)}</h3>
              <div class="item-meta">${esc(p.category || "Tài liệu")} · ${p.source === "local" ? `Tệp nội bộ (${Math.max(1, Math.round((p.size || 0) / 1024))} KB)` : "Liên kết ngoài"}</div>
            </div>
            <div class="row">
              <button class="btn btn-sm" data-action="toggle-lib-pin" data-id="${esc(p.id)}">${p.pinned ? "Bỏ ghim" : "Ghim"}</button>
              <button class="icon-btn" data-action="delete-library" data-id="${esc(p.id)}" aria-label="Xóa tài liệu">${icon("trash")}</button>
            </div>
          </div>
          <div class="row">
            ${p.source === "local"
              ? `<button class="btn btn-sm btn-primary" data-action="open-local-pdf" data-id="${esc(p.id)}">Mở xem PDF</button>`
              : `<a class="btn btn-sm btn-primary" href="${esc(VALIDATORS.safeUrl(p.url))}" target="_blank" rel="noopener noreferrer">Mở liên kết ↗</a>`}
          </div>
          ${renderTags(p.tags)}
        </div>
      `).join("")}</div>
    `;
  } else {
    body = `<div class="grid-3">${items.map((b) => `
      <div class="card">
        <div class="card-head">
          <div>
            <h3 class="card-title">${b.pinned ? "📌 " : ""}${esc(b.title)}</h3>
            <span class="badge badge-neutral">${esc(b.category || "Chung")}</span>
          </div>
          <div class="row">
            <button class="btn btn-sm" data-action="toggle-lib-pin" data-id="${esc(b.id)}">${b.pinned ? "Bỏ ghim" : "Ghim"}</button>
            <button class="icon-btn" data-action="delete-library" data-id="${esc(b.id)}" aria-label="Xóa đánh dấu">${icon("trash")}</button>
          </div>
        </div>
        <a class="btn btn-sm btn-primary" href="${esc(VALIDATORS.safeUrl(b.url))}" target="_blank" rel="noopener noreferrer">Mở trang ↗</a>
        ${renderTags(b.tags)}
      </div>
    `).join("")}</div>`;
  }

  if (filtered.length > libraryLimit) {
    body += `<div style="margin-top:12px;text-align:center"><button class="btn" data-action="more-library">Tải thêm (${filtered.length - libraryLimit})</button></div>`;
  }
  return body;
}

function viewLibrary() {
  const catOptions = [`<option value="Chung">Chung</option>`, ...state.subjects.map((s) => `<option value="${esc(s.name)}">${esc(s.name)}</option>`)].join("");
  return `
    <div class="page-header">
      <div>
        <h1 class="page-title">Thư viện kiến thức</h1>
        <p class="page-sub">Ghi chú, công thức, tài liệu PDF và trang web học tập. Hỗ trợ gắn thẻ và ghim nội dung quan trọng.</p>
      </div>
      <div class="row">
        ${libraryTagFilter ? `<button class="btn btn-sm btn-danger" data-action="clear-lib-tag">Đang lọc #${esc(libraryTagFilter)} ×</button>` : ""}
        <input class="input" style="min-width:220px" value="${esc(libraryQuery)}" data-input="search-library" placeholder="Tìm tiêu đề, môn, thẻ..." />
      </div>
    </div>

    <div class="tabs" role="tablist">
      ${[["note", "Ghi chú"], ["formula", "Công thức"], ["pdf", "Tài liệu PDF"], ["bookmark", "Trang web"]].map(([k, l]) => `
        <button class="tab-btn ${libraryTab === k ? "active" : ""}" data-action="library-tab" data-tab="${k}">${l}</button>
      `).join("")}
    </div>

    <div class="card" style="margin-bottom:14px">
      ${libraryTab === "note" ? `
        <form class="row" data-submit="add-note">
          <input name="title" class="input grow" placeholder="Tiêu đề ghi chú mới..." required />
          <select name="category" class="select">${catOptions}</select>
          <input name="tags" class="input" style="width:170px" placeholder="Thẻ (vd: toán, ôn-thi)" />
          <button type="submit" class="btn btn-primary">${icon("plus")} Tạo ghi chú</button>
        </form>
      ` : libraryTab === "formula" ? `
        <form class="row" data-submit="add-formula">
          <input name="title" class="input" placeholder="Tên công thức..." required />
          <select name="category" class="select">${catOptions}</select>
          <input name="content" class="input grow" placeholder="Biểu thức / quy tắc..." required />
          <input name="tags" class="input" style="width:140px" placeholder="Thẻ..." />
          <button type="submit" class="btn btn-primary">${icon("plus")} Lưu</button>
        </form>
      ` : libraryTab === "pdf" ? `
        <div class="row">
          <label class="btn btn-primary" style="cursor:pointer">
            ${icon("upload")} Tải PDF từ máy (&le;15MB)
            <input type="file" accept="application/pdf" hidden data-change="upload-pdf" />
          </label>
          <form class="row grow" data-submit="add-pdf-link">
            <input name="title" class="input" placeholder="Tên tài liệu..." required />
            <select name="category" class="select">${catOptions}</select>
            <input name="url" class="input grow" placeholder="https://... đường dẫn PDF" required />
            <button type="submit" class="btn">Thêm liên kết</button>
          </form>
        </div>
      ` : `
        <form class="row" data-submit="add-bookmark">
          <input name="title" class="input" placeholder="Tên trang web..." required />
          <select name="category" class="select">${catOptions}</select>
          <input name="url" class="input grow" placeholder="https://..." required />
          <input name="tags" class="input" style="width:140px" placeholder="Thẻ..." />
          <button type="submit" class="btn btn-primary">${icon("plus")} Lưu trang</button>
        </form>
      `}
    </div>

    <div id="libraryListArea">${renderLibraryListHtml()}</div>
  `;
}

/* =========================================================================
   4B. LINK & TÀI LIỆU WEB (TRANG RIÊNG, ĐỒNG BỘ CHUNG VỚI BOOKMARK THƯ VIỆN)
   ========================================================================= */
function renderLinksListHtml() {
  const q = linksQuery.trim().toLowerCase();
  const items = state.library
    .filter((i) => i.type === "bookmark")
    .filter((i) => linksCatFilter === "all" || (i.category || "Chung") === linksCatFilter)
    .filter((i) => !q || `${i.title} ${i.category || ""} ${i.url || ""} ${i.content || ""} ${(i.tags || []).join(" ")}`.toLowerCase().includes(q))
    .sort((a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)));

  if (!items.length) {
    return `<div class="empty-state"><strong>Chưa có link tài liệu phù hợp</strong>Thêm trang web học tập mới ở khung bên trên hoặc đổi bộ lọc.</div>`;
  }

  return `<div class="grid-3">${items.map((b) => {
    const safeHref = VALIDATORS.safeUrl(b.url);
    let host = "";
    try { host = safeHref ? new URL(safeHref).hostname.replace(/^www\./, "") : ""; } catch { host = ""; }
    const tagsHtml = (b.tags && b.tags.length)
      ? `<div class="tag-row">${b.tags.map((tg) => `<button type="button" class="tag-chip" data-action="filter-links-tag" data-tag="${esc(tg)}">#${esc(tg)}</button>`).join("")}</div>`
      : "";
    return `
      <div class="card">
        <div class="card-head">
          <div style="min-width:0">
            <h3 class="card-title">${b.pinned ? "📌 " : ""}${esc(b.title)}</h3>
            <div class="row" style="margin-top:4px;gap:6px">
              <span class="badge badge-neutral">${esc(b.category || "Chung")}</span>
              ${host ? `<span class="item-meta">${esc(host)}</span>` : ""}
            </div>
          </div>
          <div class="row" style="gap:4px">
            <button class="btn btn-sm" data-action="toggle-link-pin" data-id="${esc(b.id)}">${b.pinned ? "Bỏ ghim" : "Ghim"}</button>
            <button class="icon-btn" data-action="delete-link" data-id="${esc(b.id)}" aria-label="Xóa link">${icon("trash")}</button>
          </div>
        </div>
        ${b.content ? `<p class="item-meta" style="margin-bottom:10px">${esc(b.content)}</p>` : ""}
        <div class="row">
          ${safeHref
            ? `<a class="btn btn-sm btn-primary" href="${esc(safeHref)}" target="_blank" rel="noopener noreferrer">Mở web ↗</a>`
            : `<span class="badge badge-high">URL lỗi</span>`}
          ${safeHref
            ? `<button class="btn btn-sm" data-action="copy-link" data-text="${esc(safeHref)}">${icon("copy")} Chép link</button>`
            : ""}
        </div>
        ${tagsHtml}
      </div>
    `;
  }).join("")}</div>`;
}

function viewLinks() {
  const allBookmarks = state.library.filter((i) => i.type === "bookmark");
  const catNames = ["Chung", ...state.subjects.map((s) => s.name)];
  const catOptions = catNames.map((name) => `<option value="${esc(name)}">${esc(name)}</option>`).join("");
  const filterCats = ["all", ...new Set([...catNames, ...allBookmarks.map((b) => b.category || "Chung")])];
  if (!filterCats.includes(linksCatFilter)) linksCatFilter = "all";

  return `
    <div class="page-header">
      <div>
        <h1 class="page-title">Link &amp; Tài liệu web</h1>
        <p class="page-sub">Lưu nhanh các trang luyện đề và tài liệu học tập (ToanMath, Codeforces, VNOI...). Tự đồng bộ với mục Trang web trong Thư viện kiến thức.</p>
      </div>
      <div class="row">
        ${linksQuery ? `<button class="btn btn-sm btn-danger" data-action="clear-links-query">Xóa tìm kiếm ×</button>` : ""}
        <input class="input" style="min-width:230px" value="${esc(linksQuery)}" data-input="search-links" placeholder="Tìm tên web, môn, ghi chú, thẻ..." />
      </div>
    </div>

    <div class="card" style="margin-bottom:14px">
      <form class="stack" data-submit="add-link">
        <div class="row">
          <input name="title" class="input grow" placeholder="Tên web / tài liệu (vd: ToanMath, Codeforces...)" required />
          <input name="url" class="input grow" placeholder="Link URL (vd: toanmath.com hoặc https://...)" required />
          <select name="category" class="select">${catOptions}</select>
        </div>
        <div class="row">
          <input name="content" class="input grow" placeholder="Ghi chú ngắn (vd: Luyện bài Tham lam 1200–1400)" />
          <input name="tags" class="input" style="width:190px" placeholder="Thẻ (vd: toán, luyện-đề)" />
          <button type="submit" class="btn btn-primary">${icon("plus")} Thêm link</button>
        </div>
      </form>
    </div>

    <div class="row" style="margin-bottom:12px">
      ${filterCats.map((cat) => `
        <button class="btn btn-sm ${linksCatFilter === cat ? "btn-primary" : ""}" data-action="links-cat-filter" data-cat="${esc(cat)}">${cat === "all" ? `Tất cả (${allBookmarks.length})` : esc(cat)}</button>
      `).join("")}
    </div>

    <div id="linksListArea">${renderLinksListHtml()}</div>
  `;
}

/* =========================================================================
   5. FLASHCARD & LẶP LẠI NGẮT QUÃNG (SPACED REPETITION)
   ========================================================================= */
function viewFlashcards() {
  const today = localDateKey();
  if (state.flashcardStats.lastReviewDate !== today) {
    state.flashcardStats.reviewedToday = 0;
    state.flashcardStats.lastReviewDate = today;
  }

  const totalCards = state.flashcards.reduce((s, d) => s + (d.cards?.length || 0), 0);
  const totalDue = countDueFlashcards();
  const activeDeck = state.flashcards.find((d) => d.id === activeDeckId);

  if (activeDeck) {
    const dueList = (activeDeck.cards || []).filter((c) => !c.nextReview || c.nextReview <= today);
    const currentCard = dueList[0] || null;
    const sub = subjectById(activeDeck.subjectId);

    return `
      <div class="page-header">
        <div>
          <h1 class="page-title">${esc(activeDeck.title)}</h1>
          <p class="page-sub">${esc(sub.name)} · ${activeDeck.cards.length} thẻ · ${dueList.length} thẻ cần ôn hôm nay</p>
        </div>
        <div class="row">
          <button class="btn" data-action="close-deck">← Danh sách bộ thẻ</button>
        </div>
      </div>

      <div class="tabs">
        <button class="tab-btn ${deckMode === "review" ? "active" : ""}" data-action="deck-mode" data-mode="review">Ôn tập (${dueList.length})</button>
        <button class="tab-btn ${deckMode === "manage" ? "active" : ""}" data-action="deck-mode" data-mode="manage">Quản lý thẻ (${activeDeck.cards.length})</button>
      </div>

      ${deckMode === "review" ? `
        <div class="flashcard-stage">
          ${currentCard ? `
            <div class="card">
              <div class="row-between">
                <span class="badge">Còn ${dueList.length} thẻ đến hạn</span>
                <span class="kpi-meta">Số lần đã ôn: ${currentCard.reps || 0}</span>
              </div>
              <div class="flashcard-box" data-action="flip-card" role="button" tabindex="0" aria-label="Nhấn để lật thẻ">
                <div class="flashcard-side-label">${cardFlipped ? "Mặt sau (Đáp án)" : "Mặt trước (Câu hỏi) · Nhấn để lật"}</div>
                <div class="flashcard-text">${esc(cardFlipped ? currentCard.back : currentCard.front)}</div>
              </div>
              ${cardFlipped ? `
                <div class="row" style="justify-content:center">
                  <button class="btn btn-danger" data-action="rate-card" data-cid="${esc(currentCard.id)}" data-rating="1">Quên (1 ngày)</button>
                  <button class="btn btn-warning" data-action="rate-card" data-cid="${esc(currentCard.id)}" data-rating="2">Khó (2 ngày)</button>
                  <button class="btn btn-primary" data-action="rate-card" data-cid="${esc(currentCard.id)}" data-rating="3">Nhớ tốt</button>
                  <button class="btn btn-success" data-action="rate-card" data-cid="${esc(currentCard.id)}" data-rating="4">Rất dễ</button>
                </div>
              ` : `
                <div style="text-align:center">
                  <button class="btn btn-primary" data-action="flip-card">Xem đáp án</button>
                </div>
              `}
            </div>
          ` : `
            <div class="card empty-state">
              <strong>Bạn đã ôn xong toàn bộ thẻ đến hạn trong bộ này!</strong>
              Quay lại vào ngày ôn tiếp theo hoặc chuyển sang tab Quản lý thẻ để thêm thẻ mới.
            </div>
          `}
        </div>
      ` : `
        <div class="card" style="margin-bottom:14px">
          <form class="stack" data-submit="add-card" data-did="${esc(activeDeck.id)}">
            <div class="grid-2" style="margin-bottom:0">
              <textarea name="front" class="textarea" rows="3" placeholder="Mặt trước (Câu hỏi / Từ vựng / Khái niệm)..." required></textarea>
              <textarea name="back" class="textarea" rows="3" placeholder="Mặt sau (Đáp án / Nghĩa / Giải thích)..." required></textarea>
            </div>
            <div><button type="submit" class="btn btn-primary">${icon("plus")} Thêm thẻ vào bộ</button></div>
          </form>
        </div>
        <div class="card">
          ${activeDeck.cards.length ? activeDeck.cards.map((c) => `
            <div class="list-item" style="align-items:flex-start">
              <div style="flex:1;min-width:0">
                <div class="item-title">${esc(c.front)}</div>
                <div class="item-meta">Đáp án: ${esc(c.back)} · Ôn tiếp: ${formatDateVN(c.nextReview || today)} (chu kỳ ${c.intervalDays || 0} ngày)</div>
              </div>
              <button class="icon-btn" data-action="delete-card" data-did="${esc(activeDeck.id)}" data-cid="${esc(c.id)}" aria-label="Xóa thẻ">${icon("trash")}</button>
            </div>
          `).join("") : `<div class="empty-state"><strong>Bộ thẻ đang trống</strong></div>`}
        </div>
      `}
    `;
  }

  return `
    <div class="page-header">
      <div>
        <h1 class="page-title">Flashcard &amp; Lặp lại ngắt quãng</h1>
        <p class="page-sub">Tự đánh giá mức độ ghi nhớ và lên lịch ôn tập thông minh cho từng thẻ.</p>
      </div>
    </div>

    <div class="grid-3">
      <div class="card"><div class="kpi-label">Tổng số thẻ</div><div class="kpi-value">${totalCards}</div><div class="kpi-meta">${state.flashcards.length} bộ thẻ</div></div>
      <div class="card"><div class="kpi-label">Cần ôn hôm nay</div><div class="kpi-value kpi-accent">${totalDue}</div><div class="kpi-meta">Tính đến ${formatDateVN(today)}</div></div>
      <div class="card"><div class="kpi-label">Lượt ôn đã thực hiện</div><div class="kpi-value">${state.flashcardStats.reviewedToday} hôm nay</div><div class="kpi-meta">Tổng tích lũy: ${state.flashcardStats.totalReviews} lượt</div></div>
    </div>

    <div class="card" style="margin-bottom:14px">
      <form class="row" data-submit="add-deck">
        <input name="title" class="input grow" placeholder="Tên bộ Flashcard mới..." required />
        <select name="subjectId" class="select">${state.subjects.map((s) => `<option value="${esc(s.id)}">${esc(s.name)}</option>`).join("")}</select>
        <button type="submit" class="btn btn-primary">${icon("plus")} Tạo bộ thẻ</button>
      </form>
    </div>

    <div class="grid-2">
      ${state.flashcards.map((d) => {
        const sub = subjectById(d.subjectId);
        const due = (d.cards || []).filter((c) => !c.nextReview || c.nextReview <= today).length;
        const mastered = (d.cards || []).filter((c) => (c.intervalDays || 0) >= 7).length;
        const pct = d.cards.length ? Math.round((mastered / d.cards.length) * 100) : 0;
        return `
          <div class="card" style="border-top:3px solid ${esc(sub.color)}">
            <div class="card-head">
              <div>
                <h2 class="card-title">${esc(d.title)}</h2>
                <div class="item-meta">${esc(sub.name)} · ${d.cards.length} thẻ · Thành thạo ${pct}%</div>
              </div>
              <button class="icon-btn" data-action="delete-deck" data-id="${esc(d.id)}" aria-label="Xóa bộ thẻ">${icon("trash")}</button>
            </div>
            <div class="progress-track" style="margin-bottom:12px"><div class="progress-fill" style="width:${pct}%"></div></div>
            <div class="row-between">
              <span class="badge ${due > 0 ? "" : "badge-low"}">${due > 0 ? `${due} thẻ đến hạn` : "Đã ôn xong hôm nay"}</span>
              <div class="row">
                <button class="btn btn-sm" data-action="open-deck" data-id="${esc(d.id)}" data-mode="manage">Thêm thẻ</button>
                <button class="btn btn-sm btn-primary" data-action="open-deck" data-id="${esc(d.id)}" data-mode="review">Ôn ngay</button>
              </div>
            </div>
          </div>
        `;
      }).join("") || `<div class="card empty-state"><strong>Chưa có bộ Flashcard nào</strong></div>`}
    </div>
  `;
}

/* =========================================================================
   6. THEO DÕI C++ & 7. NHẬT KÝ LỖI SAI
   ========================================================================= */
function viewCpp() {
  const list = cppLevelFilter === "all" ? state.cppTopics : state.cppTopics.filter((t) => t.level === cppLevelFilter);
  const solvedAll = state.cppTopics.reduce((a, b) => a + b.solved, 0);
  const totalAll = state.cppTopics.reduce((a, b) => a + b.total, 0);

  return `
    <div class="page-header">
      <div>
        <h1 class="page-title">Theo dõi luyện C++</h1>
        <p class="page-sub">Tổng tiến độ: ${solvedAll}/${totalAll} bài (${totalAll ? Math.round((solvedAll / totalAll) * 100) : 0}%).</p>
      </div>
      <div class="row">
        ${["all", "Cơ bản", "Trung bình", "Nâng cao"].map((lv) => `
          <button class="btn btn-sm ${cppLevelFilter === lv ? "btn-primary" : ""}" data-action="cpp-filter" data-level="${lv}">${lv === "all" ? "Tất cả" : lv}</button>
        `).join("")}
      </div>
    </div>

    <div class="card" style="margin-bottom:14px">
      <form class="row" data-submit="add-cpp">
        <input name="name" class="input grow" placeholder="Tên chuyên đề thuật toán mới..." required />
        <input name="total" type="number" min="1" max="500" value="10" class="input" style="width:92px" placeholder="Số bài" />
        <select name="level" class="select">
          <option value="Cơ bản">Cơ bản</option>
          <option value="Trung bình" selected>Trung bình</option>
          <option value="Nâng cao">Nâng cao</option>
        </select>
        <button type="submit" class="btn btn-primary">${icon("plus")} Thêm chuyên đề</button>
      </form>
    </div>

    <div class="grid-2">
      ${list.map((t) => {
        const pct = t.total ? Math.round((t.solved / t.total) * 100) : 0;
        return `
          <div class="card">
            <div class="card-head">
              <div>
                <h2 class="card-title">${esc(t.name)}</h2>
                <span class="badge badge-neutral" style="margin-top:4px">${esc(t.level || "Trung bình")}</span>
              </div>
              <button class="icon-btn" data-action="delete-cpp" data-id="${esc(t.id)}" aria-label="Xóa chuyên đề">${icon("trash")}</button>
            </div>
            <div class="row-between" style="font-size:12.5px">
              <span class="kpi-meta" id="cppCount-${esc(t.id)}">${t.solved}/${t.total} bài</span>
              <strong id="cppPct-${esc(t.id)}" style="color:var(--primary-text)">${pct}%</strong>
            </div>
            <div class="progress-track"><div class="progress-fill" id="cppBar-${esc(t.id)}" style="width:${pct}%"></div></div>
            <div class="row" style="margin-top:10px">
              <button class="btn btn-sm" data-action="cpp-delta" data-id="${esc(t.id)}" data-delta="-1">−1</button>
              <button class="btn btn-sm btn-primary" data-action="cpp-delta" data-id="${esc(t.id)}" data-delta="1">+1 bài</button>
            </div>
          </div>
        `;
      }).join("")}
    </div>
  `;
}

function renderErrorsListHtml() {
  const q = errorQuery.trim().toLowerCase();
  const list = state.errors.filter((e) => !q || (e.title + " " + e.tag + " " + e.fix).toLowerCase().includes(q));
  if (!list.length) return `<div class="empty-state"><strong>Chưa có lỗi phù hợp</strong>Ghi lại lỗi sai thường gặp để rút kinh nghiệm nhanh.</div>`;
  return list.map((e) => `
    <div class="list-item" style="align-items:flex-start">
      <div>
        <div class="item-title">${esc(e.title)} <span class="badge">${esc(e.tag)}</span></div>
        <div class="item-meta">Cách khắc phục: ${esc(e.fix)} · ${formatDateVN(e.createdAt || "")}</div>
      </div>
      <button class="icon-btn" data-action="delete-error" data-id="${esc(e.id)}" aria-label="Xóa lỗi">${icon("trash")}</button>
    </div>
  `).join("");
}

function viewErrors() {
  return `
    <div class="page-header">
      <div>
        <h1 class="page-title">Nhật ký lỗi sai</h1>
        <p class="page-sub">Lưu lại lỗi WA, TLE, nhầm công thức hoặc bẫy đề thi để không lặp lại.</p>
      </div>
      <input class="input" value="${esc(errorQuery)}" data-input="search-errors" placeholder="Lọc lỗi theo nhãn hoặc từ khóa..." />
    </div>
    <div class="card" style="margin-bottom:14px">
      <form class="row" data-submit="add-error">
        <input name="title" class="input grow" placeholder="Mô tả lỗi gặp phải..." required />
        <input name="tag" class="input" style="width:120px" placeholder="Nhãn (C++)" />
        <input name="fix" class="input grow" placeholder="Cách khắc phục..." required />
        <button type="submit" class="btn btn-primary">${icon("plus")} Lưu lỗi</button>
      </form>
    </div>
    <div class="card" id="errorsListArea">${renderErrorsListHtml()}</div>
  `;
}

/* =========================================================================
   8. THỐNG KÊ (TÍNH TOÁN TỪ DỮ LIỆU THỰC)
   ========================================================================= */
function viewAnalytics() {
  const weekSum = getCurrentWeekDates().reduce((s, k) => s + Number(state.activityLog[k] || 0), 0);
  const monthSum = getRecentDaysMinutes(30).reduce((s, d) => s + d.minutes, 0);
  const totalTopics = state.subjects.reduce((a, s) => a + (s.topics?.length || 0), 0);
  const doneTopics = state.subjects.reduce((a, s) => a + (s.topics?.filter((t) => t.done).length || 0), 0);
  const doneTasksCount = state.taskHistory.length + state.tasks.filter((t) => t.done).length;

  return `
    <div class="page-header">
      <div>
        <h1 class="page-title">Thống kê học tập</h1>
        <p class="page-sub">Toàn bộ số liệu được tổng hợp trực tiếp từ phiên tập trung, nhiệm vụ, môn học và Flashcard thực tế.</p>
      </div>
      <div class="tabs" style="margin-bottom:0">
        <button class="tab-btn ${analyticsRange === "week" ? "active" : ""}" data-action="analytics-range" data-range="week">Tuần này</button>
        <button class="tab-btn ${analyticsRange === "month" ? "active" : ""}" data-action="analytics-range" data-range="month">30 ngày qua</button>
      </div>
    </div>

    <div class="grid-4">
      <div class="card"><div class="kpi-label">Thời gian tuần này</div><div class="kpi-value">${(weekSum / 60).toFixed(1)} giờ</div><div class="kpi-meta">${weekSum} phút thực học</div></div>
      <div class="card"><div class="kpi-label">30 ngày gần nhất</div><div class="kpi-value kpi-accent">${(monthSum / 60).toFixed(1)} giờ</div><div class="kpi-meta">${monthSum} phút</div></div>
      <div class="card"><div class="kpi-label">Chuyên đề môn học</div><div class="kpi-value">${doneTopics}/${totalTopics}</div><div class="kpi-meta">${totalTopics ? Math.round((doneTopics / totalTopics) * 100) : 0}% hoàn thành</div></div>
      <div class="card"><div class="kpi-label">Nhiệm vụ đã xong</div><div class="kpi-value">${doneTasksCount}</div><div class="kpi-meta">${state.flashcardStats.totalReviews} lượt ôn Flashcard</div></div>
    </div>

    <div class="grid-2">
      <div class="card">
        <div class="card-head">
          <h2 class="card-title">${analyticsRange === "month" ? "Biểu đồ tiến bộ 30 ngày (nhóm 6 ngày)" : "Thời gian học theo ngày trong tuần"}</h2>
        </div>
        ${renderMinutesBarSvg(analyticsRange)}
      </div>
      <div class="card">
        <div class="card-head"><h2 class="card-title">Tiến độ theo từng môn</h2></div>
        <div class="stack">
          ${state.subjects.map((s) => {
            const tps = s.topics || [];
            const done = tps.filter((t) => t.done).length;
            const pct = tps.length ? Math.round((done / tps.length) * 100) : 0;
            return `
              <div>
                <div class="row-between" style="font-size:12.5px"><span>${esc(s.name)}</span><span class="kpi-meta">${done}/${tps.length} chuyên đề (${pct}%)</span></div>
                <div class="progress-track"><div class="progress-fill" style="width:${pct}%;background:${esc(s.color)}"></div></div>
              </div>
            `;
          }).join("")}
        </div>
      </div>
    </div>

    <div class="card">
      <div class="card-head">
        <h2 class="card-title">Lịch sử hoạt động 12 tuần</h2>
        <span class="kpi-meta">Chuỗi hiện tại: 🔥 ${state.profile.streak} ngày</span>
      </div>
      ${renderHeatmap()}
    </div>
  `;
}

/* =========================================================================
   9. MỤC TIÊU (NGÀY / TUẦN / THÁNG / NĂM) & THÓI QUEN HỌC TẬP
   ========================================================================= */
function horizonLabel(h) {
  if (h === "day") return "Ngày";
  if (h === "week") return "Tuần";
  if (h === "month") return "Tháng";
  return "Năm / Dài hạn";
}

function viewGoals() {
  const todayIso = localDateKey();
  const last7 = Array.from({ length: 7 }, (_, i) => addDaysKey(i - 6, todayIso));
  const filteredGoals = goalHorizonFilter === "all" ? state.goals : state.goals.filter((g) => g.horizon === goalHorizonFilter);

  return `
    <div class="page-header">
      <div>
        <h1 class="page-title">Mục tiêu &amp; Thói quen</h1>
        <p class="page-sub">Theo dõi mục tiêu theo ngày, tuần, tháng, năm và xây dựng thói quen học tập đều đặn.</p>
      </div>
    </div>

    <div class="tabs">
      <button class="tab-btn ${goalsTab === "goals" ? "active" : ""}" data-action="goals-tab" data-tab="goals">Mục tiêu (${state.goals.length})</button>
      <button class="tab-btn ${goalsTab === "habits" ? "active" : ""}" data-action="goals-tab" data-tab="habits">Thói quen học tập (${state.habits.length})</button>
    </div>

    ${goalsTab === "goals" ? `
      <div class="card" style="margin-bottom:14px">
        <form class="row" data-submit="add-goal">
          <input name="text" class="input grow" placeholder="Nhập mục tiêu mới..." required />
          <select name="horizon" class="select">
            <option value="day">Mục tiêu Ngày</option>
            <option value="week" selected>Mục tiêu Tuần</option>
            <option value="month">Mục tiêu Tháng</option>
            <option value="year">Mục tiêu Năm / Dài hạn</option>
          </select>
          <button type="submit" class="btn btn-primary">${icon("plus")} Thêm</button>
        </form>
      </div>
      <div class="row" style="margin-bottom:12px">
        ${[["all", "Tất cả"], ["day", "Ngày"], ["week", "Tuần"], ["month", "Tháng"], ["year", "Năm / Dài hạn"]].map(([k, l]) => `
          <button class="btn btn-sm ${goalHorizonFilter === k ? "btn-primary" : ""}" data-action="goal-filter" data-horizon="${k}">${l}</button>
        `).join("")}
      </div>
      <div class="card">
        ${filteredGoals.length ? filteredGoals.map((g) => `
          <div class="list-item" style="flex-direction:column;align-items:stretch;gap:6px">
            <div class="row-between">
              <div class="row">
                <strong>${esc(g.text)}</strong>
                <span class="badge ${g.done ? "badge-low" : "badge-neutral"}">${horizonLabel(g.horizon)}</span>
              </div>
              <div class="row">
                <strong id="goalPct-${esc(g.id)}" style="font-size:12.5px;color:var(--primary-text)">${g.progress}%</strong>
                <button class="icon-btn" style="width:26px;height:26px" data-action="delete-goal" data-id="${esc(g.id)}" aria-label="Xóa mục tiêu">${icon("trash")}</button>
              </div>
            </div>
            <input type="range" min="0" max="100" value="${g.progress}" data-input="goal-slider" data-id="${esc(g.id)}" aria-label="Điều chỉnh tiến độ mục tiêu" />
          </div>
        `).join("") : `<div class="empty-state"><strong>Chưa có mục tiêu ở khung thời gian này</strong></div>`}
      </div>
    ` : `
      <div class="card" style="margin-bottom:14px">
        <form class="row" data-submit="add-habit">
          <input name="title" class="input grow" placeholder="Tên thói quen học tập hằng ngày..." required />
          <select name="subjectId" class="select">${state.subjects.map((s) => `<option value="${esc(s.id)}">${esc(s.name)}</option>`).join("")}</select>
          <button type="submit" class="btn btn-primary">${icon("plus")} Thêm thói quen</button>
        </form>
      </div>
      <div class="card">
        ${state.habits.length ? state.habits.map((h) => {
          const dates = h.completedDates || [];
          const doneToday = dates.includes(todayIso);
          return `
            <div class="list-item ${doneToday ? "done" : ""}">
              <label class="check-wrap">
                <input type="checkbox" ${doneToday ? "checked" : ""} data-change="toggle-habit" data-id="${esc(h.id)}" />
                <div>
                  <div class="item-title">${esc(h.title)}</div>
                  <div class="item-meta">Đã duy trì ${dates.length} ngày · 7 ngày gần nhất</div>
                </div>
              </label>
              <div class="row">
                <div class="habit-dots" aria-label="7 ngày gần nhất">
                  ${last7.map((d) => `<span class="habit-dot ${dates.includes(d) ? "done" : ""}" title="${formatDateVN(d)}"></span>`).join("")}
                </div>
                <button class="icon-btn" data-action="delete-habit" data-id="${esc(h.id)}" aria-label="Xóa thói quen">${icon("trash")}</button>
              </div>
            </div>
          `;
        }).join("") : `<div class="empty-state"><strong>Chưa có thói quen nào</strong></div>`}
      </div>
    `}
  `;
}

/* =========================================================================
   10. TRUNG TÂM TẬP TRUNG (POMODORO 25/5, DEEP WORK 50/10, TÙY CHỈNH)
   ========================================================================= */
function viewFocus() {
  const f = state.focus;
  const r = 94;
  const circ = 2 * Math.PI * r;
  const openTasks = state.tasks.filter((t) => !t.done);

  return `
    <div class="focus-wrap">
      <div class="page-header" style="justify-content:center;text-align:center">
        <div>
          <h1 class="page-title">Trung tâm tập trung</h1>
          <p class="page-sub">Hôm nay: ${f.sessionsToday} phiên · Tổng: ${f.sessionsTotal} phiên · Tính chuẩn theo thời gian thực kể cả khi ngủ hoặc ẩn tab</p>
        </div>
      </div>

      <div class="card" style="margin-bottom:16px">
        <div class="row" style="justify-content:center;margin-bottom:10px">
          <button class="btn btn-sm ${f.preset === "pomodoro" ? "btn-primary" : ""}" data-action="focus-preset" data-preset="pomodoro">Pomodoro 25/5</button>
          <button class="btn btn-sm ${f.preset === "deep" ? "btn-primary" : ""}" data-action="focus-preset" data-preset="deep">Deep Work 50/10</button>
          <button class="btn btn-sm ${f.preset === "custom" ? "btn-primary" : ""}" data-action="focus-preset" data-preset="custom">Tùy chỉnh</button>
        </div>

        <div class="tabs">
          <button class="tab-btn ${f.mode === "focus" ? "active" : ""}" data-action="focus-mode" data-mode="focus">Tập trung (${f.focusMin}p)</button>
          <button class="tab-btn ${f.mode === "short" ? "active" : ""}" data-action="focus-mode" data-mode="short">Nghỉ ngắn (${f.shortMin}p)</button>
          <button class="tab-btn ${f.mode === "long" ? "active" : ""}" data-action="focus-mode" data-mode="long">Nghỉ dài (${f.longMin}p)</button>
        </div>

        <div class="row" style="justify-content:center;margin-bottom:6px">
          <select class="select" data-change="focus-subject" aria-label="Chọn môn học cho phiên tập trung">
            ${state.subjects.map((s) => `<option value="${esc(s.id)}" ${f.currentSubjectId === s.id ? "selected" : ""}>Môn: ${esc(s.name)}</option>`).join("")}
          </select>
          <select class="select" style="max-width:250px" data-change="focus-task" aria-label="Liên kết nhiệm vụ">
            <option value="">Không gắn nhiệm vụ cụ thể</option>
            ${openTasks.map((t) => `<option value="${esc(t.id)}" ${f.currentTaskId === t.id ? "selected" : ""}>${esc(t.text)}</option>`).join("")}
          </select>
        </div>

        <div class="timer-ring">
          <svg viewBox="0 0 220 220" aria-hidden="true">
            <circle class="timer-ring-bg" cx="110" cy="110" r="${r}" />
            <circle class="timer-ring-fg" id="focusRingFg" cx="110" cy="110" r="${r}" stroke-dasharray="${circ}" stroke-dashoffset="0" />
          </svg>
          <div class="timer-center">
            <div class="timer-clock" id="focusClockText">${formatMs(f.remainingMs)}</div>
            <small class="kpi-meta">${f.mode === "focus" ? "Đang tập trung" : "Giờ nghỉ ngơi"}</small>
          </div>
        </div>

        <div class="row" style="justify-content:center;margin-bottom:14px">
          <button class="btn btn-primary" id="focusToggleBtn" data-action="focus-toggle">${f.running ? "Tạm dừng" : "Bắt đầu"}</button>
          <button class="btn" data-action="focus-reset">Đặt lại</button>
          <button class="btn" data-action="focus-complete">Hoàn thành ngay</button>
          <button class="btn" data-action="toggle-zen">${FocusEngine.zenMode ? "Thoát chế độ tối giản" : "Chế độ tối giản"}</button>
        </div>

        <div class="divider"></div>
        <div class="row" style="justify-content:center">
          <label class="field" style="width:88px"><span class="field-label">Học (phút)</span><input type="number" min="1" max="180" class="input" value="${f.focusMin}" data-change="focus-cfg" data-field="focusMin" /></label>
          <label class="field" style="width:88px"><span class="field-label">Nghỉ ngắn</span><input type="number" min="1" max="30" class="input" value="${f.shortMin}" data-change="focus-cfg" data-field="shortMin" /></label>
          <label class="field" style="width:88px"><span class="field-label">Nghỉ dài</span><input type="number" min="5" max="60" class="input" value="${f.longMin}" data-change="focus-cfg" data-field="longMin" /></label>
          <label class="row" style="font-size:12.5px;margin-top:16px;cursor:pointer">
            <input type="checkbox" ${f.soundEnabled ? "checked" : ""} data-change="focus-sound" /> Chuông báo nhẹ
          </label>
        </div>
      </div>

      <div class="card" style="text-align:left">
        <div class="card-head">
          <h2 class="card-title">Lịch sử phiên học (${state.focusHistory.length})</h2>
          ${state.focusHistory.length ? `<button class="btn btn-sm btn-danger" data-action="clear-focus-history">Xóa lịch sử</button>` : ""}
        </div>
        ${state.focusHistory.slice(0, 8).map((h) => `
          <div class="list-item">
            <div>
              <div class="item-title">${esc(h.preset)} · ${h.minutes} phút · ${esc(h.subjectName || "Chung")}</div>
              <div class="item-meta">${h.taskText ? `Nhiệm vụ: ${esc(h.taskText)} · ` : ""}${esc(h.at)}</div>
            </div>
            <span class="badge badge-low">+${h.minutes}p</span>
          </div>
        `).join("") || `<div class="empty-state"><strong>Chưa có phiên tập trung nào được ghi nhận</strong></div>`}
      </div>
    </div>
  `;
}

/* =========================================================================
   11. ĐẾM NGƯỢC KỲ THI · 12. HỒ SƠ CÁ NHÂN · 13. CÀI ĐẶT
   ========================================================================= */
function viewCountdown() {
  const days = daysUntil(state.profile.examDate);
  return `
    <div class="page-header">
      <div>
        <h1 class="page-title">Đếm ngược kỳ thi</h1>
        <p class="page-sub">Theo dõi các mốc thi cử và hạn quan trọng (định dạng DD/MM/YYYY).</p>
      </div>
    </div>
    <div class="hero-banner" style="text-align:center;margin-bottom:16px">
      <div class="kpi-label">${esc(state.profile.examTitle)}</div>
      <div style="font-size:58px;font-weight:800;line-height:1.1;margin:8px 0">${days}</div>
      <div class="kpi-meta" style="margin-bottom:12px">ngày còn lại (${formatDateVN(state.profile.examDate)})</div>
      <div class="row" style="justify-content:center">
        <input type="text" class="input grow" style="max-width:340px" value="${esc(state.profile.examTitle)}" data-change="exam-title" aria-label="Tên kỳ thi chính" />
        <input type="date" class="input" value="${esc(state.profile.examDate)}" data-change="exam-date" aria-label="Ngày thi chính" />
      </div>
    </div>

    <div class="card" style="margin-bottom:14px">
      <form class="row" data-submit="add-countdown">
        <input name="title" class="input grow" placeholder="Thêm cột mốc mới..." required />
        <input name="date" type="date" class="input" required />
        <button type="submit" class="btn btn-primary">${icon("plus")} Thêm mốc</button>
      </form>
    </div>

    <div class="grid-3">
      ${state.countdowns.map((c) => `
        <div class="card">
          <div class="card-head">
            <h3 class="card-title">${esc(c.title)}</h3>
            <button class="icon-btn" style="width:26px;height:26px" data-action="delete-countdown" data-id="${esc(c.id)}" aria-label="Xóa mốc">${icon("trash")}</button>
          </div>
          <div class="kpi-value kpi-accent">${daysUntil(c.date)} ngày</div>
          <div class="kpi-meta">${formatDateVN(c.date)}</div>
        </div>
      `).join("")}
    </div>
  `;
}

function viewProfile() {
  const totalMins = Object.values(state.activityLog).reduce((a, b) => a + Number(b || 0), 0);
  const doneTasks = state.taskHistory.length + state.tasks.filter((t) => t.done).length;
  return `
    <div class="page-header">
      <div>
        <h1 class="page-title">Hồ sơ cá nhân</h1>
        <p class="page-sub">Thông tin được lưu trữ cục bộ an toàn trên trình duyệt (IndexedDB + localStorage).</p>
      </div>
    </div>

    <div class="card" style="margin-bottom:16px">
      <div class="profile-hero">
        <div class="avatar avatar-lg" id="profileAvatarPreview"></div>
        <div class="stack" style="flex:1;min-width:220px">
          <div>
            <strong style="font-size:18px">${esc(state.profile.name)}</strong>
            <div class="kpi-meta">@${esc(state.profile.handle)} · ${esc(state.profile.grade)}</div>
          </div>
          <div class="row">
            <label class="btn btn-primary" style="cursor:pointer">
              ${icon("upload")} Tải / Đổi ảnh đại diện
              <input type="file" accept="image/png,image/jpeg,image/webp" hidden data-change="upload-avatar" />
            </label>
            <button class="btn btn-danger" data-action="remove-avatar" ${state.profile.hasAvatar ? "" : "disabled"}>Xóa ảnh / Mặc định</button>
          </div>
          <small class="kpi-meta">Ảnh tự tối ưu về kích thước tối đa 160×160 để giữ RAM thấp và hiển thị đồng bộ toàn hệ thống.</small>
        </div>
      </div>
    </div>

    <div class="grid-3">
      <div class="card"><div class="kpi-label">Tổng thời gian đã học</div><div class="kpi-value">${(totalMins / 60).toFixed(1)} giờ</div><div class="kpi-meta">${totalMins} phút</div></div>
      <div class="card"><div class="kpi-label">Chuỗi ngày học liên tiếp</div><div class="kpi-value kpi-accent">🔥 ${state.profile.streak} ngày</div><div class="kpi-meta">${state.focus.sessionsTotal} phiên tập trung</div></div>
      <div class="card"><div class="kpi-label">Thành tích hoàn thành</div><div class="kpi-value">${doneTasks} việc</div><div class="kpi-meta">${state.flashcardStats.totalReviews} lượt ôn Flashcard</div></div>
    </div>

    <div class="card" style="max-width:680px">
      <form class="stack" data-submit="save-profile">
        <div class="grid-2" style="margin-bottom:0">
          <label class="field">
            <span class="field-label">Tên hiển thị</span>
            <input name="name" class="input" maxlength="60" value="${esc(state.profile.name)}" required />
          </label>
          <label class="field">
            <span class="field-label">Biệt danh (Handle)</span>
            <input name="handle" class="input" maxlength="40" value="${esc(state.profile.handle)}" />
          </label>
        </div>
        <div class="grid-2" style="margin-bottom:0">
          <label class="field">
            <span class="field-label">Lớp / Nhóm học tập</span>
            <input name="grade" class="input" maxlength="80" value="${esc(state.profile.grade)}" />
          </label>
          <label class="field">
            <span class="field-label">Mục tiêu học tập chính</span>
            <input name="mainGoal" class="input" maxlength="120" value="${esc(state.profile.mainGoal || "")}" />
          </label>
        </div>
        <label class="field">
          <span class="field-label">Mô tả cá nhân</span>
          <textarea name="bio" class="textarea" rows="3" maxlength="300">${esc(state.profile.bio)}</textarea>
        </label>
        <div class="row-between">
          <span class="badge badge-neutral">Lưu trữ cục bộ (Offline-first)</span>
          <button type="submit" class="btn btn-primary">Lưu hồ sơ</button>
        </div>
      </form>
    </div>
  `;
}

function viewSettings() {
  const diag = AppLifecycle.diagnostics();
  const storageKb = (StorageAdapter.usageBytes() / 1024).toFixed(1);
  const heapInfo = (performance && performance.memory)
    ? `${(performance.memory.usedJSHeapSize / 1048576).toFixed(1)} MB`
    : "Đo bằng DevTools → Memory";
  const hasLegacyBackup = Boolean(localStorage.getItem(APP_CONFIG.BACKUP_KEY));

  return `
    <div class="page-header">
      <div>
        <h1 class="page-title">Cài đặt &amp; Chẩn đoán hệ thống</h1>
        <p class="page-sub">Tùy chỉnh giao diện, sao lưu an toàn và kiểm tra Global App Sleep Engine.</p>
      </div>
    </div>

    <div class="grid-2">
      <div class="card">
        <h2 class="card-title" style="margin-bottom:12px">Giao diện &amp; Trải nghiệm</h2>
        <div class="stack">
          <div class="row-between">
            <span>Chế độ hiển thị</span>
            <button class="btn btn-sm" data-action="toggle-theme">${state.ui.theme === "light" ? "Chuyển sang Dark Mode" : "Chuyển sang Giao diện Sáng"}</button>
          </div>
          <div class="row-between">
            <span>Thanh điều hướng bên trái</span>
            <button class="btn btn-sm" data-action="toggle-sidebar">${state.ui.sidebarCollapsed ? "Mở rộng" : "Thu gọn"}</button>
          </div>
          <div class="row-between">
            <span>Bố cục trang chủ</span>
            <button class="btn btn-sm" data-action="reset-home-layout">Khôi phục bố cục mặc định</button>
          </div>
          <label class="row-between" style="cursor:pointer">
            <span>Giảm chuyển động (Tiết kiệm GPU)</span>
            <input type="checkbox" ${state.ui.reducedMotion ? "checked" : ""} data-change="toggle-motion" />
          </label>
        </div>
      </div>

      <div class="card">
        <h2 class="card-title" style="margin-bottom:12px">Sao lưu &amp; Bảo toàn dữ liệu</h2>
        <div class="stack">
          <div class="kpi-meta">Dung lượng dữ liệu cục bộ hiện dùng: <strong>${storageKb} KB</strong> · Múi giờ: <strong>Asia/Ho_Chi_Minh</strong></div>
          <div class="row">
            <button class="btn btn-primary" data-action="export-json">Xuất sao lưu JSON</button>
            <label class="btn" style="cursor:pointer">
              Nhập tệp JSON
              <input type="file" accept="application/json" hidden data-change="import-json" />
            </label>
            ${hasLegacyBackup ? `<button class="btn" data-action="restore-legacy">Khôi phục bản v1</button>` : ""}
          </div>
          <button class="btn btn-danger" style="align-self:flex-start" data-action="factory-reset">Đặt lại dữ liệu mặc định</button>
        </div>
      </div>
    </div>

    <div class="card">
      <div class="card-head">
        <h2 class="card-title">Global App Sleep Engine — Trạng thái thực tế</h2>
        <div class="row">
          <button class="btn btn-sm" data-action="refresh-settings">Làm mới số liệu</button>
          <button class="btn btn-sm btn-primary" data-action="trigger-sleep">Cho StudyHub nghỉ ngơi ngay</button>
        </div>
      </div>
      <div class="diag-grid">
        <div class="diag-box"><small>Trạng thái vòng đời</small><strong>${esc(diag.status)}</strong></div>
        <div class="diag-box"><small>Tự động ngủ sau</small><strong>10 phút</strong></div>
        <div class="diag-box"><small>Interval đang chạy</small><strong>${diag.intervals}</strong></div>
        <div class="diag-box"><small>Timeout đang chờ</small><strong>${diag.timeouts}</strong></div>
        <div class="diag-box"><small>Vòng lặp rAF</small><strong>${diag.rafs}</strong></div>
        <div class="diag-box"><small>Object URL đang mở</small><strong>${diag.objectUrls}</strong></div>
        <div class="diag-box"><small>Số chu kỳ ngủ</small><strong>${diag.sleepCycles}</strong></div>
        <div class="diag-box"><small>Lần ngủ gần nhất</small><strong>${esc(diag.lastSleepAt)}</strong></div>
      </div>
      <div class="kpi-meta" style="margin-top:10px">Bộ nhớ JS Heap: <strong>${esc(heapInfo)}</strong> · Lý do lần ngủ gần nhất: ${esc(diag.lastSleepReason)}.</div>
    </div>
  `;
}

/* =========================================================================
   BẢNG LỆNH NHANH (CTRL + K)
   ========================================================================= */
function openPalette() {
  if (AppLifecycle.status === "SLEEP") return;
  $("#cmdModal").classList.remove("hidden");
  const input = $("#cmdInput");
  input.value = "";
  cmdSelected = 0;
  renderPaletteHits("");
  AppLifecycle.registerTimeout(() => input.focus(), 10, "app", "cmd-focus");
}

function closePalette() {
  const modal = $("#cmdModal");
  if (!modal || modal.classList.contains("hidden")) return;
  modal.classList.add("hidden");
  $("#openSearchBtn")?.focus();
}

function buildCommandItems(query) {
  const q = query.trim().toLowerCase();
  const items = [];
  NAV_GROUPS.forEach((g) => g.items.forEach((it) => {
    items.push({ label: it.label, type: "Trang", run: () => navigate(it.id) });
  }));
  items.push({ label: "Chỉnh sửa bố cục trang chủ", type: "Lệnh", run: () => { homeEditMode = true; navigate("dashboard"); } });
  items.push({ label: "Đổi giao diện Sáng / Dark Mode", type: "Lệnh", run: () => toggleTheme() });
  items.push({ label: "Bắt đầu phiên tập trung ngay", type: "Lệnh", run: () => { FocusEngine.start(); navigate("focus"); } });
  items.push({ label: "Cho StudyHub nghỉ ngơi ngay (ngủ / sleep)", type: "Lệnh", run: () => AppLifecycle.enterSleep("Bảng lệnh nhanh") });
  items.push({ label: "Xuất tệp sao lưu JSON", type: "Lệnh", run: () => exportJson() });
  state.tasks.filter((t) => !t.done).slice(0, 10).forEach((t) => {
    items.push({ label: t.text, type: "Nhiệm vụ", run: () => { plannerTab = "daily"; navigate("planner"); } });
  });
  state.flashcards.slice(0, 10).forEach((d) => {
    items.push({ label: d.title, type: "Flashcard", run: () => { activeDeckId = d.id; deckMode = "review"; cardFlipped = false; navigate("flashcards"); } });
  });
  state.library.slice(0, 24).forEach((l) => {
    const lbl = l.type === "note" ? "Ghi chú" : l.type === "formula" ? "Công thức" : l.type === "pdf" ? "PDF" : "Link web";
    items.push({
      label: l.title,
      type: lbl,
      run: () => {
        if (l.type === "bookmark") {
          linksCatFilter = "all";
          linksQuery = "";
          navigate("links");
        } else {
          libraryTab = l.type;
          if (l.type === "note") activeNoteId = l.id;
          navigate("library");
        }
      }
    });
  });
  return items.filter((i) => !q || (i.label + " " + i.type).toLowerCase().includes(q)).slice(0, 18);
}

function renderPaletteHits(query) {
  cmdCurrentHits = buildCommandItems(query);
  if (cmdSelected >= cmdCurrentHits.length) cmdSelected = 0;
  $("#cmdResults").innerHTML = cmdCurrentHits.length
    ? cmdCurrentHits.map((it, i) => `
        <button class="cmd-item ${i === cmdSelected ? "selected" : ""}" role="option" data-action="run-cmd" data-idx="${i}">
          <span>${esc(it.label)}</span>
          <small class="kpi-meta">${esc(it.type)}</small>
        </button>
      `).join("")
    : `<div class="empty-state" style="border:none;padding:18px">Không tìm thấy kết quả phù hợp.</div>`;
}

/* =========================================================================
   CÁC HÀNH ĐỘNG NGHIỆP VỤ
   ========================================================================= */
function toggleTheme() {
  state.ui.theme = state.ui.theme === "light" ? "dark" : "light";
  applyUiPrefs();
  Store.saveNow();
  if (currentView === "settings") renderView();
}

function openMobileSidebar() {
  $("#sidebar").classList.add("mobile-open");
  $("#sidebarBackdrop").classList.remove("hidden");
}

function closeMobileSidebar() {
  $("#sidebar").classList.remove("mobile-open");
  $("#sidebarBackdrop").classList.add("hidden");
}

function moveWidget(id, dir) {
  const arr = state.homeLayout.widgets;
  const idx = arr.findIndex((w) => w.id === id);
  const next = idx + dir;
  if (idx < 0 || next < 0 || next >= arr.length) return;
  [arr[idx], arr[next]] = [arr[next], arr[idx]];
  Store.saveNow();
  renderView();
}

function reorderWidgetByDrop(sourceId, targetId) {
  if (!sourceId || !targetId || sourceId === targetId) return;
  const arr = state.homeLayout.widgets;
  const from = arr.findIndex((w) => w.id === sourceId);
  const to = arr.findIndex((w) => w.id === targetId);
  if (from < 0 || to < 0) return;
  const [moved] = arr.splice(from, 1);
  arr.splice(to, 0, moved);
  Store.saveNow();
  renderView();
}

function exportJson() {
  Store.flush();
  const blob = new Blob([JSON.stringify(state, null, 2)], { type: "application/json" });
  const url = AppLifecycle.registerObjectUrl(URL.createObjectURL(blob), "view");
  const a = document.createElement("a");
  a.href = url;
  a.download = `studyhub_saoluu_${localDateKey()}.json`;
  a.click();
  AppLifecycle.registerTimeout(() => AppLifecycle.revokeObjectUrl(url), 1500, "app", "revoke-export");
  toast("Đã xuất tệp sao lưu JSON thành công!", "success");
}

function handleToggleTask(id, checked) {
  const t = state.tasks.find((x) => x.id === id);
  if (!t) return;

  if (checked) {
    state.taskHistory.unshift({
      id: uid("hist"),
      text: t.text,
      subjectId: t.subjectId,
      completedAt: formatDateTimeVN()
    });
    if (state.taskHistory.length > 200) state.taskHistory.length = 200;
    recordActivity("task", `Hoàn thành nhiệm vụ: ${t.text}`);

    if (t.repeat === "daily" || t.repeat === "weekly") {
      const step = t.repeat === "daily" ? 1 : 7;
      const baseDate = t.deadline || localDateKey();
      t.deadline = addDaysKey(step, baseDate);
      t.done = false;
      toast(`Đã ghi nhận hoàn thành & tự dời lịch lặp sang ${formatDateVN(t.deadline)}.`, "success");
    } else {
      t.done = true;
    }
  } else {
    t.done = false;
  }

  Store.saveNow();
  renderSidebar();
  if (currentView === "planner" && $("#plannerListArea")) {
    $("#plannerListArea").innerHTML = renderPlannerListContent();
  } else {
    renderView();
  }
}

function rateFlashcard(deckId, cardId, rating) {
  const deck = state.flashcards.find((d) => d.id === deckId);
  const card = deck && (deck.cards || []).find((c) => c.id === cardId);
  if (!card) return;

  const today = localDateKey();
  let interval = Number(card.intervalDays || 0);
  let ease = Number(card.ease || 2.5);
  let reps = Number(card.reps || 0);

  if (rating === 1) {
    reps = 0;
    interval = 1;
    ease = Math.max(1.3, ease - 0.2);
  } else if (rating === 2) {
    reps = reps + 1;
    interval = Math.max(2, Math.round((interval || 1) * 1.2));
    ease = Math.max(1.3, ease - 0.1);
  } else if (rating === 3) {
    reps = reps + 1;
    interval = reps === 1 ? 3 : reps === 2 ? 6 : Math.round(interval * ease);
  } else {
    reps = reps + 1;
    interval = reps === 1 ? 5 : Math.round(Math.max(4, interval) * ease * 1.3);
    ease = Math.min(3.0, ease + 0.15);
  }

  card.reps = reps;
  card.intervalDays = Math.min(180, interval);
  card.ease = Number(ease.toFixed(2));
  card.nextReview = addDaysKey(card.intervalDays, today);

  if (state.flashcardStats.lastReviewDate !== today) {
    state.flashcardStats.reviewedToday = 0;
    state.flashcardStats.lastReviewDate = today;
  }
  state.flashcardStats.reviewedToday += 1;
  state.flashcardStats.totalReviews += 1;
  state.activityLog[today] = (state.activityLog[today] || 0) + 1;

  recordActivity("flashcard", `Ôn thẻ "${deck.title}" — hẹn ôn lại ${formatDateVN(card.nextReview)}`);
  cardFlipped = false;
  Store.saveNow();
  renderSidebar();
  renderView();
}

/* =========================================================================
   ỦY QUYỀN SỰ KIỆN TẬP TRUNG (ZERO LISTENER TRÙNG LẶP / ZERO INLINE HANDLER)
   ========================================================================= */
function bindGlobalEvents() {
  document.addEventListener("click", async (e) => {
    const cmdBackdrop = $("#cmdModal");
    if (e.target === cmdBackdrop) { closePalette(); return; }

    const el = e.target.closest("[data-action]");
    if (!el) return;
    const action = el.dataset.action;

    if (AppLifecycle.status === "SLEEP" && action !== "wake-app") return;

    switch (action) {
      case "wake-app":
        AppLifecycle.wakeUp("Nút đánh thức");
        break;
      case "trigger-sleep":
        AppLifecycle.enterSleep("Nhấn nút nghỉ ngơi");
        break;
      case "navigate":
        if (el.dataset.tab) plannerTab = el.dataset.tab;
        navigate(el.dataset.view);
        break;
      case "toggle-sidebar":
        state.ui.sidebarCollapsed = !state.ui.sidebarCollapsed;
        applyUiPrefs();
        Store.saveNow();
        if (currentView === "settings") renderView();
        break;
      case "open-mobile-sidebar":
        openMobileSidebar();
        break;
      case "close-mobile-sidebar":
        closeMobileSidebar();
        break;
      case "toggle-theme":
        toggleTheme();
        break;
      case "open-palette":
        openPalette();
        break;
      case "close-palette":
        closePalette();
        break;
      case "run-cmd": {
        const hit = cmdCurrentHits[Number(el.dataset.idx)];
        closePalette();
        if (hit) hit.run();
        break;
      }

      /* TRANG CHỦ TÙY CHỈNH */
      case "toggle-home-edit":
        homeEditMode = !homeEditMode;
        if (!homeEditMode) {
          Store.saveNow();
          toast("Đã lưu bố cục trang chủ cá nhân.", "success");
        }
        renderView();
        break;
      case "move-widget":
        moveWidget(el.dataset.id, Number(el.dataset.dir));
        break;
      case "hide-widget": {
        const w = state.homeLayout.widgets.find((x) => x.id === el.dataset.id);
        if (w) w.visible = false;
        Store.saveNow();
        renderView();
        break;
      }
      case "reset-home-layout":
        if (!confirm("Khôi phục bố cục trang chủ về mặc định?")) break;
        state.homeLayout = createDefaultHomeLayout();
        Store.saveNow();
        renderView();
        toast("Đã khôi phục bố cục trang chủ mặc định.");
        break;
      case "quick-add-task":
        plannerTab = "daily";
        navigate("planner");
        AppLifecycle.registerTimeout(() => $("#newTaskInput")?.focus(), 20, "view", "task-focus");
        break;
      case "start-focus-now":
        FocusEngine.start();
        navigate("focus");
        break;

      /* KẾ HOẠCH HỌC TẬP */
      case "planner-tab":
        plannerTab = el.dataset.tab;
        plannerLimit = APP_CONFIG.PAGE_BATCH;
        renderView();
        break;
      case "planner-filter":
        plannerFilter = el.dataset.filter;
        plannerLimit = APP_CONFIG.PAGE_BATCH;
        renderView();
        break;
      case "more-planner":
        plannerLimit += APP_CONFIG.PAGE_BATCH;
        $("#plannerListArea").innerHTML = renderPlannerListContent();
        break;
      case "month-shift": {
        const d = Number(el.dataset.delta);
        monthOffset = d === 0 ? 0 : monthOffset + d;
        renderView();
        break;
      }
      case "delete-task":
        if (!confirm("Xóa nhiệm vụ này?")) break;
        state.tasks = state.tasks.filter((t) => t.id !== el.dataset.id);
        Store.saveNow();
        renderSidebar();
        if (currentView === "planner" && $("#plannerListArea")) $("#plannerListArea").innerHTML = renderPlannerListContent();
        else renderView();
        break;
      case "clear-task-history":
        if (!confirm("Xóa toàn bộ lịch sử nhiệm vụ đã hoàn thành?")) break;
        state.taskHistory = [];
        Store.saveNow();
        renderView();
        break;
      case "delete-schedule":
        state.schedule = state.schedule.filter((s) => s.id !== el.dataset.id);
        Store.saveNow();
        renderView();
        break;

      /* MÔN HỌC */
      case "toggle-subject-expand":
        expandedSubjectId = expandedSubjectId === el.dataset.id ? null : el.dataset.id;
        renderView();
        break;
      case "start-edit-subject":
        editingSubjectId = el.dataset.id;
        renderView();
        break;
      case "cancel-edit-subject":
        editingSubjectId = null;
        renderView();
        break;
      case "open-subject-docs":
        libraryQuery = el.dataset.name || "";
        libraryTab = "note";
        navigate("library");
        break;
      case "delete-subject":
        if (state.subjects.length <= 1) { toast("Cần giữ lại ít nhất 1 môn học."); break; }
        if (!confirm("Xóa môn học này cùng danh sách chuyên đề bên trong?")) break;
        state.subjects = state.subjects.filter((s) => s.id !== el.dataset.id);
        Store.saveNow();
        renderView();
        break;
      case "delete-topic": {
        const s = state.subjects.find((x) => x.id === el.dataset.sid);
        if (s) s.topics = (s.topics || []).filter((t) => t.id !== el.dataset.tid);
        Store.saveNow();
        renderView();
        break;
      }

      /* THƯ VIỆN KIẾN THỨC */
      case "library-tab":
        libraryTab = el.dataset.tab;
        libraryLimit = APP_CONFIG.PAGE_BATCH;
        if (activePdfUrl) {
          AppLifecycle.revokeObjectUrl(activePdfUrl);
          activePdfUrl = null;
          activePdfTitle = "";
        }
        renderView();
        break;
      case "filter-lib-tag":
        libraryTagFilter = el.dataset.tag || "";
        renderView();
        break;
      case "clear-lib-tag":
        libraryTagFilter = "";
        renderView();
        break;
      case "more-library":
        libraryLimit += APP_CONFIG.PAGE_BATCH;
        $("#libraryListArea").innerHTML = renderLibraryListHtml();
        break;
      case "select-note":
        activeNoteId = el.dataset.id;
        $("#libraryListArea").innerHTML = renderLibraryListHtml();
        break;
      case "toggle-lib-pin": {
        const item = state.library.find((x) => x.id === el.dataset.id);
        if (item) item.pinned = !item.pinned;
        Store.saveNow();
        $("#libraryListArea").innerHTML = renderLibraryListHtml();
        break;
      }
      case "delete-library": {
        if (!confirm("Xóa mục này khỏi thư viện kiến thức?")) break;
        const item = state.library.find((x) => x.id === el.dataset.id);
        if (item && item.source === "local") await MediaDB.del("files", item.id);
        state.library = state.library.filter((x) => x.id !== el.dataset.id);
        if (activeNoteId === el.dataset.id) activeNoteId = null;
        if (activePdfUrl && item && item.title === activePdfTitle) {
          AppLifecycle.revokeObjectUrl(activePdfUrl);
          activePdfUrl = null;
          activePdfTitle = "";
        }
        Store.saveNow();
        $("#libraryListArea").innerHTML = renderLibraryListHtml();
        break;
      }
      case "open-local-pdf": {
        const item = state.library.find((x) => x.id === el.dataset.id);
        if (!item) break;
        const blob = await MediaDB.get("files", item.id);
        if (!(blob instanceof Blob)) {
          toast("Không tìm thấy tệp PDF trong trình duyệt.", "error");
          break;
        }
        if (activePdfUrl) AppLifecycle.revokeObjectUrl(activePdfUrl);
        activePdfUrl = AppLifecycle.registerObjectUrl(URL.createObjectURL(blob), "view");
        activePdfTitle = item.title;
        $("#libraryListArea").innerHTML = renderLibraryListHtml();
        break;
      }
      case "close-pdf":
        if (activePdfUrl) AppLifecycle.revokeObjectUrl(activePdfUrl);
        activePdfUrl = null;
        activePdfTitle = "";
        $("#libraryListArea").innerHTML = renderLibraryListHtml();
        break;
      case "copy-text":
        try {
          await navigator.clipboard.writeText(el.dataset.text || "");
          toast("Đã sao chép công thức!", "success");
        } catch {
          toast("Trình duyệt không cho phép sao chép tự động.", "error");
        }
        break;

      /* LINK & TÀI LIỆU WEB */
      case "links-cat-filter":
        linksCatFilter = el.dataset.cat || "all";
        renderView();
        break;
      case "filter-links-tag":
        linksQuery = el.dataset.tag || "";
        renderView();
        break;
      case "clear-links-query":
        linksQuery = "";
        renderView();
        break;
      case "toggle-link-pin": {
        const item = state.library.find((x) => x.id === el.dataset.id);
        if (item) item.pinned = !item.pinned;
        Store.saveNow();
        $("#linksListArea").innerHTML = renderLinksListHtml();
        break;
      }
      case "delete-link": {
        if (!confirm("Xóa link tài liệu này?")) break;
        state.library = state.library.filter((x) => x.id !== el.dataset.id);
        Store.saveNow();
        renderView();
        break;
      }
      case "copy-link":
        try {
          await navigator.clipboard.writeText(el.dataset.text || "");
          toast("Đã sao chép đường dẫn!", "success");
        } catch {
          toast("Trình duyệt không cho phép sao chép tự động.", "error");
        }
        break;

      /* FLASHCARD */
      case "open-deck":
        activeDeckId = el.dataset.id;
        deckMode = el.dataset.mode || "review";
        cardFlipped = false;
        renderView();
        break;
      case "close-deck":
        activeDeckId = null;
        cardFlipped = false;
        renderView();
        break;
      case "deck-mode":
        deckMode = el.dataset.mode;
        cardFlipped = false;
        renderView();
        break;
      case "flip-card":
        cardFlipped = !cardFlipped;
        renderView();
        break;
      case "rate-card":
        rateFlashcard(activeDeckId, el.dataset.cid, Number(el.dataset.rating));
        break;
      case "delete-deck":
        if (!confirm("Xóa bộ Flashcard này cùng toàn bộ thẻ bên trong?")) break;
        state.flashcards = state.flashcards.filter((d) => d.id !== el.dataset.id);
        Store.saveNow();
        renderSidebar();
        renderView();
        break;
      case "delete-card": {
        const deck = state.flashcards.find((d) => d.id === el.dataset.did);
        if (deck) deck.cards = deck.cards.filter((c) => c.id !== el.dataset.cid);
        Store.saveNow();
        renderSidebar();
        renderView();
        break;
      }

      /* C++ & LỖI SAI */
      case "cpp-filter":
        cppLevelFilter = el.dataset.level;
        renderView();
        break;
      case "cpp-delta": {
        const c = state.cppTopics.find((x) => x.id === el.dataset.id);
        if (!c) break;
        c.solved = VALIDATORS.cleanNum(c.solved + Number(el.dataset.delta), 0, c.total, c.solved);
        Store.saveNow();
        const pct = c.total ? Math.round((c.solved / c.total) * 100) : 0;
        const cntEl = $(`#cppCount-${c.id}`);
        const pctEl = $(`#cppPct-${c.id}`);
        const barEl = $(`#cppBar-${c.id}`);
        if (cntEl && pctEl && barEl) {
          cntEl.textContent = `${c.solved}/${c.total} bài`;
          pctEl.textContent = `${pct}%`;
          barEl.style.width = `${pct}%`;
        } else {
          renderView();
        }
        break;
      }
      case "delete-cpp":
        if (!confirm("Xóa chuyên đề C++ này?")) break;
        state.cppTopics = state.cppTopics.filter((c) => c.id !== el.dataset.id);
        Store.saveNow();
        renderView();
        break;
      case "delete-error":
        state.errors = state.errors.filter((x) => x.id !== el.dataset.id);
        Store.saveNow();
        $("#errorsListArea").innerHTML = renderErrorsListHtml();
        break;

      /* THỐNG KÊ, MỤC TIÊU & THÓI QUEN */
      case "analytics-range":
        analyticsRange = el.dataset.range;
        renderView();
        break;
      case "goals-tab":
        goalsTab = el.dataset.tab;
        renderView();
        break;
      case "goal-filter":
        goalHorizonFilter = el.dataset.horizon;
        renderView();
        break;
      case "delete-goal":
        if (!confirm("Xóa mục tiêu này?")) break;
        state.goals = state.goals.filter((g) => g.id !== el.dataset.id);
        Store.saveNow();
        renderView();
        break;
      case "delete-habit":
        if (!confirm("Xóa thói quen này?")) break;
        state.habits = state.habits.filter((h) => h.id !== el.dataset.id);
        Store.saveNow();
        renderView();
        break;

      /* TRUNG TÂM TẬP TRUNG */
      case "focus-preset":
        FocusEngine.applyPreset(el.dataset.preset);
        renderView();
        break;
      case "focus-mode":
        FocusEngine.reset(el.dataset.mode);
        renderView();
        break;
      case "focus-toggle":
        if (state.focus.running) FocusEngine.pause();
        else FocusEngine.start();
        break;
      case "focus-reset":
        FocusEngine.reset(state.focus.mode);
        break;
      case "focus-complete":
        FocusEngine.completeNow();
        break;
      case "toggle-zen":
        FocusEngine.zenMode = !FocusEngine.zenMode;
        $("#appShell").classList.toggle("focus-zen", FocusEngine.zenMode);
        renderView();
        break;
      case "clear-focus-history":
        if (!confirm("Xóa lịch sử các phiên tập trung?")) break;
        state.focusHistory = [];
        Store.saveNow();
        renderView();
        break;

      /* ĐẾM NGƯỢC, HỒ SƠ & CÀI ĐẶT */
      case "delete-countdown":
        state.countdowns = state.countdowns.filter((c) => c.id !== el.dataset.id);
        Store.saveNow();
        renderView();
        break;
      case "remove-avatar":
        if (!confirm("Khôi phục ảnh đại diện về mặc định?")) break;
        await AvatarService.remove();
        if (currentView === "profile") renderView();
        break;
      case "export-json":
        exportJson();
        break;
      case "refresh-settings":
        renderView();
        break;
      case "restore-legacy": {
        if (!confirm("Khôi phục dữ liệu từ bản sao lưu v1?")) break;
        const raw = localStorage.getItem(APP_CONFIG.BACKUP_KEY);
        if (!raw) break;
        state = DATA_MIGRATION.fromLegacy(JSON.parse(raw));
        Store.saveNow();
        applyUiPrefs();
        renderSidebar();
        renderView();
        toast("Đã khôi phục dữ liệu từ bản v1!", "success");
        break;
      }
      case "factory-reset":
        if (!confirm("Bạn có chắc muốn xóa toàn bộ dữ liệu hiện tại và đặt lại về mặc định?")) break;
        if (!confirm("Xác nhận lần cuối: thao tác này không thể hoàn tác nếu bạn chưa xuất tệp JSON.")) break;
        await MediaDB.del("avatars", "current");
        state = createDefaultState();
        Store.saveNow();
        applyUiPrefs();
        await AvatarService.hydrate();
        renderSidebar();
        renderView();
        toast("Đã đặt lại dữ liệu về trạng thái mặc định.");
        break;
    }
  });

  document.addEventListener("change", async (e) => {
    const el = e.target;
    const act = el.dataset.change;
    if (!act) return;

    switch (act) {
      case "home-density":
        state.homeLayout.density = el.value;
        Store.saveNow();
        renderView();
        break;
      case "home-hero-avatar":
        state.homeLayout.showAvatarInHero = el.checked;
        Store.saveNow();
        renderView();
        break;
      case "toggle-widget": {
        const w = state.homeLayout.widgets.find((x) => x.id === el.dataset.id);
        if (w) w.visible = el.checked;
        Store.saveNow();
        renderView();
        break;
      }
      case "toggle-task":
        handleToggleTask(el.dataset.id, el.checked);
        break;
      case "toggle-habit": {
        const h = state.habits.find((x) => x.id === el.dataset.id);
        if (!h) break;
        const today = localDateKey();
        h.completedDates = Array.isArray(h.completedDates) ? h.completedDates : [];
        if (el.checked) {
          if (!h.completedDates.includes(today)) h.completedDates.push(today);
          recordActivity("habit", `Duy trì thói quen: ${h.title}`);
        } else {
          h.completedDates = h.completedDates.filter((d) => d !== today);
        }
        Store.saveNow();
        renderView();
        break;
      }
      case "toggle-topic": {
        const s = state.subjects.find((x) => x.id === el.dataset.sid);
        const tp = s && (s.topics || []).find((x) => x.id === el.dataset.tid);
        if (tp) tp.done = el.checked;
        Store.saveNow();
        renderView();
        break;
      }
      case "upload-avatar":
        if (el.files && el.files[0]) await AvatarService.saveFile(el.files[0]);
        el.value = "";
        if (currentView === "profile") renderView();
        break;
      case "upload-pdf": {
        const file = el.files && el.files[0];
        el.value = "";
        if (!file) break;
        if (file.type !== "application/pdf") { toast("Vui lòng chọn tệp định dạng .pdf", "error"); break; }
        if (file.size > APP_CONFIG.MAX_PDF_BYTES) { toast("Tệp PDF vượt giới hạn 15MB để bảo vệ RAM.", "error"); break; }
        const id = uid("pdf");
        const ok = await MediaDB.put("files", id, file);
        if (!ok) { toast("Không thể lưu tệp PDF vào IndexedDB.", "error"); break; }
        state.library.unshift({
          id, type: "pdf", source: "local", title: file.name,
          category: "Tài liệu PDF", tags: ["pdf"], size: file.size,
          pinned: false, updatedAt: localDateKey()
        });
        recordActivity("library", `Tải lên tài liệu PDF: ${file.name}`);
        Store.saveNow();
        $("#libraryListArea").innerHTML = renderLibraryListHtml();
        toast("Đã thêm tài liệu PDF vào thư viện!", "success");
        break;
      }
      case "focus-subject":
        state.focus.currentSubjectId = el.value;
        Store.saveNow();
        break;
      case "focus-task":
        state.focus.currentTaskId = el.value;
        Store.saveNow();
        break;
      case "focus-cfg": {
        const field = el.dataset.field;
        if (!["focusMin", "shortMin", "longMin"].includes(field)) break;
        state.focus.preset = "custom";
        state.focus[field] = VALIDATORS.cleanNum(el.value, 1, 180, state.focus[field]);
        if (!state.focus.running) FocusEngine.reset(state.focus.mode);
        Store.saveNow();
        renderView();
        break;
      }
      case "focus-sound":
        state.focus.soundEnabled = el.checked;
        Store.saveNow();
        break;
      case "exam-title":
        state.profile.examTitle = VALIDATORS.cleanText(el.value, 120) || state.profile.examTitle;
        Store.saveNow();
        break;
      case "exam-date":
        if (el.value) state.profile.examDate = el.value;
        Store.saveNow();
        renderView();
        break;
      case "toggle-motion":
        state.ui.reducedMotion = el.checked;
        applyUiPrefs();
        Store.saveNow();
        break;
      case "import-json": {
        const file = el.files && el.files[0];
        el.value = "";
        if (!file) break;
        if (!confirm("Nhập tệp sao lưu sẽ thay thế dữ liệu hiện tại. Bạn muốn tiếp tục?")) break;
        try {
          const text = await file.text();
          state = VALIDATORS.sanitizeState(JSON.parse(text));
          Store.saveNow();
          applyUiPrefs();
          await AvatarService.hydrate();
          renderSidebar();
          renderView();
          toast("Đã khôi phục dữ liệu từ tệp JSON!", "success");
        } catch {
          toast("Tệp JSON không hợp lệ hoặc bị hỏng.", "error");
        }
        break;
      }
    }
  });

  document.addEventListener("input", (e) => {
    const el = e.target;
    if (el.id === "cmdInput") {
      cmdSelected = 0;
      renderPaletteHits(el.value);
      return;
    }
    const act = el.dataset.input;
    if (!act) return;

    switch (act) {
      case "search-planner":
        plannerQuery = el.value;
        plannerLimit = APP_CONFIG.PAGE_BATCH;
        $("#plannerListArea").innerHTML = renderPlannerListContent();
        break;
      case "search-library":
        libraryQuery = el.value;
        libraryLimit = APP_CONFIG.PAGE_BATCH;
        $("#libraryListArea").innerHTML = renderLibraryListHtml();
        break;
      case "search-links":
        linksQuery = el.value;
        $("#linksListArea").innerHTML = renderLinksListHtml();
        break;
      case "search-errors":
        errorQuery = el.value;
        $("#errorsListArea").innerHTML = renderErrorsListHtml();
        break;
      case "edit-note-title": {
        const n = state.library.find((x) => x.id === el.dataset.id);
        if (n) { n.title = VALIDATORS.cleanText(el.value, 140); n.updatedAt = localDateKey(); Store.markDirty(); }
        break;
      }
      case "edit-note-tags": {
        const n = state.library.find((x) => x.id === el.dataset.id);
        if (n) { n.tags = VALIDATORS.cleanTags(el.value); n.updatedAt = localDateKey(); Store.markDirty(); }
        break;
      }
      case "edit-note-body": {
        const n = state.library.find((x) => x.id === el.dataset.id);
        if (n) { n.content = el.value; n.updatedAt = localDateKey(); Store.markDirty(); }
        break;
      }
      case "goal-slider": {
        const g = state.goals.find((x) => x.id === el.dataset.id);
        if (g) {
          g.progress = VALIDATORS.cleanNum(el.value, 0, 100, 0);
          g.done = g.progress >= 100;
          const lbl = $(`#goalPct-${g.id}`);
          if (lbl) lbl.textContent = `${g.progress}%`;
          Store.markDirty();
        }
        break;
      }
    }
  });

  document.addEventListener("submit", (e) => {
    const form = e.target.closest("[data-submit]");
    if (!form) return;
    e.preventDefault();
    const act = form.dataset.submit;
    const fd = new FormData(form);

    switch (act) {
      case "add-task": {
        const text = VALIDATORS.cleanText(fd.get("text"), 240);
        if (!text) return;
        state.tasks.unshift({
          id: uid("task"),
          text,
          subjectId: String(fd.get("subjectId") || state.subjects[0].id),
          priority: ["high", "medium", "low"].includes(fd.get("priority")) ? fd.get("priority") : "medium",
          repeat: ["none", "daily", "weekly"].includes(fd.get("repeat")) ? fd.get("repeat") : "none",
          deadline: String(fd.get("deadline") || ""),
          done: false,
          createdAt: localDateKey()
        });
        recordActivity("task", `Thêm nhiệm vụ: ${text}`);
        Store.saveNow();
        form.reset();
        renderSidebar();
        $("#plannerListArea").innerHTML = renderPlannerListContent();
        toast("Đã thêm nhiệm vụ mới.", "success");
        break;
      }
      case "add-schedule": {
        const title = VALIDATORS.cleanText(fd.get("title"), 120);
        if (!title) return;
        state.schedule.push({
          id: uid("sc"),
          day: VALIDATORS.cleanNum(fd.get("day"), 0, 6, 0),
          time: String(fd.get("time") || "19:00"),
          title,
          subjectId: String(fd.get("subjectId") || state.subjects[0].id)
        });
        Store.saveNow();
        renderView();
        break;
      }
      case "add-subject": {
        const name = VALIDATORS.cleanText(fd.get("name"), 80);
        if (!name) return;
        state.subjects.push({
          id: uid("sub"),
          name,
          hours: VALIDATORS.cleanNum(fd.get("hours"), 0.5, 16, 1),
          color: /^#[0-9a-fA-F]{6}$/.test(fd.get("color")) ? fd.get("color") : "#4F46E5",
          note: VALIDATORS.cleanText(fd.get("note"), 200),
          topics: []
        });
        recordActivity("subject", `Thêm môn học: ${name}`);
        Store.saveNow();
        renderView();
        toast("Đã thêm môn học mới.", "success");
        break;
      }
      case "edit-subject": {
        const s = state.subjects.find((x) => x.id === form.dataset.id);
        const name = VALIDATORS.cleanText(fd.get("name"), 80);
        if (!s || !name) return;
        s.name = name;
        s.hours = VALIDATORS.cleanNum(fd.get("hours"), 0.5, 16, s.hours);
        s.color = /^#[0-9a-fA-F]{6}$/.test(fd.get("color")) ? fd.get("color") : s.color;
        s.note = VALIDATORS.cleanText(fd.get("note"), 200);
        editingSubjectId = null;
        Store.saveNow();
        renderView();
        toast("Đã cập nhật môn học.", "success");
        break;
      }
      case "add-topic": {
        const s = state.subjects.find((x) => x.id === form.dataset.sid);
        const title = VALIDATORS.cleanText(fd.get("title"), 120);
        if (!s || !title) return;
        s.topics = s.topics || [];
        s.topics.push({ id: uid("tp"), title, level: String(fd.get("level") || "Cơ bản"), done: false });
        Store.saveNow();
        renderView();
        break;
      }
      case "add-note": {
        const title = VALIDATORS.cleanText(fd.get("title"), 140);
        if (!title) return;
        const id = uid("note");
        state.library.unshift({
          id, type: "note", title,
          category: VALIDATORS.cleanText(fd.get("category"), 60) || "Chung",
          tags: VALIDATORS.cleanTags(fd.get("tags")),
          content: "", pinned: false, updatedAt: localDateKey()
        });
        activeNoteId = id;
        Store.saveNow();
        form.reset();
        $("#libraryListArea").innerHTML = renderLibraryListHtml();
        break;
      }
      case "add-formula": {
        const title = VALIDATORS.cleanText(fd.get("title"), 120);
        const content = VALIDATORS.cleanText(fd.get("content"), 500);
        if (!title || !content) return;
        state.library.unshift({
          id: uid("fm"), type: "formula", title,
          category: VALIDATORS.cleanText(fd.get("category"), 60) || "Chung",
          tags: VALIDATORS.cleanTags(fd.get("tags")),
          content, pinned: false, updatedAt: localDateKey()
        });
        Store.saveNow();
        form.reset();
        $("#libraryListArea").innerHTML = renderLibraryListHtml();
        break;
      }
      case "add-pdf-link": {
        const title = VALIDATORS.cleanText(fd.get("title"), 140);
        const url = normalizeUserUrl(fd.get("url"));
        if (!title || !url) { toast("Đường dẫn phải bắt đầu bằng https:// hoặc tên miền hợp lệ.", "error"); return; }
        state.library.unshift({
          id: uid("pdf"), type: "pdf", source: "link", title,
          category: VALIDATORS.cleanText(fd.get("category"), 60) || "Tài liệu PDF",
          tags: ["pdf"], url, pinned: false, updatedAt: localDateKey()
        });
        Store.saveNow();
        form.reset();
        $("#libraryListArea").innerHTML = renderLibraryListHtml();
        break;
      }
      case "add-bookmark": {
        const title = VALIDATORS.cleanText(fd.get("title"), 120);
        const url = normalizeUserUrl(fd.get("url"));
        if (!title || !url) { toast("Đường dẫn phải bắt đầu bằng https:// hoặc tên miền hợp lệ.", "error"); return; }
        state.library.unshift({
          id: uid("bm"), type: "bookmark", title,
          category: VALIDATORS.cleanText(fd.get("category"), 60) || "Chung",
          tags: VALIDATORS.cleanTags(fd.get("tags")),
          url, pinned: false, updatedAt: localDateKey()
        });
        Store.saveNow();
        form.reset();
        $("#libraryListArea").innerHTML = renderLibraryListHtml();
        break;
      }
      case "add-link": {
        const title = VALIDATORS.cleanText(fd.get("title"), 120);
        const url = normalizeUserUrl(fd.get("url"));
        if (!title || !url) {
          toast("Đường dẫn không hợp lệ (dùng https:// hoặc tên miền chuẩn).", "error");
          return;
        }
        state.library.unshift({
          id: uid("bm"),
          type: "bookmark",
          title,
          category: VALIDATORS.cleanText(fd.get("category"), 60) || "Chung",
          content: VALIDATORS.cleanText(fd.get("content"), 240),
          tags: VALIDATORS.cleanTags(fd.get("tags")),
          url,
          pinned: false,
          updatedAt: localDateKey()
        });
        recordActivity("library", `Thêm link học tập: ${title}`);
        Store.saveNow();
        renderView();
        toast("Đã lưu link tài liệu mới!", "success");
        break;
      }
      case "add-deck": {
        const title = VALIDATORS.cleanText(fd.get("title"), 120);
        if (!title) return;
        state.flashcards.unshift({
          id: uid("deck"),
          title,
          subjectId: String(fd.get("subjectId") || state.subjects[0].id),
          cards: []
        });
        Store.saveNow();
        renderView();
        toast("Đã tạo bộ Flashcard mới.", "success");
        break;
      }
      case "add-card": {
        const deck = state.flashcards.find((d) => d.id === form.dataset.did);
        const front = VALIDATORS.cleanText(fd.get("front"), 400);
        const back = VALIDATORS.cleanText(fd.get("back"), 600);
        if (!deck || !front || !back) return;
        deck.cards.push({
          id: uid("fc"), front, back,
          reps: 0, intervalDays: 0, ease: 2.5, nextReview: localDateKey()
        });
        Store.saveNow();
        renderSidebar();
        renderView();
        toast("Đã thêm thẻ vào bộ.", "success");
        break;
      }
      case "add-cpp": {
        const name = VALIDATORS.cleanText(fd.get("name"), 100);
        if (!name) return;
        state.cppTopics.push({
          id: uid("cpp"), name, solved: 0,
          total: VALIDATORS.cleanNum(fd.get("total"), 1, 500, 10),
          level: String(fd.get("level") || "Trung bình")
        });
        Store.saveNow();
        renderView();
        break;
      }
      case "add-error": {
        const title = VALIDATORS.cleanText(fd.get("title"), 200);
        const fix = VALIDATORS.cleanText(fd.get("fix"), 300);
        if (!title || !fix) return;
        state.errors.unshift({
          id: uid("err"), title,
          tag: VALIDATORS.cleanText(fd.get("tag"), 30) || "Ghi chú",
          fix, createdAt: localDateKey()
        });
        Store.saveNow();
        form.reset();
        $("#errorsListArea").innerHTML = renderErrorsListHtml();
        break;
      }
      case "add-goal": {
        const text = VALIDATORS.cleanText(fd.get("text"), 200);
        if (!text) return;
        const h = ["day", "week", "month", "year"].includes(fd.get("horizon")) ? fd.get("horizon") : "week";
        state.goals.unshift({ id: uid("g"), text, horizon: h, progress: 0, done: false });
        Store.saveNow();
        renderView();
        break;
      }
      case "add-habit": {
        const title = VALIDATORS.cleanText(fd.get("title"), 160);
        if (!title) return;
        state.habits.unshift({
          id: uid("hb"), title,
          subjectId: String(fd.get("subjectId") || state.subjects[0].id),
          completedDates: []
        });
        Store.saveNow();
        renderView();
        break;
      }
      case "add-countdown": {
        const title = VALIDATORS.cleanText(fd.get("title"), 120);
        const date = String(fd.get("date") || "");
        if (!title || !date) return;
        state.countdowns.push({ id: uid("cd"), title, date });
        Store.saveNow();
        renderView();
        break;
      }
      case "save-profile": {
        state.profile.name = VALIDATORS.cleanText(fd.get("name"), 60) || state.profile.name;
        state.profile.handle = VALIDATORS.cleanText(fd.get("handle"), 40) || state.profile.handle;
        state.profile.grade = VALIDATORS.cleanText(fd.get("grade"), 80);
        state.profile.mainGoal = VALIDATORS.cleanText(fd.get("mainGoal"), 120);
        state.profile.bio = VALIDATORS.cleanText(fd.get("bio"), 300);
        Store.saveNow();
        updateTopbarMeta();
        renderView();
        toast("Đã lưu hồ sơ cá nhân!", "success");
        break;
      }
    }
  });

  /* KÉO THẢ SẮP XẾP WIDGET TRANG CHỦ (NHẸ, KHÔNG DÙNG THƯ VIỆN NGOÀI) */
  document.addEventListener("dragstart", (e) => {
    if (!homeEditMode) return;
    const widget = e.target.closest(".home-widget[data-widget-id]");
    if (!widget) return;
    draggedWidgetId = widget.dataset.widgetId;
    e.dataTransfer.effectAllowed = "move";
    e.dataTransfer.setData("text/plain", draggedWidgetId);
  });

  document.addEventListener("dragover", (e) => {
    if (!homeEditMode || !draggedWidgetId) return;
    const target = e.target.closest(".home-widget[data-widget-id]");
    if (!target || target.dataset.widgetId === draggedWidgetId) return;
    e.preventDefault();
    target.classList.add("drag-over");
  });

  document.addEventListener("dragleave", (e) => {
    const target = e.target.closest(".home-widget[data-widget-id]");
    if (target) target.classList.remove("drag-over");
  });

  document.addEventListener("drop", (e) => {
    if (!homeEditMode || !draggedWidgetId) return;
    const target = e.target.closest(".home-widget[data-widget-id]");
    if (!target) return;
    e.preventDefault();
    target.classList.remove("drag-over");
    reorderWidgetByDrop(draggedWidgetId, target.dataset.widgetId);
    draggedWidgetId = null;
  });

  document.addEventListener("dragend", () => {
    draggedWidgetId = null;
    $$(".home-widget.drag-over").forEach((el) => el.classList.remove("drag-over"));
  });

  /* PHÍM TẮT TOÀN CỤC */
  document.addEventListener("keydown", (e) => {
    const cmdOpen = !$("#cmdModal").classList.contains("hidden");
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
      e.preventDefault();
      if (AppLifecycle.status === "SLEEP") AppLifecycle.wakeUp("Phím tắt Ctrl+K");
      else if (cmdOpen) closePalette();
      else openPalette();
      return;
    }
    if (e.key === "Escape") {
      if (cmdOpen) closePalette();
      else closeMobileSidebar();
      return;
    }
    if (cmdOpen) {
      if (e.key === "ArrowDown" && cmdCurrentHits.length) {
        e.preventDefault();
        cmdSelected = (cmdSelected + 1) % cmdCurrentHits.length;
        renderPaletteHits($("#cmdInput").value);
      } else if (e.key === "ArrowUp" && cmdCurrentHits.length) {
        e.preventDefault();
        cmdSelected = (cmdSelected - 1 + cmdCurrentHits.length) % cmdCurrentHits.length;
        renderPaletteHits($("#cmdInput").value);
      } else if (e.key === "Enter" && cmdCurrentHits[cmdSelected]) {
        e.preventDefault();
        const hit = cmdCurrentHits[cmdSelected];
        closePalette();
        hit.run();
      }
    }
  });

  window.addEventListener("hashchange", () => {
    const next = parseHashView();
    if (next !== currentView) navigate(next);
  });
}

/* =========================================================================
   KHỞI TẠO ỨNG DỤNG
   ========================================================================= */
function hydrateStaticIcons() {
  $$("[data-icon]").forEach((el) => {
    el.innerHTML = icon(el.dataset.icon);
  });
}

(function init() {
  hydrateStaticIcons();
  applyUiPrefs();
  FocusEngine.resetDayIfNeeded();
  FocusEngine.syncFromTimestamp();
  currentView = parseHashView();
  bindGlobalEvents();
  AppLifecycle.init();
  renderSidebar();
  updateTopbarMeta();
  renderView();
  AvatarService.hydrate();
  FocusEngine.ensureTicker();
})();
