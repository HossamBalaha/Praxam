# Desktop App & Install

```{admonition} TL;DR
:class: tip
Everything about running Praxam outside a browser tab: the Electron dev and build commands, the embedded standalone server bound to 127.0.0.1:3333 behind a splash window (probing upward when the port is busy), automatic --no-sandbox handling for sudo launches on Linux, the PWA install path, Docker compose, and the exit-confirmation dialog that explains what stops and what survives. The rest is how desktop:build works — the standalone copy, symlink dereference and electron-builder stages — and what each platform's portable and setup artifacts are.
```

## The Electron desktop app

| Command | What it does |
|---------|--------------|
| `bun run desktop` | dev desktop window over the dev server |
| `bun run desktop:native` | native shell variant |
| `bun run desktop:build` | production distributables (`dist-desktop/`) |

Build targets: Windows portable `.exe` + NSIS setup, Linux AppImage + `.deb`, macOS `.zip`. The app bundles the standalone Next.js server and boots it on `127.0.0.1:3333` behind a splash window — no browser needed, everything else is identical to the web app. When the default port is busy the app probes upward (`3334`, `3335`, …) until a free port is found, serves on it and logs the substitution; the IDE's footer shows the port it actually landed on. The ready-made installers — the exact artifact names, per-OS install steps, system requirements and SHA-256 verification — are on the [Download](download.md) page.

## Running with sudo on Ubuntu

Launching a Linux Electron app as root (or via `sudo`) normally dies with:

```text
The SUID sandbox helper binary was found, but is not configured correctly.
Running as root without --no-sandbox is not supported.
```

Praxam handles this automatically: when the process runs as root (euid 0) on Linux, the main process appends `--no-sandbox` (and `--disable-dev-shm-usage`) **before** the app is ready, so the first window opens normally, a friendly in-app warning tells you Chromium's sandbox is disabled for this launch, and the elevated launch is logged to the debug log.

:::{warning} Prefer a normal user
Running as root disables Chromium's OS-level sandbox. The renderer still runs with `nodeIntegration: false` and `contextIsolation: true`, but the supported setup is a normal user account — use sudo only when you truly must.
:::

## Install as a browser app (PWA)

**Help → Install As App…** (Chromium-family browsers) gives Praxam its own window, taskbar entry and offline capability through the service worker. On Firefox/Safari, `bun run desktop` is the equivalent.

## Docker

```bash
docker compose up
```

The image serves the production build; see `docker-compose.yml` and the `Caddyfile` for the reverse-proxy setup.


## Exiting the app

Closing the desktop window asks first — an app-styled **"Are you sure you want to exit Praxam?"** dialog (Cancel is the default) explains what stops (terminals, background runs) and what survives (open tabs and their unsaved work live in the session restore; unsaved in-memory drafts do not). A confirmed exit never re-prompts.

## The splash handoff

The startup sequence is one continuous motion rather than a hard cut or a lag: the splash logo itself ANIMATES IN (opacity 0→1 + a gentle 0.94→1 scale over ~280 ms, off under `prefers-reduced-motion`), the main window is shown before the splash fades out (no logo-swap flash), the desktop splash's logo fades out over ~300 ms exactly as the main window paints, and the in-app boot screen's logo fades in with a gentle rise (~300 ms, no zoom — the zoom contributed to the "faded logo, then suddenly the real one" stutter) — then fades out over ~300 ms once the configuration is in, unmounting at 400 ms — so the handoff from splash to IDE reads as one deliberate crossfade. The whole sequence matches the in-app motion language; a `prefers-reduced-motion` user gets the static logo immediately.

## How the desktop build is made

`bun run desktop:build` runs three stages: the Next.js production build (which also runs `scripts/copy-standalone.mjs` — it copies `.next/static`, `public/`, `bin/`, the `node-unrar-js` WASM binaries and `python_scripts/` into `.next/standalone/` so every backend feature survives packaging), then `scripts/dereference-standalone.js` (replaces the symlinks Next.js leaves inside `.next/standalone/.next/node_modules` with real copies, avoiding Windows `EPERM: operation not permitted, symlink` failures), then `electron-builder` packs `electron-main.js` plus the whole `.next/standalone/` subtree into `dist-desktop/` — `"asar": true` with `"asarUnpack": ".next/standalone/**/*"`, so the embedded server, the WASM modules, `python_scripts/` and `bin/` stay as real on-disk files the server and Python can read. `electron-main.js` boots the embedded server, polls the port until it answers and opens a native `BrowserWindow` with the menu bar hidden.

- **Windows local builds** need Developer Mode enabled (System → For developers) for the same symlink reason; `public/android-chrome-512x512.png` serves as the application icon on every platform (and Windows Explorer aggressively caches it by path — move or rename a rebuilt `.exe` to see a new one).
- **Outputs**: Windows `Praxam-<version>.exe` (portable) + `Praxam-Setup-<version>.exe` (NSIS — it detects an older install through the `com.praxam.desktop` uninstall key and replaces it; projects, settings and run history live under the user profile, `deleteAppDataOnUninstall` is `false`); Linux `Praxam-<version>.AppImage` + `.deb`; macOS `Praxam-<version>-mac.zip` + `.dmg` (ad-hoc signed — `identity: "-"` — so Apple Silicon shows the normal "unidentified developer" prompt instead of an "app is damaged" error). The portable `.exe` is a self-extracting archive, so the first launch takes 10–25 s while Windows unpacks it and Defender scans the result; the installer extracts once and launches fast afterwards.
- **Cloud builds**: `.github/workflows/release-desktop.yml` runs on `v*` tags or manual dispatch, builds on native Windows, Linux and macOS runners (native modules such as `sharp` and `node-unrar-js` are compiled per OS, so cross-building from one machine is not possible), attaches the per-platform binaries plus `checksums-<platform>.txt` to the release, and writes the release notes (the expected SmartScreen/Gatekeeper prompts and how to verify the downloads — see the [Download](download.md) page).
