import { spawnSync } from "node:child_process";
import os from "node:os";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const logsDir = path.resolve(root, "logs");

// Whitelist BEFORE touching any evidence: "reference/", "./reference"
// or "starter/../reference" would still route to /reference/ in the
// browser while dodging every target === "reference" evidence gate,
// and a newline in the value would inject fake log-header fields.
const target = process.env.VERIFY_TARGET || "reference";
if (!["reference", "starter", "partial-tmp"].includes(target)) {
  console.error(`Invalid VERIFY_TARGET: ${JSON.stringify(target)} (expected reference, starter or partial-tmp)`);
  process.exit(2);
}
const cli = path.resolve(root, "node_modules", "@playwright", "test", "cli.js");
if (!fs.existsSync(cli)) {
  console.error("Playwright CLI not found. Run: npm ci && npx playwright install chromium");
  process.exit(1);
}

let pwPkg;
let playcanvasVersion = "2.x";
try {
  pwPkg = JSON.parse(fs.readFileSync(path.resolve(root, "node_modules", "@playwright", "test", "package.json"), "utf8"));
  const pcSrc = fs.readFileSync(path.resolve(root, "vendor", "playcanvas.min.js"), "utf8").slice(0, 400);
  const pcMatch = pcSrc.match(/PlayCanvas Engine v([0-9.]+)/);
  if (pcMatch) playcanvasVersion = pcMatch[1];
} catch (err) {
  console.error(`Missing package dependency file: ${err.code || err.message}`);
  process.exit(1);
}

const startedAtMs = Date.now();
const startedAt = new Date(startedAtMs).toISOString();
// One generation id per verification generation. run-three-states passes
// a shared id to all three states so metrics/logs from one generation can
// never be mixed with another generation's evidence.
const runId = (process.env.VERIFY_RUN_ID || `${startedAt}-${process.pid}`).replace(/[^A-Za-z0-9._-]/g, "-");

// Exclusive lock: two concurrent verify runs in one directory would
// delete/claim each other's evidence. Fail closed instead.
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
const lockPath = path.join(logsDir, ".verify.lock");
let lockFd;
try {
  lockFd = fs.openSync(lockPath, "wx");
  fs.writeSync(lockFd, `${runId} pid=${process.pid}\n`);
} catch (err) {
  console.error(
    err.code === "EEXIST"
      ? "Another verify run holds logs/.verify.lock (delete it only if no verify is running)"
      : `Cannot create logs/.verify.lock: ${err.code || err.message}`
  );
  process.exit(1);
}
let lockReleased = false;
const releaseLock = () => {
  if (lockReleased) return;
  lockReleased = true;
  try { fs.closeSync(lockFd); } catch {}
  try { fs.rmSync(lockPath, { force: true }); } catch {}
};
process.on("exit", releaseLock);
for (const sig of ["SIGINT", "SIGTERM"]) {
  process.on(sig, () => {
    releaseLock();
    process.exit(sig === "SIGINT" ? 130 : 143);
  });
}

// Remove every verifier-generated evidence file up front, for every
// target: a failing/starter/partial run must not leave a previous
// generation's metrics/report/screenshot/output looking current.
// A deletion failure is fatal (except ENOENT): silently keeping a
// locked/read-only old file is exactly how stale evidence gets
// re-claimed by the freshness gate below.
const evidenceFiles = ["metrics.json", "playwright-report.json", "settlement.png", "playwright-output.log"];
const removeEvidence = () => {
  for (const name of evidenceFiles) {
    try {
      fs.rmSync(path.join(logsDir, name), { force: true, maxRetries: 5, retryDelay: 100 });
    } catch (err) {
      if (err.code === "ENOENT") continue;
      console.error(`Cannot remove stale evidence logs/${name}: ${err.code || err.message}`);
      process.exit(1);
    }
  }
};
removeEvidence();

// Fresh = written during this run (bounded on BOTH sides, so a
// future-dated old file cannot pass), non-empty, and not a symlink.
const freshEvidence = (name) => {
  try {
    const p = path.join(logsDir, name);
    if (fs.lstatSync(p).isSymbolicLink()) return false;
    const st = fs.statSync(p);
    return (
      st.isFile() &&
      st.size > 0 &&
      st.mtimeMs >= startedAtMs - 1000 &&
      st.mtimeMs <= Date.now() + 2000
    );
  } catch {
    return false;
  }
};

// Pin the child environment: the config's baseURL is 127.0.0.1:4173,
// so PORT/HOST are fixed here (and in playwright.config.ts) and
// proxy/base-URL overrides are stripped. An inherited PORT=4174
// would move serve.mjs off 4173 and leave the port open for a
// foreign server to impersonate the package during the run.
const childEnv = { ...process.env, VERIFY_TARGET: target, VERIFY_RUN_ID: runId, PORT: "4173", HOST: "127.0.0.1", NO_PROXY: "127.0.0.1,localhost", no_proxy: "127.0.0.1,localhost" };
for (const key of [
  "HTTP_PROXY", "HTTPS_PROXY", "ALL_PROXY", "http_proxy", "https_proxy", "all_proxy",
  "BASE_URL", "PLAYWRIGHT_BASE_URL", "PLAYWRIGHT_TEST_BASE_URL", "NODE_OPTIONS"
]) {
  delete childEnv[key];
}

const r = spawnSync(process.execPath, [cli, "test"], {
  cwd: root,
  encoding: "utf8",
  maxBuffer: 64 * 1024 * 1024,
  timeout: 10 * 60 * 1000,
  env: childEnv
});

if (r.error || r.signal || r.status === null) {
  const why = r.error
    ? r.error.code === "ETIMEDOUT"
      ? "Playwright timed out after 10 minutes"
      : r.error.code === "ENOBUFS"
        ? "Playwright output exceeded the capture limit"
        : `Failed to launch Playwright: ${r.error.code || r.error.message}`
    : `Playwright was killed by signal ${r.signal}`;
  console.error(why);
  // Do not leave half-written evidence from the aborted run behind.
  removeEvidence();
  process.exit(1);
}

const exitCode = r.status;

// Scrub absolute paths from shipped logs. The old version only replaced
// the exact package root, leaking: home dir in browser-cache/temp paths,
// URL-encoded roots (file:///home/some%20user/...), JSON-escaped Windows
// roots (C:\\Users\\... in playwright-report.json), the realpath of a
// symlinked root (macOS /private/var vs /var), and any /home/<user> or
// /Users/<user> prefix. Replace every spelling, longest first.
const scrub = (txt) => {
  let out = txt;
  const roots = new Set([root]);
  try { roots.add(fs.realpathSync(root)); } catch {}
  const variants = [];
  const addVariants = (p, repl) => {
    variants.push(
      [p, repl],
      [p.replace(/\\/g, "/"), repl],
      [p.replace(/\\/g, "\\\\"), repl], // JSON-escaped backslashes
      [pathToFileURL(p).href, repl], // file:// URL, fully percent-encoded
      [pathToFileURL(p).href.replace(/^file:\/\//, ""), repl]
    );
  };
  for (const p of roots) addVariants(p, ".");
  const home = os.homedir();
  if (home && home !== "/") addVariants(home, "~");
  const tmp = os.tmpdir();
  if (tmp && tmp !== "/") addVariants(tmp, "<tmp>");
  variants.sort((a, b) => b[0].length - a[0].length);
  for (const [needle, repl] of variants) {
    if (!needle) continue;
    out = out.split(needle).join(repl);
    // Windows drive-letter case differs between tools (D:\ vs d:\).
    if (/^[A-Za-z]:/.test(needle)) {
      const flipped = (needle[0] === needle[0].toLowerCase() ? needle[0].toUpperCase() : needle[0].toLowerCase()) + needle.slice(1);
      out = out.split(flipped).join(repl);
    }
  }
  out = out
    .replace(/\/(?:home|Users)\/[^/\s"']+/g, "~")
    .replace(/[A-Za-z]:\\\\Users\\\\[^\\\s"']+/g, "~") // JSON-escaped C:\\Users\\name
    .replace(/[A-Za-z]:\\Users\\[^\\\s"']+/g, "~")
    .replace(/\/(?:private\/)?var\/folders\/[^/\s"']+(?:\/[^/\s"']+)?/g, "<tmp>");
  return out;
};

// --- Evidence gate (computed BEFORE printing/writing the log, so the
// footer ExitCode is always the final, gated code) ---
let chromiumVersion = "unknown";
let consoleErrors = "unknown";
let externalRequests = "unknown";
let seed = "unknown";
const gateProblems = [];

// Structured report: stats + run binding, never stdout text. A run
// that "passes" with skipped/flaky/missing tests is not a pass.
let report = null;
try {
  const rp = path.join(logsDir, "playwright-report.json");
  if (freshEvidence("playwright-report.json")) {
    report = JSON.parse(fs.readFileSync(rp, "utf8"));
    // Scrub in place; if the scrubbed write fails, delete the report
    // rather than ship an unscrubbed or truncated one.
    try {
      fs.writeFileSync(rp, scrub(fs.readFileSync(rp, "utf8")), "utf8");
    } catch {
      try { fs.rmSync(rp, { force: true }); } catch {}
      gateProblems.push("logs/playwright-report.json (scrub write failed)");
      report = null;
    }
  }
} catch {
  report = null;
}
if (exitCode === 0) {
  const stats = report?.stats;
  const meta = report?.config?.metadata;
  if (!report || !stats) {
    gateProblems.push("logs/playwright-report.json (missing/stale/unparseable)");
  } else {
    if (meta?.verifyRunId !== runId || meta?.verifyTarget !== target) {
      gateProblems.push("logs/playwright-report.json (runId/target mismatch)");
    }
    if (
      stats.expected !== 12 ||
      stats.unexpected !== 0 ||
      stats.skipped !== 0 ||
      stats.flaky !== 0
    ) {
      gateProblems.push(
        `logs/playwright-report.json (stats expected=${stats.expected} unexpected=${stats.unexpected} skipped=${stats.skipped} flaky=${stats.flaky}, want 12/0/0/0)`
      );
    }
    const reportStart = Date.parse(stats.startTime || "");
    if (!(reportStart >= startedAtMs - 1000 && reportStart <= Date.now() + 2000)) {
      gateProblems.push("logs/playwright-report.json (startTime outside this run)");
    }
  }
}

// Metrics + settlement are reference-only evidence (written by tests
// 12 and 06). For a passing reference run they must belong to this
// generation: matching runId/target, timestamp inside the run window,
// fresh non-empty files, zero errors/external, real PNG bytes.
if (target === "reference") {
  let metrics = null;
  try {
    const mp = path.join(logsDir, "metrics.json");
    if (freshEvidence("metrics.json")) {
      metrics = JSON.parse(fs.readFileSync(mp, "utf8"));
    }
  } catch {
    metrics = null;
  }
  const metricsTs = metrics ? Date.parse(metrics.timestamp || "") : NaN;
  const metricsOk =
    metrics &&
    metrics.runId === runId &&
    metrics.target === target &&
    metricsTs >= startedAtMs - 1000 &&
    metricsTs <= Date.now() + 2000 &&
    metrics.consoleErrors === 0 &&
    metrics.externalRequests === 0 &&
    typeof metrics.engineVersion === "string" &&
    /^2\./.test(metrics.engineVersion);
  if (exitCode === 0 && !metricsOk) {
    gateProblems.push("logs/metrics.json (missing/stale/mismatched)");
  }
  if (metricsOk) {
    if (metrics.chromiumVersion) chromiumVersion = metrics.chromiumVersion;
    consoleErrors = String(metrics.consoleErrors);
    externalRequests = String(metrics.externalRequests);
    if (typeof metrics.seed === "number") seed = metrics.seed;
  }
  if (exitCode === 0) {
    let pngOk = freshEvidence("settlement.png");
    if (pngOk) {
      try {
        const head = Buffer.alloc(8);
        const fd = fs.openSync(path.join(logsDir, "settlement.png"), "r");
        fs.readSync(fd, head, 0, 8, 0);
        fs.closeSync(fd);
        pngOk =
          head.equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) &&
          fs.statSync(path.join(logsDir, "settlement.png")).size >= 1000;
      } catch {
        pngOk = false;
      }
    }
    if (!pngOk) gateProblems.push("logs/settlement.png (missing/stale/not a PNG)");
  }
}

const finalExitCode = exitCode === 0 && gateProblems.length ? 1 : exitCode;

const header = [
  `# Verification run`,
  `Timestamp: ${startedAt}`,
  `RunId: ${runId}`,
  `Target: ${target}`,
  `Node: ${process.version}`,
  `Playwright: ${pwPkg.version}`,
  `Chromium: ${chromiumVersion}`,
  `PlayCanvas: ${playcanvasVersion}`,
  `Seed: ${seed}`,
  ""
].join("\n");

const footer = [
  "",
  `ConsoleErrors: ${target === "reference" ? consoleErrors : "n/a"}`,
  `ExternalRequests: ${target === "reference" ? externalRequests : "n/a"}`,
  ...(gateProblems.length ? [`EvidenceGate: FAILED ${gateProblems.join("; ")}`] : []),
  ...(target !== "reference"
    ? ["Note: non-reference run cleared reference evidence; rerun `npm run verify` to regenerate it."]
    : []),
  `ExitCode: ${finalExitCode}`,
  ""
].join("\n");

const fullOut = header + scrub((r.stdout || "") + (r.stderr || "")) + footer;
process.stdout.write(fullOut);
if (gateProblems.length) {
  console.error(`Stale/missing/mismatched verification evidence for run ${runId}: ${gateProblems.join("; ")}`);
}

if (target === "reference") {
  fs.writeFileSync(path.join(logsDir, "playwright-output.log"), fullOut, "utf8");
}

process.exit(finalExitCode);
