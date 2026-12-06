# Update Checks

```{admonition} TL;DR
:class: tip
How Praxam learns about new releases: a server-side proxy route calls the public GitHub releases API (the CSP pins connect-src to 'self', so the browser never talks to GitHub directly) and compares the latest tag against the running build. A newer release produces exactly one reminder toast with View release and Skip-this-version actions, and the stored check timestamp makes the configured cadence — every startup, daily, weekly or never, in Settings → Advanced — mean what it says. Help → Check for Updates… runs a check on the spot.
```

Praxam ships as a browser app and desktop builds; new code arrives as GitHub **releases** on the project repository. The update checker tells you when a newer one is out — no build service, no telemetry, just the public GitHub releases API through the app's own proxy route.

## How it works

- On startup (or per the configured cadence) the app calls `GET /api/update-check?repo=<owner/name>` — a **server-side proxy** (the app's CSP pins `connect-src` to `'self'`, so the browser never talks to `api.github.com` directly).
- The route fetches `/repos/<owner>/<repo>/releases/latest`, compares the tag against the running version (package.json, baked into the build) and returns the verdict.
- A newer release produces **one reminder toast**: version numbers, release date, and two actions — **View release** (opens the page) and **Skip this version** (mutes reminders for exactly that version; the next newer release still reminds).
- The check timestamp is stored locally, so "once a day" means once a day — not once per reload.

## Settings (Settings → Advanced)

| Setting | Values | Default |
|---------|--------|---------|
| **Check for updates** | Every startup / Once a day / Once a week / Never | Every startup |
| **Update repository** | any `owner/name` (GitHub URLs are normalized) | `HossamBalaha/Praxam` |

Both are searchable from the settings search box. **Check now** runs a check on the spot and prints the verdict inline.

## Manual check

**Help → Check for Updates…** runs a check immediately: an update opens the release page (and toasts), otherwise you get an "up to date" confirmation with the latest version number.
