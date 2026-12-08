; Installateur Windows de Kumolys Substation (electron-builder, nsis.include).

!macro customInstall
  ; Jusqu'à la 1.1.0, l'app s'installait pour l'utilisateur seul (%LOCALAPPDATA%\Programs) :
  ; cette ancienne copie est désinstallée (préférences et fichiers gardés), pour qu'il n'en
  ; reste qu'une, dans Program Files\Kumolys\Kumolys Substation.
  ReadRegStr $R9 HKCU "${UNINSTALL_REGISTRY_KEY}" "QuietUninstallString"
  ${if} $R9 != ""
    ExecWait '$R9'
  ${endif}
!macroend
