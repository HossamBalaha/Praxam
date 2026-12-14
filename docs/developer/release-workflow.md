# Release workflow — from checks to tag to CI cleanup

This guide walks the full release path for Praxam on a Windows machine: the local pre-push gate, the commit, the
annotated release tag that triggers the CI release workflow, the manual desktop build (for local install and
smoke-testing before/after a release), and the GitHub Actions housekeeping (deleting workflow runs and caches with the
GitHub CLI). Every command is copy-pasteable from **Command Prompt (CMD)**; PowerShell notes are included where the
quoting differs.

```{admonition} TL;DR
:class: tip
`bun run check` → `git add .` → `git commit` → `git tag -a vX.Y.Z` → `git push origin main` → `git push origin vX.Y.Z`. The tag push is what tells GitHub Actions to build the release. Everything else in this guide is preparation, recovery, or cleanup.
```

## 0. Repository format decisions (one-time)

When creating a repository — or re-initializing one — decide the object format first, because converting a live
repository later is disruptive (a `sha1` repo cannot be re-initialized as `sha256` in place; a conversion means a fresh
clone and a force-push of everything).

**If you chose SHA-256:**

```bat
git init --object-format=sha256
```

**If you chose SHA-1 (the default, and the safest for GitHub Pages, actions, and third-party tooling today):**

```bat
git init --object-format=sha1
```

You can confirm what a clone actually uses:

```bat
git rev-parse --git-object-format
```

```{note}
GitHub serves both formats; SHA-256 repos have some tooling gaps (older GitHub Actions runners and some mirrors assume SHA-1). Pick SHA-1 unless you specifically need SHA-256.
```

**The first push of a fresh repository** — GitHub creates the initial branch with whatever name you chose; renormalize
the local branch to `main` before the first push so the default branch is right from commit zero:

```bat
git branch -M main
git remote add origin https://github.com/<OWNER>/<REPO>.git
git push -u origin main
```

## 1. Before you touch git: the local pre-push gate

Never push a release the CI would reject. The full local gate mirrors what CI runs:

```bat
bun run check
```

`bun run check` chains the real gate: the highlight-worker build, ESLint **with the warning-budget ratchet**,
`tsc --noEmit` (typecheck), and the Vitest unit suite. If you want the pieces individually:

```bat
bun run lint
bun run typecheck
bun run test:unit
```

Budget notes: ESLint runs through `scripts/lint-with-budget.mjs` — a *ratchet* — so existing warning counts are frozen
and new warnings fail. Don't fix unrelated legacy warnings to "clean up"; the ratchet means you only need *zero new*
issues.

Extra optional gates before a release:

```bat
bun run check:examples
bunx playwright test --project=chromium
```

## 2. Version-bump consistency checklist

A release touches the version in the places below — all of them must agree before the commit, or the changelog and the
release artifacts disagree:

| File           | What must match                                                                                      |
|----------------|------------------------------------------------------------------------------------------------------|
| `package.json` | `"version": "X.Y.Z"` (electron-builder and the app's About read it) — **the single source of truth** |
| `CHANGELOG.md` | the `## [X.Y.Z] - YYYY-MM-DD` header (same version **and same date**)                                |
| `CITATION.cff` | `version:` and `date-released:`                                                                      |
| the git tag    | `vX.Y.Z` — exactly the same version                                                                  |

Two more surfaces used to drift and are now **derived, not typed** (no manual bump needed, but verify they resolve after
the build):

| File                                | How it stays in sync                                                                                                                                                                              |
|-------------------------------------|---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| `docs/conf.py`                      | reads `package.json` at docs build time — the ReadTheDocs build shows whatever version the pushed branch carries                                                                                  |
| `docs/guide/download.md`            | every artifact name is the `{{ praxamVersion }}` MyST substitution, which `conf.py` fills from `package.json` at build time — the download page's examples always name the pushed release's files |
| `src/lib/config.ts` (`APP_VERSION`) | falls back to the imported `package.json` version when `NEXT_PUBLIC_APP_VERSION` is unset                                                                                                         |

ReadTheDocs note: the docs site builds from the **branch/tag the project points ReadTheDocs at** — it never auto-detects
a version from the GitHub *Releases* list. Pushing a new release does not refresh the published docs until the docs
build runs again; after it does, the version shown is the pushed `package.json` version (hence the auto-read above).

Dates specifically: if the changelog says `2026-11-29` and `package.json` says released `2026-11-30`, pick one (the
actual release day) and align all of them. Changelog hygiene rules (single entry per change, `Added` vs `Changed`
correctly classified, no duplicates) apply — the changelog is the release notes source.

## 3. Stage and commit

Stage the changed files (the changelog, the version bumps, the docs, the QR asset — whatever the release ships):

```bat
git add .
git commit -m "chore: release version 0.1.0"
```

Useful variants:

```bat
:: stage only the release files (safer than a blanket add)
git add CHANGELOG.md package.json CITATION.cff

:: see exactly what will ship before committing
git status
git diff --cached --stat

:: amend the last commit instead of a new one (pre-push only)
git commit --amend --no-edit
```

```{warning}
Never amend a commit that already exists on the remote — amend is a pre-push tool. Post-push, a new commit is the only safe fix.
```

## 4. Create the release tag

The tag is the CI signal: pushing a `v*` tag triggers `release.yml`, which re-runs the gate, drafts the GitHub release,
and then **dispatches the desktop build workflow on the same tag** (the desktop builds start only once the draft exists —
they attach into it, so the order can never race). Use **annotated** tags — they carry a message and tagger identity;
lightweight tags are for throwaway bookmarks:

```bat
git tag -a v0.1.0 -m "Release version 0.1.0"
```

Verify before pushing:

```bat
:: which commit carries the tag, and with what message
git tag -l -n1

:: the exact commit the tag points at (must be the release commit)
git rev-parse v0.1.0
```

## 5. Push branch and tag

```bat
git push origin main
git push origin v0.1.0
```

Pushing them in one line also works — order matters conceptually (the commit must exist remotely before the tag can
point at it), but `git push origin main v0.1.0` handles both atomically fine:

```bat
git push origin main v0.1.0
```

The tag push fires the workflow within seconds. Watch it:

```bat
gh run list --limit 5
gh run watch
```

## 6. The tag-already-exists recovery

> *"The tag v0.2.0 already exists … you 'removed it manually', but your local repository still has the reference, or the
> remote still holds it."*

The full fix — delete the tag on **both** sides, re-create it on the release commit, push it again. **Deleting the
remote tag re-triggers nothing by itself; the re-push re-triggers the workflow** (GitHub builds the tag name again):

1. **Delete the local tag:**

   ```bat
   git tag -d v0.2.0
   ```

2. **Delete the remote tag:**

   ```bat
   git push origin --delete v0.2.0
   ```

3. **Re-create the tag** (on the commit you actually want; add a commit hash to pin it explicitly):

   ```bat
   git tag -a v0.2.0 -m "Release version 0.2.0"
   :: or pin to an exact commit:
   git tag -a v0.2.0 -m "Release version 0.2.0" <commit-hash>
   ```

4. **Push the new tag:**

   ```bat
   git push origin v0.2.0
   ```

Sanity checks around this dance:

```bat
:: is the tag REALLY gone from the remote?
git ls-remote --tags origin

:: local tags that no longer exist remotely (stale references)
git fetch --prune --prune-tags
```

```{note}
If you only deleted the tag in the GitHub web UI, your local tag still exists — `git push origin v0.2.0` then says *"Everything up-to-date"* because the local ref matches what you want to send, and nothing re-triggers. That's why step 2 (the explicit remote delete) matters: after it, the push is a *new* tag reference and CI re-runs.
```

## 7. The manual Windows build (install and test before releasing)

The CI builds the installers from the tag; the local build lets you install and smoke-test the exact artifact chain on
your own machine first.

**The full chain, from a clean tree:**

```bat
python scripts/gen-favicons.py
bun run build
bun scripts/dereference-standalone.js
bunx electron-builder --win --publish never
```

What each step does:

| Command                                       | What it produces                                                                                                |
|-----------------------------------------------|-----------------------------------------------------------------------------------------------------------------|
| `python scripts/gen-favicons.py`              | regenerates every favicon variant in `public/` from the master icon                                             |
| `bun run build`                               | the Next.js standalone production build (`.next/standalone`)                                                    |
| `bun scripts/dereference-standalone.js`       | resolves symlinks/copies in the standalone tree so electron-builder can package it                              |
| `bunx electron-builder --win --publish never` | the Windows portable + NSIS installers in `dist-desktop/`, **without** publishing to GitHub (`--publish never`) |

The artifacts land as `dist-desktop/Praxam-<version>-win-x64-Portable.exe` and
`dist-desktop/Praxam-<version>-win-x64-Setup.exe`.

**When installed on Windows, check for issues/errors in the debug log:**

```bat
%APPDATA%\Praxam\PraxamDebugLog.log
```

A quick tail from CMD:

```bat
type %APPDATA%\Praxam\PraxamDebugLog.log | more
```

or in PowerShell:

```powershell
Get-Content "$env:APPDATA\Praxam\PraxamDebugLog.log" -Tail 50 -Wait
```

The desktop app boots its own bundled Next.js server on port 3333 (auto-incrementing when busy) and loads `/ide` — if
the window stays on the splash, the log tells you which stage stalled (port probe, standalone server require, first
paint).

## 8. GitHub Actions housekeeping with the GitHub CLI

### 8.1 Prerequisites

**Install GitHub CLI** (Windows, from CMD):

```bat
winget install --id GitHub.cli
```

(If `winget` is missing: download the MSI from <https://cli.github.com/> and install it.)

**Authenticate** — then verify:

```bat
gh auth login
gh auth status
```

`gh auth login` asks browser-vs-token; the browser flow is the fastest (it opens a device-code page). You need a token
with `repo` + `workflow` scopes to delete runs and caches.

### 8.2 Delete ALL workflow runs (CMD)

GitHub has no native bulk delete — the CLI + a CMD `for /f` loop sends one DELETE per run:

```bat
for /f %i in ('gh api --paginate "/repos/OWNER/REPO/actions/runs" --jq ".workflow_runs[].id"') do gh api -X DELETE "/repos/OWNER/REPO/actions/runs/%i"
```

Tailored to Praxam (`OWNER=HossamBalaha`, `REPO=Praxam`):

```bat
for /f %i in ('gh api --paginate "/repos/HossamBalaha/Praxam/actions/runs" --jq ".workflow_runs[].id"') do gh api -X DELETE "/repos/HossamBalaha/Praxam/actions/runs/%i"
```

How it works: `--paginate` walks every page of the runs listing, `--jq` extracts each run id, and the `for /f` loop
issues the DELETE for each one. **What gets deleted:** all run logs and their build artifacts — permanently. The `.yml`
workflow files and the repository code are untouched.

**If you save it as a `.bat` file instead of typing it interactively, change `%i` to `%%i` in both places** — batch
files escape the loop variable:

```bat
for /f %%i in ('gh api --paginate "/repos/HossamBalaha/Praxam/actions/runs" --jq ".workflow_runs[].id"') do gh api -X DELETE "/repos/HossamBalaha/Praxam/actions/runs/%%i"
```

The PowerShell equivalent:

```powershell
gh api --paginate "/repos/HossamBalaha/Praxam/actions/runs" --jq ".workflow_runs[].id" | ForEach-Object { gh api -X DELETE "/repos/HossamBalaha/Praxam/actions/runs/$_" }
```

### 8.3 Delete only *some* runs (the surgical variants)

**Only the failed runs:**

```bat
for /f %i in ('gh api --paginate "/repos/HossamBalaha/Praxam/actions/runs?status=failure" --jq ".workflow_runs[].id"') do gh api -X DELETE "/repos/HossamBalaha/Praxam/actions/runs/%i"
```

**Only runs older than a date** (here: 2026-01-01, ISO 8601):

```bat
for /f %i in ('gh api --paginate "/repos/HossamBalaha/Praxam/actions/runs?created=%3C2026-01-01" --jq ".workflow_runs[].id"') do gh api -X DELETE "/repos/HossamBalaha/Praxam/actions/runs/%i"
```

(Notice the `%3C` — that's the URL-encoded `<` the API needs inside a CMD command line; a raw `<` would be eaten by the
shell.)

**Only one workflow's runs** (get the workflow id first with `gh api /repos/HossamBalaha/Praxam/actions/workflows`,
then):

```bat
for /f %i in ('gh api --paginate "/repos/HossamBalaha/Praxam/actions/workflows/<ID>/runs" --jq ".workflow_runs[].id"') do gh api -X DELETE "/repos/HossamBalaha/Praxam/actions/runs/%i"
```

**Preview before deleting** — count what the loop would eat:

```bat
gh api --paginate "/repos/HossamBalaha/Praxam/actions/runs" --jq ".workflow_runs[].id" | find /c /v ""
```

### 8.4 Delete the Actions caches

The CLI has a dedicated bulk flag for caches (build cache entries accumulate across runs and eat the repo cache quota):

```bat
gh cache delete --all --repo HossamBalaha/Praxam
```

Scoped variants:

```bat
:: list what exists first
gh cache list --repo HossamBalaha/Praxam

:: one cache by its key
gh cache delete <cache-key> --repo HossamBalaha/Praxam
```

### 8.5 Deleting the workflow files themselves

Deleting *runs* never touches the `.github/workflows/*.yml` files — the workflows keep running on the next push. To
retire a workflow entirely, delete its file and commit:

```bat
git rm .github/workflows/<name>.yml
git commit -m "ci: retire the <name> workflow"
git push origin main
```

(Or delete it in the GitHub UI under *Actions → the workflow → "⋯" → Delete workflow*, which also hides it from the
Actions sidebar.)

## 9. The whole release, end to end (cheat sheet)

The path from a green local gate to a published release, traced from the four workflow files in `.github/workflows/`:

```mermaid
flowchart TD
    Gate["bun run check<br/>(highlight worker + lint budget + tsc + vitest)"] --> Align["Align the release metadata<br/>package.json + CHANGELOG.md + CITATION.cff<br/>(same version, same date)"]
    Align --> Commit["git add + git commit"] --> Tag["git tag -a vX.Y.Z"] --> Push["git push origin main vX.Y.Z"]
    Push -->|"push to main (site paths)"| Pages["gh-pages.yml<br/>static export + link gate<br/>→ GitHub Pages"]
    Push -->|"push of the v* tag"| Release["release.yml<br/>re-run the gate + production build<br/>→ DRAFT release with generated notes"]
    Release -->|"dispatches on the tag ref<br/>(the draft already exists)"| Desktop["release-desktop.yml<br/>3-OS matrix: win · linux · mac<br/>electron-builder + SHA-256 checksums"]
    Desktop --> Draft["Binaries + checksums attached to the draft"]
    Draft --> Publish["Maintainer publishes the draft<br/>(the one human step)"]
    Publish --> Pages["gh-pages.yml redeploys the site<br/>(release published) — the download hub<br/>picks up the new version + digests"]
    Publish --> Docs["ReadTheDocs builds the docs<br/>from the pushed branch/tag"]
```

| Workflow              | Trigger                                | What it does                                                                                                                                  |
|-----------------------|----------------------------------------|-----------------------------------------------------------------------------------------------------------------------------------------------|
| `ci.yml`              | push / PR to `main`                    | `Lint, Typecheck & Test` + `Production build` — the gate every commit must pass.                                                              |
| `gh-pages.yml`        | push to `main` that touches the site, a published release, or manual dispatch | Static-exports the marketing site (`build-site-export.mjs`), validates it (`check-gh-pages.mjs`), publishes GitHub Pages. Pull-request checks and tag pushes never show a Pages run. |
| `release.yml`         | push of a `v*` tag                     | Re-runs the full gate, builds production, drafts the GitHub release with generated notes.                                                     |
| `release-desktop.yml` | dispatched by `release.yml` on the tag once the draft exists (+ manual dispatch) | Builds the desktop artifacts on all three OSes with electron-builder, writes the SHA-256 checksum sidecars, attaches everything to the draft. The tag push does **not** trigger it directly — that race is why the first v0.4.0 run failed. |

```bat
:: 1 — the gate
bun run check

:: 2 — the release commit (CHANGELOG.md, package.json, CITATION.cff aligned)
git add CHANGELOG.md package.json CITATION.cff
git commit -m "chore: release version 0.2.0"

:: 3 — the CI signal
git tag -a v0.2.0 -m "Release version 0.2.0"

:: 4 — ship it (the tag push triggers the release workflow)
git push origin main v0.2.0

:: 5 — watch the build
gh run watch

:: 6 — (optional) local install + smoke test of the same version
python scripts/gen-favicons.py && bun run build && bun scripts/dereference-standalone.js && bunx electron-builder --win --publish never

:: 7 — check the debug log after installing
%APPDATA%\Praxam\PraxamDebugLog.log
```

If the tag was wrong: §6. If CI clutter needs clearing: §8.
