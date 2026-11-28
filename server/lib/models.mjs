// Model lines (v1.9.0). Roles are held by the newest model of a line ("astra",
// "sol"), never by a version number written into the repo. The exact id comes
// from Codex's own catalog, ~/.codex/models_cache.json, which Codex refreshes
// itself (`codex debug models` forces it). Newest is decided by the version in
// the slug (gpt-6.2-astra beats gpt-6.1-astra beats gpt-6-astra), not by the
// catalog's priority order: the catalog ranks lines against each other, so its
// first entry need not be Astra.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

// The line that executes and reviews, and the line that relieves it. These two
// are the only line names a model setting accepts; any other value is an exact
// id (custom providers use plain words like "mistral").
export const EXECUTOR_LINE = "astra";
export const RELIEF_LINE = "sol";
const LINE_NAMES = [EXECUTOR_LINE, RELIEF_LINE];

export function isLineName(name) {
  return LINE_NAMES.includes(name);
}

const SLUG_RE = /^gpt-(\d+(?:\.\d+)*)-([a-z]+)$/;

function parseSlug(slug) {
  const m = typeof slug === "string" ? SLUG_RE.exec(slug) : null;
  return m ? { version: m[1].split(".").map(Number), line: m[2] } : null;
}

// The line a slug belongs to ("astra" for gpt-6.2-astra), or null.
export function lineOf(slug) {
  return parseSlug(slug)?.line ?? null;
}

function compareVersions(a, b) {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const d = (a[i] || 0) - (b[i] || 0);
    if (d !== 0) return d;
  }
  return 0;
}

// Codex's home: CODEX_HOME (Codex's own override), else ~/.codex.
export function codexHome(env = process.env) {
  return env.CODEX_HOME && env.CODEX_HOME.trim() ? env.CODEX_HOME.trim() : path.join(os.homedir(), ".codex");
}

export function catalogPath(env = process.env) {
  return path.join(codexHome(env), "models_cache.json");
}

function sleepSync(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

// A missing file is null at once; a read or parse error is retried briefly, so
// a catalog caught mid-rewrite is not mistaken for a missing one (the same
// bounded retry as readJsonSafe in lib/jobs.mjs).
function readCatalog(file) {
  for (let attempt = 0; ; attempt++) {
    try {
      return JSON.parse(fs.readFileSync(file, "utf8"));
    } catch (err) {
      if (err.code === "ENOENT" || attempt >= 5) return null;
      sleepSync(5 * (attempt + 1));
    }
  }
}

// The newest listed, API-supported model of `line`, or null when the catalog
// is missing or has none. Variant slugs (gpt-6.5-astra-mini) are not the line.
export function newestInLine(catalog, line) {
  let best = null;
  for (const m of catalog?.models || []) {
    if (!m || m.visibility !== "list" || m.supported_in_api === false) continue;
    const p = parseSlug(m.slug);
    if (!p || p.line !== line) continue;
    if (!best || compareVersions(p.version, best.version) > 0) best = { slug: m.slug, version: p.version };
  }
  return best ? best.slug : null;
}

// A line name resolves to that line's newest exact id; anything else is an
// exact id and passes through without reading the catalog. Throws, rather
// than guessing, when the catalog is missing or lists no model of that line.
export function resolveModelName(name, env = process.env) {
  if (!isLineName(name)) return name;
  const file = catalogPath(env);
  const catalog = readCatalog(file);
  if (!catalog) {
    throw new Error(`"${name}" names a model line, but Codex's catalog ${file} is missing or unreadable; run \`codex debug models\` once to fetch it, then retry`);
  }
  const slug = newestInLine(catalog, name);
  if (!slug) throw new Error(`no listed ${name} model in Codex's catalog (${file})`);
  return slug;
}
