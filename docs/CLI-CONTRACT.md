# Gauntlet CLI contract + smoke

Lock the Commander surface before major bumps (see issue #11 and Dependabot commander major).

## Public commands

| Command | Required options | Notes |
|---|---|---|
| `design <prompt>` | — | `--iterations`, `--existing` |
| `build <prompt>` | — | `--sprints`, `--project` |
| `review` | `--project` | `--focus` |
| `security` | `--project` | `--severity` |
| `bugfinder` | `--project` | `--focus`, `--url`, `--browser` |
| `status` | — | reads `workspace/gauntlet-config.json`; exits 1 if the JSON is corrupt or not a session object |

npm scripts mirror these: `design`, `build`, `review`, `security`, `bugfinder`, `status`.

## Smoke (no Claude launch)

These checks only validate argv parsing / help text. They must **not** call `claude`.

```bash
npm run status
npx tsx src/index.ts --help
npx tsx src/index.ts design --help
npx tsx src/index.ts build --help
npx tsx src/index.ts review --help
npx tsx src/index.ts security --help
npx tsx src/index.ts bugfinder --help
```

Expect exit 0 and the command names above in help output. `npm run smoke` runs this block (`scripts/cli-smoke.sh`); `test/cli.test.ts` covers the same contract plus the config each command writes, with an in-memory runtime.

Missing required `--project` on `review` / `security` / `bugfinder` should exit non-zero. A `--project` that exists but is a file, or a `design --existing` path that is a directory, also exits 1 before the workspace is touched.

Value checks (exit 1 before the workspace is touched):

- `--iterations` / `--sprints`: whole-token positive integer (`15` yes; `15.5`, `7abc`, `1e2` no).
- `review --focus`: `bug`, `performance`, `maintainability`, `style` or `all`.
- `security --severity`: `critical`, `high` or `all`.
- `bugfinder --browser`: `chromium`, `firefox`, `webkit` or `all`.
- `bugfinder --focus`: `all` (alone, padded, or mixed with other tokens) expands to every area; unknown names are dropped.
- `bugfinder --url`: absolute `http://` or `https://` URL.
- `design` / `build` prompt: non-empty after trim (`""` and `"   "` no).
- `status`: `sessionId`, `prompt` and `startedAt` must be non-empty after trim.

The orchestrator is started with `claude <instruction>` as an argv array (no shell), so the harness path may contain spaces, quotes or `$`. Paths inside the instruction are JSON-quoted so a directory with spaces is one path.

## Before merging Commander major

1. Run the smoke block on current `main`.
2. Apply the Dependabot major on a branch.
3. Re-run smoke + a dry `status` with a fake config if present.
4. Only then merge — do not blind-merge majors.
