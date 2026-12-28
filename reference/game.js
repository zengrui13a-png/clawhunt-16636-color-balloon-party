(function () {
  "use strict";
  // loadMs origin: game.js entry (vendor script already loaded/parsed).
  // It ends after app.start()+first spawn; it excludes vendor download/
  // parse and the first rendered frame / shader compile. See README.
  const startedAt = performance.now();

  const q = new URLSearchParams(location.search);
  // Strict integer params: the whole value must be an integer. Lenient
  // parseInt silently turned "10abc" into 10, "1e2" into 1 and "0x10"
  // into 0, so a malformed/shared URL ran a different match than written.
  const num = (k, d) => {
    const raw = q.get(k);
    if (raw === null || raw.length > 64) return d;
    const t = raw.trim();
    if (!/^[+-]?\d+$/.test(t)) return d;
    // Strip sign/leading zeros before parsing: a 16+ digit value must clamp
    // to the caller's bound (like a 15-digit one), not fall back to the
    // default, and 000...010 is still 10.
    const neg = t.startsWith("-");
    const digits = t.replace(/^[+-]/, "").replace(/^0+(?=\d)/, "");
    if (digits.length > 15) return neg ? -1e15 : 1e15;
    const v = parseInt(digits, 10) * (neg ? -1 : 1);
    return Number.isFinite(v) ? v : d;
  };
  // Explicit seed, parsed exactly (BigInt) and wrapped to uint32, so
  // seed=-1 and seed=4294967296 stay deterministic. null = no valid seed
  // (absent, empty or non-numeric): fresh sequence AND persisted keybinds
  // apply. Previously "?seed=abc" ignored saved binds (q.has check) while
  // still running a fresh sequence, and "?seed=42abc" counted as seeded.
  const seedParam = (() => {
    const raw = q.get("seed");
    if (raw === null || raw.length > 66) return null;
    const t = raw.trim();
    if (!/^[+-]?\d{1,64}$/.test(t)) return null;
    return Number(BigInt(t) & 0xffffffffn);
  })();

  const PALETTES = {
    classic: {
      label: "Classic",
      sky: [0.07, 0.09, 0.24],
      ground: [0.13, 0.18, 0.34],
      colors: [
        { name: "red", hex: "#ef5350", rgb: [0.94, 0.33, 0.31] },
        { name: "blue", hex: "#42a5f5", rgb: [0.26, 0.65, 0.96] },
        { name: "green", hex: "#66bb6a", rgb: [0.4, 0.73, 0.42] },
        { name: "yellow", hex: "#ffee58", rgb: [1, 0.93, 0.35] }
      ]
    },
    neon: {
      label: "Neon",
      sky: [0.05, 0.04, 0.16],
      ground: [0.14, 0.08, 0.28],
      colors: [
        { name: "red", hex: "#ff2e63", rgb: [1, 0.18, 0.39] },
        { name: "blue", hex: "#08d9d6", rgb: [0.03, 0.85, 0.84] },
        { name: "green", hex: "#39ff88", rgb: [0.22, 1, 0.53] },
        { name: "yellow", hex: "#ffd31d", rgb: [1, 0.83, 0.11] }
      ]
    },
    pastel: {
      label: "Pastel",
      sky: [0.14, 0.12, 0.28],
      ground: [0.22, 0.19, 0.36],
      colors: [
        { name: "red", hex: "#ff8fa3", rgb: [1, 0.56, 0.64] },
        { name: "blue", hex: "#7cc6fe", rgb: [0.49, 0.78, 1] },
        { name: "green", hex: "#8ce99a", rgb: [0.55, 0.91, 0.6] },
        { name: "yellow", hex: "#ffe08a", rgb: [1, 0.88, 0.54] }
      ]
    },
    contrast: {
      label: "High-Contrast",
      sky: [0.04, 0.05, 0.11],
      ground: [0.09, 0.11, 0.2],
      colors: [
        { name: "red", hex: "#e63946", rgb: [0.9, 0.22, 0.27] },
        { name: "blue", hex: "#0077ff", rgb: [0, 0.47, 1] },
        { name: "green", hex: "#00c49a", rgb: [0, 0.77, 0.6] },
        { name: "yellow", hex: "#ffb703", rgb: [1, 0.72, 0.01] }
      ]
    }
  };

  const MODES = {
    classic: { label: "Classic", tag: "", desc: "Pure reaction duel: match +1, wrong -1, rhythm beat bar & fastest-grab stats." },
    rush: { label: "Fever Rush", tag: "RUSH", desc: "Tempo gradually speeds up, x3+ streaks earn +1 bonus, plus Golden ★ (+2) balloons!" },
    bomb: { label: "Bomb Party", tag: "BOMB", desc: "Dodge Bomb 💣 (-2), grab Golden ★ (+2), and hit Freeze ❄️ balloons for 4s Slow-Mo!" }
  };

  const DEFAULT_BINDS = [
    { key: "a", code: "KeyA", label: "A" },
    { key: "l", code: "KeyL", label: "L" },
    { key: "v", code: "KeyV", label: "V" },
    { key: "n", code: "KeyN", label: "N" }
  ];

  function labelForKey(key, code) {
    if (code === "Space" || key === " ") return "Space";
    if (code === "ArrowUp") return "↑";
    if (code === "ArrowDown") return "↓";
    if (code === "ArrowLeft") return "←";
    if (code === "ArrowRight") return "→";
    if (code === "Enter") return "Enter";
    if (code && code.startsWith("Key")) return code.slice(3);
    if (code && code.startsWith("Digit")) return code.slice(5);
    if (code && code.startsWith("Numpad")) return "Num" + code.slice(6);
    return (key || code || "?").toUpperCase().slice(0, 6);
  }

  // Canonical key for a physical code; null = code not bindable.
  // R (restart) and M (mute) are reserved global shortcuts, never bindable;
  // F1-F12 likewise (browser functions). Space/Enter/arrows stay bindable
  // because keydown preventDefaults bound keys in every game state.
  const RESERVED_CODES = ["Escape", "Tab", "ShiftLeft", "ShiftRight", "ControlLeft", "ControlRight", "AltLeft", "AltRight", "MetaLeft", "MetaRight", "KeyR", "KeyM", "CapsLock", "ContextMenu", "Pause", "ScrollLock", "NumLock", "PrintScreen", "Insert", "Delete", "Home", "End", "PageUp", "PageDown"];
  function keyForCode(code) {
    // Longest real code is 12 chars ("BracketRight"); cap before any
    // regex/includes work so URL/storage values cannot be arbitrarily long.
    if (typeof code !== "string" || code.length > 16 || RESERVED_CODES.includes(code)) return null;
    let m;
    if ((m = code.match(/^Key([A-Z])$/))) return m[1].toLowerCase();
    if ((m = code.match(/^Digit([0-9])$/))) return m[1];
    if ((m = code.match(/^Numpad([0-9])$/))) return m[1];
    if (code === "Space") return " ";
    if (code === "Enter" || code === "NumpadEnter") return "enter";
    if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(code)) return code.toLowerCase();
    // F1-F12 are never bindable: F5/F11/F12 reload/fullscreen/devtools.
    const punct = { Semicolon: ";", Equal: "=", Comma: ",", Minus: "-", Period: ".", Slash: "/", Backslash: "\\", BracketLeft: "[", BracketRight: "]", Quote: "'", Backquote: "`" };
    if (Object.hasOwn(punct, code)) return punct[code];
    return null;
  }
  function makeBindFromChar(ch) {
    const raw = String(ch || "").trim();
    const k = raw.toLowerCase();
    if (/^[a-z]$/.test(k)) return { key: k, code: "Key" + k.toUpperCase(), label: k.toUpperCase() };
    if (/^[0-9]$/.test(k)) return { key: k, code: "Digit" + k, label: k };
    // Extended form: full physical code, e.g. keys=Space,ArrowUp,KeyQ,Numpad1
    const key = keyForCode(raw);
    if (key !== null) return { key, code: raw, label: labelForKey(key, raw) };
    return null;
  }

  function validBinds(list) {
    if (!Array.isArray(list) || list.length !== 4) return null;
    const codes = new Set();
    const out = [];
    for (const b of list) {
      if (!b || typeof b !== "object" || Array.isArray(b) || typeof b.code !== "string") return null;
      // Key and label are always regenerated from the code, never trusted
      // from storage/URL (XSS + key/code mismatch guard). Duplicate codes
      // are rejected; Digit1 vs Numpad1 may share a key char because
      // matching is code-first.
      const key = keyForCode(b.code);
      if (key === null || codes.has(b.code)) return null;
      codes.add(b.code);
      out.push({ key, code: b.code, label: labelForKey(key, b.code) });
    }
    return out;
  }

  function loadInitialBinds() {
    const paramKeys = q.get("keys");
    if (paramKeys !== null) {
      // Cap before split/map: 4 codes need at most ~51 chars; 128 is generous.
      const parts = paramKeys.length <= 128 ? validBinds(paramKeys.split(",").map(makeBindFromChar)) : null;
      if (parts) return parts;
      return DEFAULT_BINDS.map((b) => ({ ...b }));
    }
    // Deterministic evaluation URLs (valid ?seed=) ignore persisted rebinds so
    // the documented default A/L/V/N always holds unless ?keys= is given.
    if (seedParam !== null) return DEFAULT_BINDS.map((b) => ({ ...b }));
    try {
      const rawSaved = localStorage.getItem("cbp_keybinds_v1");
      // A valid record is ~200 bytes; refuse oversized blobs before parsing.
      const saved = rawSaved && rawSaved.length <= 1024 ? validBinds(JSON.parse(rawSaved)) : null;
      if (saved) return saved;
    } catch {
      // Ignore storage errors
    }
    return DEFAULT_BINDS.map((b) => ({ ...b }));
  }

  let binds = loadInitialBinds();
  const hasExplicitSeed = seedParam !== null;
  // No explicit seed = fresh sequence every visit/restart (real players);
  // explicit ?seed= stays deterministic for verification.
  let seed = hasExplicitSeed ? seedParam : ((Date.now() ^ Math.floor(Math.random() * 4294967296)) >>> 0);
  let duration = Math.min(600, Math.max(3, num("duration", 60)));
  let players = Math.min(4, Math.max(2, num("players", 4)));
  let interval = Math.min(10000, Math.max(200, num("interval", 1300)));
  let paletteKey = Object.hasOwn(PALETTES, q.get("palette") || "") ? q.get("palette") : "classic";
  let modeKey = Object.hasOwn(MODES, q.get("mode") || "") ? q.get("mode") : "classic";
  let showSymbols = q.get("symbols") !== "0" && q.get("symbols") !== "false";

  const SYMBOLS = ["●", "▲", "■", "◆"];
  const PCOLORS = ["#ff8a65", "#4fc3f7", "#aed581", "#ba68c8"];

  function activePalette() {
    return PALETTES[paletteKey];
  }
  function COLORS() {
    return activePalette().colors;
  }
  function activeKeyListText() {
    return binds.slice(0, players).map((b) => b.label).join(" / ");
  }
  function cap(s) {
    return s.charAt(0).toUpperCase() + s.slice(1);
  }

  let rngState = seed >>> 0;
  function rng() {
    rngState = (rngState * 1664525 + 1013904223) >>> 0;
    return rngState / 4294967296;
  }

  let scores = Array(players).fill(0);
  let streaks = Array(players).fill(0);
  let bestStreaks = Array(players).fill(0);
  let fastestMs = Array(players).fill(Infinity);
  let target = 0;
  let current = 0;
  let round = 0;
  let playing = true;
  let paused = false;
  let timeLeft = duration;
  let sequence = [];
  let sequenceTimes = [];
  let lastPress = Array(players).fill(-1e9);
  let loadMs = 0;
  let nextColorAt = 0;
  let matchEndsAt = 0;
  let grabLockUntil = 0;
  let matchShownAt = performance.now();
  let squash = 0;
  let wobble = 0;
  let lastTickSec = -1;
  let lastBarSec = -1;
  let specialKind = "normal"; // "normal" | "golden" | "bomb" | "freeze"
  let savedSpecial = "normal"; // golden/freeze preserved under a bomb tick
  let slowUntil = 0;
  let tickCount = 0;
  let listeningPlayer = -1;
  let pausedAt = null;
  let wasPausedBeforeModal = false;
  let lastNow = performance.now();
  let firstFrame = true;
  function syncPauseBtn() {
    $("pause-btn").textContent = paused ? "▶" : "⏸";
    $("pause-btn").setAttribute("aria-pressed", String(paused));
  }
  function setPaused(v) {
    // A finished match has no clock to pause; entering paused there would
    // pollute pausedAt and shift the settled match's timestamps on resume.
    if (!playing && v) { syncPauseBtn(); return; }
    if (paused === v) { syncPauseBtn(); return; }
    const now = performance.now();
    if (v) {
      pausedAt = now;
      // Zone flash timers run on wall clock: clear them so feedback does
      // not expire/change behind the pause (or leak into the next round).
      for (let i = 0; i < zoneTimers.length; i++) {
        if (zoneTimers[i]) { clearTimeout(zoneTimers[i]); zoneTimers[i] = null; }
      }
      document.querySelectorAll(".zone").forEach((z) => z.classList.remove("flash", "wrong"));
    } else if (pausedAt !== null) {
      const shift = now - pausedAt;
      // matchShownAt === 0 means "no match shown": shifting it would forge
      // a timestamp and corrupt grace/reaction-time maths.
      if (matchShownAt) matchShownAt += shift;
      if (slowUntil) slowUntil += shift;
      if (grabLockUntil) grabLockUntil += shift;
      if (nextColorAt) nextColorAt += shift;
      if (matchEndsAt) matchEndsAt += shift;
      lastPress = lastPress.map((t) => (t > -1e8 ? t + shift : t));
      pausedAt = null;
    }
    paused = v;
    syncPauseBtn();
    if (!paused) lastNow = performance.now();
    updateRuleCue();
  }
  const zoneTimers = Array(4).fill(null);

  const $ = (id) => document.getElementById(id);
  // A focused control inside a just-hidden modal/settlement would still
  // receive Enter/Space activation during play (hidden Apply restarting the
  // match, hidden Resume unpausing, hidden Play-again wiping scores).
  // Drop focus on every overlay transition, and inert the background so
  // Tab cannot reach controls behind an overlay either.
  function blurActive() {
    const el = document.activeElement;
    if (el && el !== document.body && typeof el.blur === "function") el.blur();
  }
  function syncInert() {
    const modalOpen = $("settings-modal").style.display === "flex" || $("help-modal").style.display === "flex";
    const settleOpen = $("settlement").style.display === "flex";
    const errEl = $("engine-error");
    const errOpen = Boolean(errEl && errEl.style.display === "flex");
    $("hud").inert = modalOpen || settleOpen || errOpen;
    $("zones").inert = modalOpen || settleOpen || errOpen;
    $("settlement").inert = modalOpen || errOpen;
  }
  const esc = (v) => String(v).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  // Layered Web Audio: correct = rising arpeggio climbing with combo, wrong = descending buzz.
  let audioCtx = null;
  let muted = (() => {
    try { return localStorage.getItem("cbp_muted_v1") === "1"; } catch { return false; }
  })();
  function persistMuted() {
    try { localStorage.setItem("cbp_muted_v1", muted ? "1" : "0"); } catch {}
  }
  function stopLiveOscillators() {
    liveOscillators.forEach((o) => { try { o.stop(); } catch {} });
    liveOscillators.clear();
  }
  let audioUnlocked = false;
  const liveOscillators = new Set();
  // Create/resume the context inside the gesture itself: iOS Safari only
  // unlocks audio created/resumed during a user gesture, so deferring to
  // the first timer-driven sound (tick/fanfare) can stay silent.
  function unlockAudio() {
    // Check muted BEFORE latching audioUnlocked: if the first gesture is
    // the unmute tap itself, latching first would skip context creation
    // and every later timer-driven sound would stay silent (iOS policy).
    if (muted) return;
    audioUnlocked = true;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      audioCtx = audioCtx || new AC();
      if (audioCtx.state !== "running" && audioCtx.state !== "closed") {
        const resumed = audioCtx.resume();
        if (resumed && typeof resumed.catch === "function") resumed.catch(() => {});
      }
    } catch {}
  }
  window.addEventListener("pointerdown", unlockAudio, { capture: true });
  window.addEventListener("keydown", unlockAudio, { capture: true });
  function tone(f, t0, dur, type, vol) {
    const o = audioCtx.createOscillator();
    const g = audioCtx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f, t0);
    g.gain.setValueAtTime(0, t0);
    g.gain.linearRampToValueAtTime(vol, t0 + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g).connect(audioCtx.destination);
    liveOscillators.add(o);
    o.onended = () => { liveOscillators.delete(o); try { o.disconnect(); g.disconnect(); } catch {} };
    o.start(t0);
    o.stop(t0 + dur + 0.02);
  }
  function sound(kind, combo) {
    if (muted || !audioUnlocked) return;
    try {
      audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
      if (audioCtx.state !== "running") {
        // Older Safari/WebKit resume() returns undefined, not a Promise:
        // calling .catch on it threw and silently muted every sound.
        const resumed = audioCtx.resume();
        if (resumed && typeof resumed.catch === "function") resumed.catch(() => {});
        // Never schedule on a frozen clock: oscillators queued while
        // suspended/interrupted pile up in liveOscillators and all blast
        // at once when the context finally resumes. Drop this sound.
        return;
      }
      const t = audioCtx.currentTime;
      if (kind === "good") {
        const base = 660 * Math.pow(1.059, Math.min(Math.max(Number(combo) || 0, 0), 10));
        tone(base, t, 0.16, "sine", 0.09);
        tone(base * 1.5, t + 0.06, 0.22, "sine", 0.08);
        tone(base * 2, t + 0.12, 0.18, "triangle", 0.045);
      } else if (kind === "golden") {
        [784, 988, 1175, 1568].forEach((f, i) => tone(f, t + i * 0.055, 0.24, "triangle", 0.095));
      } else if (kind === "bad") {
        tone(196, t, 0.2, "sawtooth", 0.045);
        tone(147, t + 0.07, 0.24, "sawtooth", 0.04);
      } else if (kind === "bomb") {
        tone(130, t, 0.28, "sawtooth", 0.075);
        tone(82, t + 0.06, 0.34, "square", 0.06);
      } else if (kind === "bombWarn") {
        tone(310, t, 0.08, "square", 0.03);
        tone(240, t + 0.08, 0.1, "square", 0.03);
      } else if (kind === "freeze") {
        [1046, 1318, 1568].forEach((f, i) => tone(f, t + i * 0.05, 0.22, "sine", 0.07));
      } else if (kind === "tick") {
        tone(1046, t, 0.07, "square", 0.025);
      } else if (kind === "fanfare") {
        [523, 659, 784, 1046].forEach((f, i) => tone(f, t + i * 0.13, 0.34, "triangle", 0.09));
      }
    } catch {
      // Audio unavailable in restricted environments
    }
  }

  // PlayCanvas scene: themed sky, stars, soft 3D clouds, clean PBR balloon + orbiting 3D halo ring + string.
  const canvas = $("game-canvas");
  // Engine failure must be visible above every overlay (HUD z2, fx z4,
  // settlement z5, modals z6), never a silent blank/HUD-only page.
  function showEngineError(message) {
    let err = $("engine-error");
    if (!err) {
      err = document.createElement("div");
      err.id = "engine-error";
      err.setAttribute("role", "alert");
      err.style.cssText = "position:fixed;inset:0;z-index:999;display:flex;align-items:center;justify-content:center;background:rgba(5,7,22,.92);color:#fff;font:700 18px system-ui;text-align:center;padding:24px";
      document.body.appendChild(err);
    }
    err.textContent = message;
    err.style.display = "flex";
    // Background controls must not stay keyboard-reachable under the
    // full-screen error overlay (blind pause/settings/restart).
    blurActive();
    syncInert();
    return err;
  }
  if (typeof pc === "undefined") {
    showEngineError("PlayCanvas engine failed to load (vendor/playcanvas.min.js). Check the file exists and reload.");
    registerGameState(true);
    return;
  }
  let app;
  try {
    app = new pc.Application(canvas, { graphicsDeviceOptions: { antialias: false, powerPreference: "high-performance" } });
    app.graphicsDevice.maxPixelRatio = Math.min(window.devicePixelRatio || 1, 1.25);
    app.setCanvasFillMode(pc.FILLMODE_FILL_WINDOW);
    app.setCanvasResolution(pc.RESOLUTION_AUTO);
  } catch (e) {
    showEngineError("PlayCanvas/WebGL failed to start on this device or browser. Try a browser with WebGL enabled, then reload.");
    registerGameState(true);
    return;
  }
  canvas.addEventListener("webglcontextlost", (e) => {
    // preventDefault allows the browser to restore the context; pause so
    // the match clock does not run while nothing can be seen or answered.
    e.preventDefault();
    if (playing && !paused) setPaused(true);
    showEngineError("Graphics context lost (WebGL). The match is paused — wait for it to restore, or reload the page.");
  });
  canvas.addEventListener("webglcontextrestored", () => {
    const err = $("engine-error");
    if (err) err.style.display = "none";
    syncInert();
    try { fitCamera(); } catch {}
    updateRuleCue();
  });
  app.scene.ambientLight = new pc.Color(0.58, 0.58, 0.72);

  const cam = new pc.Entity("camera");
  cam.addComponent("camera", { clearColor: new pc.Color(...activePalette().sky) });
  cam.setPosition(0, 1.0, 9.2);
  app.root.addChild(cam);
  // Narrow/portrait aspect shrinks the horizontal field of view: pull the
  // camera back so the balloon + halo + sway stay in frame instead of
  // clipping at the edges. Desktop/landscape keeps the tuned 9.2.
  function fitCamera() {
    // Keep the drawing buffer matched to the window (rotation/resize);
    // camera aspect alone leaves a stretched backbuffer.
    try { app.resizeCanvas(); } catch {}
    const aspect = Math.max(0.3, window.innerWidth / Math.max(1, window.innerHeight));
    const z = Math.max(9.2, 6.28 / aspect);
    cam.setPosition(0, 1.0, z);
  }
  fitCamera();
  window.addEventListener("resize", fitCamera);

  const light = new pc.Entity("light");
  light.addComponent("light", { type: "directional", intensity: 1.55 });
  light.setEulerAngles(42, 28, 0);
  app.root.addChild(light);

  const rim = new pc.Entity("rim");
  rim.addComponent("light", { type: "point", intensity: 0.75, range: 16, color: new pc.Color(0.75, 0.85, 1) });
  rim.setPosition(-4.2, 2.4, -3.5);
  app.root.addChild(rim);

  function mat(r, g, b, shine) {
    const m = new pc.StandardMaterial();
    m.diffuse = new pc.Color(r, g, b);
    if (shine !== undefined) {
      m.gloss = shine / 100;
      m.specular = new pc.Color(0.88, 0.9, 0.96);
    }
    m.update();
    return m;
  }

  const ground = new pc.Entity("ground");
  ground.addComponent("render", { type: "plane" });
  const groundMat = mat(...activePalette().ground);
  ground.render.material = groundMat;
  ground.setPosition(0, -2.9, 0);
  ground.setLocalScale(18, 1, 8);
  app.root.addChild(ground);

  // Deterministic decorative stars/clouds (visual RNG separate from gameplay RNG).
  let visState = 1234567;
  const vrng = () => {
    visState = (visState * 1664525 + 1013904223) >>> 0;
    return visState / 4294967296;
  };
  const starMat = mat(1, 0.97, 0.86);
  starMat.emissive = new pc.Color(0.9, 0.85, 0.6);
  starMat.update();
  for (let i = 0; i < 18; i++) {
    const s = new pc.Entity("star");
    s.addComponent("render", { type: "sphere" });
    s.render.material = starMat;
    const sc = 0.025 + vrng() * 0.045;
    s.setLocalScale(sc, sc, sc);
    s.setPosition(-7.5 + vrng() * 15, -0.5 + vrng() * 5.2, -3.5 - vrng() * 2);
    app.root.addChild(s);
  }

  const clouds = [];
  const cloudMat = mat(0.86, 0.9, 1);
  cloudMat.opacity = 0.22;
  cloudMat.emissive = new pc.Color(0.32, 0.36, 0.54);
  cloudMat.blendType = pc.BLEND_NORMAL;
  cloudMat.depthWrite = false;
  cloudMat.update();
  for (let i = 0; i < 3; i++) {
    const c = new pc.Entity("cloud");
    for (let j = 0; j < 3; j++) {
      const puff = new pc.Entity("puff");
      puff.addComponent("render", { type: "sphere" });
      puff.render.material = cloudMat;
      const rad = 1.25 - Math.abs(j - 1) * 0.32;
      puff.setLocalScale(rad * 1.25, rad * 0.72, rad * 0.8);
      puff.setLocalPosition((j - 1) * 0.78, j === 1 ? 0.22 : 0, 0);
      c.addChild(puff);
    }
    c.setPosition(-7 + vrng() * 14, 1.8 + vrng() * 2.2, -3.4 - vrng() * 1.4);
    app.root.addChild(c);
    clouds.push({ e: c, speed: 0.08 + vrng() * 0.12 });
  }

  // Hierarchical balloon entity: single clean PBR specular + orbiting 3D halo torus + knot + string.
  const balloonRoot = new pc.Entity("balloonRoot");
  app.root.addChild(balloonRoot);

  const balloon = new pc.Entity("balloon");
  balloon.addComponent("render", { type: "sphere" });
  const bm = mat(1, 1, 1, 76);
  balloon.render.material = bm;
  balloonRoot.addChild(balloon);

  const halo = new pc.Entity("halo");
  halo.addComponent("render", { type: "torus" });
  const haloMat = mat(1, 0.88, 0.4);
  haloMat.emissive = new pc.Color(1, 0.84, 0.3);
  haloMat.opacity = 0.72;
  haloMat.blendType = pc.BLEND_NORMAL;
  haloMat.depthWrite = false;
  haloMat.update();
  halo.render.material = haloMat;
  halo.setLocalScale(3.15, 0.38, 3.15);
  halo.setLocalEulerAngles(20, 0, 12);
  halo.enabled = false;
  balloonRoot.addChild(halo);

  const knot = new pc.Entity("knot");
  knot.addComponent("render", { type: "cone" });
  knot.render.material = bm;
  knot.setLocalScale(0.32, 0.42, 0.32);
  knot.setLocalPosition(0, -1.03, 0);
  knot.setLocalEulerAngles(180, 0, 0);
  balloonRoot.addChild(knot);

  const stringMat = mat(0.88, 0.9, 0.98);
  stringMat.opacity = 0.7;
  stringMat.blendType = pc.BLEND_NORMAL;
  stringMat.depthWrite = false;
  stringMat.update();
  const balloonString = new pc.Entity("string");
  balloonString.addComponent("render", { type: "cylinder" });
  balloonString.render.material = stringMat;
  balloonString.setLocalScale(0.028, 1.15, 0.028);
  balloonString.setLocalPosition(0, -1.72, 0);
  balloonRoot.addChild(balloonString);

  let balloonY = -0.35;

  function applyThemeColors() {
    const pal = activePalette();
    cam.camera.clearColor = new pc.Color(...pal.sky);
    groundMat.diffuse.set(...pal.ground);
    groundMat.update();
    document.body.classList.toggle("hide-symbols", !showSymbols);
    const tag = (MODES[modeKey] || MODES.classic).tag;
    $("mode-tag").textContent = tag;
    $("mode-tag").style.display = tag ? "inline-block" : "none";
  }

  // Build score cards and touch zones dynamically when player count or keybinds change.
  const scoreEls = [];
  function syncPlayersUI() {
    const container = $("scores");
    container.innerHTML = "";
    scoreEls.length = 0;
    for (let i = 0; i < players; i++) {
      const card = document.createElement("div");
      card.className = "score";
      card.dataset.player = String(i);
      card.style.setProperty("--pc", PCOLORS[i]);
      card.innerHTML = `<span class="pname">PLAYER ${i + 1}</span><b>${scores[i] ?? 0}</b><small>key ${esc(binds[i].label)}</small><span class="combo"></span>`;
      container.appendChild(card);
      scoreEls.push({
        card,
        val: card.querySelector("b"),
        combo: card.querySelector(".combo")
      });
    }
    document.querySelectorAll(".zone").forEach((z, i) => {
      z.style.display = i < players ? "flex" : "none";
      z.style.setProperty("--pc", PCOLORS[i]);
      z.innerHTML = `P${i + 1} TAP<small>key ${esc(binds[i].label)}</small>`;
    });
    $("help-keys-summary").textContent = binds
      .slice(0, players)
      .map((b, i) => `P${i + 1}=${b.label}`)
      .join(" / ");
    // Rebuilt cards must immediately reflect live scores/streaks/leader,
    // not wait for the next press (HUD = state at all times).
    hud();
  }

  function isMatchNow() {
    return specialKind !== "bomb" && current === target;
  }

  function updateRuleCue() {
    const cue = $("rule-cue");
    cue.className = "";
    if (!playing) {
      cue.textContent = "Match finished — press R or click Play again";
      return;
    }
    if (paused) {
      cue.className = "cue-freeze";
      cue.textContent = "⏸ Paused — click ▶ to resume";
      return;
    }
    const tCol = COLORS()[target];
    const tName = cap(tCol.name) + (showSymbols ? " " + SYMBOLS[target] : "");
    const keysStr = activeKeyListText();
    if (specialKind === "bomb") {
      cue.className = "cue-bomb";
      cue.textContent = "💣 BOMB! DON'T PRESS (-2)";
    } else if (isMatchNow()) {
      if (specialKind === "golden") {
        cue.className = "cue-gold";
        cue.textContent = `★ GOLDEN MATCH! Press [ ${keysStr} ] (+2${modeKey === "rush" ? " + streak bonus" : ""})`;
      } else if (specialKind === "freeze") {
        cue.className = "cue-freeze";
        cue.textContent = `❄️ FREEZE MATCH! Press [ ${keysStr} ] for Slow-Mo!`;
      } else {
        cue.className = "cue-match";
        cue.textContent = `🎯 MATCH! Press [ ${keysStr} ] or tap below (+1${modeKey === "rush" ? " + streak bonus" : ""})`;
      }
    } else if (performance.now() < slowUntil) {
      cue.className = "cue-freeze";
      cue.innerHTML = `❄️ Slow-Mo active · Wait for <span class="mini-dot" style="background:${esc(tCol.hex)}"></span> <b>${esc(tName)}</b>`;
    } else if (specialKind === "golden") {
      cue.className = "cue-gold";
      cue.innerHTML = `★ Golden Balloon · Wait for <span class="mini-dot" style="background:${esc(tCol.hex)}"></span> <b>${esc(tName)}</b> (+2${modeKey === "rush" ? " + streak bonus" : ""})`;
    } else if (specialKind === "freeze") {
      cue.className = "cue-freeze";
      cue.innerHTML = `❄️ Freeze Balloon · Wait for <span class="mini-dot" style="background:${esc(tCol.hex)}"></span> <b>${esc(tName)}</b> for Slow-Mo!`;
    } else {
      cue.innerHTML = `Wait for <span class="mini-dot" style="background:${esc(tCol.hex)}"></span> <b>${esc(tName)}</b> — don't press yet`;
    }
  }

  function paint() {
    const cols = COLORS();
    const c = cols[current];
    const tCol = cols[target];
    const match = isMatchNow() && playing;

    if (specialKind === "bomb") {
      bm.diffuse.set(0.14, 0.12, 0.16);
      bm.emissive.set(0.45, 0.06, 0.08);
      haloMat.diffuse.set(1, 0.25, 0.25);
      haloMat.emissive.set(1, 0.18, 0.18);
      haloMat.update();
      halo.enabled = playing;
    } else if (specialKind === "golden") {
      bm.diffuse.set(c.rgb[0], c.rgb[1], c.rgb[2]);
      bm.emissive.set(0.42, 0.32, 0.06);
      haloMat.diffuse.set(1, 0.88, 0.35);
      haloMat.emissive.set(1, 0.82, 0.22);
      haloMat.update();
      halo.enabled = playing;
    } else if (specialKind === "freeze") {
      bm.diffuse.set(c.rgb[0], c.rgb[1], c.rgb[2]);
      bm.emissive.set(0.18, 0.42, 0.55);
      haloMat.diffuse.set(0.5, 0.9, 1);
      haloMat.emissive.set(0.35, 0.82, 1);
      haloMat.update();
      halo.enabled = playing;
    } else {
      bm.diffuse.set(c.rgb[0], c.rgb[1], c.rgb[2]);
      const glowBoost = match ? 0.32 : 0.14;
      bm.emissive.set(c.rgb[0] * glowBoost, c.rgb[1] * glowBoost, c.rgb[2] * glowBoost);
      haloMat.diffuse.set(1, 0.9, 0.45);
      haloMat.emissive.set(1, 0.84, 0.3);
      haloMat.update();
      halo.enabled = match;
    }
    bm.update();

    $("target-swatch").style.background = tCol.hex;
    $("target-swatch").textContent = SYMBOLS[target];
    $("target-name").textContent = tCol.name;
    $("target-symbol").textContent = SYMBOLS[target];
    $("balloon-swatch").style.background = specialKind === "bomb" ? "#26212b" : c.hex;
    // Freeze keeps the colour symbol (colour-blind matching) with ❄️ as a
    // suffix; a bomb reports "bomb" everywhere, never its underlying
    // colour, so HUD/dataset/state cannot read as a grabbable match.
    const balloonSymbol = specialKind === "bomb" ? "💣" : specialKind === "freeze" ? SYMBOLS[current] + "❄️" : SYMBOLS[current];
    $("balloon-swatch").textContent = balloonSymbol;
    $("balloon-color").textContent = specialKind === "bomb" ? "bomb" : c.name;
    $("balloon-symbol").textContent = balloonSymbol;
    document.body.dataset.currentColor = specialKind === "bomb" ? "bomb" : c.name;
    document.body.dataset.targetColor = tCol.name;
    document.body.classList.toggle("match", match);
    document.body.classList.toggle("golden-active", specialKind === "golden" && playing);
    document.body.classList.toggle("bomb-active", specialKind === "bomb" && playing);
    document.body.classList.toggle("frozen-active", (specialKind === "freeze" || performance.now() < slowUntil) && playing);
    updateRuleCue();
  }

  function hud(popP = -1, shakeP = -1) {
    const lead = Math.max(0, ...scores.slice(0, players));
    for (let i = 0; i < players; i++) {
      const el = scoreEls[i];
      if (!el) continue;
      el.val.textContent = String(scores[i]);
      // Combo/fever are Rush/Bomb extras; Classic stays clean.
      const showCombo = modeKey !== "classic";
      el.combo.textContent = showCombo && streaks[i] >= 2 ? `x${streaks[i]} combo` : "";
      el.card.classList.toggle("leader", scores[i] === lead && lead > 0);
      el.card.classList.toggle("fever", showCombo && streaks[i] >= 3);
      if (i === popP) {
        el.card.classList.remove("pop", "shake");
        void el.card.offsetWidth;
        el.card.classList.add("pop");
      } else if (i === shakeP) {
        el.card.classList.remove("pop", "shake");
        void el.card.offsetWidth;
        el.card.classList.add("shake");
      }
    }
    $("timer").textContent = String(Math.max(0, Math.ceil(timeLeft)));
    $("round").textContent = String(round);
    $("timer-bar").style.width = Math.max(0, Math.min(100, (timeLeft / duration) * 100)) + "%";
    document.body.classList.toggle("urgent", playing && timeLeft > 0 && timeLeft <= 5.5);
  }

  function fxFloat(text, color, xPct, sub = "") {
    const fx = $("fx");
    if (!fx) return;
    while (fx.childElementCount > 90) fx.firstElementChild.remove();
    const d = document.createElement("div");
    d.className = "float";
    d.style.left = xPct + "%";
    d.style.top = "48%";
    d.style.color = color;
    d.textContent = text;
    if (sub) {
      const rt = document.createElement("span");
      rt.className = "rt";
      rt.textContent = sub;
      d.appendChild(rt);
    }
    fx.appendChild(d);
    setTimeout(() => d.remove(), 980);
  }

  const motionQuery = window.matchMedia ? window.matchMedia("(prefers-reduced-motion: reduce)") : null;
  let reducedMotion = Boolean(motionQuery && motionQuery.matches);
  const onMotionChange = (e) => {
    reducedMotion = e.matches;
    if (reducedMotion) {
      // Stop motion already in flight; floating score text stays.
      document.body.classList.remove("screen-shake");
      document.querySelectorAll(".particle, .ring").forEach((el) => el.remove());
      squash = 0;
      wobble = 0;
    }
  };
  if (motionQuery) {
    // Safari < 14 MediaQueryList has addListener, not addEventListener
    // (same legacy-Safari class as the AudioContext.resume() guard).
    if (typeof motionQuery.addEventListener === "function") motionQuery.addEventListener("change", onMotionChange);
    else if (typeof motionQuery.addListener === "function") motionQuery.addListener(onMotionChange);
  }
  function fxBurst(hex, count = 26) {
    if (reducedMotion) return;
    const fx = $("fx");
    if (!fx || fx.childElementCount > 90) return;
    const ring = document.createElement("div");
    ring.className = "ring";
    ring.style.left = "50%";
    ring.style.top = "48%";
    ring.style.borderColor = hex;
    fx.appendChild(ring);
    setTimeout(() => ring.remove(), 600);
    for (let i = 0; i < count; i++) {
      const p = document.createElement("div");
      p.className = "particle";
      const a = Math.random() * Math.PI * 2;
      const dist = 95 + Math.random() * 195;
      p.style.left = "50%";
      p.style.top = "48%";
      p.style.background = [hex, "#ffe082", "#ffffff", "#4fc3f7"][i % 4];
      p.style.setProperty("--dx", Math.cos(a) * dist + "px");
      p.style.setProperty("--dy", Math.sin(a) * dist + 130 + "px");
      p.style.setProperty("--rot", Math.random() * 540 - 270 + "deg");
      fx.appendChild(p);
      setTimeout(() => p.remove(), 860);
    }
  }

  function confetti() {
    if (reducedMotion) return;
    const fx = $("fx");
    if (!fx) return;
    for (let i = 0; i < 22; i++) {
      const p = document.createElement("div");
      p.className = "particle";
      p.style.left = Math.random() * 100 + "%";
      p.style.top = "-2%";
      p.style.background = [...PCOLORS, "#ffe082"][i % 5];
      p.style.setProperty("--dx", Math.random() * 160 - 80 + "px");
      p.style.setProperty("--dy", innerHeight * 0.75 + Math.random() * 220 + "px");
      p.style.setProperty("--rot", Math.random() * 720 - 360 + "deg");
      p.style.animationDuration = 1.1 + Math.random() * 0.9 + "s";
      fx.appendChild(p);
      setTimeout(() => p.remove(), 2200);
    }
  }

  function flashZone(p, cls, ms) {
    const zone = document.querySelectorAll(".zone")[p];
    if (!zone) return;
    if (zoneTimers[p]) clearTimeout(zoneTimers[p]);
    zone.classList.remove("flash", "wrong");
    void zone.offsetWidth;
    zone.classList.add(cls);
    zoneTimers[p] = setTimeout(() => {
      zone.classList.remove(cls);
      zoneTimers[p] = null;
    }, ms);
  }

  function screenShake() {
    if (reducedMotion) return;
    document.body.classList.remove("screen-shake");
    void document.body.offsetWidth;
    document.body.classList.add("screen-shake");
  }

  function nextDifferentColor(prev) {
    return (prev + 1 + Math.floor(rng() * 3)) % 4;
  }

  // Simultaneous-press lock, scaled to tempo: at interval=200 a fixed
  // 400ms lock would swallow two whole colour cycles.
  function lockMs() {
    return Math.min(400, Math.floor(interval * 0.8));
  }

  function spawn(first, skipHud = false, nowOpt) {
    const now = Number.isFinite(nowOpt) ? nowOpt : performance.now();
    round++;
    // First spawn leaves nextColorAt unanchored (0): the update loop
    // anchors it on the second frame, so first-frame shader-compile
    // stall cannot eat round 1. Later spawns anchor to the press time.
    // grabLockUntil is NOT cleared here or in tickColor: the press that
    // caused this spawn sets it right after, and a colour tick must not
    // halve the grace window at short intervals.
    nextColorAt = first ? 0 : now + effectiveInterval(now);
    target = Math.floor(rng() * 4);
    current = first ? target : Math.floor(rng() * 4);
    specialKind = "normal";
    savedSpecial = "normal";
    if (!first && modeKey === "rush" && round % 3 === 0) {
      specialKind = "golden";
    } else if (!first && modeKey === "bomb") {
      if (round % 4 === 0) specialKind = "freeze";
      else if (round % 3 === 0) specialKind = "golden";
    }
    sequence.push(COLORS()[current].name);
    sequenceTimes.push(Math.round(now));
    balloonY = reducedMotion ? 0.2 : -0.5;
    squash = reducedMotion ? 0 : 1;
    matchShownAt = isMatchNow() && !first ? now : 0;
    if (!first) {
      const tc = $("target-card");
      tc.classList.remove("target-swap");
      void tc.offsetWidth;
      tc.classList.add("target-swap");
    }
    paint();
    if (!skipHud) hud();
  }

  function effectiveInterval(nowOpt) {
    const now = Number.isFinite(nowOpt) ? nowOpt : performance.now();
    let ms = interval;
    if (modeKey === "rush") {
      // Real-time progress from the match deadline, not last frame's
      // cached timeLeft (stale under low fps / catch-up ticks).
      const remain = matchEndsAt ? Math.max(0, (matchEndsAt - now) / 1000) : timeLeft;
      const progress = Math.min(1, Math.max(0, 1 - remain / duration));
      // Floor scales with the chosen interval: a fixed 260ms floor made
      // Rush at interval=200-259 SLOWER than Classic.
      const floor = Math.min(260, Math.round(interval * 0.68));
      ms = Math.max(floor, Math.round(interval * (1 - 0.32 * progress)));
    }
    if (now < slowUntil) {
      ms = Math.round(ms * 1.55);
    }
    return ms;
  }

  function tickColor(now, quiet = false) {
    tickCount++;
    current = nextDifferentColor(current);
    if (modeKey === "bomb") {
      const wasBomb = specialKind === "bomb";
      if (tickCount % 5 === 0) {
        if (!wasBomb) savedSpecial = specialKind;
        specialKind = "bomb";
        if (!wasBomb && !quiet) sound("bombWarn", 0);
      } else if (wasBomb) {
        // Restore the golden/freeze balloon the bomb interrupted instead
        // of silently eating it.
        specialKind = savedSpecial;
        savedSpecial = "normal";
      }
    }
    sequence.push(COLORS()[current].name);
    sequenceTimes.push(Math.round(now));
    matchShownAt = isMatchNow() ? now : 0;
    // Step from the scheduled tick time, never "now + interval": after a
    // stall the colour/RNG sequence stays the seeded one, with no drift.
    nextColorAt = now + effectiveInterval(now);
    squash = reducedMotion ? 0 : 0.52;
    if (!quiet) paint();
  }

  // Advance every colour tick whose deadline has passed (stall/tab
  // catch-up), so no seeded tick is silently dropped. Intermediate
  // ticks are quiet; one paint+hud at the end keeps HUD = state even
  // when the press that triggered this is then grace/debounce-rejected.
  function advanceColors(now) {
    let ticked = false;
    let guard = 0;
    while (nextColorAt && now >= nextColorAt && guard++ < 10000) {
      tickColor(nextColorAt, true);
      ticked = true;
    }
    if (nextColorAt && now >= nextColorAt) nextColorAt = now + effectiveInterval(now);
    if (ticked) { paint(); hud(); }
    return ticked;
  }

  function press(p, eventTs) {
    if (!playing || paused || !Number.isInteger(p) || p < 0 || p >= players) return;
    // Judge by when the input happened, not when a laggy frame processed
    // it — but only trust eventTs inside the performance.now() clock
    // domain: an epoch-ms or stale timestamp would otherwise swallow
    // every input or forge reaction times.
    const perfNow = performance.now();
    const now = Number.isFinite(eventTs) && eventTs > 0 && Math.abs(eventTs - perfNow) < 2000
      ? Math.min(eventTs, perfNow)
      : perfNow;
    if (matchEndsAt && now >= matchEndsAt) return;
    // Colour deadlines passed but frame has not run yet: advance first
    // (all missed ticks) so a press is never judged on a stale colour.
    advanceColors(now);
    // Grace window after a round swap is unconditional: exempting an
    // instant-match spawn let a simultaneous second press white-grab
    // the new round before anyone could see the new target.
    if (now < grabLockUntil) return;
    if (now - lastPress[p] < lockMs()) return;
    lastPress[p] = now;

    const xPct = ((p + 0.5) / players) * 100;

    if (specialKind === "bomb") {
      scores[p] -= 2;
      streaks[p] = 0;
      wobble = reducedMotion ? 0 : 1;
      sound("bomb", 0);
      screenShake();
      fxFloat("💣 -2", "#ff5252", xPct, "Bomb hit!");
      flashZone(p, "wrong", 420);
      // One bomb, one penalty: advance to a fresh round so the same bomb
      // cannot be pressed repeatedly.
      spawn(false, true, now);
      grabLockUntil = now + lockMs();
      hud(-1, p);
      return;
    }

    if (current === target) {
      streaks[p] += 1;
      if (streaks[p] > bestStreaks[p]) bestStreaks[p] = streaks[p];
      let pts = specialKind === "golden" ? 2 : 1;
      if (modeKey === "rush" && streaks[p] >= 3) pts += 1;
      scores[p] += pts;
      const rtMs = matchShownAt ? Math.max(1, Math.round(now - matchShownAt)) : Infinity;
      if (rtMs < fastestMs[p]) fastestMs[p] = rtMs;
      const rtLabel = rtMs <= 900 ? `⚡ ${rtMs}ms` : "";
      const streakTag = streaks[p] >= 5 ? `UNSTOPPABLE x${streaks[p]}` : streaks[p] >= 3 ? `HOT x${streaks[p]} 🔥` : streaks[p] === 2 ? `x2` : "";
      if (specialKind === "freeze") {
        slowUntil = now + 4000;
        sound("freeze", streaks[p]);
        fxBurst("#80deea", 32);
        fxFloat(`❄️ +${pts} SLOW-MO!`, "#80deea", xPct, rtLabel);
      } else if (specialKind === "golden") {
        sound("golden", streaks[p]);
        fxBurst("#ffd54f", 36);
        fxFloat(`★ +${pts}${streakTag ? " " + streakTag : ""}`, "#ffe082", xPct, rtLabel);
      } else {
        sound("good", streaks[p]);
        fxBurst(COLORS()[current].hex, streaks[p] >= 3 ? 34 : 24);
        fxFloat(`+${pts}${streakTag ? " " + streakTag : ""}`, PCOLORS[p], xPct, rtLabel);
      }
      flashZone(p, "flash", 220);
      spawn(false, true, now);
      grabLockUntil = now + lockMs();
      hud(p, -1);
    } else {
      scores[p] -= 1;
      streaks[p] = 0;
      wobble = reducedMotion ? 0 : 1;
      sound("bad", 0);
      screenShake();
      fxFloat("-1", "#ff6b6b", xPct, "Wrong color!");
      flashZone(p, "wrong", 400);
      hud(-1, p);
    }
  }

  function finish() {
    if (!playing) return;
    playing = false;
    paused = false;
    pausedAt = null;
    wasPausedBeforeModal = false;
    syncPauseBtn();
    timeLeft = 0;
    halo.enabled = false;
    document.body.classList.remove("match", "urgent", "golden-active", "bomb-active", "frozen-active", "screen-shake");
    for (let i = 0; i < zoneTimers.length; i++) {
      if (zoneTimers[i]) { clearTimeout(zoneTimers[i]); zoneTimers[i] = null; }
    }
    document.querySelectorAll(".zone").forEach((z) => z.classList.remove("flash", "wrong"));
    const fx = $("fx");
    if (fx) fx.innerHTML = "";
    $("timer").textContent = "0";
    $("timer-bar").style.width = "0%";
    $("beat-bar").style.width = "0%";
    updateRuleCue();
    const rank = scores.map((s, i) => ({
      p: i + 1,
      s,
      best: bestStreaks[i],
      fast: fastestMs[i]
    })).sort((a, b) => b.s - a.s || a.p - b.p);
    const labels = ["★", "2nd", "3rd", "4th"];
    let place = 0;
    $("settlement").style.display = "flex";
    $("settle-sub").textContent = `Final ranking · ${(MODES[modeKey] || MODES.classic).label} · ${activePalette().label}`;
    $("ranking").innerHTML = rank
      .map((r, i) => {
        if (i > 0 && r.s < rank[i - 1].s) place = i;
        const isLeader = r.s === rank[0].s;
        const metaParts = [];
        if (r.best >= 2) metaParts.push(`x${r.best}`);
        if (Number.isFinite(r.fast)) metaParts.push(`${r.fast}ms`);
        const metaHtml = metaParts.length ? `<span class="rk-meta">${esc(metaParts.join(" · "))}</span>` : "";
        const pcColor = /^#[0-9a-fA-F]{6}$/.test(PCOLORS[r.p - 1] || "") ? PCOLORS[r.p - 1] : "#ffffff";
        return `<li class="${isLeader ? "leader-row" : ""}" data-player="${r.p}" data-score="${r.s}" style="--pc:${pcColor};--i:${i}"><span>${esc(labels[place])} Player ${r.p}: ${r.s}</span>${metaHtml ? `<span class="rk-right">${metaHtml}</span>` : ""}</li>`;
      })
      .join("");
    $("winner").textContent = rank.length > 1 && rank[0].s === rank[1].s ? "Tie game!" : `Player ${rank[0].p} wins!`;
    blurActive();
    syncInert();
    sound("fanfare", 0);
    confetti();
    hud();
  }

  function restart() {
    scores = Array(players).fill(0);
    streaks = Array(players).fill(0);
    bestStreaks = Array(players).fill(0);
    fastestMs = Array(players).fill(Infinity);
    lastPress = Array(players).fill(-1e9);
    grabLockUntil = 0;
    round = 0;
    tickCount = 0;
    specialKind = "normal";
    savedSpecial = "normal";
    slowUntil = 0;
    sequence = [];
    sequenceTimes = [];
    if (!hasExplicitSeed) seed = (seed + 1) >>> 0;
    rngState = seed >>> 0;
    timeLeft = duration;
    // Anchored by the update loop on the first live frame (see spawn):
    // restart must not charge overlay/frame time to the match clock.
    matchEndsAt = 0;
    matchShownAt = 0;
    lastNow = performance.now();
    firstFrame = true;
    playing = true;
    paused = false;
    pausedAt = null;
    wasPausedBeforeModal = false;
    lastTickSec = -1;
    lastBarSec = -1;
    wobble = 0;
    listeningPlayer = -1;
    syncPauseBtn();
    for (let i = 0; i < 4; i++) {
      if (zoneTimers[i]) {
        clearTimeout(zoneTimers[i]);
        zoneTimers[i] = null;
      }
    }
    document.querySelectorAll(".zone").forEach((z) => z.classList.remove("flash", "wrong"));
    scoreEls.forEach((el) => el.card.classList.remove("pop", "shake", "leader", "fever"));
    $("settlement").style.display = "none";
    $("settings-modal").style.display = "none";
    $("help-modal").style.display = "none";
    blurActive();
    syncInert();
    $("fx").innerHTML = "";
    document.body.classList.remove("screen-shake");
    applyThemeColors();
    syncPlayersUI();
    spawn(true);
  }

  // ---- Interactive Settings & Custom Keybindings Panel ----
  const draft = {
    mode: modeKey,
    palette: paletteKey,
    players,
    duration,
    interval,
    symbols: showSymbols,
    sound: !muted,
    binds: binds.map((b) => ({ ...b }))
  };

  function renderSettingsModal() {
    $("opt-mode").innerHTML = Object.entries(MODES)
      .map(([k, m]) => `<button type="button" class="pill${draft.mode === k ? " active" : ""}" data-val="${esc(k)}">${esc(m.label)}</button>`)
      .join("");
    $("opt-mode-desc").textContent = (Object.hasOwn(MODES, draft.mode) ? MODES[draft.mode] : MODES.classic).desc;

    $("opt-palette").innerHTML = Object.entries(PALETTES)
      .map(([k, p]) => {
        const dots = p.colors.map((c) => `<i style="background:${esc(c.hex)}"></i>`).join("");
        return `<button type="button" class="pill${draft.palette === k ? " active" : ""}" data-val="${esc(k)}"><span class="dots">${dots}</span>${esc(p.label)}</button>`;
      })
      .join("");

    $("opt-keys").innerHTML = draft.binds
      .map((b, i) => {
        const active = listeningPlayer === i;
        const dimmed = i >= draft.players ? ' style="opacity:.45;--pc:' + esc(PCOLORS[i]) + '"' : ' style="--pc:' + esc(PCOLORS[i]) + '"';
        return `<button type="button" class="pill key-btn${active ? " listening" : ""}" data-player="${i}"${dimmed}><span class="kp">Player ${i + 1}</span><span class="kv">${active ? "Press key…" : esc(b.label)}</span></button>`;
      })
      .join("");

    $("opt-players").innerHTML = [2, 3, 4]
      .map((n) => `<button type="button" class="pill${draft.players === n ? " active" : ""}" data-val="${n}">${n}P</button>`)
      .join("");

    const durations = [15, 30, 60, 90];
    if (!durations.includes(draft.duration)) durations.push(draft.duration);
    if (!durations.includes(duration)) durations.push(duration);
    $("opt-duration").innerHTML = durations
      .map((d) => `<button type="button" class="pill${draft.duration === d ? " active" : ""}" data-val="${esc(d)}">${esc(d)}s</button>`)
      .join("");

    const tempos = [
      [1600, "Relaxed (1.6s)"],
      [1300, "Normal (1.3s)"],
      [950, "Brisk (0.95s)"],
      [650, "Turbo (0.65s)"]
    ];
    if (!tempos.some(([ms]) => ms === draft.interval)) {
      tempos.push([draft.interval, `Custom (${(draft.interval / 1000).toFixed(2)}s)`]);
    }
    if (!tempos.some(([ms]) => ms === interval)) {
      tempos.push([interval, `Custom (${(interval / 1000).toFixed(2)}s)`]);
    }
    $("opt-interval").innerHTML = tempos
      .map(([ms, lbl]) => `<button type="button" class="pill${draft.interval === ms ? " active" : ""}" data-val="${esc(ms)}">${esc(lbl)}</button>`)
      .join("");

    $("opt-symbols").checked = draft.symbols;
    $("opt-sound").checked = draft.sound;
  }

  const KEYS_HINT_DEFAULT = "Supports letters, digits, arrows, or Space. Collisions swap automatically.";
  function cancelListening() {
    if (listeningPlayer >= 0) {
      listeningPlayer = -1;
      $("opt-keys-hint").textContent = KEYS_HINT_DEFAULT;
    }
  }

  function openSettings() {
    // Re-entry must not overwrite wasPausedBeforeModal with the paused
    // state the first open itself created (close would re-pause forever).
    if ($("settings-modal").style.display === "flex") return;
    const fromHelp = $("help-modal").style.display === "flex";
    $("help-modal").style.display = "none";
    draft.mode = modeKey;
    draft.palette = paletteKey;
    draft.players = players;
    draft.duration = duration;
    draft.interval = interval;
    draft.symbols = showSymbols;
    draft.sound = !muted;
    draft.binds = binds.map((b) => ({ ...b }));
    listeningPlayer = -1;
    $("opt-keys-hint").textContent = KEYS_HINT_DEFAULT;
    if (!fromHelp) wasPausedBeforeModal = paused;
    if (playing) setPaused(true);
    renderSettingsModal();
    $("settings-modal").style.display = "flex";
    blurActive();
    syncInert();
  }

  function closeSettings() {
    if ($("settings-modal").style.display !== "flex") return;
    listeningPlayer = -1;
    $("settings-modal").style.display = "none";
    blurActive();
    syncInert();
    setPaused(wasPausedBeforeModal && playing);
  }

  function openHelp() {
    if ($("help-modal").style.display === "flex") return;
    const fromSettings = $("settings-modal").style.display === "flex";
    $("settings-modal").style.display = "none";
    listeningPlayer = -1;
    if (!fromSettings) wasPausedBeforeModal = paused;
    if (playing) setPaused(true);
    $("help-modal").style.display = "flex";
    blurActive();
    syncInert();
  }

  function closeHelp() {
    if ($("help-modal").style.display !== "flex") return;
    $("help-modal").style.display = "none";
    blurActive();
    syncInert();
    setPaused(wasPausedBeforeModal && playing);
  }

  function syncMuteUI() {
    $("mute").innerHTML = muted
      ? '🔇 <span class="btn-text">Muted</span>'
      : '🔊 <span class="btn-text">Sound</span>';
    $("mute").setAttribute("aria-pressed", String(muted));
  }

  $("opt-mode").addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-val]");
    if (!btn) return;
    if (!Object.hasOwn(MODES, btn.dataset.val)) return;
    draft.mode = btn.dataset.val;
    cancelListening();
    renderSettingsModal();
  });
  $("opt-palette").addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-val]");
    if (!btn) return;
    if (!Object.hasOwn(PALETTES, btn.dataset.val)) return;
    draft.palette = btn.dataset.val;
    cancelListening();
    renderSettingsModal();
  });
  $("opt-keys").addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-player]");
    if (!btn) return;
    const idx = Number(btn.dataset.player);
    if (!Number.isInteger(idx) || idx < 0 || idx > 3) return;
    listeningPlayer = listeningPlayer === idx ? -1 : idx;
    $("opt-keys-hint").textContent =
      listeningPlayer >= 0
        ? `Listening for Player ${listeningPlayer + 1}: press any key (Esc to cancel)`
        : "Supports letters, digits, arrows, or Space. Collisions swap automatically.";
    renderSettingsModal();
  });
  $("opt-reset-keys").addEventListener("click", () => {
    draft.binds = DEFAULT_BINDS.map((b) => ({ ...b }));
    listeningPlayer = -1;
    $("opt-keys-hint").textContent = "Reset to defaults: P1=A / P2=L / P3=V / P4=N";
    renderSettingsModal();
  });
  $("opt-players").addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-val]");
    if (!btn) return;
    const n = Number(btn.dataset.val);
    if (![2, 3, 4].includes(n)) return;
    draft.players = n;
    cancelListening();
    renderSettingsModal();
  });
  $("opt-duration").addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-val]");
    if (!btn) return;
    if (!/^\d+$/.test(btn.dataset.val || "")) return;
    const d = Number(btn.dataset.val);
    if (!Number.isInteger(d) || d < 3 || d > 600) return;
    draft.duration = d;
    cancelListening();
    renderSettingsModal();
  });
  $("opt-interval").addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-val]");
    if (!btn) return;
    if (!/^\d+$/.test(btn.dataset.val || "")) return;
    const ms = Number(btn.dataset.val);
    if (!Number.isInteger(ms) || ms < 200 || ms > 10000) return;
    draft.interval = ms;
    cancelListening();
    renderSettingsModal();
  });
  $("opt-symbols").addEventListener("change", (e) => {
    draft.symbols = e.target.checked;
    cancelListening();
    renderSettingsModal();
  });
  $("opt-sound").addEventListener("change", (e) => {
    draft.sound = e.target.checked;
    cancelListening();
    renderSettingsModal();
  });

  $("opt-apply").addEventListener("click", () => {
    // Re-validate the whole draft at apply time (defense in depth: the
    // click handlers already check, but draft must never be able to put
    // the game into a state the URL parser would have rejected).
    modeKey = Object.hasOwn(MODES, draft.mode) ? draft.mode : modeKey;
    paletteKey = Object.hasOwn(PALETTES, draft.palette) ? draft.palette : paletteKey;
    players = [2, 3, 4].includes(draft.players) ? draft.players : players;
    duration = Number.isInteger(draft.duration) && draft.duration >= 3 && draft.duration <= 600 ? draft.duration : duration;
    interval = Number.isInteger(draft.interval) && draft.interval >= 200 && draft.interval <= 10000 ? draft.interval : interval;
    showSymbols = draft.symbols === true;
    muted = draft.sound !== true;
    const prevBindCodes = binds.map((b) => b.code).join(",");
    binds = validBinds(draft.binds) || binds;
    syncMuteUI();
    persistMuted();
    if (muted) stopLiveOscillators(); else unlockAudio();
    // Persist keybinds only when the user actually changed them here:
    // applying other settings must not overwrite saved binds with a
    // temporary ?keys= URL set. Back to defaults = clear the record.
    if (binds.map((b) => b.code).join(",") !== prevBindCodes) {
      try {
        if (binds.every((b, i) => b.code === DEFAULT_BINDS[i].code)) {
          localStorage.removeItem("cbp_keybinds_v1");
        } else {
          localStorage.setItem("cbp_keybinds_v1", JSON.stringify(binds.map((b) => ({ code: b.code }))));
        }
      } catch {
        // Ignore storage errors
      }
    }
    try {
      const nextQ = new URLSearchParams(location.search);
      nextQ.set("players", String(players));
      nextQ.set("duration", String(duration));
      nextQ.set("interval", String(interval));
      nextQ.set("palette", paletteKey);
      nextQ.set("mode", modeKey);
      nextQ.set("symbols", showSymbols ? "1" : "0");
      nextQ.set("keys", binds.map((b) => b.code).join(","));
      history.replaceState(null, "", `${location.pathname}?${nextQ.toString()}${location.hash}`);
    } catch {
      // Ignore history errors in restricted contexts
    }
    restart();
  });

  $("opt-cancel").addEventListener("click", closeSettings);
  $("opt-close").addEventListener("click", closeSettings);
  $("settings-btn").addEventListener("click", openSettings);
  $("settle-settings").addEventListener("click", openSettings);
  $("help-btn").addEventListener("click", openHelp);
  $("help-close").addEventListener("click", closeHelp);
  $("help-ok").addEventListener("click", closeHelp);
  $("help-open-opt").addEventListener("click", openSettings);
  $("pause-btn").addEventListener("click", () => {
    if (!playing || $("settings-modal").style.display === "flex" || $("help-modal").style.display === "flex") return;
    setPaused(!paused);
  });

  window.addEventListener("keydown", (e) => {
    // IME composition keystrokes are text input, never game input (and
    // Escape during composition cancels the composition, not the modal).
    if (e.isComposing || e.keyCode === 229) return;
    const errEl = $("engine-error");
    if (errEl && errEl.style.display === "flex") return;
    // Keybinding capture mode inside Settings dialog
    if (listeningPlayer >= 0 && $("settings-modal").style.display === "flex") {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === "Escape") {
        listeningPlayer = -1;
        $("opt-keys-hint").textContent = "Rebind cancelled.";
        renderSettingsModal();
        return;
      }
      if (["Shift", "Control", "Alt", "Meta", "Tab"].includes(e.key)) return;
      const canonKey = keyForCode(e.code);
      if (canonKey === null) {
        $("opt-keys-hint").textContent = "That key is reserved (R = restart, M = mute) or not bindable. Press another key.";
        return;
      }
      const newBind = { key: canonKey, code: e.code, label: labelForKey(canonKey, e.code) };
      const conflictIdx = draft.binds.findIndex((b, idx) => idx !== listeningPlayer && b.code === newBind.code);
      if (conflictIdx >= 0) {
        const prev = draft.binds[listeningPlayer];
        draft.binds[conflictIdx] = prev;
        $("opt-keys-hint").textContent = `Player ${listeningPlayer + 1} bound to ${newBind.label} (swapped with Player ${conflictIdx + 1}: ${prev.label}).`;
      } else {
        $("opt-keys-hint").textContent = `Player ${listeningPlayer + 1} bound to ${newBind.label}. Click Apply & Start Match to save.`;
      }
      draft.binds[listeningPlayer] = newBind;
      listeningPlayer = -1;
      renderSettingsModal();
      return;
    }

    if (e.key === "Tab") {
      const modal = $("settings-modal").style.display === "flex" ? $("settings-modal") : $("help-modal").style.display === "flex" ? $("help-modal") : null;
      if (modal) {
        const focusables = [...modal.querySelectorAll("button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href]")].filter((el) => el.offsetParent !== null);
        if (focusables.length) {
          e.preventDefault();
          const idx = focusables.indexOf(document.activeElement);
          const next = e.shiftKey ? focusables[(idx <= 0 ? focusables.length : idx) - 1] : focusables[(idx + 1) % focusables.length];
          next.focus();
        }
        return;
      }
    }
    if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === "Escape") {
      if ($("settings-modal").style.display === "flex") {
        closeSettings();
        return;
      }
      if ($("help-modal").style.display === "flex") {
        closeHelp();
        return;
      }
    }
    // No game shortcut (R/M/player keys) may leak through an open modal
    // or an editable field, in any pause state. Escape/Tab above are
    // the only modal keys; rebind capture is handled earlier still.
    if ($("settings-modal").style.display === "flex" || $("help-modal").style.display === "flex") return;
    const tgt = e.target;
    if (tgt && (tgt.tagName === "INPUT" || tgt.tagName === "TEXTAREA" || tgt.tagName === "SELECT" || tgt.isContentEditable)) return;
    const k = e.key.toLowerCase();
    const activeBinds = binds.slice(0, players);
    let p = activeBinds.findIndex((b) => e.code && b.code === e.code);
    // Key-char fallback ONLY when the event carries no physical code
    // (virtual keyboards/synthetic events). With a code present, an
    // unbound physical key (Numpad1 vs bound Digit1, AZERTY KeyQ
    // producing "a") must never trigger a player.
    if (p < 0 && !e.code) p = activeBinds.findIndex((b) => b.key === k);
    // Bound keys (Space/Enter/arrows included) never scroll the page or
    // activate a focused button, paused/finished included.
    if (p >= 0) e.preventDefault();
    if (paused) {
      if (e.code === "KeyM" || k === "m") $("mute").click();
      return;
    }
    if (!playing && (e.code === "KeyR" || k === "r")) {
      restart();
      return;
    }
    if (p >= 0 && playing) {
      press(p, e.timeStamp);
      return;
    }
    if (e.code === "KeyM" || k === "m") {
      $("mute").click();
    }
  });

  document.querySelectorAll(".zone").forEach((z, i) => {
    z.addEventListener("contextmenu", (ev) => ev.preventDefault());
    z.addEventListener("pointerdown", (ev) => {
      // No isPrimary filter: in local multiplayer every player's finger is
      // a non-primary pointer except the first, and all must register.
      // Only the primary button/tip counts, for every pointer type (mouse
      // right/middle, pen barrel/eraser), and modifier-clicks (macOS
      // Ctrl+click = secondary click) never grab.
      if (ev.button !== 0 || ev.ctrlKey || ev.metaKey || ev.altKey) return;
      ev.preventDefault();
      if (document.activeElement === z) z.blur();
      press(i, ev.timeStamp);
    });
    // Keyboard activation of a focused zone (Enter/Space click, detail 0)
    // grabs for that player; pointer clicks already pressed on pointerdown.
    z.addEventListener("click", (ev) => {
      if (ev.detail === 0) press(i, ev.timeStamp);
    });
  });

  document.querySelectorAll("button").forEach((b) => b.addEventListener("click", () => b.blur()));
  document.addEventListener("visibilitychange", () => {
    if (document.hidden && playing && !paused) setPaused(true);
  });
  // Losing window focus without hiding (clicking another window/app) is
  // the same freeze case as tab-switching: the match clock must not run
  // while the player cannot see or answer it.
  window.addEventListener("blur", () => {
    if (playing && !paused) setPaused(true);
  });
  $("restart").addEventListener("click", () => restart());
  $("mute").addEventListener("click", () => {
    muted = !muted;
    persistMuted();
    if (muted) stopLiveOscillators();
    else unlockAudio(); // unmute gesture itself must create/resume ctx
    syncMuteUI();
  });

  app.on("update", () => {
    const t = performance.now();
    // First frame absorbs shader-compile stall; do not charge it to the match clock.
    // dt cap stays 2s (not 50ms): low-end/software rendering runs 2-5fps and a
    // tight cap would slow the match clock and break rhythm determinism;
    // tab-hidden auto-pause covers the background-clock case instead.
    const isFirst = firstFrame;
    const dt = isFirst ? 0 : Math.max(0, Math.min((t - lastNow) / 1000, 2));
    firstFrame = false;
    lastNow = t;

    if (!reducedMotion) clouds.forEach((c) => {
      const pos = c.e.getPosition();
      pos.x += c.speed * dt;
      if (pos.x > 8.5) pos.x = -8.5;
      c.e.setPosition(pos);
    });

    // First frame only renders (shader compile happens after it): the
    // match clock and colour beat anchor on the second frame, so the
    // compile stall is never charged to round 1.
    if (playing && !paused && !isFirst) {
      if (!matchEndsAt) matchEndsAt = t + timeLeft * 1000;
      if (!matchShownAt && isMatchNow()) matchShownAt = t;
      timeLeft = Math.max(0, (matchEndsAt - t) / 1000);
      if (timeLeft <= 0) {
        finish();
        return;
      }
      const sec = Math.ceil(timeLeft);
      if (sec <= 5 && sec !== lastTickSec) {
        lastTickSec = sec;
        sound("tick", 0);
      }
      // Slow-Mo expiry first, so this frame's interval/beat already use
      // the restored tempo and the cue/class clear on the expiry frame.
      if (slowUntil > 0 && t >= slowUntil) {
        slowUntil = 0;
        paint();
      }
      if (!nextColorAt) nextColorAt = t + effectiveInterval(t);
      advanceColors(t);
      const beatPct = Math.max(0, Math.min(100, ((nextColorAt - t) / effectiveInterval(t)) * 100));
      if (!reducedMotion) balloonY = Math.min(1.2, balloonY + dt * 0.45);
      $("timer").textContent = String(sec);
      // Progress bars are continuous motion: under reduced motion they
      // step once per second instead of sweeping every frame.
      if (!reducedMotion || sec !== lastBarSec) {
        lastBarSec = sec;
        $("beat-bar").style.width = beatPct + "%";
        $("timer-bar").style.width = Math.max(0, Math.min(100, (timeLeft / duration) * 100)) + "%";
      }
      document.body.classList.toggle("urgent", timeLeft > 0 && timeLeft <= 5.5);
    }

    squash *= Math.pow(0.0018, dt);
    if (squash < 0.001) squash = 0;
    wobble *= Math.pow(0.0005, dt);
    if (wobble < 0.001) wobble = 0;

    const matchPulse = !reducedMotion && isMatchNow() && playing && !paused ? 1 + Math.sin(t / 110) * 0.045 : 1;
    const sway = reducedMotion ? 0 : Math.sin(t / 700) * 0.65 + Math.sin(t / 35) * wobble * 0.35;
    const bob = reducedMotion ? 0 : Math.sin(t / 480) * 0.08;
    const sx = 1.48 * (1 + squash * 0.22) * matchPulse;
    const sy = 1.86 * (1 - squash * 0.18) * matchPulse;
    balloonRoot.setPosition(sway, balloonY + bob, 0);
    balloonRoot.setEulerAngles(0, 0, reducedMotion ? 0 : Math.sin(t / 900) * 5 + Math.sin(t / 30) * wobble * 12);
    balloon.setLocalScale(sx, sy, sx);
    if (halo.enabled) {
      if (reducedMotion) {
        halo.setLocalScale(3.1, 0.36, 3.1);
        halo.setLocalEulerAngles(20, 0, 12);
      } else {
        const hs = 3.1 + Math.sin(t / 150) * 0.16;
        halo.setLocalScale(hs, 0.36, hs);
        halo.setLocalEulerAngles(20 + Math.sin(t / 320) * 8, (t / 14) % 360, 12);
      }
    }
  });

  // Registered even on engine failure (with engineError: true) so
  // automation can distinguish "engine dead" from "script hung".
  function registerGameState(engineError = false) {
    window.__GAME_STATE__ = function () {
      return Object.freeze({
        implemented: true,
        engineError,
        seed,
        duration,
        players,
        mode: modeKey,
        palette: paletteKey,
        keys: Object.freeze(binds.slice(0, players).map((b) => b.label)),
        scores: Object.freeze(scores.slice(0, players)),
        streaks: Object.freeze(streaks.slice(0, players)),
        targetColor: COLORS()[target].name,
        currentColor: specialKind === "bomb" ? "bomb" : COLORS()[current].name,
        isTarget: isMatchNow(),
        round,
        playing,
        paused,
        timeLeft: Math.ceil(Math.max(0, timeLeft) * 10) / 10,
        sequence: Object.freeze(sequence.slice()),
        sequenceTimes: Object.freeze(sequenceTimes.slice()),
        loadMs,
        engineVersion: typeof pc !== "undefined" ? pc.version : null
      });
    };
  }

  applyThemeColors();
  syncPlayersUI();
  syncMuteUI();
  // Spawn before app.start(): no frame may run against uninitialised
  // target/current/round, and firstFrame must survive until frame one.
  spawn(true);
  try {
    app.start();
  } catch (e) {
    showEngineError("PlayCanvas/WebGL failed to start on this device or browser. Try a browser with WebGL enabled, then reload.");
    registerGameState(true);
    return;
  }
  loadMs = Math.round(performance.now() - startedAt);
  registerGameState(false);
})();
