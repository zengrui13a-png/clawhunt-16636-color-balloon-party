# Trial feedback （试玩反馈）

Platform bonus item. Based on the automated 30s agent trial recorded in
`logs/agent-trial.md` (2026-12-28, `seed=42&duration=30&players=4`) plus
multi-match live browser playtesting across desktop (`1280x720`) and mobile
portrait (`390x844`) viewports: all five rubric rows R1–R5 passed with 0
console errors and 0 external requests.

Observations and resulting adjustments:
- Scoring legibility & centre-focus cue -> v2 added particle burst + ring +
  floating score popups, shake/buzz on wrong press, and target-card glow; v5
  added an orbiting 3D golden `torus` halo around the balloon during match
  windows, reaction-speed `ms` callouts, outlined high-contrast floating
  scores, and wrong-press 3D wobble + screen shake.
- Colour-only signalling & theme variety -> v2/v4 added shape symbols
  (`● ▲ ■ ◆`) inside both swatch orbs and labels; v5 added 4 selectable
  colour palettes (`Classic`, `Neon`, `Pastel`, `High-Contrast`) and a
  toggleable shape-symbol option inside the `⚙ Options` panel.
- Replayability & party depth -> v5 added an in-game `⚙ Options` drawer
  (pauses timer cleanly while open) for players (`2/3/4P`), match duration
  (`15/30/60/90s`), Color Tempo (`Relaxed/Normal/Brisk/Turbo`), palette, and 3 game
  modes (`Classic` default +1/-1, `Fever Rush` progressive speedup + Golden
  `★ +2`, `Bomb Party` decoy `💣 -2` + Golden `★ +2`), plus best-combo &
  fastest-grab (`ms`) stats on the settlement card.
- Visual & mobile layout polish from live playtesting -> v5 moved the rim
  light behind the balloon to eliminate double "eye-like" front specular
  dots, raised the balloon spawn floor above `#zones`, expanded and flattened
  the 3D `torus` halo so it orbits outside the balloon without clipping,
  made clouds rounder, collapsed mobile HUD to 3 compact rows (eliminating
  settlement overlap), hid keyboard hints on narrow/touch screens, and
  attached settlement colons directly to player names.
- Pacing & rhythm readability (human playtest feedback: default `900ms` felt
  too fast) -> v5.1 slowed default Color Tempo to `1300ms` (`Relaxed 1.6s` /
  `Normal 1.3s` / `Brisk 0.95s` / `Turbo 0.65s`), added a live colour-flip
  beat progress bar (`#beat-bar`) inside the Balloon card, target-swap pop
  animation, glowing touch-zone borders on match, quick `⏸` pause toggle,
  Fever Rush `x3+` streak bonus, and Freeze `❄️` slow-mo balloons + Bomb
  warning cue in Bomb Party.
- Onboarding clarity, Target visibility, English UI & custom controls (human
  playtest feedback) -> v5.2 elevated Target Color into a prominent
  top-center spotlight directly above the 3D balloon, added a live English
  rule-cue banner (`#rule-cue`) and `❓ Help` 3-step modal, standardized the
  entire game UI to 100% English, and added a click-to-rebind Custom
  Keybinding Editor inside `⚙ Options` (with conflict auto-swap, reset
  button, and `localStorage` persistence).
- Cross-platform & low-FPS stability -> wall-clock timing (one colour tick per frame, backlog dropped)
  kept the 30s trial accurate under SwiftShader; `tools/verify.mjs`,
  `tools/run-three-states.mjs`, and `tools/serve.mjs` were hardened for
  Windows/Linux parity and safe directory redirects.
