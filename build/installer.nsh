; Installateur Windows de Kumolys Substation (electron-builder, nsis.include).

!macro customInstall
  SetOverwrite on
  ; Jusqu'à la 1.1.0, l'app s'installait pour l'utilisateur seul (%LOCALAPPDATA%\Programs) :
  ; cette ancienne copie est désinstallée (préférences et fichiers gardés), pour qu'il n'en
  ; reste qu'une, dans Program Files\Kumolys\Kumolys Substation.
  ReadRegStr $R9 HKCU "${UNINSTALL_REGISTRY_KEY}" "QuietUninstallString"
  ${if} $R9 != ""
    ExecWait '$R9'
  ${endif}
!macroend

!macro customInit
  ; L'installateur NSIS est un programme 32 bits : sans architecture x64 dans le paquet (installateur
  ; arm64), electron-builder vise $PROGRAMFILES, c'est-à-dire « Program Files (x86) ». Sous un
  ; Windows 64 bits (x64 ou ARM64), l'app va dans « Program Files » ; une copie laissée dans
  ; « Program Files (x86) » par la 1.1.1 à 1.1.3 est désinstallée par electron-builder (il lit
  ; l'ancien emplacement dans le registre), puis réinstallée au bon endroit.
  ${If} ${RunningX64}
  ${OrIf} ${IsNativeARM64}
    ${If} $INSTDIR == "$PROGRAMFILES32\Kumolys\Kumolys Substation"
      StrCpy $INSTDIR "$PROGRAMFILES64\Kumolys\Kumolys Substation"
    ${EndIf}
  ${EndIf}
!macroend

; Icônes des fichiers .ass, .srt, .vtt et .ttml : l'Explorateur de Windows les garde ouvertes, et
; leur réécriture faisait échouer la mise à jour (« Erreur lors de l'ouverture du fichier en
; écriture : …\resources\ass.ico », Substation 1.1.3). Juste après l'extraction de l'app, avant
; leur copie par registerFileAssociations : on les supprime, sinon on les renomme (supprimées au
; prochain démarrage), et en dernier recours la copie garde l'ancienne icône sans erreur.
!macro kumolysFreeDocIcon NAME
  ClearErrors
  Delete "$INSTDIR\resources\${NAME}.ico"
  ${If} ${Errors}
  ${AndIf} ${FileExists} "$INSTDIR\resources\${NAME}.ico"
    ClearErrors
    Rename "$INSTDIR\resources\${NAME}.ico" "$INSTDIR\resources\${NAME}.ico.old"
    Delete /REBOOTOK "$INSTDIR\resources\${NAME}.ico.old"
  ${EndIf}
  ClearErrors
!macroend

!macro kumolysFreeDocIcons
  !insertmacro kumolysFreeDocIcon ass
  !insertmacro kumolysFreeDocIcon srt
  !insertmacro kumolysFreeDocIcon vtt
  !insertmacro kumolysFreeDocIcon ttml
  SetOverwrite try
!macroend

!macro customFiles_x64
  !insertmacro kumolysFreeDocIcons
!macroend

!macro customFiles_arm64
  !insertmacro kumolysFreeDocIcons
!macroend

!macro customFiles_ia32
  !insertmacro kumolysFreeDocIcons
!macroend

; Désinstallation de la version précédente (electron-builder) : elle déplace chaque fichier avant de
; le supprimer et s'arrête au premier fichier occupé (icône tenue par l'Explorateur, antivirus…).
; electron-builder affichait alors « uninstallFailed » et quittait, même en mode silencieux (la mise
; à jour depuis l'app restait bloquée). Les fichiers de l'ancienne version sont de toute façon
; remplacés par l'extraction qui suit : on note l'échec et on continue.
!macro customUnInstallCheck
  ${If} ${Errors}
    DetailPrint "Version précédente : désinstalleur introuvable."
  ${ElseIf} $R0 != 0
    DetailPrint "Version précédente : désinstallation incomplète (code $R0), fichiers remplacés."
  ${EndIf}
  ClearErrors
!macroend
