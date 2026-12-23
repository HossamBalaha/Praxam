# Update Checks

```{admonition} TL;DR
:class: tip
How Praxam learns about new releases: a server-side proxy route calls the public GitHub releases API (the CSP pins connect-src to 'self', so the browser never talks to GitHub directly) and compares the latest tag against the running build. A newer release produces exactly one reminder toast with View release and Skip-this-version actions, and the stored check timestamp makes the configured cadence — every startup, daily, weekly or never, in Settings → Advanced — mean what it says. Help → Check for Updates… runs a check on the spot.
```

Praxam ships as a browser app and desktop builds; new code arrives as GitHub **releases** on the project repository. The
update checker tells you when a newer one is out — no build service, no telemetry, just the public GitHub releases API
through the app's own proxy route.

## How it works

- On startup (or per the configured cadence) the app calls `GET /api/update-check?repo=<owner/name>` — a **server-side
  proxy** (the app's CSP pins `connect-src` to `'self'`, so the browser never talks to `api.github.com` directly).
- The route fetches `/repos/<owner>/<repo>/releases/latest`, compares the tag against the running version (package.json,
  baked into the build) and returns the verdict.
- A newer release produces **one reminder toast**: version numbers, release date, and two actions — **View release**
  (opens the page) and **Skip this version** (mutes reminders for exactly that version; the next newer release still
  reminds).
- The check timestamp is stored locally, so "once a day" means once a day — not once per reload.

## The desktop app's update flow

The browser app checks and points you at the release; the desktop app goes one step further and installs it.
`electron-main.js` wires `electron-updater` against the same GitHub Releases feed (the `build.publish` config in
package.json), fully guarded — a dev run, a build without the dependency, or an offline machine logs and moves on, and
only packaged builds ever check. The channel comes from the `praxam-desktop.json` config: beta turns on the pre-release
feeds (`latest-beta.yml` plus `allowPrerelease`), stable is the default.

```mermaid
sequenceDiagram
    autonumber
    participant APP as Desktop app
    participant UP as electron-updater
    participant GH as GitHub Releases
    APP->>APP: read updateChannel from praxam-desktop.json
    APP->>UP: checkForUpdates (packaged builds only)
    UP->>GH: fetch latest.yml (or latest-beta.yml)
    GH-->>UP: feed with sha512 pins per asset
    alt newer version
        UP-->>APP: update-available
        APP->>APP: dialog, Download or Later
        opt Download chosen
            APP->>UP: downloadUpdate
            UP->>GH: fetch changed blocks via .blockmap
            GH-->>UP: delta download
            UP->>UP: verify sha512 against latest.yml
            UP-->>APP: update-downloaded
            APP->>APP: dialog, Restart now or Later
            opt Restart chosen
                APP->>UP: quitAndInstall
            end
        end
    else no newer version
        UP-->>APP: up to date
    end
```

Two things keep the download honest. Deltas: `differentialPackage: true` on the NSIS and macOS zip targets ships a
`.blockmap` beside each installer, so `downloadUpdate` fetches only the changed blocks — a point release costs
megabytes, not the whole installer. Verification: `electron-updater` checks each asset against the sha512 embedded in
`latest.yml`, the app's own update-check route (and the [Download](download.md) page) surface the sha256 digest
GitHub reports for every release asset, and — before a downloaded update is ever applied — the app verifies the
downloaded file's SHA-256 against the release's published `.sha256` checksum sidecar and checks the `.blockmap`
sidecar's presence: a mismatch or a missing digest refuses the install with the reason shown, so a truncated or
tampered download never reaches the restart prompt.

## Settings (Settings → Advanced)

| Setting               | Values                                           | Default               |
|-----------------------|--------------------------------------------------|-----------------------|
| **Check for updates** | Every startup / Once a day / Once a week / Never | Every startup         |
| **Update repository** | any `owner/name` (GitHub URLs are normalized)    | `HossamBalaha/Praxam` |

Both are searchable from the settings search box. **Check now** runs a check on the spot and prints the verdict inline.

In code the two settings are keys of `DEFAULT_SETTINGS` (`src/lib/settings.ts`):

| Key               | Values                                    | Default               |
|-------------------|-------------------------------------------|-----------------------|
| `updateCheckMode` | `startup` / `daily` / `weekly` / `off`    | `startup`             |
| `updateRepo`      | any `owner/name` (GitHub URLs normalized) | `HossamBalaha/Praxam` |

The desktop-only update channel is not one of them — it lives in `praxam-desktop.json` next to the port and GPU keys,
written by Settings → Advanced in the desktop app:

| Key             | Where                 | Values            | Default  |
|-----------------|-----------------------|-------------------|----------|
| `updateChannel` | `praxam-desktop.json` | `stable` / `beta` | `stable` |

## Manual check

**Help → Check for Updates…** runs a check immediately: an update opens the release page (and toasts), otherwise you get
an "up to date" confirmation with the latest version number.

## The release-notes feed

`/release-notes.xml` is the RSS 2.0 feed of the release notes: the route reads the repository-root `CHANGELOG.md` at
build time (prerendered — no runtime filesystem access) and emits one `<item>` per "## [version] - date" release, with
the GitHub release tag as the link and a plain-text description capped at 240 characters. The `/release-notes` page
renders the same file, so the feed and the page can never drift apart.
