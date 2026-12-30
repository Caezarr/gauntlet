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
