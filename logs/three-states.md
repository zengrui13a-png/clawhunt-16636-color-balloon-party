# Three-state anti-evasion evidence

RunId: 2026-12-28T17-39-31.451Z-9429
Started: 2026-12-28T17:39:31.451Z
Status: THREE-STATE OK

01 starter (core logic unimplemented) must FAIL all 12; 02 partial fix (wrong-press penalty removed) must FAIL exactly 1; 03 reference must PASS all 12. Verdicts are read from each state's structured Playwright JSON report (stats + runId/target binding + exact 01..12 spec titles), not from stdout text.

- 01-starter: exit 1, 12 failed
- 02-partial-fix: exit 1, 1 failed, 11 passed
- 03-reference: exit 0, 12 passed

Reproduce: `node tools/run-three-states.mjs`
