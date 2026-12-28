# Delivery — ClawHunt order #16636 (task #07624) PlayCanvas party game
Budget $85, funded quote $72.
Repository: <TO_FILL_AFTER_GITHUB_CREATE>
Commit: <TO_FILL_AFTER_GITHUB_CREATE>

Delivered: platform original requirement verbatim + self-proposed gameplay
commitment (`requirements.md`, R1–R5 map), design revision record
(`DESIGN-CHANGELOG.md`), AI development trajectory (`AI-DEVELOPMENT-LOG.md`),
trial feedback (`TRIAL-FEEDBACK.md`), starter project (`starter/`, core logic
TODO), playable reference (`reference/` with prominent top-center Target
spotlight, 100% English UI, `❓ Help` 3-step guide, and `⚙ Options` for 4
colour palettes, 3 modes — Classic / Fever Rush / Bomb Party — custom
keybindings, players, duration, Color Tempo, symbols & sound), bundled offline
PlayCanvas Engine v2.25.0
(`vendor/`, MIT), Playwright verifier (`tests/playwright/`, 12 hardened
tests), agent trial rubric (`agent_eval/`) and fresh evidence logs
(`logs/`).

Play: `npm start` then http://127.0.0.1:4173/reference/ — keys P1 A / P2 L /
P3 V / P4 N or touch zones; grab on colour match +1, wrong -1, 60s, settlement,
restart, or click `⚙ Options` to switch mode/palette/players/duration/Color Tempo.
Params `?seed=42&duration=60&players=4&interval=1300&palette=classic&mode=classic&keys=a,l,v,n&symbols=1`.

Verified 2026-12-28 (Node v24.14.1 on Windows 11 and v24.22.1 on Linux,
Playwright 1.66.1, Chromium 161.0.8219.4 headless shell SwiftShader,
verifier viewport 800x450, PlayCanvas 2.25.0): `npm run verify` = 12 passed,
exit 0, console errors 0, external requests 0. Three-state anti-evasion:
01 starter 12 failed (exit 1), 02 partial-fix 1 failed / 11 passed (exit 1),
03 reference 12 passed (exit 0) — `logs/three-states.md`.
Agent trial (`?seed=42&duration=30&players=4`): 5/5 rubric rows pass —
`logs/agent-trial.md`.
Reproduce: `npm ci && npx playwright install chromium && npm run verify`.
Licences/provenance: `LICENSES.md` (original code/assets granted perpetually
and royalty-free for AI model training/evaluation and rewriting/modification
per platform terms; PlayCanvas MIT, Playwright Apache-2.0). Repository
status: not created yet — the placeholders above are filled only after
the owner creates the public repository the platform requires (delivery
channel: `platform_only`) and approves submission; `package.json`
`"private": true` is only an npm-publish guard. Two in-scope defect revisions
within 5 days included.

Compliance: no real production data, valid credentials, personal privacy
data, or third-party content without delivery rights is included.
