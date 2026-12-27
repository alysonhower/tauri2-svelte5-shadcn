---
name: update-deps
description: Applies this template's recommended dependency updates (npm and Cargo, semver-safe only), fixes npm audit vulnerabilities, runs the full test pipeline and writes a short report, on a dated branch. Use when the user asks to update dependencies, fix npm audit / vulnerabilities, or run the dependency maintenance routine. Also applies major updates, group by group, when the user asks for them.
---

# Update dependencies

Automates Phase 1 of `src/tests/DEPENDENCY_UPDATE_GUIDE.md` (optimistic batch), falling back to its Phase 2 (bisection by group) only if tests fail. Major version bumps are **not applied by default**: they are listed in the report, and applied only when the user asks (step 8).

Reply to the user in the language they write in. Run everything from the repository root. `H=.claude/skills/update-deps/scripts/deps.mjs`; keep snapshots in the session scratchpad (`$S` below), not in the repo.

## 1. Preconditions

- `git status --porcelain` must be empty (untracked files outside the repo's concerns are fine to mention). If there are uncommitted changes, stop and ask: they would end up in the update commit.
- Note the current branch (usually `main`) as `$BASE`.
- `git switch -c chore/update-deps-$(date +%F)`. If the branch exists, append `-2`, `-3`…

## 2. Snapshot before

```bash
npm ci
node $H snapshot $S/before.json
```

## 3. Update (semver-safe only)

```bash
npm update
npm audit fix            # never --force: that applies majors
cargo update --manifest-path src-tauri/Cargo.toml
```

If `npm update` crashes with `Cannot read properties of null (reading 'edgesOut')` (an npm 10 arborist bug), use `npx -y npm@11 update` and `npx -y npm@11 audit fix` instead, and say so in the report.

Then check that `@tauri-apps/cli` / `@tauri-apps/api` (npm) and `tauri` (Cargo.lock) share the same minor version (e.g. all `2.13.x`); the Tauri CLI fails builds on mismatch. If they differ, bump the lagging side within its semver range.

## 4. Validate

```bash
npm run test       # svelte-check + tsc, prettier + eslint, vitest, cargo test
npm run build
```

Capture the counts (vitest tests passed, `test result:` lines from cargo) and the build warnings (`npm run build 2>&1 | grep -c TOLERATED_TRANSFORM` and any other `warn`). Compare the warnings with a build before the update; new ones go in the report with their cause, even when the build passes.

- **All green** → step 6.
- **Red** → step 5.

If only formatting fails because a new Prettier/plugin version reformats code, run `npm run format` (or `npx prettier --write .`), re-run the tests, and mention it in the report. That is not a breakage.

## 5. Bisect (only if step 4 failed)

1. `git checkout -- . && npm ci` to discard the batch on this branch.
2. Update one group at a time, using the groups table in the guide (Svelte core, Vite toolchain, UI components, Tailwind, TypeScript, Linting, Testing, Tauri, Rust utilities), with `npm update <pkgs…>` or `cargo update -p <crate>`. Run `npm run test` after each group; commit each green group (`chore(deps): update <group>`).
3. For a red group, retry its packages one by one to find the culprit. Leave the culprit at its old version and record the failing output in the report. Do not change application code to make an update fit unless the fix is trivial and obvious; otherwise report it.

## 6. Report

```bash
node $H snapshot $S/after.json
node $H report $S/before.json $S/after.json
```

Write `src/tests/dependency-reports/YYYY-MM-DD.md` (add a suffix if it exists), short:

```markdown
# Dependency update YYYY-MM-DD

Branch: `chore/update-deps-YYYY-MM-DD` · Result: ✅ all checks passed | ⚠️ partial (see Held back)

## Summary

2–4 sentences: what changed in practice, notable releases (framework minors, security fixes), anything held back.

<output of the report command: Vulnerabilities, npm packages updated, Rust crates, Major updates not applied>

## Validation

- Types/lint: pass · Vitest: N/N · cargo test: N passed · build: ok

## Held back (only if step 5 ran)

| Package | Tried | Error (1 line) |

## Next steps

Majors worth planning, one line each with the main risk (e.g. TypeScript 7: new Go compiler, check tsconfig/svelte-check support).
```

Run `npx prettier --write` on the report so the lint check stays green.

## 7. Commit, never push

```bash
git add -A
git commit -m "chore(deps): update dependencies $(date +%F)" -m "<one line per notable change>"
```

Never push. Do not merge into `$BASE` unless the user asks; then use `git merge --no-ff`. End by telling the user the branch name, the report path, the vulnerability count before → after, test results, and the majors left for them to decide (offer step 8).

## 8. Majors (only when the user asks)

Work on a new branch `chore/major-updates-YYYY-MM-DD`, on top of the semver-safe branch. Apply one group at a time (Node first, then Testing, Svelte core, Vite toolchain, Tailwind, UI, TypeScript, Linting, Tauri), run `npm run test` and `npm run build` after each, and commit each green group.

- **Before installing**, check that every package that depends on it accepts the new major: `npm view <dependent>@latest peerDependencies`. If npm prints `ERESOLVE` or `npm ls` shows `invalid`, a dependent does not support it yet. Never use `--force` or `--legacy-peer-deps`: CI runs a plain `npm ci` and would fail. Hold the package back and name the blocker in the report.
- **Node and `@types/node`**: `.nvmrc` is the single source of the Node version (CI reads it via `node-version-file`). `@types/node`'s major must match `.nvmrc`. To move Node, check the schedule (`https://raw.githubusercontent.com/nodejs/Release/main/schedule.json`) and pick the current Active LTS; ask the user before changing `.nvmrc`. Check the new majors' `engines` against it (`npm view <pkg>@<major> engines`).
- **Known blocker (2026-12)**: TypeScript 7. typescript-eslint (8.77, latest and canary) declares `typescript <6.1.0` and refuses to run on TS 7. svelte-check supports TS 7 experimentally, and needs `@sveltejs/ts-content-mapper` plus `"contentMappers": [{ "package": "@sveltejs/ts-content-mapper" }]` in `tsconfig.app.json`. Retry once typescript-eslint's peer range includes 7.
- **Build target**: `build.target` in `vite.config.ts` (`safari14` on macOS/Linux, `chrome105` on Windows) is the oldest WebView the app supports. If a new major ships syntax the target lacks (`TOLERATED_TRANSFORM` warnings), propose raising it and explain which systems drop out. Do not change it silently.

Write `src/tests/dependency-reports/YYYY-MM-DD-majors.md` with the same sections (Applied table with group/before/after, Validation, Held back with the blocker, Next steps), then commit `docs: report for YYYY-MM-DD major updates`.
