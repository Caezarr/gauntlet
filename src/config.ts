/**
 * Pure config builders — one per harness mode.
 *
 * Everything here is side-effect free: the CLI layer resolves paths, checks
 * the filesystem and generates the session id, then hands plain values to
 * these functions. That keeps the mode wiring unit-testable without touching
 * the disk or launching Claude.
 */
import type { BrowserEngine, BugFinderFocus, HarnessConfig, HarnessMode } from "./types.js";
import { ALL_FOCUS_AREAS } from "./types.js";
import { MAX_ITERATIONS, TARGET_SCORES } from "./protocol.js";

/** Values every config shares, supplied by the caller (CLI or test). */
export interface SessionContext {
  sessionId: string;
  startedAt: string;
  harnessDir: string;
  workspaceDir: string;
}

const HARNESS_MODES: HarnessMode[] = ["design", "build", "review", "security", "bugfinder"];

/** Required session strings must be real text — `""` and `"   "` are not a session. */
function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim() !== "";
}

function requireText(label: string, value: string): string {
  if (!isNonEmptyString(value)) {
    throw new Error(`${label} must be a non-empty string`);
  }
  return value;
}

/**
 * Shape check for `workspace/gauntlet-config.json`.
 * `JSON.parse("null")` succeeds, then reading `.sessionId` throws; arrays and
 * objects missing the fields `status` prints would render as `"undefined"`.
 * Empty or whitespace-only `sessionId` / `prompt` / `startedAt` are not a session.
 */
export function isHarnessConfig(value: unknown): value is HarnessConfig {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const o = value as Record<string, unknown>;
  return (
    isNonEmptyString(o.sessionId) &&
    typeof o.mode === "string" &&
    (HARNESS_MODES as readonly string[]).includes(o.mode) &&
    isNonEmptyString(o.prompt) &&
    isNonEmptyString(o.startedAt)
  );
}

function base(ctx: SessionContext, mode: HarnessMode, prompt: string) {
  return {
    sessionId: requireText("sessionId", ctx.sessionId),
    mode,
    prompt: requireText("prompt", prompt),
    startedAt: requireText("startedAt", ctx.startedAt),
    harnessDir: ctx.harnessDir,
    workspaceDir: ctx.workspaceDir,
    targetScore: TARGET_SCORES[mode],
  };
}

/**
 * Parse a CLI integer option (`--iterations`, `--sprints`).
 * The whole token must be a positive safe integer — `parseInt` would accept
 * `"15.5"` as 15 and `"7abc"` as 7, which is how NaN/`0` used to leak in.
 */
export function parseCount(value: string): number {
  if (!/^[1-9]\d*$/.test(value)) return NaN;
  const n = Number(value);
  return Number.isSafeInteger(n) ? n : NaN;
}

export function buildDesignConfig(
  ctx: SessionContext,
  prompt: string,
  opts: { iterations: string; existingFile?: string },
): HarnessConfig {
  return {
    ...base(ctx, "design", prompt),
    maxIterations: parseCount(opts.iterations),
    existingFile: opts.existingFile,
  };
}

export function buildBuildConfig(
  ctx: SessionContext,
  prompt: string,
  opts: { sprints: string; targetDir?: string },
): HarnessConfig {
  return {
    ...base(ctx, "build", prompt),
    maxIterations: parseCount(opts.sprints),
    targetDir: opts.targetDir,
  };
}

export function buildReviewConfig(
  ctx: SessionContext,
  opts: { focus: string; targetDir: string },
): HarnessConfig {
  return {
    ...base(ctx, "review", opts.focus),
    maxIterations: MAX_ITERATIONS.review,
    targetDir: opts.targetDir,
  };
}

export function buildSecurityConfig(
  ctx: SessionContext,
  opts: { severity: string; targetDir: string },
): HarnessConfig {
  return {
    ...base(ctx, "security", opts.severity),
    maxIterations: MAX_ITERATIONS.security,
    targetDir: opts.targetDir,
  };
}

export function buildBugfinderConfig(
  ctx: SessionContext,
  opts: {
    focus: string;
    targetDir: string;
    focusAreas: BugFinderFocus[];
    appUrl?: string;
    browser: string;
  },
): HarnessConfig {
  return {
    ...base(ctx, "bugfinder", opts.focus),
    maxIterations: MAX_ITERATIONS.bugfinder,
    targetDir: opts.targetDir,
    focusAreas: opts.focusAreas,
    appUrl: opts.appUrl,
    browser: opts.browser as BrowserEngine,
  };
}

/**
 * Turn the `--focus` option into a list of bugfinder areas.
 * `"all"` (alone, padded, or mixed with other tokens) expands to every area;
 * unknown names are dropped silently and the caller rejects an empty result.
 * Repeated names are kept once, first-seen order — otherwise the orchestrator
 * would spawn two `tester-ui` teammates.
 */
export function parseFocusAreas(focus: string): BugFinderFocus[] {
  const tokens = focus.split(",").map((s) => s.trim()).filter((s) => s.length > 0);
  if (tokens.includes("all")) return [...ALL_FOCUS_AREAS];
  const seen = new Set<BugFinderFocus>();
  const areas: BugFinderFocus[] = [];
  for (const f of tokens as BugFinderFocus[]) {
    if (!ALL_FOCUS_AREAS.includes(f) || seen.has(f)) continue;
    seen.add(f);
    areas.push(f);
  }
  return areas;
}
