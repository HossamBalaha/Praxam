# Download the Desktop App

```{admonition} TL;DR
:class: tip
The manual for getting the desktop app onto your machine: all eight release artifacts (a portable and a setup flavor for Windows, Linux and both macOS architectures), the per-OS install steps — including the expected SmartScreen and Gatekeeper prompts on the unsigned builds — and the system requirements per platform. It shows how to verify a download against the release's SHA-256 checksums, why no Python interpreter is bundled (bring your own, discovered automatically), and when the browser version needs no download at all.
```

The desktop app is the same Praxam IDE you can open in a browser tab, wrapped in an Electron 45 window for Windows,
macOS and Linux. It bundles the standalone Next.js server and boots it on `127.0.0.1:3333` behind a splash window — no
browser needed, and everything else is identical to the web app. Prefer it when you want Praxam as a first-class
application with its own window and taskbar entry, when your browser cannot install the PWA (Firefox and Safari), or
when you want the IDE running with no browser open at all.

This page is the manual twin of the website's `/download` hub: every artifact name, install step, requirement and
checksum fact below comes from the release pipeline itself. The website hub itself is now DYNAMIC: it asks the GitHub
Releases API for the latest published release when it renders (revalidated hourly), so the moment a newer release is
published, its version, artifact names, checksum rows and verify commands follow automatically — no code change, no
redeploy. When GitHub cannot be reached, the hub falls back to the version of the build that served it and labels that
plainly, so it never lists artifact names that do not exist. This manual page follows the same principle in build-time
form: its artifact names are generated from the repository's own version (`package.json`, the single source of truth the
app, the update check and `CITATION.cff` follow), so a new release never leaves this page naming the previous one's
files.

## The release artifacts

All artifacts are published on the [GitHub Releases page](https://github.com/HossamBalaha/Praxam/releases), built from
the release tag by GitHub Actions. The file names follow the electron-builder configuration exactly; every example below
names the artifacts of the release this documentation was built from (Praxam {{ praxamVersion }}) — the version is read
from the repository's own `package.json` at build time, so the names on this page always match the pushed release, with
nothing hand-typed to drift a release behind.

| Platform    | Artifact                                               | What it is                                       |
|-------------|--------------------------------------------------------|--------------------------------------------------|
| Windows x64 | Praxam-{{ praxamVersion }}-win-x64-Portable.exe        | Portable — a single file, no install             |
| Windows x64 | Praxam-{{ praxamVersion }}-win-x64-Setup.exe           | Setup — the assisted NSIS installer              |
| Linux x64   | Praxam-{{ praxamVersion }}-linux-x64-Portable.AppImage | Portable — the single-file AppImage              |
| Linux x64   | Praxam-{{ praxamVersion }}-linux-x64-Setup.deb         | Setup — the Debian/Ubuntu package                |
| macOS arm64 | Praxam-{{ praxamVersion }}-mac-arm64-Portable.zip      | Portable — unzips a ready-to-run app             |
| macOS arm64 | Praxam-{{ praxamVersion }}-mac-arm64-Setup.dmg         | Setup — the disk image with drag-to-Applications |
| macOS x64   | Praxam-{{ praxamVersion }}-mac-x64-Portable.zip        | Portable — unzips a ready-to-run app             |
| macOS x64   | Praxam-{{ praxamVersion }}-mac-x64-Setup.dmg           | Setup — the disk image with drag-to-Applications |

Every platform ships exactly two flavors: a portable one you just run, and a setup one that installs.

```mermaid
flowchart TD
    DL["Download the artifact<br/>for your OS and CPU"] --> HASH{"Hash it and compare with<br/>checksums-<platform>.txt"}
    HASH -->|mismatch| STOP["Do not run it —<br/>report it through the security contact"]
    HASH -->|match| RUN["Launch it"]
    RUN --> OS{"First launch"}
    OS -->|Windows| SS["SmartScreen prompt →<br/>More info → Run anyway"]
    OS -->|macOS| GK["Gatekeeper → right-click Open → Open<br/>(or Settings → Privacy & Security → Open Anyway)"]
    OS -->|Linux| NONE["No OS prompt — the AppImage/deb<br/>are unsigned like every artifact"]
    SS --> APP["Praxam is running —<br/>bring your own Python (discovered automatically)"]
    GK --> APP
    NONE --> APP
```

The prompts above are the expected behavior of unsigned builds — the checksum match you did first is what proves the
file is the one CI built.

## The icon you see while it downloads

Every desktop artifact carries the Praxam mark — electron-builder embeds the converted icon in both the app `exe` and
the NSIS installer (and the macOS app bundle and the Linux AppImage carry their platform equivalents) — but the browser
paints its OWN icon for a download while the file is still in flight. That placeholder is a browser behavior every
download from every site shares, not a packaging defect. What to expect, phase by phase:

| Phase                      | What the download shows                                                                                                                                           | Why it looks that way                                                                                                                                                                                                                                                                |
|----------------------------|---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| While it downloads         | The browser's own placeholder — a generic file/download glyph in Firefox, Chrome, Edge and Safari alike; not the Praxam icon                                       | The in-flight file is an incomplete temp file (`.part` in Firefox, `.crdownload` in Chrome/Edge) — it carries no embedded icon yet, and no browser reads inside an unfinished executable to look for one                                                                              |
| The moment it completes    | The real Praxam icon — the same mark as the installed app, its window, the taskbar entry and the shortcuts                                                          | The finished `.exe` / `.dmg` / `.AppImage` is a complete file, so the operating system's icon service reads the icon electron-builder embedded at build time — the placeholder is swapped for the real one automatically                                                              |
| If it stays generic after  | An icon-association quirk of that machine's file explorer — the file itself is still the artifact                                                                   | How the OS *paints* a file says nothing about its *contents*: the SHA-256 checksum below proves the file is the one CI built, regardless of what the icon looks like                                                                                                                 |

```{tip} The generic icon while downloading is expected
No in-progress download can show the Praxam icon — the icon is embedded inside the file the browser has not finished
writing yet. Let the download finish and the Praxam icon appears, exactly as it does on the installed application.
Verify against the release checksum before the first run either way — the checksum, never the icon, is the proof.
```

## Installing on Windows

- **Setup**: run the Setup exe. The assisted installer installs per-user, lets you choose the installation directory,
  and creates desktop and Start-menu shortcuts plus a run-after-install checkbox.
- **Portable**: launch the Portable exe directly. One file, nothing is installed — replace the file to upgrade.
- **First launch**: the builds are unsigned, so SmartScreen shows its caution prompt. Choose **More info**, then **Run
  anyway** (portable) or **Yes** (installer).

## Installing on Linux

```{parsed-literal}
chmod +x Praxam-{{ praxamVersion }}-linux-x64-Portable.AppImage
./Praxam-{{ praxamVersion }}-linux-x64-Portable.AppImage
```

```{parsed-literal}
sudo apt install ./Praxam-{{ praxamVersion }}-linux-x64-Setup.deb
```

The AppImage is make-executable-and-run; replace the file to upgrade. The deb installs through `apt` — a newer Setup
upgrades the installed package in place. Linux shows no OS prompt, but the AppImage and the deb are unsigned like every
other artifact.

## Installing on macOS

- **Setup**: open the Setup dmg and drag Praxam into Applications. During an upgrade, Finder asks to Replace the older
  copy.
- **Portable**: unzip the Portable zip wherever you want and launch the app from there.
- **First launch**: the app is unsigned, so Gatekeeper blocks it. Right-click the app, choose **Open**, then **Open**
  again — or use *System Settings → Privacy & Security → Open Anyway*.

Pick the arm64 build on Apple Silicon and the x64 build on Intel — there is one of each.

## System requirements

The desktop app wraps the same IDE in an Electron 45 window, so the requirements follow the runtime:

| OS      | Requirements                                                                        |
|---------|-------------------------------------------------------------------------------------|
| Windows | Windows 10 or newer, 64-bit (x64)                                                   |
| Linux   | x64 with glibc 2.31 or newer; Ubuntu 20.04 or newer (or an equivalent distribution) |
| macOS   | macOS 11 Big Sur or newer; Apple Silicon (arm64) or Intel (x64) — a build for each  |

## Verify your download: SHA-256 checksums

The release binaries are not code-signed — there is no purchased signing certificate in the pipeline — so the operating
system's caution prompt on first launch is expected, not a sign of corruption. What proves your download is intact is
the checksum: every GitHub release publishes a `checksums-<platform>.txt` file alongside the artifacts, carrying the
SHA-256 hash of each artifact exactly as CI produced it (the file is generated inside the release workflow, and also
uploaded as a workflow artifact).

Hash your download and compare the output with the matching line in the release's checksum file:

```{parsed-literal}
# Windows (Command Prompt)
certutil -hashfile Praxam-{{ praxamVersion }}-win-x64-Setup.exe SHA256
```

```{parsed-literal}
# macOS
shasum -a 256 Praxam-{{ praxamVersion }}-mac-arm64-Setup.dmg

# Linux
sha256sum Praxam-{{ praxamVersion }}-linux-x64-Portable.AppImage
```

A match proves your copy is bit-identical to the build. A mismatch means the file was modified in transit or
repackaged — do not run it, and please report it through the repository's security contact.

```{tip} Verify before the first run
Hash the artifact before you launch it. The check takes seconds and answers the one thing the unsigned-build prompts cannot tell you: whether the file you downloaded is the file CI built.
```

## Bring your own Python

The desktop app does not bundle a Python interpreter — it is the same IDE as the browser tab, and it uses the
interpreters already on your machine. On launch it discovers them automatically: system Pythons plus conda, pyenv, uv
and venv environments. Pin the one your project runs on in **Settings → Python**; if nothing is found at all, install
Python 3 on your `PATH` or pick a specific interpreter there.

Elevated launches are covered too: running under `sudo` resets `HOME` to `/root`, which would normally hide your venvs
from discovery — Praxam scans every home in play, including the invoking user's home resolved from `SUDO_USER`, so your
environments still appear in the interpreter dropdown. The details are in [Python Environments](python-environments.md).

```{note} The browser version needs no install at all
Open the IDE in a browser tab and you are running the same application — nothing to download, nothing to verify. **Help → Install As App…** (Chromium-family browsers) gives the browser install its own window and taskbar entry through the PWA; the desktop app is the equivalent on Firefox and Safari.
```

## Desktop-specific behavior

The desktop build adds a few things the browser tab does not have: the animated splash-to-window handoff, the exit
confirmation dialog that explains what stops and what survives, `sudo`-aware Linux launches, and the port-probing boot
sequence when 3333 is busy. All of it is documented in [Desktop App & Install](desktop.md) — including how to build the
same distributables yourself with `bun run desktop:build`, the honest path if you require binaries built from source.
