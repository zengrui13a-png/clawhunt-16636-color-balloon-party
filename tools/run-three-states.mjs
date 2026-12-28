import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const partialDir = path.resolve(root, "partial-tmp");
const referenceDir = path.resolve(root, "reference");
const logsDir = path.resolve(root, "logs");

const startedAtMs = Date.now();
const startedAt = new Date(startedAtMs).toISOString();
// One generation id for the whole three-state run, shared with every
// verify child (metrics/report runId) and stamped into the summary.
const runId = `${startedAt}-${process.pid}`.replace(/[^A-Za-z0-9._-]/g, "-");

function removeOrDie(p, label) {
  try {
    fs.rmSync(p, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  } catch (err) {
    if (err.code === "ENOENT") return;
    console.error(`Cannot remove ${label}: ${err.code || err.message}`);
    process.exit(1);
  }
}

// Delete the previous generation's summary/logs/evidence FIRST, before
// any step that can fail: an interrupted or mismatching run must never
// leave an old "THREE-STATE OK" beside new per-state logs. Deletion
// failures are fatal, never swallowed.
try {
  const st = fs.lstatSync(logsDir);
  if (st.isSymbolicLink() || !st.isDirectory()) {
    console.error("logs/ exists but is not a real directory; refusing to write evidence through it");
    process.exit(1);
  }
} catch (err) {
  if (err.code !== "ENOENT") {
    console.error(`Cannot inspect logs/: ${err.code || err.message}`);
    process.exit(1);
  }
  fs.mkdirSync(logsDir, { recursive: true });
}
for (const name of ["three-states.json", "three-states.md", "01-starter.log", "02-partial-fix.log", "03-reference.log", "metrics.json", "playwright-report.json", "settlement.png", "playwright-output.log"]) {
  removeOrDie(path.join(logsDir, name), `logs/${name}`);
}

// Exclusive lock: concurrent three-state runs would delete each
// other's partial-tmp and logs mid-flight.
const lockPath = path.join(logsDir, ".three-states.lock");
let lockFd;
try {
  lockFd = fs.openSync(lockPath, "wx");
  fs.writeSync(lockFd, `${runId} pid=${process.pid}\n`);
} catch (err) {
  console.error(
    err.code === "EEXIST"
      ? "Another three-state run holds logs/.three-states.lock (delete it only if none is running)"
      : `Cannot create logs/.three-states.lock: ${err.code || err.message}`
  );
  process.exit(1);
}
let cleanedUp = false;
const cleanup = () => {
  if (cleanedUp) return;
  cleanedUp = true;
  // partial-tmp is a deliberately broken copy; it must never ship.
  try { fs.rmSync(partialDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); } catch {}
  try { fs.closeSync(lockFd); } catch {}
  try { fs.rmSync(lockPath, { force: true }); } catch {}
};
process.on("exit", cleanup);
for (const sig of ["SIGINT", "SIGTERM"]) {
  process.on(sig, () => {
    cleanup();
    process.exit(sig === "SIGINT" ? 130 : 143);
  });
}

// Copy without following symlinks: copyFileSync dereferences links, so
// a symlink inside reference/ pointing outside the package would be
// materialized into partial-tmp/ and served over HTTP. Refuse links
// and special files outright.
function copyDirSync(src, dst) {
  for (const ent of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, ent.name);
    const d = path.join(dst, ent.name);
    if (ent.isSymbolicLink()) {
      throw new Error(`Refusing to copy symlink in reference/: ${ent.name}`);
    }
    if (ent.isDirectory()) {
      fs.mkdirSync(d);
      copyDirSync(s, d);
    } else if (ent.isFile()) {
      fs.copyFileSync(s, d, fs.constants.COPYFILE_EXCL);
    } else {
      throw new Error(`Refusing to copy special file in reference/: ${ent.name}`);
    }
  }
}

const states = [
  ["01-starter", "starter", { expected: 0, unexpected: 12 }],
  ["02-partial-fix", "partial-tmp", { expected: 11, unexpected: 1 }],
  ["03-reference", "reference", { expected: 12, unexpected: 0 }]
];

// Pin the child environment exactly as verify.mjs does (defense in
// depth): fixed PORT/HOST, no proxy/base-URL/NODE_OPTIONS overrides
// that could redirect the tests to a foreign server.
const childEnv = { ...process.env, VERIFY_RUN_ID: runId, PORT: "4173", HOST: "127.0.0.1", NO_PROXY: "127.0.0.1,localhost", no_proxy: "127.0.0.1,localhost" };
for (const key of [
  "HTTP_PROXY", "HTTPS_PROXY", "ALL_PROXY", "http_proxy", "https_proxy", "all_proxy",
  "BASE_URL", "PLAYWRIGHT_BASE_URL", "PLAYWRIGHT_TEST_BASE_URL", "NODE_OPTIONS"
]) {
  delete childEnv[key];
}

// Structured verdict from the Playwright JSON report of THIS state:
// stats, run binding, and the exact 12 spec titles. Stdout text is
// kept only as a human log; a test name or console line containing
// "12 passed" must never be able to fake a state result.
function readStructuredReport(target) {
  const rp = path.join(logsDir, "playwright-report.json");
  const st = fs.statSync(rp);
  if (!st.isFile() || st.size === 0) throw new Error("playwright-report.json missing/empty");
  if (st.mtimeMs < startedAtMs - 1000 || st.mtimeMs > Date.now() + 2000) {
    throw new Error("playwright-report.json outside this run window");
  }
  const report = JSON.parse(fs.readFileSync(rp, "utf8"));
  const meta = report?.config?.metadata;
  if (meta?.verifyRunId !== runId || meta?.verifyTarget !== target) {
    throw new Error(`report run binding mismatch (runId=${meta?.verifyRunId} target=${meta?.verifyTarget})`);
  }
  const stats = report?.stats;
  if (!stats) throw new Error("report has no stats");
  const reportStart = Date.parse(stats.startTime || "");
  if (!(reportStart >= startedAtMs - 1000 && reportStart <= Date.now() + 2000)) {
    throw new Error("report startTime outside this run window");
  }
  const titles = [];
  const walk = (suite) => {
    for (const spec of suite?.specs || []) titles.push(spec.title);
    for (const child of suite?.suites || []) walk(child);
  };
  for (const suite of report?.suites || []) walk(suite);
  const prefixes = titles.map((t) => String(t).slice(0, 2)).sort();
  const wantPrefixes = ["01", "02", "03", "04", "05", "06", "07", "08", "09", "10", "11", "12"];
  if (JSON.stringify(prefixes) !== JSON.stringify(wantPrefixes)) {
    throw new Error(`spec titles are not exactly 01..12: ${titles.join(" | ")}`);
  }
  return {
    expected: stats.expected,
    unexpected: stats.unexpected,
    skipped: stats.skipped,
    flaky: stats.flaky
  };
}

const rows = [];
try {
  // State 02 = partial fix: reference with wrong-press penalty removed
  // (anti-evasion demo, not shipped). Everything from here is inside
  // try/finally so partial-tmp is removed on every failure path.
  if (fs.lstatSync(referenceDir).isSymbolicLink()) {
    throw new Error("reference/ is a symlink; refusing to copy it");
  }
  removeOrDie(partialDir, "partial-tmp/");
  // Non-recursive mkdir: if a concurrent process planted a symlink at
  // partial-tmp after the removal, this throws EEXIST instead of
  // silently writing through the link.
  fs.mkdirSync(partialDir);
  copyDirSync(referenceDir, partialDir);
  const refJs = fs.readFileSync(path.join(partialDir, "game.js"), "utf8");
  // The partial-fix patch replaces only the first occurrence, so the
  // wrong-press penalty must occur exactly once (with a digit boundary,
  // so "-= 10" is not mistaken for it) or state 02 is not the intended
  // single-defect variant.
  if ((refJs.match(/scores\[p\]\s*-=\s*1(?![\d.])/g) || []).length !== 1) {
    throw new Error("Could not patch wrong-press penalty in partial-tmp/game.js");
  }
  const patched = refJs.replace(/scores\[p\]\s*-=\s*1(?![\d.])/, "scores[p]-=0");
  if (patched === refJs) throw new Error("Partial-fix patch did not change game.js");
  fs.writeFileSync(path.join(partialDir, "game.js"), patched, "utf8");

  for (const [name, target] of states) {
    const r = spawnSync(process.execPath, [path.resolve(root, "tools", "verify.mjs")], {
      cwd: root,
      encoding: "utf8",
      maxBuffer: 64 * 1024 * 1024,
      timeout: 10 * 60 * 1000,
      env: { ...childEnv, VERIFY_TARGET: target }
    });
    const out = (r.stdout || "") + (r.stderr || "");
    fs.writeFileSync(path.join(logsDir, `${name}.log`), out, "utf8");
    // A timeout/signal/spawn error is a broken state, never folded
    // into "non-zero exit as expected" for starter/partial.
    let stats = null;
    let error = null;
    if (r.error || r.signal || r.status === null) {
      error = r.error ? `spawn error ${r.error.code || r.error.message}` : `killed by ${r.signal}`;
    } else {
      try {
        stats = readStructuredReport(target);
      } catch (err) {
        error = err.message;
      }
    }
    const exitCode = r.status ?? 1;
    const summary = stats
      ? [
          stats.unexpected ? `${stats.unexpected} failed` : null,
          stats.expected ? `${stats.expected} passed` : null,
          stats.skipped ? `${stats.skipped} skipped` : null,
          stats.flaky ? `${stats.flaky} flaky` : null
        ]
          .filter(Boolean)
          .join(", ")
      : `no structured report (${error})`;
    rows.push({ state: name, target, exitCode, summary, stats, error, runId });
    console.log(name, "exit", exitCode, summary);
  }
} catch (err) {
  console.error(`THREE-STATE SETUP FAILED: ${err.message}`);
  process.exit(1);
} finally {
  cleanup();
}

// Gate BEFORE writing three-states.* (same freshness class as
// verify.mjs): a mismatch leaves no fresh-looking summary, only the
// per-state logs. Exit codes alone are not enough, and neither is
// stdout text: each state's structured stats must match exactly.
const stateOk = (row, want) =>
  row &&
  !row.error &&
  row.stats &&
  row.stats.expected === want.expected &&
  row.stats.unexpected === want.unexpected &&
  row.stats.skipped === 0 &&
  row.stats.flaky === 0 &&
  row.stats.expected + row.stats.unexpected === 12 &&
  (want.unexpected === 0 ? row.exitCode === 0 : row.exitCode !== 0);
let ok = states.every(([, , want], i) => stateOk(rows[i], want));
// Reference metrics must also belong to this generation.
if (ok) {
  try {
    const m = JSON.parse(fs.readFileSync(path.join(logsDir, "metrics.json"), "utf8"));
    const ts = Date.parse(m.timestamp || "");
    ok =
      m.runId === runId &&
      m.target === "reference" &&
      ts >= startedAtMs - 1000 &&
      ts <= Date.now() + 2000 &&
      m.consoleErrors === 0 &&
      m.externalRequests === 0;
  } catch {
    ok = false;
  }
}
if (!ok) {
  console.error("THREE-STATE MISMATCH:", JSON.stringify(rows));
  process.exit(1);
}
fs.writeFileSync(
  path.join(logsDir, "three-states.json"),
  JSON.stringify({ runId, startedAt, ok, states: rows }, null, 2) + "\n",
  "utf8"
);
fs.writeFileSync(
  path.join(logsDir, "three-states.md"),
  "# Three-state anti-evasion evidence\n\n" +
    `RunId: ${runId}\nStarted: ${startedAt}\nStatus: THREE-STATE OK\n\n` +
    "01 starter (core logic unimplemented) must FAIL all 12; 02 partial fix (wrong-press penalty removed) must FAIL exactly 1; 03 reference must PASS all 12. Verdicts are read from each state's structured Playwright JSON report (stats + runId/target binding + exact 01..12 spec titles), not from stdout text.\n\n" +
    rows.map((r) => `- ${r.state}: exit ${r.exitCode}, ${r.summary}`).join("\n") +
    "\n\nReproduce: `node tools/run-three-states.mjs`\n",
  "utf8"
);
console.log("THREE-STATE OK");
process.exit(0);
