import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
// realpathSync.native uses the OS canonicalization (on Windows,
// GetFinalPathNameByHandleW), which expands 8.3 short names and
// strips trailing dots/spaces that the JS implementation preserves.
const realpathNative = fs.realpathSync.native || fs.realpathSync;
function canon(p) {
  let r = realpathNative(p);
  // Strip the Windows extended-length prefix so containment and
  // relative-path checks compare like with like.
  if (r.startsWith("\\\\?\\UNC\\")) r = "\\\\" + r.slice(8);
  else if (r.startsWith("\\\\?\\")) r = r.slice(4);
  return r;
}
const realRoot = canon(root);
const types = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".txt": "text/plain; charset=utf-8",
  ".md": "text/plain; charset=utf-8"
};
const port = Number(process.env.PORT || "4173");
if (!Number.isInteger(port) || port < 0 || port > 65535) {
  console.error(`Invalid PORT: ${process.env.PORT}`);
  process.exit(1);
}
const host = process.env.HOST || "127.0.0.1";

// A segment is forbidden if it is a dotfile/dot-dir or node_modules,
// or if Windows would silently reinterpret it: trailing dot/space
// ("node_modules." / "node_modules " open node_modules on NTFS),
// "~" (8.3 short names such as NODE_M~1 / GIT~1), or ":" (NTFS
// alternate data streams such as "file.txt:stream"). No legitimate
// package file contains any of these.
function forbiddenSegment(seg) {
  return (
    seg.startsWith(".") ||
    seg.toLowerCase() === "node_modules" ||
    /[. ]$/.test(seg) ||
    seg.includes("~") ||
    seg.includes(":")
  );
}

function isInside(child, parent) {
  // Windows paths are case-insensitive; compare folded there.
  const fold = (p) => (process.platform === "win32" ? p.toLowerCase() : p);
  const c = fold(child);
  const p = fold(parent);
  return c === p || c.startsWith(p + path.sep);
}

// A path is servable only if its REAL location (after symlinks) is inside
// the package root and no real segment is forbidden. Checking only the
// URL segments let an in-root symlink (link -> .gitignore, link -> .git/)
// serve exactly what the URL check forbids; checking only containment
// let it serve dotfiles inside root.
function servableRealPath(f) {
  let real;
  try {
    real = canon(f);
  } catch {
    return null;
  }
  if (!isInside(real, realRoot)) return null;
  const rel = path.relative(realRoot, real);
  const segs = rel.split(path.sep).filter(Boolean);
  if (segs.some(forbiddenSegment)) return null;
  return real;
}

const server = http.createServer((req, res) => {
  const send = (code, body, headers = {}) => {
    res.writeHead(code, { "content-type": "text/plain; charset=utf-8", "x-content-type-options": "nosniff", ...headers });
    return res.end(body);
  };
  if (req.method !== "GET" && req.method !== "HEAD") {
    return send(405, "method not allowed", { allow: "GET, HEAD" });
  }
  let u;
  let p;
  try {
    // Fixed valid base: only pathname/search are read, and building the
    // base from HOST broke IPv6 hosts (http://::1:4173 is invalid).
    u = new URL(req.url || "/", "http://localhost");
    p = decodeURIComponent(u.pathname);
  } catch {
    return send(400, "bad request");
  }
  // Backslash is a separator on Windows (reference\..\.git\config would
  // bypass the segment check there); control chars have no place in a path.
  if (/[\\\u0000-\u001f\u007f]/.test(p)) return send(400, "bad request");

  if (p === "/") {
    res.writeHead(302, { location: "/reference/" + (u.search || "") });
    return res.end();
  }

  const segments = p.split("/").filter(Boolean);
  if (segments.some(forbiddenSegment)) {
    return send(403, "forbidden");
  }
  let f = path.resolve(root, "." + p);
  if (!isInside(f, root)) return send(403, "forbidden");

  // Resolve symlinks BEFORE the directory redirect/index handling, so a
  // symlinked dir cannot leak existence or bounce to a forbidden target.
  // Uniform 404 for missing-or-forbidden: distinguishing them would
  // leak whether a symlink target exists.
  const real = servableRealPath(f);
  if (real === null) return send(404, "not found");
  f = real;

  let stat;
  try {
    stat = fs.statSync(f);
  } catch {
    return send(404, "not found");
  }

  if (stat.isDirectory()) {
    if (!p.endsWith("/")) {
      const loc = "/" + segments.map(encodeURIComponent).join("/") + "/" + (u.search || "");
      res.writeHead(302, { location: loc });
      return res.end();
    }
    // index.html may itself be a symlink: re-run the real-path guard.
    const idx = servableRealPath(path.join(f, "index.html"));
    if (idx === null) return send(404, "not found");
    f = idx;
  }

  // Open BEFORE writeHead so a read error is a real 500, not a 200
  // with "read error" appended to the payload. O_NOFOLLOW (where
  // available) closes the check-then-open symlink-swap race: f is
  // already the canonical path, so its final component must not be
  // a symlink at open time.
  let fd;
  try {
    const flags = fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0);
    fd = fs.openSync(f, flags);
    stat = fs.fstatSync(fd);
  } catch {
    if (fd !== undefined) {
      try { fs.closeSync(fd); } catch {}
    }
    return send(404, "not found");
  }
  if (!stat.isFile()) {
    try { fs.closeSync(fd); } catch {}
    return send(404, "not found");
  }

  res.writeHead(200, {
    "content-type": types[path.extname(f).toLowerCase()] || "application/octet-stream",
    "content-length": stat.size,
    "x-content-type-options": "nosniff",
    "cache-control": "no-store"
  });
  if (req.method === "HEAD") {
    try { fs.closeSync(fd); } catch {}
    return res.end();
  }
  const stream = fs.createReadStream(null, { fd, autoClose: true });
  stream.on("error", () => {
    // Headers are already sent; abort the connection rather than
    // appending error text to a 200 payload.
    res.destroy();
  });
  stream.pipe(res);
});

server.on("error", (err) => {
  console.error(`Failed to listen on ${host}:${port}: ${err.code || err.message}`);
  process.exit(1);
});
server.listen(port, host, () => {
  const actual = server.address();
  const displayHost = host.includes(":") ? `[${host}]` : host;
  console.log(`serving http://${displayHost}:${actual.port}/reference/`);
});
