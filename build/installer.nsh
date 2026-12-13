; installer.nsh — the Windows assisted installer's custom NSIS logic
; (referenced by package.json → build.nsis.include).
;
; electron-builder splices this file at the TOP of the generated script,
; BEFORE its own header chain — so the LogicLib / nsDialogs dependencies
; of the functions below are pulled in HERE first (both headers are
; self-guarded, the template's later includes of them become no-ops).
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
; BASIC vs ADVANCED install modes ("in the installation for the desktop
; apps can i make basic and advanced modes like in advanced mode, i can
; ask for the port with a default value"): after the upgrade notice the
; wizard shows a small setup-style page — leave the checkbox OFF for the
; BASIC install (everything defaults, port 3333 with auto-increment),
; tick "Advanced setup" to reveal the PORT field (default value 3333,
; validated to 1024-65535). The pick is written next to the installed
; exe as praxam-desktop.json and electron-main.js reads it at every
; launch (falling back to the default when the file is absent/invalid).
;
; INVALID-PORT FEEDBACK ("the Advanced port field silently falls back to
; 3333 on invalid input — no inline error in the field"): the reason is
; reported INLINE — a RED label directly under the port field names the
; exact problem (empty / not a number / below 1024 / above 65535) and
; the ask immediately re-opens in ADVANCED state with the entered text
; PRESERVED, the field ENABLED and the caret returned to it (nothing is
; silently replaced). The re-ask loop is bounded: after five invalid
; attempts the installer falls back to the BASIC install and says so in
; plain words — the ONLY popup left in the flow is that terminal one.

!include "LogicLib.nsh"
!include "nsDialogs.nsh"

; electron-builder compiles this include TWICE — once for the installer
; (customInit expands, NSD_OnClick's GetFunctionAddress references both
; functions) and once for the UNINSTALLER pass (electron-builder passes
; -DBUILD_UNINSTALLER and the template's .onInit takes the Write-
; Uninstaller branch — customInit is NEVER expanded there, so anything
; only the installer uses — the functions below AND their state vars —
; has zero references and makensis fires warning 6010 (functions) /
; 6001 (vars), FATAL under -WX / warningsAsErrors). BUILD_UNINSTALLER is
; a command-line define, visible to this file in the uninstaller pass:
; the dialogs exist only in the installer, so the vars and the function
; bodies compile there and only there.
!ifndef BUILD_UNINSTALLER

; ── shared state for the advanced-mode ask ─────────────────────────
Var PraxamPort
Var PraxamDialog
Var PraxamCheckbox
Var PraxamPortLabel
Var PraxamPortField
Var PraxamPortError
Var PraxamPortRetry
Var PraxamAskAttempts

; Toggle callback — enable/disable the port row with the checkbox.
Function PraxamAdvancedToggle
  ${NSD_GetState} $PraxamCheckbox $1
  EnableWindow $PraxamPortField $1
  EnableWindow $PraxamPortLabel $1
FunctionEnd

; Validate the entered port: numeric and within 1024-65535. Sets
; $PraxamPort to the ACCEPTED value and $3 to 1 on success / 0 with the
; reason in $4 on failure — the caller decides what the user sees.
; PRESET TO EMPTY (was "3333"): every failure branch used to leave the
; preset sitting in $PraxamPort, so a failed Advanced entry followed by
; a re-ask where the user unchecks "Advanced setup" fell through with
; $PraxamPort still "3333" — and customInstall then wrote
; praxam-desktop.json for a BASIC install that is documented to write
; no file. Empty means "no pick" on every non-success path.
Function PraxamValidatePort
  Var /GLOBAL PraxamPortText
  ${NSD_GetText} $PraxamPortField $PraxamPortText
  StrCpy $3 1
  StrCpy $PraxamPort ""
  StrCpy $4 ""
  ${If} $PraxamPortText == ""
    StrCpy $3 0
    StrCpy $4 "The port field is empty."
  ${Else}
    ClearErrors
    IntOp $2 $PraxamPortText + 0
    ${If} ${Errors}
      StrCpy $3 0
      StrCpy $4 "$\"$PraxamPortText$\" is not a number."
    ${ElseIf} $2 < 1024
      StrCpy $3 0
      StrCpy $4 "Port $2 is too low — ports below 1024 need administrator rights."
    ${ElseIf} $2 > 65535
      StrCpy $3 0
      StrCpy $4 "Port $2 is above the 65535 maximum."
    ${Else}
      StrCpy $PraxamPort $PraxamPortText
    ${EndIf}
  ${EndIf}
FunctionEnd

!endif ; !BUILD_UNINSTALLER — the installer-only function bodies end here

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

  ; ── BASIC / ADVANCED mode ask (skipped on silent installs) ────────
  ; INLINE VALIDATION: an invalid entry is reported as the red label
  ; under the field and the ask re-opens immediately in ADVANCED state
  ; — entry preserved, field enabled, caret focused (bounded to five
  ; tries, then the announced BASIC fallback).
  StrCpy $PraxamPort ""
  StrCpy $PraxamPortRetry 0
  StrCpy $PraxamAskAttempts 0
  StrCpy $4 ""
  IfSilent praxamModeDone
  praxamModeAsk:
    IntOp $PraxamAskAttempts $PraxamAskAttempts + 1
    nsDialogs::Create 1018
    Pop $PraxamDialog
    ${If} $PraxamDialog == error
      Abort
    ${EndIf}
    ${NSD_CreateCheckbox} 0 0 100% 12u "Advanced setup — choose the port Praxam serves on"
    Pop $PraxamCheckbox
    ${NSD_CreateLabel} 4u 16u 40u 12u "Port:"
    Pop $PraxamPortLabel
    ${NSD_CreateText} 48u 16u 72u 12u "3333"
    Pop $PraxamPortField
    ; The inline error label sits directly under the port field —
    ; empty on a fresh ask, the exact reason on a re-ask ($4 is set by
    ; PraxamValidatePort and survives the loop-back).
    ${NSD_CreateLabel} 4u 30u 100% 12u "$4"
    Pop $PraxamPortError
    ; Red error text — a classic 0xFF0000 control color on a clear background.
    SetCtlColors $PraxamPortError 0xFF0000 transparent
    ${NSD_OnClick} $PraxamCheckbox PraxamAdvancedToggle
    ; The port row starts DISABLED — BASIC is the default mode.
    EnableWindow $PraxamPortField 0
    EnableWindow $PraxamPortLabel 0
    ; A re-ask re-opens in ADVANCED state — the entry that failed is
    ; restored, the row stays ENABLED and the caret returns to the field.
    ${If} $PraxamPortRetry == 1
      ${NSD_SetText} $PraxamPortField $PraxamPortText
      ${NSD_Check} $PraxamCheckbox
      EnableWindow $PraxamPortField 1
      EnableWindow $PraxamPortLabel 1
      System::Call "user32::SetFocus(p $PraxamPortField)"
    ${EndIf}
    ${NSD_CreateLabel} 0 48u 100% 24u "Leave this off for the basic install (port 3333, auto-incremented when busy). Tick it to pin a specific port — written next to the app and read at every launch."
    Pop $1
    nsDialogs::Show
    ${NSD_GetState} $PraxamCheckbox $2
    ${If} $2 == ${BST_CHECKED}
      Call PraxamValidatePort
      ${If} $3 == 0
        ; The entry is invalid — re-ask with the reason INLINE (no
        ; popup, no reset); only the bounded terminal fallback speaks.
        ${If} $PraxamAskAttempts < 5
          StrCpy $PraxamPort ""
          StrCpy $PraxamPortRetry 1
          Goto praxamModeAsk
        ${Else}
          MessageBox MB_OK|MB_ICONINFORMATION "The port was not accepted five times: $4$\r$\n$\r$\nFalling back to the BASIC install (port 3333, auto-incremented when busy). You can change the port later inside Praxam (Settings → Advanced → Desktop server port)."
          StrCpy $PraxamPort ""
        ${EndIf}
      ${EndIf}
    ${EndIf}
  praxamModeDone:
!macroend

!macro customInstall
  ; Write the ADVANCED-mode port pick next to the installed exe —
  ; electron-main.js reads praxam-desktop.json at every launch. Basic
  ; installs never write the file (the app's default path applies).
  ;
  ; FILEWRITE QUOTING (the 0.4.0 Windows build aborted at makensis with
  ; "FileWrite expects 2 parameters, got 6"): NSIS does not treat the
  ; backslash as an escape — a bare quote INSIDE a quoted string CLOSES
  ; it, so the JSON key "port" written as opening $\" + closing bare
  ; quote tore one argument into four tokens (the stray backslash also
  ; corrupted the JSON). Every literal quote in the payload is now the
  ; $\" escape — BOTH sides of each JSON key.
  ;
  ; ENCODING — WHY plain FileWrite (NOT a "FileWriteANSI" variant): that
  ; instruction does not exist in ANY NSIS release (the 0.4.0 build died at
  ; "Invalid command: FileWriteANSI", makensis 3.0.4.1). Per the NSIS
  ; manual (4.9.5.8 FileWrite), on a Unicode installer build plain
  ; FileWrite CONVERTS the string to ANSI/MBCS via the system default
  ; codepage — the UTF-16LE writer is the SEPARATE FileWriteUTF16LE
  ; instruction, which we deliberately do NOT want here. The payload is
  ; pure ASCII (digits, letters, $\" quotes), so the ACP conversion is a
  ; byte-identical no-op and electron-main.js's readFileSync(...,
  ; "utf-8") + JSON.parse reads it exactly.
  ${If} $PraxamPort != ""
    FileOpen $0 "$INSTDIR\praxam-desktop.json" w
    ${If} $0 != 0
      FileWrite $0 "{$\"port$\": $PraxamPort, $\"defaultPort$\": 3333}$\r$\n"
      FileClose $0
    ${EndIf}
  ${EndIf}
!macroend
