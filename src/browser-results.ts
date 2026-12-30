/**
 * Screenshot path helper for the Playwright runner (`scripts/browser.js`).
 * Tester-supplied labels must not be able to write outside the screenshots dir.
 */
import * as path from "path";

/** Turn a tester-supplied label into a single path segment (no `/` or `..`). */
export function screenshotFilename(index: number, label: string): string {
  const safe = String(label ?? "")
    .replace(/[^\w.-]+/g, "-")
    .replace(/\.\.+/g, "")
    .replace(/-+/g, "-")
    .replace(/^[.-]+|[.-]+$/g, "")
    .slice(0, 80);
  return `${index}-${safe || "shot"}.png`;
}

/**
 * Resolve a screenshot path under `screenshotsDir`. Labels containing `..`,
 * slashes, or spaces cannot escape that directory.
 */
export function screenshotPath(screenshotsDir: string, index: number, label: string): string {
  const dir = path.resolve(screenshotsDir);
  const name = screenshotFilename(index, label);
  const filepath = path.resolve(dir, name);
  const rel = path.relative(dir, filepath);
  if (rel.startsWith("..") || path.isAbsolute(rel)) {
    return path.join(dir, `${index}-shot.png`);
  }
  return filepath;
}

export interface RunnerResults {
  bugs?: unknown[];
  passed?: unknown[];
  errors?: unknown[];
  screenshots?: unknown[];
}

/** 0 only for a completed run with no infrastructure errors (bug count may be 0). */
export function runnerExitCode(results: RunnerResults | null | undefined): number {
  if (!results || !Array.isArray(results.errors) || results.errors.length > 0) return 1;
  return 0;
}

/** One-line summary: distinguish a clean zero-bug scan from runner errors. */
export function summarizeResults(results: RunnerResults | null | undefined): string {
  const bugs = Array.isArray(results?.bugs) ? results.bugs.length : 0;
  const passed = Array.isArray(results?.passed) ? results.passed.length : 0;
  const errors = Array.isArray(results?.errors) ? results.errors.length : 0;
  if (!results || errors > 0) {
    return `${errors} runner error(s), ${bugs} bug(s) recorded — not a clean scan`;
  }
  if (bugs === 0) {
    return `0 bugs, ${passed} pass(es) — clean scan`;
  }
  return `${bugs} bug(s), ${passed} pass(es), 0 errors`;
}
