# Requirements — platform original + self-proposed gameplay commitment

## 1. Platform original requirement (verbatim, ClawHunt order #16636)

> Source: platform order page/API as retrieved 2026-12-28. The platform
> requirement is intentionally generic; it does NOT prescribe the specific
> balloon gameplay below.

```
标题：[客户代发] B2 PlayCanvas·派对小游戏·中等·#07624（平台托管 $85）
状态：in_progress，托管：funded $72，交付窗口：72小时，截止：2026-12-31T10:03:49.524512 UTC，仓库可见性：public，交付渠道：platform_only

【平台需求描述原文】
【说明】本单由平台方代客户发布，是该数据采集需求的一个具体子项：一单交一件/一题。客户按下方标准逐件验收；预算在中标后由平台托管结算。

【需求】完整游戏开发题（引擎：PlayCanvas）：从原始需求出发做出可玩、可验收的游戏版本。
【本单玩法】派对小游戏；难度：中等。
【每题须含】原始需求、起始工程或素材、可复现运行环境、参考成品。
【验收材料】优先同时给：1. 可执行测试程序（预设操作校验行为）；2. Agent 试玩方案（操作说明/目标/评分 rubric）。
【加分】设计改版记录、AI 开发轨迹、试玩反馈。

【权利与合规】素材、代码、成品来源可追溯，授权覆盖 AI 模型训练与评测并允许改写加工；不得含真实生产数据、有效凭证、个人隐私或无权对外交付的第三方内容；开源或购买素材须附来源与许可证。

【竞标请提供】1. 相关作品或过往项目；2. 拟交付选题一句话；3. 预计交付时间；4. 素材与代码来源说明。

【平台验收标准原文】
1. 一道完整的「派对小游戏·PlayCanvas」题：原始需求、起始工程/素材、运行环境、参考成品齐全。
2. 参考工程能在所述环境运行，游戏可玩、任务可验收。
3. 至少一种验收材料（可执行测试或 Agent 试玩含 rubric），两种更佳。
4. 每项验收对应原始需求，有明确达标条件。
5. 附工程与素材来源及授权说明。
```

## 2. Self-proposed gameplay commitment (bid proposal, NOT platform original)

The following concrete gameplay was proposed by the author in the bid and is
the commitment this package is verified against. It is not quoted from the
platform.

Build a playable 2–4 player same-screen reaction party game in PlayCanvas.

- A balloon rises and changes colour on a rhythm; a target colour is shown in the HUD.
- When the balloon colour equals the target, a player presses their key / taps their
  zone to grab it: correct grab **+1**, pressing while colours differ **-1**.
- One match lasts 60 seconds by default, then a settlement ranking is shown and the
  game can be restarted with scores cleared.
- 2–4 players share one screen: distinct keyboard keys (P1 A, P2 L, P3 V, P4 N)
  and touch zones, no cross-talk between players. `R` restarts only from
  the settlement screen (ignored mid-match, so it cannot wipe active
  scores); `M` toggles mute.
- Runs fully offline from a local static server; no external requests, no console errors.
- Deterministic test hooks: URL parameters `seed`, `duration`, `players`, `interval`
  (plus optional extras `palette`, `mode`, `keys`, `symbols`) and a frozen
  read-only `window.__GAME_STATE__()` snapshot exposing `implemented`,
  `seed`, `duration`, `players`, `mode`, `palette`, `keys`, `scores`
  (frozen), `streaks` (frozen), `targetColor`, `currentColor`, `isTarget`,
  `round`, `playing`, `timeLeft`, `sequence` (frozen), `sequenceTimes`
  (frozen), `loadMs`, `engineVersion`. Without an explicit `seed`, each
  visit/restart uses a fresh sequence; explicit `?seed=` is deterministic.
- Round 1 always spawns as an instant match (`isTarget === true`).
- Simultaneous-grab protection: after a valid grab advances the round, a
  grace window of min(400ms, 0.8*interval) (400ms at default interval) ignores non-matching presses from other players so
  near-simultaneous inputs are not wrongly penalized; per-player repeat
  presses within min(400ms, 0.8*interval) are debounced.
- DOM contract (minimum; the reference may add extra elements): the
  starter ships every element below and a solution must preserve them.
  `#game-canvas`, `#vignette`, `#hud`, `#zones` (`.zone` x4, `<button>`
  elements), `#fx`, `#target-name`, `#balloon-color`, `#round`, `#timer`,
  `#scores [data-player="0..3"] b` (score values, created per active
  player; 0-based index), `#settlement`, `#winner` (exact text
  `"Player N wins!"` for a single winner with 1-based N, or `"Tie game!"`
  on a top-score tie), `#ranking li` (each contains the text
  `"Player N: S"` with 1-based N and carries `data-player="N"` (1-based,
  unlike the 0-based `#scores` index) / `data-score="S"` attributes),
  `#restart`. Engine-load/WebGL failure is reported in a
  `#engine-error` overlay (z-index 999, above HUD/settlement/modals) in
  both starter and reference.
- Parameter clamping/fallback: `duration` 3–600, `players` 2–4,
  `interval` (Color Tempo, ms) 200–10000; non-integer values fall back
  to the defaults (60 / 4 / 1300). `seed` must be a whole integer and
  wraps to uint32; absent/invalid seed = fresh sequence + saved keybinds.
  Unknown `palette`/`mode` fall back to `classic`; invalid/duplicate
  `keys` fall back to A/L/V/N; `symbols=0`/`false` hides shapes.
- `loadMs` measures game.js entry to just after `app.start()` + first
  spawn; it excludes vendor download/parse and the first rendered
  frame / shader compile (not a page-load time).

## Requirement map
| ID | Requirement | Acceptance | Pass threshold |
|----|-------------|------------|----------------|
| R1 | Grab scoring +1 / wrong -1, no cross-key | Playwright 01–03 | exact +1/-1 delta, 0 cross-player leakage |
| R2 | Spawn/colour rhythm, fixed-seed reproducible | Playwright 04–05 | identical-seed prefix 100% match, different seed differs; 6-tick span in 1800–6000ms at interval=400 (2400ms nominal) |
| R3 | Countdown, settlement, restart | Playwright 06–07 | ranking sorted desc, inputs locked after finish, restart scores 0 |
| R4 | 2–4 players keys + touch | Playwright 08–10 | all 4 keys + visible touch zone work, inactive players ignored in 2P |
| R5 | Offline, HUD=state | Playwright 11–12 | PlayCanvas v2.x canvas >200x200, 0 external, 0 errors, HUD matches state |


Agent trial acceptance (`agent_eval/trial-plan.md`): there is a single
rubric — its R1–R5 rows use exactly the pass thresholds in the table
above (2 points = threshold met; 1 = partial observation, which does
not pass; 0 = fail). Pass = 10/10, every row at 2. Trial record in
`logs/agent-trial.md` (5/5 rows pass) and `TRIAL-FEEDBACK.md`.

## Reference extras (non-graded)
Fever Rush / Bomb Party modes, colour palettes, custom key bindings and the
Options drawer in `reference/` are opt-in extras beyond the graded R1-R5
core (default Classic mode). They must not change default-mode scoring,
timing, keys or offline behaviour; acceptance is judged on R1-R5 above.
Medium scope of the graded core: deterministic seeded rhythm with test
hooks, 2-4 player input isolation (keyboard + touch), settlement/restart
state machine, fully offline bundled engine, and a three-state
anti-evasion verifier (starter fails, partial fix fails, reference passes).
