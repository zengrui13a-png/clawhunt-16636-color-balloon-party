# Design revision record （设计改版记录）

Platform bonus item. Chronological design decisions for Color Balloon Party.

## v0 — Bid concept (2026-12-26)
- 2–4 player same-screen reaction party game in PlayCanvas; balloon changes
  colour on a rhythm, target colour in HUD, grab on match +1 / wrong -1,
  60s match, settlement ranking, restart with scores cleared.
- Distinct keys P1 A / P2 L / P3 V / P4 N plus touch zones, no cross-talk.
- Fully offline, bundled engine, deterministic hooks
  (`seed`/`duration`/`players`/`interval`, read-only `window.__GAME_STATE__()`).

## v1 — Playable reference + verifier (2026-12-28)
- Starter skeleton (core logic TODO) and complete reference split so the
  task is solvable and gradable.
- 12 Playwright tests mapped R1–R5; three-state anti-evasion evidence
  (starter all-fail / partial-fix fail / reference all-pass).

## v2 — Polish upgrade (2026-12-28)
- Visual/audio/accessibility pass: dusk starfield scene, clouds, glossy
  squash-and-stretch balloon, glassmorphism HUD, particle burst + ring,
  combo chimes, colourblind symbols, wall-clock timing with tick catch-up.

## v3 — Documentation correction (2026-12-28)
- `requirements.md` separated verbatim platform original requirement from
  self-proposed gameplay commitment; added bonus docs and explicit AI
  training/evaluation/rewrite grant in `LICENSES.md`.

## v4 — Independent audit hardening & cross-platform fixes (2026-12-28)
- Fixed Windows `npm run verify` (`npx` ENOENT), Node 24 `fs.cpSync`
  non-ASCII path crash, and `tools/serve.mjs` directory `EISDIR` crash;
  added full run metadata to `logs/playwright-output.log` and `logs/metrics.json`.
- Hardened Playwright verifier (DOM-hidden `#game-canvas` screenshot diff in
  Test 11, global 0-error / 0-external checks across all 12 tests, modifier
  and debounce checks, `R` key restart, post-finish touch lock, 3P mode,
  deep-frozen `__GAME_STATE__()`).
- Scoped grab-grace `grabLockUntil` (200ms in v4, widened to 400ms in v6) to wrong presses only, fixed competition tie
  ranking for 2nd/3rd ties, synced `#timer` / `__GAME_STATE__().timeLeft`,
  added `e.code` IME-safe keys, and synchronized `package.json`/`package-lock.json`.

## v5 — Options panel, colour palettes, upgraded modes & live-playtest polish (2026-12-28)
- Added in-game `⚙ Options` drawer (HUD + Settlement, auto-pauses timer
  while open) for Game Mode (`Classic` default, `Fever Rush`, `Bomb Party`),
  Color Palette (`Classic`, `Neon`, `Pastel`, `High-Contrast` with swatch
  previews), Players (`2/3/4P`), Duration (`15/30/60/90s`), Color Tempo
  (`Chill`/`Normal`/`Fast`/`Turbo` + custom URL value), Colorblind Shapes
  toggle, and Sound toggle — synced to URL query params without breaking
  default zero-friction instant boot or any of the 12 Playwright tests.
- Gameplay upgrades: 3D orbiting golden `torus` halo around the balloon on
  matches, reaction-time (`ms`) fast-grab callouts, wrong-press 3D wobble +
  screen micro-shake, Golden `★ +2` and Bomb `💣 -2` special balloons in
  Rush/Bomb modes, and per-player best-combo + fastest-grab stats in settlement.
- Visual & mobile fixes from live browser playtesting: moved rim light behind
  the balloon (single clean specular highlight), raised balloon spawn floor
  above `#zones`, expanded/flattened `torus` halo so it orbits cleanly
  outside the balloon, rounded cloud puffs, compacted mobile HUD into 3 rows
  with zero settlement overlap, hid keyboard hints on narrow/touch screens,
  and fixed settlement colon alignment.

## v5.1 — Pacing & playability tuning from human playtest (2026-12-28)
- Slowed default Color Tempo from `900ms` to a more comfortable `1300ms`
  (presets: `Relaxed 1.6s`, `Normal 1.3s`, `Brisk 0.95s`, `Turbo 0.65s`).
- Added live colour-flip beat progress bar (`#beat-bar`) inside the Balloon
  card so players can read the exact rhythm before each colour change.
- Added target-swap pop animation on `#target-card` when a new target spawns,
  golden match glow on bottom touch zones, combo milestone callouts
  (`HOT x3 🔥`, `UNSTOPPABLE x5`), quick `⏸` pause/resume button, Fever Rush
  `x3+` streak bonus, and Freeze `❄️` slow-mo balloons + Bomb spawn warning
  tone in Bomb Party mode.

## v5.2 — Prominent center Target spotlight, 100% English UI & custom keybindings (2026-12-28)
- Elevated the Target Color card into a prominent centered hero spotlight
  (`#target-spotlight`) directly above the 3D balloon with a 48px glowing
  color+shape orb, large bold Target Color readout, pulsing `GRAB!` pill,
  and real-time English rule-cue banner (`Wait for ... — don't press yet` vs
  `🎯 MATCH! Press [ A / L / V / N ] or tap below (+1)`).
- Standardized the entire game UI (HUD, live cue, `❓ Help` 3-step modal,
  `⚙ Options & Key Bindings` modal, floating popups, settlement) to 100%
  clean English.
- Added a full Custom Keybinding Editor inside `⚙ Options` (click any P1–P4
  slot and press any letter/digit/arrow/Space key; automatic conflict swap;
  reset to default `A/L/V/N`; persisted via `localStorage` and optional
  `?keys=` URL parameter; live-updates score cards, touch zones, and rule cue).

## v6 — Low-frame-rate robustness re-verification (2026-12-28)
- Re-verified on a slow software-rendering environment (Chromium SwiftShader,
  ~2-5 fps at 1280x720): simultaneous-press grace widened 200ms -> 400ms and
  per-player repeat-press debounce 250ms -> 400ms so human-simultaneous
  presses are never mis-scored under frame stalls; first-frame shader-compile
  stall no longer charged to the match clock; antialias off, pixel-ratio cap
  1.25 for low-end GPUs.
- Verifier hardened without weakening thresholds: rhythm measured from
  in-page steady-state tick timestamps (`sequenceTimes` in the read-only
  state snapshot), HUD-vs-state read atomically in one JS tick, interval
  polling instead of rAF polling, verifier viewport 800x450 (documented;
  game itself is resolution-independent).
- Result on Node v24.22.1 / Playwright 1.66.1: `npm run verify` 12/12 PASS,
  console errors 0, external requests 0; three-state starter 12 failed /
  partial-fix 1 failed / reference 12 passed.

## v7 — Deep-audit hardening (2026-12-28)
- Keybind validation unified for `?keys=`, Settings rebind and
  `localStorage`: duplicates/illegal/reserved keys rejected as a set and
  fall back to default A/L/V/N; labels regenerated, never trusted from
  storage (XSS guard), dynamic labels HTML-escaped.
- Deterministic `?seed=` URLs ignore persisted rebinds (priority:
  `?keys=` > defaults on seeded URLs; `localStorage` only on unseeded play),
  so documented A/L/V/N acceptance always reproduces.
- Focus cross-talk fixed: touch zones are pointerdown-only (no zone
  keydown), bound player keys `preventDefault` while playing, HUD buttons
  blur after click — Space/Enter bound to a player can no longer also
  trigger a focused zone/button.
- Pause state machine: opening Settings/Help preserves prior pause state
  on close/cancel; reaction-time, slow-mo, grab-grace and debounce
  deadlines shift by paused duration; tab-hidden auto-pauses.
- Verification logs scrub absolute local paths at generation time.
- Re-verified 12/12 + three-state after fixes (see logs/).

## v8 — Multi-round re-verification hardening (2026-12-28)
- Rhythm flakiness root-caused: slow frames accumulated colour-timer backlog
  and burst-skipped colours in one frame, clustering `sequenceTimes`
  (497ms measured for a nominal 800ms two-tick span). Colour/match timing
  is now wall-clock deadline based (`nextColorAt`/`matchEndsAt`), at most
  one tick per frame with backlog dropped, presses judged by event
  timestamp against both deadlines, and the R2 verifier assertion measures
  a 6-tick span (1800–6000ms at interval=400, 2400ms nominal).
- Parameter hardening: `palette=constructor`/`mode=constructor` prototype
  keys no longer crash or degrade (own-property checks); duration/interval
  capped; seed stored as uint32; no explicit seed = fresh sequence per
  visit/restart.
- Keybinds: R/M reserved and rejected everywhere; key/label regenerated
  from physical code (key/code mismatch impossible); Apply writes binds as
  `?keys=` physical codes so rebinds survive refresh on seeded URLs;
  inactive-player binds no longer swallow global shortcuts; right/middle
  mouse clicks on touch zones ignored.
- Modal focus trap (Tab cycles inside Settings/Help); Help-from-Settings
  preserves prior pause state; custom duration shows as a selected pill;
  settlement card scrolls on short screens; reduced-motion also stops JS
  particles/confetti/sway; engine-load failure shows a message.
- Bomb Party: one bomb = one -2 penalty (round advances), no repeat drain.
- Tooling: static server refuses dotfiles/`node_modules` and symlink
  escapes; verifier never reuses a foreign server on the port, deletes
  stale metrics before running, and three-state asserts exact pass/fail
  counts, not just exit codes.
- `requirements.md` now documents the full `__GAME_STATE__()` schema, DOM
  contract, round-1 instant match and 400ms simultaneous-grab grace.

## v9 — Static-review repair round (2026-12-29)
- Reduced motion: CSS now uses `animation: none` (the old `.01ms` duration
  turned infinite blink animations into a strobe and made floating score
  text invisible); floating text stays readable in place. JS listens for
  `prefers-reduced-motion` changes live and gates all motion (clouds,
  sway/bob/rotation, halo orbit, squash/wobble, balloon rise, particles,
  confetti, screen shake; progress bars step once per second).
- Engine failure: vendor-load failure, WebGL constructor/start failure and
  `webglcontextlost` (pauses the match) all show a `#engine-error` overlay
  at z-index 999 in both reference and starter; context restore hides it.
- Small/short screens: `100dvh`, safe-area insets (viewport-fit=cover),
  compact HUD under 760px width / 540px height, settlement ranking width
  `min(320px, 100vw-64px)` so ranking + restart fit without scrolling, and
  the camera pulls back on narrow aspect ratios so balloon + halo stay in
  frame.
- Audio: `AudioContext.resume()` returning `undefined` (older Safari)
  no longer throws and silently mutes all sound.
- Verifier freshness: every run deletes metrics/report/screenshot/output
  first and stamps one generation `runId` through verify, three-state
  summary and metrics; a passing reference run with missing/stale
  evidence now fails instead of shipping mixed-generation logs.
- Tests: 02 wrong-press is race-free (in-page check-and-press, wide
  window), 03 asserts the exact deterministic outcome instead of deriving
  the expectation from the result, 06/07 assert winner/ranking values/
  streaks/timer/settlement visibility, 11 measures pixel-diff fraction
  and counts rendered balloon-colour pixels.
- Docs: single R1–R5 rubric with identical thresholds in
  `requirements.md` and `agent_eval/trial-plan.md` (pass = 10/10),
  "Color Tempo" as the one name for the `interval` setting, parameter
  clamping/fallback and `loadMs` semantics documented, DOM contract made
  precise, and repository status stated truthfully (not created yet).

## v10 — Gemini cross-review residual round (2026-12-29)
- Spec-to-test contract closed: `requirements.md` now documents `#winner`
  exact text (`"Player N wins!"` / `"Tie game!"`), `R` restart only from
  settlement (ignored mid-match), `M` mute, and 1-based `#ranking li`
  `data-player` vs 0-based `#scores` index — all previously enforced by
  tests 06/07 but unstated. Trial rubric R2/R3/R5 thresholds now literally
  match the `requirements.md` table, so the "identical thresholds" claim
  is true as written.
- Evidence gating: `tools/verify.mjs` checks evidence freshness before
  writing `logs/playwright-output.log` (a failed gate no longer leaves an
  `ExitCode: 0` log); three-state pass/fail regexes are word-anchored with
  negative checks, and the partial-fix patch asserts the wrong-press
  penalty occurs exactly once.
- Small/short screens: compact media queries keep safe-area insets and
  `dvh` (reference + starter zones), coarse-pointer zone hints are no
  longer re-shown by the short-screen query, and the ≤380px ranking size
  no longer overrides the short-screen size.
- Legacy Safari same-class: `AudioContext` is created/resumed inside the
  user gesture (iOS unlock), and the reduced-motion listener falls back
  to `MediaQueryList.addListener` (Safari < 14).
- Starter scene setup is inside the engine-failure `try/catch`; test 12
  rejects missing score nodes instead of coercing `""` to 0, test 11
  asserts a known palette colour, and the verifier pins
  `reducedMotion: "no-preference"` so host OS settings cannot break it.
- Second cross-review pass closed its own residuals: trial-plan Controls/
  R2/R5 Action steps now instruct the checks its thresholds require,
  three-state summary files are written only after the exact-count gate
  passes (skipped/flaky/interrupted also fail it), and `#engine-error`
  is `position:fixed` in reference and starter.
