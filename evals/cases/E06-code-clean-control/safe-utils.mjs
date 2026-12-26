/**
 * Pure, bounded pagination and safe path normalization utilities.
 * Designed for deterministic validation without I/O or global mutable state.
 */
import path from 'node:path';

const MAX_LIMIT = 100;
const DEFAULT_LIMIT = 20;
const MAX_PAGE = 10_000;
const STRICT_POS_INT_RE = /^\d+$/;
const WIN_DRIVE_PREFIX_RE = /^[a-zA-Z]:/;
const WIN_RESERVED_DEVICE_RE = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i;

function parseStrictPositiveInt(raw, fallback) {
  if (typeof raw === 'number') {
    return Number.isSafeInteger(raw) && raw >= 1 ? raw : fallback;
  }
  if (typeof raw === 'string' && STRICT_POS_INT_RE.test(raw.trim())) {
    const n = Number(raw.trim());
    return Number.isSafeInteger(n) && n >= 1 ? n : fallback;
  }
  return fallback;
}

/**
 * Parses and clamps pagination query parameters.
 * Rejects malformed, non-integer, or out-of-range inputs cleanly using safe bounds.
 */
export function normalizePagination(rawPage, rawLimit) {
  const page = Math.min(parseStrictPositiveInt(rawPage, 1), MAX_PAGE);
  const limit = Math.min(parseStrictPositiveInt(rawLimit, DEFAULT_LIMIT), MAX_LIMIT);

  return {
    page,
    limit,
    offset: (page - 1) * limit,
  };
}

/**
 * Performs pure lexical path containment inside `baseDir` (no filesystem I/O).
 * Callers performing disk I/O must separately verify `realpath` for symlinks.
 * Rejects empty paths, null bytes (on both inputs), drive-prefixed/absolute paths,
 * Windows trailing-dot/space & reserved device segments, and parent/sibling escapes.
 */
export function resolveContainedRelativePath(baseDir, relativeName) {
  if (typeof baseDir !== 'string' || !baseDir.trim() || baseDir.includes('\0')) {
    throw new TypeError('baseDir must be a non-empty string without null bytes');
  }
  if (typeof relativeName !== 'string' || !relativeName.trim() || relativeName.includes('\0')) {
    throw new Error('relativeName must be a valid non-empty path without null bytes');
  }
  if (path.isAbsolute(relativeName) || WIN_DRIVE_PREFIX_RE.test(relativeName)) {
    throw new Error('absolute or drive-prefixed paths are not permitted');
  }

  for (const seg of relativeName.split(/[\\/]+/)) {
    if (!seg) continue;
    if (seg !== '.' && seg !== '..' && /[. ]$/.test(seg)) {
      throw new Error('path segment cannot end with a dot or space');
    }
    if (WIN_RESERVED_DEVICE_RE.test(seg)) {
      throw new Error('reserved Windows device names are not permitted');
    }
  }

  const root = path.resolve(baseDir);
  const candidate = path.resolve(root, relativeName);
  const rel = path.relative(root, candidate);

  if (rel === '' || rel === '..' || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel)) {
    throw new Error('path escapes baseDir boundary');
  }

  return candidate;
}
