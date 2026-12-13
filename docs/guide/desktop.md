# Desktop App & Install

```{admonition} TL;DR
:class: tip
Everything about running Praxam outside a browser tab: the Electron dev and build commands, the embedded standalone server bound to 127.0.0.1:3333 behind a splash window (probing upward when the port is busy), automatic --no-sandbox handling for sudo launches on Linux, the PWA install path, Docker compose, and the exit-confirmation dialog that explains what stops and what survives. The rest is how desktop:build works — the standalone copy, symlink dereference and electron-builder stages — and what each platform's portable and setup artifacts are.
```

## The Electron desktop app

| Command                  | What it does                                |
|--------------------------|---------------------------------------------|
| `bun run desktop`        | dev desktop window over the dev server      |
| `bun run desktop:native` | native shell variant                        |
| `bun run desktop:build`  | production distributables (`dist-desktop/`) |

Build targets: Windows portable `.exe` + NSIS setup, Linux AppImage + `.deb`, macOS `.zip`. The app bundles the
standalone Next.js server and boots it on `127.0.0.1:3333` behind a splash window — no browser needed, everything else
is identical to the web app. When the default port is busy the app probes upward (`3334`, `3335`, …) until a free port
is found, serves on it and logs the substitution; the IDE's footer shows the port it actually landed on. The ready-made
installers — the exact artifact names, per-OS install steps, system requirements and SHA-256 verification — are on
the [Download](download.md) page.

## The Windows installer: basic or advanced

The NSIS setup carries one custom page beyond the usual wizard (the logic is `build/installer.nsh`, spliced in through
the `build.nsis.include` key). When an existing installation is detected — per-user first, then per-machine, through the
`com.praxam.desktop` uninstall key — an OK/Cancel notice says continuing will REPLACE it while projects, settings and
run history are preserved; a silent install (`/S`) skips the notice and upgrades directly. Then comes the one-question
page: an **"Advanced setup — choose the port Praxam serves on"** checkbox, off by default, with a Port row that starts
disabled; ticking the checkbox enables the field (default value 3333).

|               | Basic                                 | Advanced                                        |
|---------------|---------------------------------------|-------------------------------------------------|
| How to choose | Leave "Advanced setup" off            | Tick "Advanced setup"                           |
| Port          | 3333, auto-incremented when busy      | Your pick, validated 1024–65535                 |
| File written  | None — the app's default path applies | `praxam-desktop.json` next to the installed exe |
| Suits         | Everyone who just wants the app       | Pinned-port setups (firewalls, port maps)       |

An invalid entry is never silently replaced: the exact reason (empty / not a number / below 1024 / above 65535) appears
as a red label directly under the port field, and the ask re-opens immediately in Advanced state — the entered text
preserved, the row enabled, the caret returned. The re-ask loop is bounded: after five invalid attempts the installer
falls back to the Basic install and says so in one plain message, the only popup left in the flow. The Advanced pick is
written by `customInstall` as `{"port": <port>, "defaultPort": 3333}`; a Basic install writes no file at all.

```mermaid
flowchart TD
    S(["Setup starts"]) --> N{"Existing install found?"}
    N -->|"yes"| C{"Continue and replace?"}
    N -->|"no"| A
    C -->|"OK"| A
    C -->|"Cancel"| X(["Abort install"])
    A["Basic or Advanced ask"] --> T{"Advanced setup ticked?"}
    T -->|"no"| B["Basic install, no port file"]
    T -->|"yes"| V{"Port within 1024 to 65535?"}
    V -->|"invalid, under 5 tries"| R["Red label, re-ask in Advanced state"]
    R --> V
    V -->|"invalid, 5 tries spent"| B2["Announced Basic fallback"]
    V -->|"valid"| W["Write praxam-desktop.json next to exe"]
    B --> F["First launch reads config"]
    B2 --> F
    W --> F
    F --> Z["Port 3333 auto-increment, or the pinned port"]
```

The installer's file is only one source of the port. At every launch `electron-main.js` resolves the port in order: the
`PRAXAM_PORT` environment/CLI override, the userData config (what Settings → Advanced → Desktop server port writes
through `POST /api/desktop-port` — writable without elevation), the installer's exe-adjacent file, then a resources-dir
copy, and finally the default 3333; whichever value wins is the BASE of the auto-increment probe, so even a pinned port
steps upward (up to 100 tries) when something already holds it. The in-app pick is mirrored next to the exe whenever
that directory is writable (portable installs), so the two files never disagree — an elevated Program Files install
stays userData-only, and the response says so. The same `praxam-desktop.json` carries the other desktop-only keys:
`updateChannel` (stable or beta) and the GPU fallback toggles `gpuDisabled` (software rendering for broken-driver
machines) and `angleBackend` (`gl`, `d3d11`, `vulkan` or `swiftshader`), all applied before the first window is created
at the next launch.

## Running with sudo on Ubuntu

Launching a Linux Electron app as root (or via `sudo`) normally dies with:

```text
The SUID sandbox helper binary was found, but is not configured correctly.
Running as root without --no-sandbox is not supported.
```

Praxam handles this automatically: when the process runs as root (euid 0) on Linux, the main process appends
`--no-sandbox` (and `--disable-dev-shm-usage`) **before** the app is ready, so the first window opens normally, a
friendly in-app warning tells you Chromium's sandbox is disabled for this launch, and the elevated launch is logged to
the debug log.

:::{warning} Prefer a normal user
Running as root disables Chromium's OS-level sandbox. The renderer still runs with `nodeIntegration: false` and
`contextIsolation: true`, but the supported setup is a normal user account — use sudo only when you truly must.
:::

## Install as a browser app (PWA)

**Help → Install As App…** (Chromium-family browsers) gives Praxam its own window, taskbar entry and offline capability
through the service worker. On Firefox/Safari, `bun run desktop` is the equivalent.

## Docker

```bash
docker compose up
```

The image serves the production build; see `docker-compose.yml` and the `Caddyfile` for the reverse-proxy setup.

## Exiting the app

Closing the desktop window asks first — an app-styled **"Are you sure you want to exit Praxam?"** dialog (Cancel is the
default) explains what stops (terminals, background runs) and what survives (open tabs and their unsaved work live in
the session restore; unsaved in-memory drafts do not). A confirmed exit never re-prompts.

## The splash handoff

The startup sequence is one continuous motion rather than a hard cut or a lag: the splash logo itself ANIMATES IN
(opacity 0→1 + a gentle 0.94→1 scale over ~280 ms, off under `prefers-reduced-motion`), the main window is shown before
the splash fades out (no logo-swap flash), the desktop splash's logo fades out over ~300 ms exactly as the main window
paints, and the in-app boot screen's logo fades in with a gentle rise (~300 ms, no zoom — the zoom contributed to the
"faded logo, then suddenly the real one" stutter) — then fades out over ~300 ms once the configuration is in, unmounting
at 400 ms — so the handoff from splash to IDE reads as one deliberate crossfade. The whole sequence matches the in-app
motion language; a `prefers-reduced-motion` user gets the static logo immediately.

## How the desktop build is made

`bun run desktop:build` runs three stages: the Next.js production build (which also runs `scripts/copy-standalone.mjs` —
it copies `.next/static`, `public/`, `bin/`, the `node-unrar-js` WASM binaries and `python_scripts/` into
`.next/standalone/` so every backend feature survives packaging), then `scripts/dereference-standalone.js` (replaces the
symlinks Next.js leaves inside `.next/standalone/.next/node_modules` with real copies, avoiding Windows
`EPERM: operation not permitted, symlink` failures), then `electron-builder` packs `electron-main.js` plus the whole
`.next/standalone/` subtree into `dist-desktop/` — `"asar": true` with `"asarUnpack": ".next/standalone/**/*"`, so the
embedded server, the WASM modules, `python_scripts/` and `bin/` stay as real on-disk files the server and Python can
read. `electron-main.js` boots the embedded server, polls the port until it answers and opens a native `BrowserWindow`
with the menu bar hidden.

- **Windows local builds** need Developer Mode enabled (System → For developers) for the same symlink reason;
  `public/android-chrome-512x512.png` serves as the application icon on every platform (and Windows Explorer
  aggressively caches it by path — move or rename a rebuilt `.exe` to see a new one).
- **Outputs**: Windows `Praxam-<version>.exe` (portable) + `Praxam-Setup-<version>.exe` (NSIS — it detects an older
  install through the `com.praxam.desktop` uninstall key and replaces it; projects, settings and run history live under
  the user profile, `deleteAppDataOnUninstall` is `false`); Linux `Praxam-<version>.AppImage` + `.deb`; macOS
  `Praxam-<version>-mac.zip` + `.dmg` (ad-hoc signed — `identity: "-"` — so Apple Silicon shows the normal "unidentified
  developer" prompt instead of an "app is damaged" error). The portable `.exe` is a self-extracting archive, so the
  first launch takes 10–25 s while Windows unpacks it and Defender scans the result; the installer extracts once and
  launches fast afterwards.
- **Cloud builds**: `.github/workflows/release-desktop.yml` runs on `v*` tags or manual dispatch, builds on native
  Windows, Linux and macOS runners (native modules such as `sharp` and `node-unrar-js` are compiled per OS, so
  cross-building from one machine is not possible), attaches the per-platform binaries plus `checksums-<platform>.txt`
  to the release, and writes the release notes (the expected SmartScreen/Gatekeeper prompts and how to verify the
  downloads — see the [Download](download.md) page).

The exact target list comes from `package.json`'s `build` section — every platform ships a Portable artifact and a Setup
artifact (`differentialPackage: true` on the NSIS and macOS zip targets ships a `.blockmap` beside the installer so the
desktop updater can download only the changed blocks):

| OS      | Target type         | Artifact                                       | Notes                                                                                                                    |
|---------|---------------------|------------------------------------------------|--------------------------------------------------------------------------------------------------------------------------|
| Windows | `portable` (x64)    | `Praxam-<version>-win-x64-Portable.exe`        | Self-extracting archive; Defender scans the unpacked result on first launch.                                             |
| Windows | `nsis` (x64)        | `Praxam-<version>-win-x64-Setup.exe`           | The assisted installer (`build/installer.nsh`); desktop + Start-menu shortcuts; `deleteAppDataOnUninstall: false`.       |
| Linux   | `AppImage` (x64)    | `Praxam-<version>-linux-x64-Portable.AppImage` | A single portable file; replace it to update.                                                                            |
| Linux   | `deb` (x64)         | `Praxam-<version>-linux-x64-Setup.deb`         | `build/postinst-deb.sh` registers the `praxam://` URL handler (a freedesktop desktop file + `xdg-mime`) at install time. |
| macOS   | `zip` (arm64 + x64) | `Praxam-<version>-mac-<arch>-Portable.zip`     | `differentialPackage: true` — `.blockmap` delta updates.                                                                 |
| macOS   | `dmg` (arm64 + x64) | `Praxam-<version>-mac-<arch>-Setup.dmg`        | Ad-hoc signed (`identity: "-"`).                                                                                         |

All targets share the `com.praxam.desktop` appId, the `praxam://` protocol declaration (`build.protocols`) and the
GitHub publish config (`HossamBalaha/Praxam`) that feeds the desktop updater.
