---
name: update-deps
description: Applies this template's recommended dependency updates (npm and Cargo, semver-safe only), fixes npm audit vulnerabilities, runs the full test pipeline and writes a short report, on a dated branch. Use when the user asks to update dependencies, fix npm audit / vulnerabilities, or run the dependency maintenance routine.
---

# Update dependencies

Automates Phase 1 of `src/tests/DEPENDENCY_UPDATE_GUIDE.md` (optimistic batch), falling back to its Phase 2 (bisection by group) only if tests fail. Major version bumps are **never applied**: they are listed in the report for the user to decide.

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

Capture the counts (vitest tests passed, `test result:` lines from cargo).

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

Do not push and do not merge into `$BASE`: the user reviews the branch and pushes from their machine. End by telling the user the branch name, the report path, the vulnerability count before → after, test results, and the majors left for them to decide.
