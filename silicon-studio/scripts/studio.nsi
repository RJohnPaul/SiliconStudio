; Copyright (c) Microsoft Corporation. Licensed under the MIT License.
Unicode true
!include "MUI2.nsh"
!include "x64.nsh"
!include "WinVer.nsh"
Name "Silicon Studio"
OutFile "${OUTPUT}"
InstallDir "$LOCALAPPDATA\Programs\Silicon Studio"
RequestExecutionLevel user
SetCompressor zlib
CRCCheck force
!define KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\SiliconStudio"
!define MUI_WELCOMEPAGE_TEXT "Install Silicon Studio ${VERSION} for your Windows account. The editor is based on VSCodium. Close Silicon Studio before upgrading.$\r$\n$\r$\nSetup installs the bundled RTL to GDSII environment using WSL 2 (x64 with AVX2). Windows may request administrator approval and a restart. Flip downloads Ollama (2.1 GB) if missing."
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_COMPONENTS
!insertmacro MUI_PAGE_INSTFILES
!define MUI_FINISHPAGE_REBOOTLATER_DEFAULT
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "English"

Function .onInit
  ${IfNot} ${AtLeastWin10}
    MessageBox MB_ICONSTOP "Silicon Studio requires Windows 10 or newer."
    Abort
  ${EndIf}
  ${IfNot} ${RunningX64}
    MessageBox MB_ICONSTOP "Silicon Studio requires 64-bit Windows."
    Abort
  ${EndIf}
FunctionEnd

!macro GuardEditor
  IfFileExists "$INSTDIR\app\VSCodium.exe" 0 clear
  System::Call 'kernel32::CreateFileW(w "$INSTDIR\app\VSCodium.exe", i 0x40000000, i 0, p 0, i 3, i 0, p 0) p.r0'
  IntCmp $0 -1 busy
  System::Call 'kernel32::CloseHandle(p r0)'
  Goto clear
  busy:
  MessageBox MB_ICONSTOP "Close Silicon Studio and retry." /SD IDOK
  Abort
  clear:
!macroend

Section "Silicon Studio (required)" Main
  SectionIn RO
  !insertmacro GuardEditor
  IfFileExists "$INSTDIR\incoming\resources\app\extensions\silicon-studio\package.json" 0 +2
  RMDir /r "$INSTDIR\incoming"
  SetOutPath "$INSTDIR\incoming"
  File /r "${HOST}/*"
  SetCompress off
  File "${RUNTIME}/runtime.tar.gz"
  File "${RUNTIME}/runtime.tar.gz.sha256"
  SetCompress auto
  SetOutPath "$INSTDIR"
  IfFileExists "$INSTDIR\incoming\VSCodium.exe" 0 locked
  IfFileExists "$INSTDIR\incoming\resources\app\extensions\silicon-studio\out\extension.js" 0 locked
  ClearErrors
  IfFileExists "$INSTDIR\app\VSCodium.exe" 0 swap
  Rename "$INSTDIR\app" "$INSTDIR\previous"
  IfErrors locked
  swap:
  Rename "$INSTDIR\incoming" "$INSTDIR\app"
  IfErrors 0 ready
  Rename "$INSTDIR\previous" "$INSTDIR\app"
  locked:
  MessageBox MB_ICONSTOP "Could not replace the editor. Close Silicon Studio and retry."
  Abort
  ready:
  RMDir /r "$INSTDIR\previous"
  WriteUninstaller "$INSTDIR\Uninstall.exe"
  CreateShortcut "$SMPROGRAMS\Silicon Studio.lnk" "$INSTDIR\app\VSCodium.exe"
  WriteRegStr HKCU "${KEY}" "DisplayName" "Silicon Studio"
  WriteRegStr HKCU "${KEY}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${KEY}" "DisplayIcon" "$INSTDIR\app\VSCodium.exe"
  WriteRegStr HKCU "${KEY}" "UninstallString" '"$INSTDIR\Uninstall.exe"'
SectionEnd

Section "RTL to GDSII via WSL 2" Flow
  SectionIn RO
  DetailPrint "Preparing WSL 2 and running the PWM design through GDSII..."
  ClearErrors
  ExecWait '"$WINDIR\Sysnative\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -ExecutionPolicy RemoteSigned -File "$INSTDIR\app\resources\app\extensions\silicon-studio\scripts\setup-eda-tools.ps1" -Component Flow' $0
  IfErrors failed
  IntCmp $0 3010 reboot
  IntCmp $0 0 done
  failed:
  MessageBox MB_ICONEXCLAMATION "RTL to GDSII verification failed. See .silicon-studio\tools\setup-Flow.log in your user folder and retry Set Up Tools." /SD IDOK
  SetErrorLevel 2
  Goto done
  reboot:
  SetRebootFlag true
  SetErrorLevel 3010
  done:
SectionEnd

Section "Flip with local Ollama (2.1 GB if needed)" Flip
  ClearErrors
  ExecWait '"$WINDIR\Sysnative\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -ExecutionPolicy RemoteSigned -File "$INSTDIR\app\resources\app\extensions\silicon-studio\scripts\setup-eda-tools.ps1" -Component Flip' $0
  IfErrors failed
  IntCmp $0 0 done
  failed:
  MessageBox MB_ICONEXCLAMATION "Flip setup failed. See setup-Flip.log in .silicon-studio\tools and retry Flip runtime." /SD IDOK
  SetErrorLevel 3
  done:
SectionEnd

Section "Uninstall"
  IfFileExists "$INSTDIR\app\resources\app\extensions\silicon-studio\package.json" +2 0
  Abort
  !insertmacro GuardEditor
  RMDir /r "$INSTDIR\app"
  IfFileExists "$INSTDIR\app\VSCodium.exe" 0 +3
  MessageBox MB_ICONSTOP "Close Silicon Studio and retry uninstall."
  Abort
  Delete "$SMPROGRAMS\Silicon Studio.lnk"
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\RunOnce" "SiliconStudioFlow"
  DeleteRegKey HKCU "${KEY}"
  Delete "$INSTDIR\Uninstall.exe"
  RMDir "$INSTDIR"
SectionEnd
