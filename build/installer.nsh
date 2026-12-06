; installer.nsh — the Windows assisted installer's custom NSIS logic
; (referenced by package.json → build.nsis.include).
;
; "installer upgrades announce what they replace": electron-builder
; already REPLACES an older installation automatically (same
; com.praxam.desktop appId, same default location, the old build is
; uninstalled first) — but it did so SILENTLY. This customInit detects
; an existing installation (per-user first, then per-machine) and shows
; an OK/Cancel notice: continuing REPLACES the older version while
; projects, settings and run history are preserved (the app data is
; explicitly KEPT on uninstall — deleteAppDataOnUninstall: false).
;
; The modern-application options (choose the install directory, desktop
; + start-menu shortcuts, run-after-finish) come from the package.json
; nsis block: oneClick: false, allowToChangeInstallationDirectory: true,
; createDesktopShortcut: true, runAfterFinish: true.

!macro customInit
  ; Detect an existing installation (per-user first, then per-machine)
  ; and announce what continuing does.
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
