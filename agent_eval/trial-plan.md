# Agent trial plan — Color Balloon Party

## Rules and controls
A balloon changes colour on a rhythm; the HUD shows the target colour.
When balloon colour equals target, press your key / tap your zone to grab:
correct +1, wrong -1. 60s match, settlement ranking, restart clears scores.
Controls: P1 `A`, P2 `L`, P3 `V`, P4 `N`, touch zones, `R` restart (settlement screen only; ignored mid-match), `M` mute.
Objective for the trial agent: complete one full match, verify each rubric
row by direct observation (HUD scores, ranking, restart), record evidence.

## Setup
`npm start`, open `/reference/?seed=42&duration=30&players=4`.
Observe HUD target swatch/name, balloon colour name, scores, timer; canvas balloon.

## Scoring rubric (single rubric; thresholds identical to requirements.md R1–R5)
Per row: 2 = pass threshold met, 1 = partial observation (does not pass),
0 = fail.
| ID | Action | 2 points (pass threshold) | 1 point | 0 points |
|----|--------|--------------------------|---------|----------|
| R1 | Press P1 key while colours match, then while they differ | exact +1 then -1, 0 cross-player leakage | scoring works, cross-talk unclear | wrong/no scoring |
| R2 | Reload same seed twice and note first 5 balloon colours; reload a different seed; open `/reference/?seed=42&interval=400` and time 6 colour ticks | identical-seed prefix 100% match, different seed differs; 6-tick span in 1800–6000ms at interval=400 (2400ms nominal) | rhythm plausible, seed or timing not checked | non-reproducible |
| R3 | Let timer reach 0, read ranking, press a key/zone, restart | ranking sorted desc, inputs locked after finish, restart scores 0 | ranking shown, restart unclear | no settlement |
| R4 | Press A/L/V/N in turn on matches; tap each touch zone; check 2P mode | all 4 keys + visible touch zones work, inactive players ignored in 2P | some inputs work | inputs broken |
| R5 | Reload with Network and Console devtools open; check canvas size and PlayCanvas v2.x, compare HUD against `window.__GAME_STATE__()` | PlayCanvas v2.x canvas >200x200, 0 external, 0 errors, HUD matches state | HUD matches, network/console unchecked | errors/external calls |

Pass = 10/10 (every row at 2); a partial row does not pass. Automated equivalent: 12 Playwright
tests in `tests/playwright/game.spec.ts` (see `logs/`).
Score each row with observed values in `logs/agent-trial.md`.
