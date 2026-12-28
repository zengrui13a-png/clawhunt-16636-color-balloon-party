# Color Balloon Party — PlayCanvas party game task package

Complete development-task package: platform original requirement +
self-proposed gameplay commitment, starter project,
playable reference, executable verifier and agent trial rubric.

## Layout
- `requirements.md` — platform original (verbatim) + self-proposed gameplay + R1–R5 map
- `DESIGN-CHANGELOG.md` — design revision record (platform bonus)
- `AI-DEVELOPMENT-LOG.md` — AI development trajectory (platform bonus)
- `TRIAL-FEEDBACK.md` — playtest/trial feedback with resulting fixes (platform bonus)
- `starter/` — scene skeleton, core logic left as TODO for the solver
- `reference/` — complete playable game
- `vendor/playcanvas.min.js` — bundled PlayCanvas Engine v2.25.0 (MIT, offline)
- `tests/playwright/game.spec.ts` — 12 tests mapped to R1–R5
- `DELIVERY.md` — delivery summary for the buyer
- `tools/` — static server + verifier + three-state runner
- `package.json` / `playwright.config.ts` — scripts and verifier config
- `vendor/PLAYCANVAS-LICENSE.txt` — PlayCanvas MIT licence text
- `agent_eval/` — agent trial plan + the single R1–R5 rubric (same thresholds as `requirements.md`)
- `logs/` — verification evidence (reports, three-state logs, screenshot, metrics, agent trial)

## Play
```bash
npm start            # http://127.0.0.1:4173/reference/
```
Keys: P1 `A`, P2 `L`, P3 `V`, P4 `N` (IME-safe `e.code` supported); or tap the bottom touch zones.
Grab when balloon colour = target colour (+1), wrong press -1, 60s match,
settlement ranking (with competition tie ranks & fastest-grab stats), `R`/button restarts.
Click `❓ Help` for a 3-step illustrated guide, or `⚙ Options` in the HUD / settlement card to customize **Game Mode**
(`Classic` / `Fever Rush` / `Bomb Party`), **Color Palette** (`Classic` /
`Neon` / `Pastel` / `High-Contrast`), **Custom Key Bindings** (click-to-rebind with automatic conflict swap & reset), **Players** (`2–4`), **Duration**,
**Color Tempo**, **Colorblind Shapes**, and **Sound**.
URL params: `?seed=42&duration=60&players=4&interval=1300&palette=classic&mode=classic&keys=a,l,v,n&symbols=1` (`keys` also accepts physical codes, e.g. `keys=Space,ArrowUp,KeyQ,Numpad1`; R/M are reserved). Without `seed`, each visit/restart gets a fresh colour sequence.
Parameter clamping/fallback (the Options drawer applies the same limits):
`duration` is clamped to 3–600s, `players` to 2–4, `interval` (the
**Color Tempo**, in ms) to 200–10000; a non-integer value falls back to
the default (60 / 4 / 1300) instead of being partially parsed. `seed`
must be a whole integer and wraps to uint32 (so `seed=-1` is
deterministic); an absent/invalid seed means a fresh sequence and saved
keybinds apply. Unknown `palette`/`mode` fall back to `classic`; an
invalid or duplicate `keys` list falls back to the A/L/V/N defaults;
`symbols=0`/`false` hides the colourblind shapes, anything else shows them.
`loadMs` in `window.__GAME_STATE__()` / `logs/metrics.json` measures
game.js entry to just after `app.start()` + first spawn: it excludes
downloading/parsing the bundled vendor engine and the first rendered
frame / shader compile, so it is not a page-load time.

## Verify
```bash
npm ci && npx playwright install chromium   # first time only (test runner)
npm run verify                              # 12 tests vs reference/
node tools/run-three-states.mjs             # starter FAIL / partial FAIL / reference PASS
```
Game itself is 100% offline; only the test runner install needs network.
Pass criteria: 12/12 PASS, console error = 0, external requests = 0, exit code 0.

## Environment
Node v24.14.1 (verified on Windows 11) and v24.22.1 (verified on Linux;
cross-platform CLI/server scripts; verifier viewport 800x450),
Playwright 1.66.1, Chromium 161.0.8219.4 headless shell
(SwiftShader flags in `playwright.config.ts`), PlayCanvas Engine v2.25.0 bundled.

## Licence / provenance
Game design, code, procedural geometry and Web Audio sounds are original.
Third-party: PlayCanvas Engine (MIT), Playwright (Apache-2.0) — see `LICENSES.md`.
Granted to buyer perpetually and royalty-free for AI model training and
evaluation, rewriting/modification and redistribution per platform terms —
see `LICENSES.md`.
Note: `package.json` `"private": true` only prevents accidental npm
publishing; it does not make the repository private. Repository status:
no GitHub repository has been created yet (`DELIVERY.md` still carries
`<TO_FILL_AFTER_GITHUB_CREATE>` placeholders); when the owner creates it
it will be public, as the platform requires (delivery channel:
platform_only). This package has not been submitted.

## Polish (reference)
Themed dusk/neon/pastel/high-contrast 3D sky with stars and soft clouds,
hierarchical glossy squash-and-stretch balloon with orbiting 3D golden match
halo (`torus`), knot and string, reaction-time (`ms`) callouts, combo streaks
with rising-pitch chimes, particle burst + ring + outlined floating score,
wrong-press 3D wobble/shake/buzz, Fever Rush & Bomb Party optional modes
(`★ +2`, `💣 -2`), countdown bar with last-5s urgency ticks, frosted-glass
settlement card with competition tie ranks, reaction stats and confetti,
per-player touch zones with compact mobile HUD, `⚙ Options` drawer, mute (`M`),
and reduced-motion support. Game timing is wall-clock based so low frame rates
do not slow the match.
