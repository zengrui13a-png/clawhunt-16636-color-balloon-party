# Agent trial record

- Trialist: Automated agent trial via headless Chromium (SwiftShader), following `agent_eval/trial-plan.md` verbatim (`?seed=42&duration=30&players=4`)
- Timestamp: 2026-12-28T13:19:23.122Z
- Environment: Node v24.14.1, Playwright 1.66.1, Chromium 161.0.8219.4, PlayCanvas Engine v2.25.0
- `loadMs = 114` in this trial run (game.js entry to app.start()+first spawn; excludes vendor load/parse and first frame — see README) (the automated verifier run records its own `loadMs` in `logs/metrics.json`; values differ per run/machine)

| ID | Observed result | Verdict |
|----|-----------------|---------|
| R1 | Match press P1 (`A`): scores `[1, 0, 0, 0]`; subsequent mismatch press P1 (`A`): scores `[0, 0, 0, 0]`; P2–P4 unchanged | PASS |
| R2 | Reload 1 first 5 balloon colours: `["blue", "green", "red", "blue", "yellow"]`; Reload 2 first 5 identical (100% prefix match); seed=7 differs (`["red", "yellow", "blue", "red", "blue"]`) — R2 re-checked 2026-12-29 against the unified rubric | PASS |
| R3 | Full 30s match reached `timer = 0`, settlement shown: `Player 2 wins!`, ranking `["★ Player 2: 1 (88ms)", "2nd Player 1: 0", "2nd Player 3: 0", "2nd Player 4: 0"]` (sorted desc with competition tie ranks); clicking `#restart` cleared scores to `[0, 0, 0, 0]`, `playing = true` | PASS |
| R4 | Keyboard keys `A/L/V/N` scored `[1,0,0,0]`, `[0,1,0,0]`, `[0,0,1,0]`, `[0,0,0,1]` respectively; touch zones `P1`–`P4` scored `[1,0,0,0]`, `[0,1,0,0]`, `[0,0,1,0]`, `[0,0,0,1]` respectively (0 cross-player leakage) | PASS |
| R5 | Network & console monitoring: `0` external requests, `0` console/page errors; HUD score (`1`) matched internal state (`1`); automated run evidence in `logs/metrics.json`, `logs/settlement.png`, `logs/playwright-report.json`, and `logs/three-states.md` | PASS |

Additional interactive playtest verification (live Chromium desktop `1280x720` + mobile `390x844`): verified prominent top-center Target Color spotlight (`#target-spotlight`) and live English rule cue, 100% English UI, `❓ Help` 3-step guide, `⚙ Options` drawer (pauses timer cleanly), Custom Key Bindings (rebind, conflict auto-swap, reset), all 4 colour palettes (`Classic` / `Neon` / `Pastel` / `High-Contrast`), `Bomb Party` (`💣 -2` / `★ +2` / `❄️ Slow-Mo`) and `Fever Rush` modes, compact 3-row mobile HUD, and 0 console errors.

## Supplementary re-check against the unified 0/1/2 rubric

Re-measured 2026-12-28T17:56:47Z (headless Chromium 161.0.8219.4, SwiftShader,
viewport 800x450, Node v24.22.1, Playwright 1.66.1) for the four observations
the original record above did not spell out. Values below are the observed
values from that run, not copied from the automated verifier logs.

| ID | Supplementary observed value | Score |
|----|------------------------------|-------|
| R1 | As recorded above: match press exact +1, mismatch press exact -1, P2–P4 unchanged (0 cross-player leakage) | 2/2 |
| R2 | `/reference/?seed=42&interval=400`: 6-tick span `sequenceTimes[13] - sequenceTimes[7] = 2400ms` (ticks at 3991/4391/4791/5191/5591/5991/6391ms; runner wall-clock cross-check 2298ms), inside the 1800–6000ms pass band; identical-seed prefix and different-seed divergence as recorded above | 2/2 |
| R3 | Settlement input lock (`seed=42&duration=3&players=2`): at settlement `playing = false`, `timeLeft = 0`, scores `[0, 1]`, winner `Player 2 wins!`; after pressing `A`, pressing `L`, and touch `pointerdown` on both player zones, scores stayed `[0, 1]` and `playing` stayed `false`; ranking sorted desc and restart clearing scores as recorded above | 2/2 |
| R4 | 2P mode (`seed=42&players=2`): pressing inactive `V` then `N` left scores `[0, 0]` and `round = 1` (ignored); pressing `L` scored `[0, 1]`; touch zones visible `[P1, P2]` and hidden `[P3, P4]`; 4-key/4-zone results as recorded above | 2/2 |
| R5 | Canvas `#game-canvas` bounding box `800x450` CSS px (>200x200), canvas attributes `800x450`, WebGL drawing buffer `800x450`, `window.pc.version = 2.25.0` matching state `engineVersion = 2.25.0`; `0` external requests and `0` console/page errors across the supplementary run; HUD = state as recorded above | 2/2 |

Overall rubric: **10/10** (every row 2/2; Pass per `agent_eval/trial-plan.md`).
