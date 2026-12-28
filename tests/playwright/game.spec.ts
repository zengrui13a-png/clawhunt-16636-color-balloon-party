import { test, expect, Page } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";

// Playwright transpiles specs to CJS, so import.meta is unavailable;
// __dirname is the spec directory (tests/playwright).
const ROOT = path.resolve(__dirname, "..", "..");
// Whitelist the target: VERIFY_TARGET is interpolated into URLs, so a
// value like "reference/" or "starter/../reference" must never be able
// to impersonate another target or inject into logs.
const TARGET = process.env.VERIFY_TARGET || "reference";
if (!["reference", "starter", "partial-tmp"].includes(TARGET)) {
  throw new Error(`Invalid VERIFY_TARGET: ${JSON.stringify(TARGET)}`);
}
// workers:1 in playwright.config.ts keeps module-level counters aggregate;
// do NOT use serial mode here: it would skip remaining tests after a failure
// and break the three-state starter evidence (12 failed).
const urlFor = (query: string) => `/${TARGET}/?${query}`;
const url = (interval = 5000, seed = 42) =>
  urlFor(`seed=${seed}&duration=10&players=4&interval=${interval}`);

const PALETTE = ["red", "blue", "green", "yellow"];

let errors: string[] = [];
let external: string[] = [];
let totalConsoleErrors = 0;
let totalExternalRequests = 0;

async function state(page: Page) {
  return page.evaluate(() => (window as any).__GAME_STATE__());
}

// Every waitForFunction predicate below null-guards __GAME_STATE__:
// dereferencing it before game.js mounts the hook throws TypeError
// inside the predicate, which Playwright treats as an immediate
// rejection instead of retrying (flaky on slow machines). The
// implemented===false shortcut lets the starter fail fast on the
// real assertions instead of burning a full wait timeout per test.
async function waitReady(page: Page) {
  await page.waitForFunction(
    () => {
      const f = (window as any).__GAME_STATE__;
      if (typeof f !== "function") return false;
      try {
        const s = f();
        return s?.implemented === false || (s?.playing === true && s?.round >= 1);
      } catch {
        return false;
      }
    },
    null,
    { timeout: 15000 }
  );
}

async function gotoReady(page: Page, target: string) {
  await page.goto(target);
  await waitReady(page);
}

async function open(page: Page, interval = 5000, seed = 42) {
  await gotoReady(page, url(interval, seed));
}

async function waitSequence(page: Page, n: number, timeout = 15000) {
  await page.waitForFunction(
    (want: number) => {
      const f = (window as any).__GAME_STATE__;
      if (typeof f !== "function") return false;
      try {
        const s = f();
        return (
          s?.implemented === false ||
          (Array.isArray(s?.sequence) && s.sequence.length >= want)
        );
      } catch {
        return false;
      }
    },
    n,
    { timeout, polling: 50 }
  );
}

async function waitNonTarget(page: Page) {
  await page.waitForFunction(
    () => {
      const f = (window as any).__GAME_STATE__;
      if (typeof f !== "function") return false;
      try {
        const s = f();
        return s?.implemented === false || (s?.playing === true && !s?.isTarget);
      } catch {
        return false;
      }
    },
    null,
    { timeout: 15000, polling: 50 }
  );
}

// Cross-check the real DOM scoreboard, not only the self-reported
// state: a shell that maintains __GAME_STATE__ in memory without
// rendering the HUD must not pass.
async function domScores(page: Page) {
  return page.evaluate(() => {
    const nodes = [...document.querySelectorAll("#scores [data-player]")];
    return {
      count: nodes.length,
      players: nodes.map((n) => (n as HTMLElement).dataset.player),
      values: nodes.map((n) => {
        const raw = n.querySelector("b")?.textContent?.trim() ?? "";
        return /^-?\d+$/.test(raw) ? Number(raw) : NaN;
      })
    };
  });
}

async function expectDomScores(page: Page, expected: number[]) {
  const dom = await domScores(page);
  expect(dom.count, "#scores node count = active players").toBe(expected.length);
  expect(dom.players).toEqual(expected.map((_, i) => String(i)));
  expect(dom.values, "#scores DOM values").toEqual(expected);
}

async function ranking(page: Page) {
  return page.evaluate(() =>
    [...document.querySelectorAll("#ranking li")].map((li) => ({
      player: (li as HTMLElement).dataset.player,
      score: Number((li as HTMLElement).dataset.score),
      text: li.querySelector("span")?.textContent?.trim() ?? ""
    }))
  );
}

// Classify a request/WebSocket URL. data: and same-origin blob: are
// local (their hostname is "" / the inner origin, which the old
// hostname-only check false-flagged); ws:/wss: to a foreign host is
// external even though it never fires page.on("request").
function externalUrl(raw: string): string | null {
  const isLocal = (h: string) =>
    h === "127.0.0.1" || h === "localhost" || h === "[::1]" || h === "::1";
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return raw;
  }
  if (u.protocol === "data:" || u.protocol === "about:") return null;
  if (u.protocol === "blob:") {
    try {
      const inner = new URL(u.pathname);
      return isLocal(inner.hostname) ? null : raw;
    } catch {
      return raw;
    }
  }
  if (["http:", "https:", "ws:", "wss:"].includes(u.protocol)) {
    return isLocal(u.hostname) ? null : raw;
  }
  return raw;
}

test.beforeEach(({ page }) => {
  errors = [];
  external = [];
  page.on("console", (m) => {
    if (m.type() === "error") {
      errors.push(m.text());
      totalConsoleErrors++;
    }
  });
  page.on("pageerror", (e) => {
    errors.push(String(e));
    totalConsoleErrors++;
  });
  page.on("request", (r) => {
    const bad = externalUrl(r.url());
    if (bad) {
      external.push(bad);
      totalExternalRequests++;
    }
  });
  page.on("websocket", (ws) => {
    const bad = externalUrl(ws.url());
    if (bad) {
      external.push(bad);
      totalExternalRequests++;
    }
  });
  page.on("requestfailed", (r) => {
    // A failed external request is still an external request; local
    // failures surface as console errors and are not double-counted
    // here (navigation aborts would false-flag).
    const bad = externalUrl(r.url());
    if (bad && !external.includes(bad)) {
      external.push(bad);
      totalExternalRequests++;
    }
  });
});

test.afterEach(() => {
  expect(external, "zero external network requests across all tests").toEqual([]);
  expect(errors, "zero console/page errors across all tests").toEqual([]);
});

test("01 R1 target press scores +1", async ({ page }) => {
  await open(page);
  const before = await state(page);
  expect(before.isTarget).toBe(true);
  expect(before.currentColor).toBe(before.targetColor);
  await expectDomScores(page, [0, 0, 0, 0]);
  // Modifier combos (Ctrl+A / Alt+A) must not trigger player grab
  await page.keyboard.press("Control+a");
  await page.keyboard.press("Alt+a");
  expect((await state(page)).scores).toEqual([0, 0, 0, 0]);
  // Grab + immediate rapid repeat in the same JS tick: the repeat must be
  // debounced/grace-locked regardless of runner/handler delay between
  // separate Playwright key presses.
  await page.evaluate(() => {
    for (let i = 0; i < 2; i++) {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "a", code: "KeyA", bubbles: true }));
    }
  });
  const s = await state(page);
  expect(s.scores).toEqual([1, 0, 0, 0]);
  expect(s.streaks).toEqual([1, 0, 0, 0]);
  expect(s.round).toBe(2);
  await expectDomScores(page, [1, 0, 0, 0]);
});

test("02 R1 wrong press scores -1", async ({ page }) => {
  // This is the ONLY test that asserts the -1 wrong-press penalty, so
  // the partial-fix state (penalty removed) fails exactly this one.
  // duration=30 / interval=1500: wide windows, no settlement race.
  await gotoReady(page, urlFor("seed=42&duration=30&players=4&interval=1500"));
  expect((await state(page)).isTarget).toBe(true);
  // Build a streak first so the wrong press must visibly clear it
  // (asserting streaks[0]===0 from a fresh game would be vacuous).
  await page.keyboard.press("a");
  const grabbed = await state(page);
  expect(grabbed.scores).toEqual([1, 0, 0, 0]);
  expect(grabbed.streaks).toEqual([1, 0, 0, 0]);
  expect(grabbed.round).toBe(2);
  // Let the 400ms post-grab grace window expire before pressing wrong.
  await page.waitForTimeout(550);
  // The check-and-press is one in-page tick, so a colour tick between
  // the runner's wait/read/press round-trips can never flip the press
  // into a correct grab. Two same-tick wrong presses must cost only
  // -1 total (per-player debounce), never -2.
  let result: any = null;
  for (let attempt = 0; attempt < 4 && !result; attempt++) {
    await waitNonTarget(page);
    result = await page.evaluate(() => {
      const before = (window as any).__GAME_STATE__();
      if (!before.playing || before.isTarget) return null; // ticked back; retry
      for (let i = 0; i < 2; i++) {
        window.dispatchEvent(new KeyboardEvent("keydown", { key: "a", code: "KeyA", bubbles: true }));
      }
      return { before, after: (window as any).__GAME_STATE__() };
    });
  }
  expect(result, "a non-match press was dispatched").not.toBeNull();
  expect(result.before.playing).toBe(true);
  expect(result.before.currentColor).not.toBe(result.before.targetColor);
  expect(result.before.scores[0]).toBe(1);
  expect(result.after.scores).toEqual([0, 0, 0, 0]);
  expect(result.after.round).toBe(result.before.round);
  expect(result.after.streaks).toEqual([0, 0, 0, 0]);
  await expectDomScores(page, [0, 0, 0, 0]);
});

test("03 R1 simultaneous presses do not cross keys", async ({ page }) => {
  // Same-tick dispatch: genuinely simultaneous, immune to runner delay
  // between separate Playwright key operations eating the grace window.
  // Exact expectation, not derived from the result: with seed=42 round 2
  // deterministically spawns as a non-match, so the simultaneous second
  // press is grace-protected at exactly 0 (not -1, not +1).
  await open(page);
  await page.evaluate(() => {
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "a", code: "KeyA", bubbles: true }));
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "l", code: "KeyL", bubbles: true }));
  });
  let s = await state(page);
  expect(s.scores).toEqual([1, 0, 0, 0]);
  expect(s.round).toBe(2);
  expect(s.isTarget).toBe(false);
  await expectDomScores(page, [1, 0, 0, 0]);
  // Reverse order: P2 grabs first, P1's simultaneous press is protected.
  // (Also proves the P2 key path works, not only P1.)
  await open(page);
  await page.evaluate(() => {
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "l", code: "KeyL", bubbles: true }));
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "a", code: "KeyA", bubbles: true }));
  });
  s = await state(page);
  expect(s.scores).toEqual([0, 1, 0, 0]);
  expect(s.round).toBe(2);
  expect(s.isTarget).toBe(false);
  await expectDomScores(page, [0, 1, 0, 0]);
});

test("04 R2 fixed seed reproducible, different seed differs", async ({ page }) => {
  const seededSeq = async (seed: number) => {
    await gotoReady(page, urlFor(`seed=${seed}&duration=10&players=4&interval=300`));
    await waitSequence(page, 6);
    return state(page);
  };
  const checkLegal = (s: any) => {
    expect(s.sequence.length).toBeGreaterThanOrEqual(6);
    const seq = s.sequence.slice(0, 6);
    for (const c of seq) expect(PALETTE).toContain(c);
    // A constant fake sequence per seed must not pass.
    expect(new Set(seq).size).toBeGreaterThanOrEqual(2);
    expect(s.sequenceTimes.length).toBe(s.sequence.length);
    for (let i = 1; i < s.sequenceTimes.length; i++) {
      expect(s.sequenceTimes[i]).toBeGreaterThan(s.sequenceTimes[i - 1]);
    }
    return seq;
  };
  const a = checkLegal(await seededSeq(42));
  expect(checkLegal(await seededSeq(42))).toEqual(a);
  const c = checkLegal(await seededSeq(7));
  expect(c).not.toEqual(a);
  const d = checkLegal(await seededSeq(2026));
  expect(d).not.toEqual(a);
  expect(d).not.toEqual(c);
  // Seed wraps to uint32: seed=-1 is reported as 4294967295.
  await gotoReady(page, urlFor("seed=-1&duration=10&players=4&interval=5000"));
  const wrapped = await state(page);
  expect(wrapped.seed).toBe(4294967295);
  expect(wrapped.playing).toBe(true);
  expect(wrapped.isTarget).toBe(true);
  // No explicit seed: each visit uses a fresh sequence.
  const freshSeq = async () => {
    await gotoReady(page, urlFor("duration=10&players=4&interval=200"));
    await waitSequence(page, 10);
    const s = await state(page);
    expect(s.sequence.length).toBeGreaterThanOrEqual(10);
    return s.sequence.slice(0, 10);
  };
  const fresh1 = await freshSeq();
  const fresh2 = await freshSeq();
  expect(fresh2).not.toEqual(fresh1);
});

test("05 R2 colour rhythm lower and upper bounds", async ({ page }) => {
  // duration=30: on slow software rendering 14 ticks can take >10s of
  // wall time; the match must not end before the sequence is long enough.
  // Wall-clock cross-check: sequenceTimes is self-reported, so a cheat
  // could prefill 14 fake timestamps 400ms apart instantly. The test
  // runner's own clock must agree with the in-page timestamps.
  const gotoStart = Date.now();
  await gotoReady(page, urlFor("seed=42&duration=30&players=4&interval=400"));
  // Measure steady-state ticks over a 6-tick span (skip load/shader
  // stall): 6 ticks at interval=400 = 2400ms nominal.
  await waitSequence(page, 8, 20000);
  const wallAt8 = Date.now();
  await waitSequence(page, 14, 20000);
  const wallAt14 = Date.now();
  const s = await state(page);
  expect(s.sequence.length).toBeGreaterThanOrEqual(14);
  expect(s.sequenceTimes.length).toBe(s.sequence.length);
  const times = s.sequenceTimes;
  const el = times[13] - times[7];
  const wall = wallAt14 - wallAt8;
  expect(el).toBeGreaterThanOrEqual(1800);
  expect(el).toBeLessThan(6000);
  // Runner-observed span (detection delay at both ends roughly
  // cancels) and agreement between the two clocks.
  expect(wall).toBeGreaterThanOrEqual(1600);
  expect(wall).toBeLessThan(6000);
  expect(Math.abs(wall - el)).toBeLessThanOrEqual(1500);
  // 13 intervals of 400ms must elapse between first spawn and the
  // 14th colour, however fast the page loads.
  expect(wallAt14 - gotoStart).toBeGreaterThanOrEqual(4500);
  // Per-step sanity: no burst of instant ticks, strictly increasing,
  // legal colours, and each tick changes the colour.
  for (let i = 1; i <= 13; i++) {
    expect(PALETTE).toContain(s.sequence[i]);
    expect(s.sequence[i]).not.toBe(s.sequence[i - 1]);
    expect(times[i]).toBeGreaterThan(times[i - 1]);
  }
  for (let i = 8; i <= 13; i++) {
    expect(times[i] - times[i - 1]).toBeGreaterThanOrEqual(250);
    expect(times[i] - times[i - 1]).toBeLessThanOrEqual(2500);
  }
});

test("06 R3 settlement sorted ranking, input locked", async ({ page }) => {
  await gotoReady(page, urlFor("seed=42&duration=3&players=2&interval=5000"));
  await page.keyboard.press("l");
  await expect(page.locator("#settlement")).toBeVisible({ timeout: 8000 });
  await expect(page.locator("#ranking li")).toHaveCount(2);
  await expect(page.locator("#winner")).toHaveText("Player 2 wins!");
  // Exact ranking: 1-based data-player, exact data-score, and the
  // visible text ends with "Player N: S" (so "Player 2: 10" cannot
  // substring-match a "Player 2: 1" expectation).
  const rank = await ranking(page);
  expect(rank.map((r) => r.player)).toEqual(["2", "1"]);
  expect(rank.map((r) => r.score)).toEqual([1, 0]);
  expect(rank[0].text).toMatch(/Player 2: 1$/);
  expect(rank[1].text).toMatch(/Player 1: 0$/);
  const finished = await state(page);
  expect(finished.timeLeft).toBe(0);
  expect(finished.playing).toBe(false);
  expect(finished.streaks).toEqual([0, 1]);
  await expectDomScores(page, [0, 1]);
  // Inputs (both players' keys and touch zone) stay locked after settlement
  await page.keyboard.press("a");
  await page.keyboard.press("l");
  await page.locator(".zone").nth(0).dispatchEvent("pointerdown", { isPrimary: true, pointerType: "touch", bubbles: true });
  await page.locator(".zone").nth(1).dispatchEvent("pointerdown", { isPrimary: true, pointerType: "touch", bubbles: true });
  const locked = await state(page);
  expect(locked.playing).toBe(false);
  expect(locked.scores).toEqual([0, 1]);
  if (TARGET === "reference") {
    fs.mkdirSync(path.join(ROOT, "logs"), { recursive: true });
    await page.screenshot({ path: path.join(ROOT, "logs", "settlement.png") });
  }
  // R key must also restart cleanly from settlement
  await page.keyboard.press("r");
  const afterR = await state(page);
  expect(afterR.scores).toEqual([0, 0]);
  expect(afterR.streaks).toEqual([0, 0]);
  expect(afterR.playing).toBe(true);
  expect(afterR.round).toBe(1);
  expect(afterR.isTarget).toBe(true);
  expect(afterR.duration).toBe(3);
  expect(afterR.timeLeft).toBeGreaterThan(2);
  expect(afterR.timeLeft).toBeLessThanOrEqual(3);
  await expect(page.locator("#settlement")).toBeHidden();
  await expectDomScores(page, [0, 0]);
  // Let the restarted match expire untouched: top-score tie must
  // settle as "Tie game!" with player-order ranking.
  await expect(page.locator("#settlement")).toBeVisible({ timeout: 9000 });
  await expect(page.locator("#winner")).toHaveText("Tie game!");
  const tie = await ranking(page);
  expect(tie.map((r) => r.player)).toEqual(["1", "2"]);
  expect(tie.map((r) => r.score)).toEqual([0, 0]);
  expect(tie[0].text).toMatch(/Player 1: 0$/);
  expect(tie[1].text).toMatch(/Player 2: 0$/);
  expect((await state(page)).playing).toBe(false);
});

test("07 R3 restart clears scores", async ({ page }) => {
  await gotoReady(page, urlFor("seed=42&duration=3&players=2&interval=5000"));
  await page.keyboard.press("a");
  // Pressing R mid-match must not wipe scores or disturb the match
  await page.keyboard.press("r");
  const mid = await state(page);
  expect(mid.scores).toEqual([1, 0]);
  expect(mid.round).toBe(2);
  expect(mid.playing).toBe(true);
  await expect(page.locator("#settlement")).toBeHidden();
  await expect(page.locator("#settlement")).toBeVisible({ timeout: 8000 });
  await expect(page.locator("#winner")).toHaveText("Player 1 wins!");
  const rank = await ranking(page);
  expect(rank.map((r) => r.player)).toEqual(["1", "2"]);
  expect(rank.map((r) => r.score)).toEqual([1, 0]);
  expect(rank[0].text).toMatch(/Player 1: 1$/);
  expect(rank[1].text).toMatch(/Player 2: 0$/);
  await page.click("#restart");
  const s = await state(page);
  expect(s.scores).toEqual([0, 0]);
  expect(s.streaks).toEqual([0, 0]);
  expect(s.playing).toBe(true);
  expect(s.round).toBe(1);
  expect(s.isTarget).toBe(true);
  expect(s.currentColor).toBe(s.targetColor);
  expect(s.sequence).toHaveLength(1);
  expect(s.duration).toBe(3);
  expect(s.timeLeft).toBeGreaterThan(2);
  expect(s.timeLeft).toBeLessThanOrEqual(3);
  await expect(page.locator("#settlement")).toBeHidden();
  await expectDomScores(page, [0, 0]);
});

test("08 R4 two-player ignores P3/P4, hides zones", async ({ page }) => {
  await gotoReady(page, urlFor("seed=42&duration=10&players=2&interval=5000"));
  await page.keyboard.press("v");
  await page.keyboard.press("n");
  let s = await state(page);
  expect(s.scores).toEqual([0, 0]);
  expect(s.round).toBe(1);
  await page.keyboard.press("l");
  expect((await state(page)).scores).toEqual([0, 1]);
  await expectDomScores(page, [0, 1]);
  await expect(page.locator(".zone").nth(0)).toBeVisible();
  await expect(page.locator(".zone").nth(1)).toBeVisible();
  await expect(page.locator(".zone").nth(2)).toBeHidden();
  await expect(page.locator(".zone").nth(3)).toBeHidden();
  // Also verify 3-player mode enables P3 (V) and hides P4 (N)
  await gotoReady(page, urlFor("seed=7&duration=10&players=3&interval=5000"));
  await page.keyboard.press("n");
  s = await state(page);
  expect(s.scores).toEqual([0, 0, 0]);
  expect(s.round).toBe(1);
  await page.keyboard.press("v");
  expect((await state(page)).scores).toEqual([0, 0, 1]);
  await expectDomScores(page, [0, 0, 1]);
  await expect(page.locator(".zone").nth(2)).toBeVisible();
  await expect(page.locator(".zone").nth(3)).toBeHidden();
  // Parameter fallback: non-integer duration -> 60, players clamped
  // to 4, unknown palette/mode -> classic, duplicate keys -> A/L/V/N.
  await gotoReady(
    page,
    urlFor("seed=42&duration=abc&players=99&interval=1&palette=nope&mode=nope&keys=a,a,v,n")
  );
  s = await state(page);
  expect(s.seed).toBe(42);
  expect(s.duration).toBe(60);
  expect(s.players).toBe(4);
  expect(s.palette).toBe("classic");
  expect(s.mode).toBe("classic");
  expect(s.keys).toEqual(["A", "L", "V", "N"]);
  expect(s.playing).toBe(true);
  expect(s.round).toBe(1);
  await expectDomScores(page, [0, 0, 0, 0]);
  // Parameter clamping: duration floor 3, players floor 2.
  await gotoReady(page, urlFor("seed=42&duration=1&players=1&interval=50"));
  s = await state(page);
  expect(s.duration).toBe(3);
  expect(s.players).toBe(2);
  expect(s.scores).toEqual([0, 0]);
  expect(s.keys).toEqual(["A", "L"]);
  expect(s.timeLeft).toBeGreaterThan(0);
  expect(s.timeLeft).toBeLessThanOrEqual(3);
});

test("09 R4 four-player keys P3 and P4", async ({ page }) => {
  // Non-42 seeds: round 1 is always an instant match, and a cheat
  // scripted only for seed=42 must not pass.
  await open(page, 5000, 999);
  await page.keyboard.press("v");
  let s = await state(page);
  expect(s.scores).toEqual([0, 0, 1, 0]);
  await expectDomScores(page, [0, 0, 1, 0]);
  await open(page, 5000, 7);
  await page.keyboard.press("n");
  s = await state(page);
  expect(s.scores).toEqual([0, 0, 0, 1]);
  await expectDomScores(page, [0, 0, 0, 1]);
});

test("10 R4 touch zone tap scores that player", async ({ page }) => {
  await open(page, 5000, 123);
  for (let i = 0; i < 4; i++) {
    await expect(page.locator(".zone").nth(i)).toBeVisible();
  }
  const tags = await page.evaluate(() =>
    [...document.querySelectorAll(".zone")].map((z) => z.tagName)
  );
  expect(tags).toEqual(["BUTTON", "BUTTON", "BUTTON", "BUTTON"]);
  // Real touch tap (hasTouch in config): must score exactly once,
  // with no click double-trigger.
  await page.locator(".zone").nth(1).tap();
  expect((await state(page)).scores).toEqual([0, 1, 0, 0]);
  await expectDomScores(page, [0, 1, 0, 0]);
  await open(page, 5000, 7);
  await page.locator(".zone").nth(3).click();
  expect((await state(page)).scores).toEqual([0, 0, 0, 1]);
  await expectDomScores(page, [0, 0, 0, 1]);
});

test("11 R5 offline PlayCanvas v2 canvas, no external/errors", async ({ page }) => {
  // interval=5000: balloon colour is stable across both screenshots, so
  // the pixel diff measures motion and the colour count measures the
  // actual balloon colour (a grey/wrong-colour moving blob cannot pass).
  const classicHex: Record<string, string> = {
    red: "#ef5350",
    blue: "#42a5f5",
    green: "#66bb6a",
    yellow: "#ffee58"
  };
  let px: any = null;
  // One retry of the whole capture: under heavy load the first frame
  // pair can miss the balloon's rise (already near its cap), which is
  // a runner stall, not a rendering failure. A static fake fails both.
  for (let attempt = 0; attempt < 2; attempt++) {
    await open(page, 5000);
    await page.keyboard.press("a");
    const s = await state(page);
    expect(s.implemented).toBe(true);
    expect(s.engineVersion).toMatch(/^2\./);
    const canvasEl = page.locator("#game-canvas");
    const box = await canvasEl.boundingBox();
    expect(Boolean(box && box.width > 200 && box.height > 200)).toBe(true);
    // True-engine proof, not the self-reported version string: the
    // real window.pc runtime must be present, its version must match
    // the state snapshot, #game-canvas must hold a live WebGL context
    // (a 2D canvas returns null for webgl and non-null for "2d"), and
    // the engine must come from the local vendor bundle.
    const engine = await page.evaluate(() => {
      const w = window as any;
      const canvas = document.getElementById("game-canvas") as HTMLCanvasElement | null;
      const gl2 = canvas?.getContext("webgl2") as WebGL2RenderingContext | null;
      const gl1 = gl2 ? null : (canvas?.getContext("webgl") as WebGLRenderingContext | null);
      const gl: any = gl2 || gl1;
      return {
        pcType: typeof w.pc,
        pcVersion: w.pc?.version,
        applicationFn: typeof w.pc?.Application,
        entityFn: typeof w.pc?.Entity,
        colorFn: typeof w.pc?.Color,
        glVersion: gl2 ? 2 : gl1 ? 1 : 0,
        glCanvasSame: Boolean(gl && canvas && gl.canvas === canvas),
        drawingBufferWidth: gl?.drawingBufferWidth ?? 0,
        drawingBufferHeight: gl?.drawingBufferHeight ?? 0,
        contextLost: gl ? gl.isContextLost() : true,
        ctx2dIsNull: canvas ? canvas.getContext("2d") === null : false,
        scripts: [...document.scripts].map((el) => el.src)
      };
    });
    expect(engine.pcType).toBe("object");
    expect(engine.pcVersion).toBe(s.engineVersion);
    expect(engine.applicationFn).toBe("function");
    expect(engine.entityFn).toBe("function");
    expect(engine.colorFn).toBe("function");
    expect(engine.glVersion).toBeGreaterThanOrEqual(1);
    expect(engine.glCanvasSame).toBe(true);
    expect(engine.drawingBufferWidth).toBeGreaterThan(200);
    expect(engine.drawingBufferHeight).toBeGreaterThan(200);
    expect(engine.contextLost).toBe(false);
    expect(engine.ctx2dIsNull).toBe(true);
    const scriptPaths = engine.scripts.map((src: string) => {
      const u = new URL(src);
      expect(u.hostname).toBe("127.0.0.1");
      return u.pathname;
    });
    expect(scriptPaths).toContain("/vendor/playcanvas.min.js");
    expect(scriptPaths.some((p: string) => p === `/${TARGET}/game.js`)).toBe(true);
    expect(classicHex[s.currentColor], `unknown currentColor ${s.currentColor}`).toBeTruthy();
    // Hide EVERY body child except the canvas while screenshotting it,
    // so no DOM overlay (listed or invented) can fake the pixels.
    await page.evaluate(() => {
      const saved: Array<[HTMLElement, string]> = [];
      for (const el of [...document.body.children]) {
        if (el.id === "game-canvas") continue;
        const h = el as HTMLElement;
        saved.push([h, h.style.visibility]);
        h.style.visibility = "hidden";
      }
      (window as any).__visRestore = saved;
    });
    const shot1 = await canvasEl.screenshot();
    await page.waitForTimeout(650);
    const shot2 = await canvasEl.screenshot();
    await page.evaluate(() => {
      for (const [el, vis] of (window as any).__visRestore || []) {
        el.style.visibility = vis;
      }
      delete (window as any).__visRestore;
    });
    expect(shot1.length).toBeGreaterThan(3000);
    expect(shot2.length).toBeGreaterThan(3000);
    px = await page.evaluate(
      async ({ a, b, hex }) => {
        const load = (b64: string) =>
          new Promise<HTMLImageElement>((resolve, reject) => {
            const img = new Image();
            img.onload = () => resolve(img);
            img.onerror = reject;
            img.src = "data:image/png;base64," + b64;
          });
        const [ia, ib] = [await load(a), await load(b)];
        const read = (img: HTMLImageElement) => {
          const c = document.createElement("canvas");
          c.width = img.naturalWidth;
          c.height = img.naturalHeight;
          const g = c.getContext("2d")!;
          g.drawImage(img, 0, 0);
          return g.getImageData(0, 0, c.width, c.height).data;
        };
        const da = read(ia);
        const db = read(ib);
        const target = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
        const colourStats = (d: Uint8ClampedArray, width: number) => {
          let n = 0;
          let sumY = 0;
          for (let i = 0; i < d.length; i += 4) {
            // Shaded/glossy balloon: generous distance from the palette
            // hex, still far from the dark sky/ground colours.
            const dist = Math.hypot(d[i] - target[0], d[i + 1] - target[1], d[i + 2] - target[2]);
            if (dist < 110) {
              n++;
              sumY += Math.floor(i / 4 / width);
            }
          }
          return { n, cy: n ? sumY / n : 0 };
        };
        let diffPixels = 0;
        const len = Math.min(da.length, db.length);
        for (let i = 0; i < len; i += 4) {
          if (Math.abs(da[i] - db[i]) + Math.abs(da[i + 1] - db[i + 1]) + Math.abs(da[i + 2] - db[i + 2]) > 24) diffPixels++;
        }
        const ca = colourStats(da, ia.naturalWidth);
        const cb = colourStats(db, ib.naturalWidth);
        return {
          widthA: ia.naturalWidth,
          heightA: ia.naturalHeight,
          widthB: ib.naturalWidth,
          heightB: ib.naturalHeight,
          diffPixels,
          colourPixelsA: ca.n,
          colourPixelsB: cb.n,
          centroidYA: ca.cy,
          centroidYB: cb.cy,
          total: len / 4
        };
      },
      { a: shot1.toString("base64"), b: shot2.toString("base64"), hex: classicHex[s.currentColor] }
    );
    const motionOk =
      px.diffPixels > px.total * 0.001 &&
      px.diffPixels < px.total * 0.6 &&
      px.colourPixelsA > 500 &&
      px.colourPixelsB > 500 &&
      px.centroidYB <= px.centroidYA - 4;
    if (motionOk) break;
  }
  expect(px.widthA).toBe(px.widthB);
  expect(px.heightA).toBe(px.heightB);
  // Motion: a real fraction of pixels changed, but not the whole frame.
  expect(px.diffPixels).toBeGreaterThan(px.total * 0.001);
  expect(px.diffPixels).toBeLessThan(px.total * 0.6);
  // The rendered balloon actually carries the state colour in both
  // frames, and its colour centroid rises (screen y decreases).
  expect(px.colourPixelsA).toBeGreaterThan(500);
  expect(px.colourPixelsB).toBeGreaterThan(500);
  expect(px.centroidYB).toBeLessThanOrEqual(px.centroidYA - 4);
});

test("12 R5 HUD matches internal state", async ({ page }) => {
  await open(page);
  await page.keyboard.press("a");
  // HUD must be actually visible, not just present in textContent.
  for (const sel of ["#hud", "#scores", "#target-name", "#balloon-color", "#round", "#timer", "#mute"]) {
    await expect(page.locator(sel)).toBeVisible();
  }
  const check = await page.evaluate(() => {
    const st = (window as any).__GAME_STATE__();
    return {
      st,
      frozenRoot: Object.isFrozen(st),
      frozenScores: Array.isArray(st.scores) && Object.isFrozen(st.scores),
      frozenStreaks: Array.isArray(st.streaks) && Object.isFrozen(st.streaks),
      frozenKeys: Array.isArray(st.keys) && Object.isFrozen(st.keys),
      frozenSeq: Array.isArray(st.sequence) && Object.isFrozen(st.sequence),
      frozenSeqTimes: Array.isArray(st.sequenceTimes) && Object.isFrozen(st.sequenceTimes)
    };
  });
  const s = check.st;
  expect(check.frozenRoot).toBe(true);
  expect(check.frozenScores).toBe(true);
  expect(check.frozenStreaks).toBe(true);
  expect(check.frozenKeys).toBe(true);
  expect(check.frozenSeq).toBe(true);
  expect(check.frozenSeqTimes).toBe(true);
  // Exact business result of the press, not only HUD/state agreement:
  // round 1 is an instant match, so P1 must be at exactly +1 in
  // round 2. A shell where input is dead but HUD and state agree on
  // the initial values must fail here.
  expect(s.implemented).toBe(true);
  expect(s.seed).toBe(42);
  expect(s.duration).toBe(10);
  expect(s.players).toBe(4);
  expect(s.mode).toBe("classic");
  expect(s.palette).toBe("classic");
  expect(s.keys).toEqual(["A", "L", "V", "N"]);
  expect(s.scores).toEqual([1, 0, 0, 0]);
  expect(s.streaks).toEqual([1, 0, 0, 0]);
  expect(s.round).toBe(2);
  expect(s.playing).toBe(true);
  expect(PALETTE).toContain(s.targetColor);
  expect(PALETTE).toContain(s.currentColor);
  expect(s.sequence).toHaveLength(2);
  expect(s.sequence[1]).toBe(s.currentColor);
  expect(typeof s.loadMs).toBe("number");
  expect(s.loadMs).toBeGreaterThanOrEqual(0);
  expect(s.loadMs).toBeLessThan(10000);
  expect(s.engineVersion).toMatch(/^2\./);
  expect(s.timeLeft).toBeGreaterThan(0);
  expect(s.timeLeft).toBeLessThanOrEqual(10);
  // Atomic same-tick read: HUD text and state snapshot together, no race
  // against the per-frame timer update between separate locator reads.
  const hud = await page.evaluate(() => {
    const st = (window as any).__GAME_STATE__();
    const txt = (sel: string) => document.querySelector(sel)?.textContent?.trim() ?? "";
    const int = (raw: string) => (/^-?\d+$/.test(raw) ? Number(raw) : NaN);
    return {
      st,
      // Scoped to #scores (ranking items also carry data-player), and
      // a missing node yields NaN, never Number("") === 0.
      scores: [0, 1, 2, 3].map((i) => int(txt(`#scores [data-player="${i}"] b`))),
      scoreNodes: document.querySelectorAll("#scores [data-player]").length,
      target: txt("#target-name"),
      balloon: txt("#balloon-color"),
      round: int(txt("#round")),
      timer: int(txt("#timer"))
    };
  });
  expect(hud.scoreNodes).toBe(4);
  expect(hud.scores).toEqual([1, 0, 0, 0]);
  expect(hud.scores).toEqual([...hud.st.scores]);
  expect(hud.round).toBe(2);
  expect(hud.round).toBe(hud.st.round);
  expect(hud.target).toBe(hud.st.targetColor);
  expect(hud.balloon).toBe(hud.st.currentColor);
  expect(PALETTE).toContain(hud.target);
  expect(PALETTE).toContain(hud.balloon);
  expect(hud.timer).toBe(Math.ceil(hud.st.timeLeft));
  // M toggles mute (aria-pressed + label) without touching the match.
  await expect(page.locator("#mute")).toHaveAttribute("aria-pressed", "false");
  await page.keyboard.press("m");
  await expect(page.locator("#mute")).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("#mute")).toContainText("Muted");
  expect((await state(page)).scores).toEqual([1, 0, 0, 0]);
  await page.keyboard.press("m");
  await expect(page.locator("#mute")).toHaveAttribute("aria-pressed", "false");
  await expect(page.locator("#mute")).toContainText("Sound");
  // Aggregate offline/error counters are hard-asserted, not only logged.
  expect(totalConsoleErrors).toBe(0);
  expect(totalExternalRequests).toBe(0);

  if (TARGET === "reference") {
    const pwPkg = JSON.parse(
      fs.readFileSync(path.join(ROOT, "node_modules", "@playwright", "test", "package.json"), "utf8")
    );
    fs.mkdirSync(path.join(ROOT, "logs"), { recursive: true });
    fs.writeFileSync(
      path.join(ROOT, "logs", "metrics.json"),
      JSON.stringify(
        {
          runId: process.env.VERIFY_RUN_ID || null,
          target: TARGET,
          timestamp: new Date().toISOString(),
          nodeVersion: process.version,
          playwrightVersion: pwPkg.version,
          chromiumVersion: page.context().browser()?.version() || "unknown",
          engineVersion: s.engineVersion,
          seed: s.seed,
          loadMs: s.loadMs,
          consoleErrors: totalConsoleErrors,
          externalRequests: totalExternalRequests,
          finalState: hud.st
        },
        null,
        2
      ) + "\n"
    );
  }
});
