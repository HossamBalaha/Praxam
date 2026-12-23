; installer.nsh — the Windows assisted installer's custom NSIS logic
; (referenced by package.json → build.nsis.include).
;
; ── WHY THIS FILE NO LONGER ASKS FOR THE PORT ─────────────────────
; electron-builder splices this file into the generated script and
; expands customInit INSIDE `Function .onInit` — BEFORE the wizard
; window exists. That placement constrains what may run here:
; MessageBox is legal (it owns its own window); nsDialogs is NOT.
; nsDialogs panes are CHILDREN of the wizard window's inner 1018
; control — which does not exist yet at .onInit, so `nsDialogs::Create
; 1018` returns "error", and the old error branch (`Abort`) killed
; the installer BEFORE any UI appeared: the downloaded Setup.exe
; double-clicked, UAC cleared, then nothing — the "installation app
; is downloaded but is not starting" report. The Portable target
; never runs NSIS code, which is why it kept working.
;
; No port question is asked anywhere — not here (impossible at
; .onInit) and not in the app (a first launch is never interrupted).
; The embedded server starts on the default port 3333 and, when that
; port is busy, increments by one until a free port is found; the
; footer's SERVER PORT chip shows the live port. A pinned base port
; comes from the APP_PORT environment variable, and changing the
; port later stays in Settings → Advanced → Desktop server port.
;
; ── WHAT REMAINS: the upgrade notice ───────────────────────────────
; "installer upgrades announce what they replace": electron-builder
; already REPLACES an older installation automatically (same
; com.praxam.desktop appId, same default location, the old build is
; uninstalled first) — but it did so SILENTLY. customInit detects an
; existing installation (per-user first, then per-machine) and shows
; an OK/Cancel notice: continuing REPLACES the older version while
; projects, settings and run history are preserved (the app data is
; explicitly KEPT on uninstall — deleteAppDataOnUninstall: false).
;
; electron-builder compiles this include in BOTH passes (installer +
; uninstaller). customInit is expanded only in the installer pass,
; and this file defines no vars/functions of its own, so the
; uninstaller pass compiles it warning-free without any
; BUILD_UNINSTALLER guards (the old guards existed for the removed
; nsDialogs state).

!include "LogicLib.nsh"

!macro customInit
  ; Detect an existing installation (per-user first, then per-machine)
  ; and announce what continuing does. MessageBox is safe at .onInit —
  ; it owns its own window and needs no wizard controls (unlike the
  ; removed nsDialogs page; see the header comment).
  StrCpy $0 ""
  ClearErrors
  ReadRegStr $0 HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\com.praxam.desktop" "DisplayVersion"
  ${If} ${Errors}
    ClearErrors
    StrCpy $0 ""
    ReadRegStr $0 HKLM "Software\Microsoft\Windows\CurrentVersion\Uninstall\com.praxam.desktop" "DisplayVersion"
  ${EndIf}
  ${If} $0 != ""
    ; A silent install (/S) skips the notice and upgrades directly.
    IfSilent praxamUpgradeDone
    MessageBox MB_OKCANCEL|MB_ICONINFORMATION "An existing Praxam installation (version $0) was detected.$\r$\n$\r$\nContinuing will REPLACE it with this version. Your projects, settings and run history are preserved." IDOK praxamUpgradeDone
    Abort
    praxamUpgradeDone:
  ${EndIf}
!macroend
