# Changelog

All notable changes to Gauntlet are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [Unreleased]

### Added
- `llms.txt`: index of the docs, protocol and code for AI assistants and LLM crawlers ([llmstxt.org](https://llmstxt.org)).
- `docs/ARCHITECTURE.md`: roles, pipelines, messages, gates, failure handling.
- `node:test` suite (CLI wiring, protocol rules, Validator gate, aggregation, CLAUDE.md drift guard) and `npm run check`.
- Frontmatter on every agent and skill, validated by `npm run lint:definitions`.
- CI runs typecheck, definition lint, tests and CLI smoke on Node 22 and 24.

### Changed
- CLI split into `cli.ts` / `config.ts` / `protocol.ts` / `runtime.ts`; behaviour unchanged.
- `engines.node` is `>=22.12`, matching the commander 15 requirement.
- README rewritten problem-first.

### Fixed
- Browser runner exits 1 (and prints "not a clean scan") when `results.errors` is non-empty, instead of treating a failed load or script error as a zero-bug success.
- Launch instruction quotes config and `CLAUDE.md` paths so a harness directory with spaces is one path, not two tokens.
- Browser screenshot labels cannot traverse out of the screenshots directory (`../`, slashes).
- Validator gate rejects partial evidence: every finding must be approved or rejected with a non-empty reason before the Implementer may run. Missing `approved`/`rejected` arrays return errors instead of throwing.
- Aggregation rejects malformed specialist output (missing `bugs` / `areas_tested`, duplicate ids, non-integer `quality_score`) instead of throwing or scoring it as a clean 10/10.
- `validateBugReport` treats an empty `bugs` list with `total: 0` as zero findings, but rejects a claimed total when the list is empty or missing.
- Bugfinder `--focus all,ui` (or `" all "`) expands to every area instead of silently testing only `ui` / failing with "no valid focus areas".
- Aggregation validation rejects unknown bug severities (e.g. `"high"`) instead of treating them as zero-bucket bugs and allowing a 10/10 quality score.
- Browser runner reads `--flag=value` (e.g. `--browser=firefox`, `--script=/tmp/t.js`) instead of ignoring it and defaulting to Chromium / reporting `--script is required`.
- Browser runner (`scripts/browser.js`) rejects `--flag` with a missing value (end of argv or another `--flag` next) instead of treating the next token as the value.
- Browser runner rejects unknown `--browser` names (and inherited names like `constructor`) instead of falling back to Chromium.
- Browser runner creates the `--output` directory before writing results, and always `browser.close()`s in a `finally` so Playwright processes do not leak on failure.
- `status` and config builders reject empty or whitespace-only `sessionId`, `prompt` and `startedAt` instead of treating them as a valid session.
- Harness directory now resolves correctly when the install path contains spaces.
- `design --iterations` and `build --sprints` reject `0`, negative and non-numeric values instead of writing `NaN`/`0` into the session config.
- `design --iterations` and `build --sprints` reject partial numbers (`15.5`, `7abc`, `1e2`) instead of truncating them with `parseInt`.
- `bugfinder --browser` rejects unknown engines (e.g. `safari`) up front instead of passing them to the testers.
- `--project` rejects a file path (`Not a directory`) and `design --existing` rejects a directory (`Not a file`) instead of treating `existsSync` as enough.
- `status` reports a corrupt `gauntlet-config.json` with its path instead of crashing with a JSON stack trace.
- `status` rejects JSON that is not a session object (`null`, `[]`, missing fields, unknown `mode`) instead of throwing or printing `"undefined"`.
- Claude is launched with an argv array instead of a shell string, so a harness path containing `"`, `$` or backticks is no longer expanded by the shell.
- `review --focus` rejects values other than `bug`, `performance`, `maintainability`, `style`, `all` instead of passing them through as the session prompt.
- Bugfinder `--focus` drops duplicate area names (`ui,ui,auth` → `ui, auth`) so two testers are not spawned with the same role.
- `security --severity` rejects values other than `critical`, `high`, `all` (e.g. `medium`) instead of passing them to the Auditor as a filter.
- `bugfinder --url` rejects values that are not absolute `http(s)://` URLs (e.g. `localhost:3000`) before any tester starts.

### Removed
- Duplicate root `CODEOWNERS` and `.github/SUPPORT.md`.

### Added (earlier)
- `SECURITY.md`, `CONTRIBUTING.md`, `CHANGELOG.md`, `.editorconfig`, and MIT `LICENSE`.
