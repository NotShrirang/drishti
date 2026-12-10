; Windows installer for Drishti Desktop. Built by packaging/build.sh with NSIS:
;
;   makensis -DVERSION=0.1.3 -DSRC=<folder with drishti-desktop.exe and drishti.ico> -DOUT=<setup.exe> installer.nsi
;
; It installs for the current user only, into %LOCALAPPDATA%\Programs\Drishti. So annotators
; do not need admin rights, and the app can update itself without admin rights later.
; User data (login, cache, unsynced work) lives in %APPDATA% and %LOCALAPPDATA%\drishti-desktop
; and is kept on uninstall, so no unsynced work is ever lost.

Unicode true
SetCompressor /SOLID lzma

!include "MUI2.nsh"
!include "LogicLib.nsh"

!define APP_NAME "Drishti"
!define EXE "drishti-desktop.exe"
!define UNINST_KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\DrishtiDesktop"

Name "${APP_NAME} ${VERSION}"
OutFile "${OUT}"
InstallDir "$LOCALAPPDATA\Programs\Drishti"
InstallDirRegKey HKCU "${UNINST_KEY}" "InstallLocation"
RequestExecutionLevel user
ShowInstDetails nevershow
ShowUninstDetails nevershow

VIProductVersion "${VERSION}.0"
VIAddVersionKey "ProductName" "${APP_NAME}"
VIAddVersionKey "FileDescription" "Drishti annotator desktop app"
VIAddVersionKey "FileVersion" "${VERSION}"
VIAddVersionKey "ProductVersion" "${VERSION}"
VIAddVersionKey "CompanyName" "Shrirang Mahajan"
VIAddVersionKey "LegalCopyright" "Shrirang Mahajan"

!define MUI_ICON "${SRC}\drishti.ico"
!define MUI_UNICON "${SRC}\drishti.ico"
!define MUI_ABORTWARNING
!define MUI_FINISHPAGE_RUN "$INSTDIR\${EXE}"
!define MUI_FINISHPAGE_RUN_TEXT "Start Drishti now"

!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "English"

; The exe cannot be replaced while it runs. Ask the user to close it. We do not kill it,
; so nothing in the middle of saving is lost.
!macro WaitForAppClosed UN
Function ${UN}WaitForAppClosed
    check:
        ; Prints the process line if it runs, or "INFO: No tasks ..." if not.
        nsExec::ExecToStack 'tasklist /FI "IMAGENAME eq ${EXE}" /NH'
        Pop $0 ; exit code
        Pop $1 ; output
        Push $1
        Push "${EXE}"
        Call ${UN}StrContains
        Pop $2
        ${If} $2 == 1
            MessageBox MB_RETRYCANCEL|MB_ICONEXCLAMATION "Drishti is running. Please close it, then click Retry.$\r$\n$\r$\nYour work is saved, so closing it is safe." IDRETRY check
            Abort
        ${EndIf}
FunctionEnd

; Push haystack, push needle, call, pop 1 if found else 0.
Function ${UN}StrContains
    Exch $R1 ; needle
    Exch
    Exch $R0 ; haystack
    Push $R2
    Push $R3
    Push $R4
    StrLen $R3 $R1
    StrCpy $R4 0
    loop:
        StrCpy $R2 $R0 $R3 $R4
        StrCmp $R2 $R1 found
        StrCmp $R2 "" notfound
        IntOp $R4 $R4 + 1
        Goto loop
    found:
        StrCpy $R0 1
        Goto done
    notfound:
        StrCpy $R0 0
    done:
    Pop $R4
    Pop $R3
    Pop $R2
    Pop $R1
    Exch $R0
FunctionEnd
!macroend
!insertmacro WaitForAppClosed ""
!insertmacro WaitForAppClosed "un."

Section "Install"
    Call WaitForAppClosed
    SetOutPath "$INSTDIR"
    File "${SRC}\${EXE}"
    File "${SRC}\drishti.ico"
    WriteUninstaller "$INSTDIR\uninstall.exe"

    CreateShortcut "$SMPROGRAMS\Drishti.lnk" "$INSTDIR\${EXE}" "" "$INSTDIR\drishti.ico" 0
    CreateShortcut "$DESKTOP\Drishti.lnk" "$INSTDIR\${EXE}" "" "$INSTDIR\drishti.ico" 0

    ; "Apps & features" entry, per user.
    WriteRegStr HKCU "${UNINST_KEY}" "DisplayName" "${APP_NAME}"
    WriteRegStr HKCU "${UNINST_KEY}" "DisplayVersion" "${VERSION}"
    WriteRegStr HKCU "${UNINST_KEY}" "Publisher" "Shrirang Mahajan"
    WriteRegStr HKCU "${UNINST_KEY}" "DisplayIcon" "$INSTDIR\drishti.ico"
    WriteRegStr HKCU "${UNINST_KEY}" "InstallLocation" "$INSTDIR"
    WriteRegStr HKCU "${UNINST_KEY}" "UninstallString" '"$INSTDIR\uninstall.exe"'
    WriteRegStr HKCU "${UNINST_KEY}" "QuietUninstallString" '"$INSTDIR\uninstall.exe" /S'
    WriteRegDWORD HKCU "${UNINST_KEY}" "NoModify" 1
    WriteRegDWORD HKCU "${UNINST_KEY}" "NoRepair" 1
    WriteRegDWORD HKCU "${UNINST_KEY}" "EstimatedSize" 8000
SectionEnd

Section "Uninstall"
    Call un.WaitForAppClosed
    Delete "$INSTDIR\${EXE}"
    Delete "$INSTDIR\drishti.ico"
    Delete "$INSTDIR\uninstall.exe"
    RMDir "$INSTDIR"
    Delete "$SMPROGRAMS\Drishti.lnk"
    Delete "$DESKTOP\Drishti.lnk"
    DeleteRegKey HKCU "${UNINST_KEY}"
    ; Downloaded auto updates are program files, so remove them too. Login, cache and
    ; unsynced work stay.
    RMDir /r "$LOCALAPPDATA\drishti-desktop\app"
SectionEnd
