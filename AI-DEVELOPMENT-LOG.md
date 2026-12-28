# AI development trajectory (AI 开发轨迹)

Platform bonus item. This package was developed with AI assistance under
human direction and review. Summary of the trajectory (no credentials, no
private data):

1. Bid stage (2026-12-26): platform criteria decomposed first; gameplay
   concept, acceptance map R1–R5, pricing and proposal drafted by AI and
   reviewed before bidding.
2. Build stage (2026-12-28): starter/reference/verifier/agent-trial rubric
   implemented; 12 Playwright tests executed against bundled offline
   PlayCanvas Engine v2.25.0 under Chromium SwiftShader; three-state
   anti-evasion harness (`01-starter` / `02-partial-fix` / `03-reference`)
   built and run.
3. Polish & documentation stage (2026-12-28): visual/audio/accessibility
   upgrade (dusk scene, particle/combo feedback, colourblind symbols,
   wall-clock timing); platform original requirement separated verbatim from
   self-proposed gameplay in `requirements.md`; rights grant and bonus docs
   added.
4. Independent audit & v4 hardening (2026-12-28): a full adversarial review
   caught and fixed Windows `npm run verify` (`npx` ENOENT), Node 24
   `fs.cpSync` non-ASCII path crash, `tools/serve.mjs` directory `EISDIR`
   crash, blank-canvas screenshot loophole in Test 11, global console-error/
   external-request assertions across all 12 tests, `grabLockUntil` valid-grab
   blocking, 2nd/3rd tie ranking, HUD/state timer rounding mismatch, IME-safe
   `e.code` key handling, `#mute` styling, lockfile sync, and stale trial logs.
5. Gameplay, options & human-playtest iterations (v5–v5.2, 2026-12-28):
   - v5: following live multi-match desktop & mobile playtesting, added an
     in-game `⚙ Options` drawer (4 colour palettes, 3 modes — Classic /
     Fever Rush / Bomb Party — players, duration, Color Tempo, shape-symbol &
     sound toggles), 3D orbiting match `torus` halo, reaction-time (`ms`) &
     best-combo stats, wrong-press 3D wobble/shake, single-specular
     lighting, raised balloon floor, and compact 3-row mobile HUD.
   - v5.1: incorporated human playtest feedback that `900ms` felt too fast —
     slowed default Color Tempo to `1300ms` (`Relaxed 1.6s` / `Normal 1.3s` /
     `Brisk 0.95s` / `Turbo 0.65s`), added live colour-flip beat progress
     bar (`#beat-bar`), target-swap pop animation, `⏸` pause toggle, Fever
     Rush `x3+` streak bonus, and Freeze `❄️` slow-mo balloons + Bomb
     warning tone in Bomb Party.
   - v5.2: incorporated human playtest feedback on onboarding, Target
     prominence, English UI & custom controls — moved Target Color to a
     prominent top-center spotlight (`#target-spotlight`) directly above the
     3D balloon, added a live English rule-cue banner and `❓ Help` 3-step
     modal, standardized the entire UI to 100% English, and added a
     click-to-rebind Custom Keybinding Editor (with conflict auto-swap,
     reset, and `localStorage` persistence).
   - Re-verified all 12 Playwright tests, three-state anti-evasion
     (`01-starter` 12 failed / `02-partial-fix` 1 failed, 11 passed /
     `03-reference` 12 passed), and live desktop/mobile playtests with 0
     console errors and 0 external requests.
6. v6 low-frame-rate robustness: independent re-verification on slow
   SwiftShader found frame-stall flakiness; grace/debounce widened to 400ms,
   verifier rhythm/HUD checks made race-free, 12/12 + three-state re-run PASS
   (see DESIGN-CHANGELOG v6).
7. Deep audit v7 (2026-12-28): adversarial probe + external-model cross-review
   found and fixed duplicate-key acceptance, Space/Enter focus cross-talk,
   Settings-cancel unpausing, stored-label XSS, pause-deadline drift,
   persisted-rebind breaking seeded defaults, and absolute paths in logs.
   Fixes re-verified with probe script, 12 tests and three-state run.
8. Multi-round re-verification v8 (2026-12-28): repeated verify runs exposed
   rhythm-assertion flakiness (497ms vs 550ms lower bound) from colour-tick
   burst catch-up on slow frames; fixed with one-tick-per-frame wall-clock
   deadlines, event-timestamp press judging, and a 6-tick span assertion.
   Same round fixed palette/mode prototype-key crash, reserved R/M binds,
   rebind persistence via `?keys=` codes, modal focus trap, static-server
   dotfile/symlink exposure, stale-metrics reporting, and fresh-seed
   replayability. External-model cross-review re-run; see DESIGN-CHANGELOG v8.
9. Static-review repair v9 (2026-12-29): probe-verified fixes for
   reduced-motion strobe/live gating, engine/WebGL failure overlays
   (reference + starter), small/short-screen layout + camera aspect,
   audio resume() returning undefined, verifier evidence freshness
   (generation runId), test 02/03/06/07/11 assertion quality, and doc
   consistency (single rubric, Color Tempo name, parameter clamping,
   loadMs definition, DOM contract, repository status). See
   DESIGN-CHANGELOG v9; verify + three-state re-run after fixes.
10. Cross-review residual round v10 (2026-12-29): external-model review of
    the v9 summary found same-class residuals — undocumented `#winner`/`R`
    contract, rubric threshold wording drift, verifier log written before
    the freshness gate, unanchored three-state regexes, safe-area/cascade
    regressions in compact CSS, iOS audio gesture unlock, Safari <14
    `addListener`, starter setup outside `try/catch`, and test 11/12
    coercion gaps. All fixed and re-verified (verify + three-state);
    see DESIGN-CHANGELOG v10. Repository placeholders remain a human gate.
11. Human gate: the owner playtests locally and reviews the final package
   before creating the public GitHub repository and filling the repository
   URL and commit SHA in `DELIVERY.md`. No submission without owner approval.
