-- Outils de base : les outils de texte, de temps et de relecture de Kumolys Substation, en
-- scripts Lua (format Automation 4), livrés avec Kumolys SubLime.
--
-- Chaque commande reproduit exactement l'outil intégré de Substation du même nom (mêmes règles,
-- mêmes cas particuliers), voir packages/subtitle-core (assTags, duration, overlap, gap, actor)
-- et ui/lib/baguettisation.ts dans le dépôt Kumolys.
--
-- Logiciel libre (AGPL-3.0), groupe Kumolys.

script_name = "Outils de base"
script_description = "Texte et balises, temps et enchaînement, syntaxe française"
script_author = "Kumolys"
script_version = "1.0.0"
script_namespace = "kumolys.outils-de-base"

local K = aegisub.kumolys -- extension de Kumolys (absente ailleurs)

-- DÉBUT DES TEXTES (généré par scripts/sublime-pack-i18n.mjs, ne pas modifier à la main)
local I18N = {
  ["fr"] = {
    ["menu.tools.baguettisation"] = "Baguettisation",
    ["menu.tools.alignTopCenter"] = "Aligner en haut centré (\\an8)",
    ["menu.tools.italicizeLine"] = "Italique sur toute la ligne",
    ["menu.tools.uppercase"] = "Majuscules (hors balises)",
    ["menu.tools.stripTags"] = "Supprimer les balises",
    ["menu.tools.stripHonorifics"] = "Retirer les honorifiques japonais",
    ["menu.tools.sortChronological"] = "Trier par ordre chronologique",
    ["menu.tools.flagBadDuration"] = "Durées défaillantes",
    ["menu.tools.detectOverlaps"] = "Chevauchements",
    ["menu.tools.enforceMinGap"] = "Espacer les lignes collées (4 images)",
    ["menu.tools.frenchCorrections"] = "Syntaxe française et CPS…",
    ["common.cancel"] = "Annuler",
    ["frenchCorrections.noSelection"] = "Sélectionnez au moins une ligne dans la grille.",
    ["frenchCorrections.appliedToCount"] = "Appliqué aux {count} ligne(s) sélectionnée(s).",
    ["frenchCorrections.option.frenchQuotes.label"] = "Guillemets droits « français »",
    ["frenchCorrections.option.frenchQuotes.hint"] = "Remplace les paires de guillemets droits \"...\" par des guillemets français « ... ».",
    ["frenchCorrections.option.ellipsisToThreeDots.label"] = "Points de suspension en 3 points",
    ["frenchCorrections.option.ellipsisToThreeDots.hint"] = "Remplace le caractère unique de points de suspension (…) par trois points (...).",
    ["frenchCorrections.option.trimSpacesAroundLineBreak.label"] = "Espaces autour du retour à la ligne (\\N)",
    ["frenchCorrections.option.trimSpacesAroundLineBreak.hint"] = "Retire les espaces qui traînent avant/après \\N, même s'il y en a plusieurs à la suite.",
    ["frenchCorrections.option.collapseDoublePunctuation.label"] = "Doubles ponctuations ?!/!?/??/!!",
    ["frenchCorrections.option.collapseDoublePunctuation.hint"] = "Remplace ?! !? ?? !! par un seul ? ou !. Ignoré sur les lignes acteur title/credits.",
    ["frenchCorrections.option.spaceBeforeExclamationQuestion.label"] = "Espace avant ? et !",
    ["frenchCorrections.option.spaceBeforeExclamationQuestion.hint"] = "Ajoute un espace avant tout ? ou ! qui n'en a pas déjà un. Ignoré sur les lignes acteur title/credits.",
    ["frenchCorrections.status.changed"] = "{count} ligne(s) modifiée(s).",
    ["frenchCorrections.status.unchanged"] = "Aucune ligne modifiée (déjà conforme).",
    ["frenchCorrections.apply"] = "Appliquer",
    ["editorPage.toast.overlapsSelected"] = "{count} ligne(s) en chevauchement sélectionnée(s).",
    ["editorPage.toast.noOverlaps"] = "Aucun chevauchement détecté.",
    ["editorPage.toast.minGapApplied"] = "{count} ligne(s) décalée(s) pour respecter l'espacement minimum.",
    ["editorPage.toast.noGapIssues"] = "Aucune ligne collée ou en chevauchement dans la sélection.",
  },
  ["en"] = {
    ["menu.tools.baguettisation"] = "Two-person dialogue alignment",
    ["menu.tools.alignTopCenter"] = "Align top-center (\\an8)",
    ["menu.tools.italicizeLine"] = "Italicize whole line",
    ["menu.tools.uppercase"] = "Uppercase (outside ASS tags)",
    ["menu.tools.stripTags"] = "Remove ASS tags",
    ["menu.tools.stripHonorifics"] = "Remove Japanese honorifics",
    ["menu.tools.sortChronological"] = "Reorder lines chronologically",
    ["menu.tools.flagBadDuration"] = "Flag lines with bad duration",
    ["menu.tools.detectOverlaps"] = "Detect overlaps",
    ["menu.tools.enforceMinGap"] = "Space out glued or overlapping lines (min. 4 frames)",
    ["menu.tools.frenchCorrections"] = "French syntax & CPS corrections",
    ["common.cancel"] = "Cancel",
    ["frenchCorrections.noSelection"] = "Select at least one line in the grid.",
    ["frenchCorrections.appliedToCount"] = "Applied to the {count} selected line(s).",
    ["frenchCorrections.option.frenchQuotes.label"] = "Straight quotes → French guillemets « »",
    ["frenchCorrections.option.frenchQuotes.hint"] = "Replaces pairs of straight quotes \"...\" with French guillemets « ... ».",
    ["frenchCorrections.option.ellipsisToThreeDots.label"] = "Ellipsis to three dots",
    ["frenchCorrections.option.ellipsisToThreeDots.hint"] = "Replaces the single ellipsis character (…) with three dots (...).",
    ["frenchCorrections.option.trimSpacesAroundLineBreak.label"] = "Spaces around line break (\\N)",
    ["frenchCorrections.option.trimSpacesAroundLineBreak.hint"] = "Removes stray spaces before/after \\N, even if there are several in a row.",
    ["frenchCorrections.option.collapseDoublePunctuation.label"] = "Double punctuation ?!/!?/??/!!",
    ["frenchCorrections.option.collapseDoublePunctuation.hint"] = "Replaces ?! !? ?? !! with a single ? or !. Ignored on title/credits actor lines.",
    ["frenchCorrections.option.spaceBeforeExclamationQuestion.label"] = "Space before ? and !",
    ["frenchCorrections.option.spaceBeforeExclamationQuestion.hint"] = "Adds a space before any ? or ! that doesn't already have one. Ignored on title/credits actor lines.",
    ["frenchCorrections.status.changed"] = "{count} line(s) changed.",
    ["frenchCorrections.status.unchanged"] = "No lines changed (already compliant).",
    ["frenchCorrections.apply"] = "Apply",
    ["editorPage.toast.overlapsSelected"] = "{count} overlapping line(s) selected.",
    ["editorPage.toast.noOverlaps"] = "No overlaps detected.",
    ["editorPage.toast.minGapApplied"] = "{count} line(s) shifted to respect the minimum gap.",
    ["editorPage.toast.noGapIssues"] = "No glued or overlapping lines in the selection.",
  },
  ["ja"] = {
    ["menu.tools.baguettisation"] = "2人の対話の整列",
    ["menu.tools.alignTopCenter"] = "上部中央揃え（\\an8）",
    ["menu.tools.italicizeLine"] = "行全体をイタリックにする",
    ["menu.tools.uppercase"] = "大文字化（ASSタグを除く）",
    ["menu.tools.stripTags"] = "ASSタグを削除",
    ["menu.tools.stripHonorifics"] = "日本語の敬称を削除",
    ["menu.tools.sortChronological"] = "時系列順に行を並べ替え",
    ["menu.tools.flagBadDuration"] = "長さが不適切な行を検出",
    ["menu.tools.detectOverlaps"] = "重なりを検出",
    ["menu.tools.enforceMinGap"] = "密着・重複した行を最小4フレーム間隔に広げる",
    ["menu.tools.frenchCorrections"] = "フランス語構文・CPS補正",
    ["common.cancel"] = "キャンセル",
    ["frenchCorrections.noSelection"] = "グリッドで少なくとも1行選択してください。",
    ["frenchCorrections.appliedToCount"] = "選択中の{count}行に適用しました。",
    ["frenchCorrections.option.frenchQuotes.label"] = "ストレート引用符 → フランス語ギュメ « »",
    ["frenchCorrections.option.frenchQuotes.hint"] = "ストレート引用符の組 \"...\" をフランス語ギュメ « ... » に置き換えます。",
    ["frenchCorrections.option.ellipsisToThreeDots.label"] = "三点リーダーを3つのドットに",
    ["frenchCorrections.option.ellipsisToThreeDots.hint"] = "三点リーダー1文字（…）を3つのドット（...）に置き換えます。",
    ["frenchCorrections.option.trimSpacesAroundLineBreak.label"] = "改行（\\N）前後のスペース",
    ["frenchCorrections.option.trimSpacesAroundLineBreak.hint"] = "\\N の前後に残った余分なスペースを、連続していても削除します。",
    ["frenchCorrections.option.collapseDoublePunctuation.label"] = "二重句読点 ?!／!?／??／!!",
    ["frenchCorrections.option.collapseDoublePunctuation.hint"] = "?! !? ?? !! を1つの ? または ! に置き換えます。話者がtitle/creditsの行では無視されます。",
    ["frenchCorrections.option.spaceBeforeExclamationQuestion.label"] = "? と ! の前にスペース",
    ["frenchCorrections.option.spaceBeforeExclamationQuestion.hint"] = "スペースがまだない ? または ! の前にスペースを追加します。話者がtitle/creditsの行では無視されます。",
    ["frenchCorrections.status.changed"] = "{count}行を変更しました。",
    ["frenchCorrections.status.unchanged"] = "変更された行はありません（すでに準拠しています）。",
    ["frenchCorrections.apply"] = "適用",
    ["editorPage.toast.overlapsSelected"] = "重なっている行を{count}件選択しました。",
    ["editorPage.toast.noOverlaps"] = "重なりは検出されませんでした。",
    ["editorPage.toast.minGapApplied"] = "{count}行を移動して最小間隔を確保しました。",
    ["editorPage.toast.noGapIssues"] = "選択範囲に密着・重複した行はありません。",
  },
  ["es"] = {
    ["menu.tools.baguettisation"] = "Alineación de diálogos entre dos personajes",
    ["menu.tools.alignTopCenter"] = "Alinear arriba al centro (\\an8)",
    ["menu.tools.italicizeLine"] = "Poner toda la línea en cursiva",
    ["menu.tools.uppercase"] = "Mayúsculas (fuera de las etiquetas ASS)",
    ["menu.tools.stripTags"] = "Eliminar etiquetas ASS",
    ["menu.tools.stripHonorifics"] = "Quitar honoríficos japoneses",
    ["menu.tools.sortChronological"] = "Reordenar las líneas cronológicamente",
    ["menu.tools.flagBadDuration"] = "Detectar líneas con duración incorrecta",
    ["menu.tools.detectOverlaps"] = "Detectar solapamientos",
    ["menu.tools.enforceMinGap"] = "Separar líneas pegadas o superpuestas (mín. 4 fotogramas)",
    ["menu.tools.frenchCorrections"] = "Sintaxis francesa y correcciones de CPS",
    ["common.cancel"] = "Cancelar",
    ["frenchCorrections.noSelection"] = "Selecciona al menos una línea en la cuadrícula.",
    ["frenchCorrections.appliedToCount"] = "Aplicado a la(s) {count} línea(s) seleccionada(s).",
    ["frenchCorrections.option.frenchQuotes.label"] = "Comillas rectas → comillas francesas « »",
    ["frenchCorrections.option.frenchQuotes.hint"] = "Sustituye los pares de comillas rectas \"...\" por comillas francesas « ... ».",
    ["frenchCorrections.option.ellipsisToThreeDots.label"] = "Puntos suspensivos en tres puntos",
    ["frenchCorrections.option.ellipsisToThreeDots.hint"] = "Sustituye el carácter único de puntos suspensivos (…) por tres puntos (...).",
    ["frenchCorrections.option.trimSpacesAroundLineBreak.label"] = "Espacios alrededor del salto de línea (\\N)",
    ["frenchCorrections.option.trimSpacesAroundLineBreak.hint"] = "Elimina los espacios sobrantes antes/después de \\N, incluso si hay varios seguidos.",
    ["frenchCorrections.option.collapseDoublePunctuation.label"] = "Puntuación doble ?!/!?/??/!!",
    ["frenchCorrections.option.collapseDoublePunctuation.hint"] = "Sustituye ?! !? ?? !! por un único ? o !. Se ignora en las líneas de personaje title/credits.",
    ["frenchCorrections.option.spaceBeforeExclamationQuestion.label"] = "Espacio antes de ? y !",
    ["frenchCorrections.option.spaceBeforeExclamationQuestion.hint"] = "Añade un espacio antes de cualquier ? o ! que aún no lo tenga. Se ignora en las líneas de personaje title/credits.",
    ["frenchCorrections.status.changed"] = "Se ha(n) modificado {count} línea(s).",
    ["frenchCorrections.status.unchanged"] = "No se ha modificado ninguna línea (ya cumplía las reglas).",
    ["frenchCorrections.apply"] = "Aplicar",
    ["editorPage.toast.overlapsSelected"] = "Se ha(n) seleccionado {count} línea(s) solapada(s).",
    ["editorPage.toast.noOverlaps"] = "No se han detectado solapamientos.",
    ["editorPage.toast.minGapApplied"] = "{count} línea(s) desplazada(s) para respetar el espacio mínimo.",
    ["editorPage.toast.noGapIssues"] = "No hay líneas pegadas ni superpuestas en la selección.",
  },
  ["pt"] = {
    ["menu.tools.baguettisation"] = "Alinhamento de diálogos entre dois personagens",
    ["menu.tools.alignTopCenter"] = "Alinhar ao centro superior (\\an8)",
    ["menu.tools.italicizeLine"] = "Colocar a linha toda em itálico",
    ["menu.tools.uppercase"] = "Maiúsculas (fora das etiquetas ASS)",
    ["menu.tools.stripTags"] = "Remover etiquetas ASS",
    ["menu.tools.stripHonorifics"] = "Remover honoríficos japoneses",
    ["menu.tools.sortChronological"] = "Reordenar as linhas cronologicamente",
    ["menu.tools.flagBadDuration"] = "Detetar linhas com duração incorreta",
    ["menu.tools.detectOverlaps"] = "Detetar sobreposições",
    ["menu.tools.enforceMinGap"] = "Separar linhas coladas ou sobrepostas (mín. 4 quadros)",
    ["menu.tools.frenchCorrections"] = "Sintaxe francesa e correções de CPS",
    ["common.cancel"] = "Cancelar",
    ["frenchCorrections.noSelection"] = "Seleciona pelo menos uma linha na grelha.",
    ["frenchCorrections.appliedToCount"] = "Aplicado à(s) {count} linha(s) selecionada(s).",
    ["frenchCorrections.option.frenchQuotes.label"] = "Aspas retas → aspas francesas « »",
    ["frenchCorrections.option.frenchQuotes.hint"] = "Substitui os pares de aspas retas \"...\" por aspas francesas « ... ».",
    ["frenchCorrections.option.ellipsisToThreeDots.label"] = "Reticências em três pontos",
    ["frenchCorrections.option.ellipsisToThreeDots.hint"] = "Substitui o carácter único de reticências (…) por três pontos (...).",
    ["frenchCorrections.option.trimSpacesAroundLineBreak.label"] = "Espaços à volta da quebra de linha (\\N)",
    ["frenchCorrections.option.trimSpacesAroundLineBreak.hint"] = "Remove os espaços a mais antes/depois de \\N, mesmo que haja vários seguidos.",
    ["frenchCorrections.option.collapseDoublePunctuation.label"] = "Pontuação dupla ?!/!?/??/!!",
    ["frenchCorrections.option.collapseDoublePunctuation.hint"] = "Substitui ?! !? ?? !! por um único ? ou !. Ignorado nas linhas de personagem title/credits.",
    ["frenchCorrections.option.spaceBeforeExclamationQuestion.label"] = "Espaço antes de ? e !",
    ["frenchCorrections.option.spaceBeforeExclamationQuestion.hint"] = "Adiciona um espaço antes de qualquer ? ou ! que ainda não o tenha. Ignorado nas linhas de personagem title/credits.",
    ["frenchCorrections.status.changed"] = "{count} linha(s) alterada(s).",
    ["frenchCorrections.status.unchanged"] = "Nenhuma linha alterada (já estava em conformidade).",
    ["frenchCorrections.apply"] = "Aplicar",
    ["editorPage.toast.overlapsSelected"] = "{count} linha(s) sobreposta(s) selecionada(s).",
    ["editorPage.toast.noOverlaps"] = "Não foi detetada nenhuma sobreposição.",
    ["editorPage.toast.minGapApplied"] = "{count} linha(s) deslocada(s) para respeitar o espaçamento mínimo.",
    ["editorPage.toast.noGapIssues"] = "Nenhuma linha colada ou sobreposta na seleção.",
  },
  ["it"] = {
    ["menu.tools.baguettisation"] = "Allineamento dei dialoghi tra due personaggi",
    ["menu.tools.alignTopCenter"] = "Allinea in alto al centro (\\an8)",
    ["menu.tools.italicizeLine"] = "Metti in corsivo tutta la riga",
    ["menu.tools.uppercase"] = "Maiuscolo (fuori dai tag ASS)",
    ["menu.tools.stripTags"] = "Rimuovi i tag ASS",
    ["menu.tools.stripHonorifics"] = "Rimuovi gli onorifici giapponesi",
    ["menu.tools.sortChronological"] = "Riordina le righe cronologicamente",
    ["menu.tools.flagBadDuration"] = "Rileva le righe con durata errata",
    ["menu.tools.detectOverlaps"] = "Rileva le sovrapposizioni",
    ["menu.tools.enforceMinGap"] = "Distanziare le righe attaccate o sovrapposte (min. 4 fotogrammi)",
    ["menu.tools.frenchCorrections"] = "Sintassi francese e correzioni CPS",
    ["common.cancel"] = "Annulla",
    ["frenchCorrections.noSelection"] = "Seleziona almeno una riga nella griglia.",
    ["frenchCorrections.appliedToCount"] = "Applicato a {count} riga/e selezionata/e.",
    ["frenchCorrections.option.frenchQuotes.label"] = "Virgolette dritte → virgolette francesi « »",
    ["frenchCorrections.option.frenchQuotes.hint"] = "Sostituisce le coppie di virgolette dritte \"...\" con le virgolette francesi « ... ».",
    ["frenchCorrections.option.ellipsisToThreeDots.label"] = "Puntini di sospensione in tre punti",
    ["frenchCorrections.option.ellipsisToThreeDots.hint"] = "Sostituisce il carattere unico dei puntini di sospensione (…) con tre punti (...).",
    ["frenchCorrections.option.trimSpacesAroundLineBreak.label"] = "Spazi intorno all’a capo (\\N)",
    ["frenchCorrections.option.trimSpacesAroundLineBreak.hint"] = "Rimuove gli spazi in eccesso prima/dopo \\N, anche se ce ne sono diversi consecutivi.",
    ["frenchCorrections.option.collapseDoublePunctuation.label"] = "Punteggiatura doppia ?!/!?/??/!!",
    ["frenchCorrections.option.collapseDoublePunctuation.hint"] = "Sostituisce ?! !? ?? !! con un singolo ? o !. Ignorato nelle righe personaggio title/credits.",
    ["frenchCorrections.option.spaceBeforeExclamationQuestion.label"] = "Spazio prima di ? e !",
    ["frenchCorrections.option.spaceBeforeExclamationQuestion.hint"] = "Aggiunge uno spazio prima di qualsiasi ? o ! che non ne abbia già uno. Ignorato nelle righe personaggio title/credits.",
    ["frenchCorrections.status.changed"] = "{count} riga/e modificata/e.",
    ["frenchCorrections.status.unchanged"] = "Nessuna riga modificata (già conforme).",
    ["frenchCorrections.apply"] = "Applica",
    ["editorPage.toast.overlapsSelected"] = "{count} riga/e sovrapposta/e selezionata/e.",
    ["editorPage.toast.noOverlaps"] = "Nessuna sovrapposizione rilevata.",
    ["editorPage.toast.minGapApplied"] = "{count} riga/e spostata/e per rispettare la distanza minima.",
    ["editorPage.toast.noGapIssues"] = "Nessuna riga attaccata o sovrapposta nella selezione.",
  },
  ["la"] = {
    ["menu.tools.baguettisation"] = "Ordinare Dialogos Duarum Personarum",
    ["menu.tools.alignTopCenter"] = "Ordinare Supra Medium (\\an8)",
    ["menu.tools.italicizeLine"] = "Totam Lineam in Cursivum Vertere",
    ["menu.tools.uppercase"] = "Litteras Maiusculas Facere (extra tabulas ASS)",
    ["menu.tools.stripTags"] = "Tabulas ASS Delere",
    ["menu.tools.stripHonorifics"] = "Honorifica Iaponica Removere",
    ["menu.tools.sortChronological"] = "Lineas Ordine Temporis Disponere",
    ["menu.tools.flagBadDuration"] = "Lineas Duratione Vitiosa Notare",
    ["menu.tools.detectOverlaps"] = "Superpositiones Detegere",
    ["menu.tools.enforceMinGap"] = "Versus adhaesos vel se tegentes disiungere (min. 4 fotogrammata)",
    ["menu.tools.frenchCorrections"] = "Syntaxis Gallica et Emendationes CPS",
    ["common.cancel"] = "Omittere",
    ["frenchCorrections.noSelection"] = "Saltem unam lineam in tabula elige.",
    ["frenchCorrections.appliedToCount"] = "Applicatum ad {count} linea(s) electa(s).",
    ["frenchCorrections.option.frenchQuotes.label"] = "Virgulae Rectae « Gallicae »",
    ["frenchCorrections.option.frenchQuotes.hint"] = "Paria virgularum rectarum \"...\" virgulis Gallicis « ... » substituit.",
    ["frenchCorrections.option.ellipsisToThreeDots.label"] = "Puncta Suspensiva in 3 Punctis",
    ["frenchCorrections.option.ellipsisToThreeDots.hint"] = "Signum unicum punctorum suspensivorum (…) tribus punctis (...) substituit.",
    ["frenchCorrections.option.trimSpacesAroundLineBreak.label"] = "Spatia circa Ruptionem Lineae (\\N)",
    ["frenchCorrections.option.trimSpacesAroundLineBreak.hint"] = "Spatia ante/post \\N remanentia removet, etiam si plura consecutiva sunt.",
    ["frenchCorrections.option.collapseDoublePunctuation.label"] = "Interpunctiones Duplices ?!/!?/??/!!",
    ["frenchCorrections.option.collapseDoublePunctuation.hint"] = "?! !? ?? !! unico ? vel ! substituit. In lineis personae title/credits ignoratur.",
    ["frenchCorrections.option.spaceBeforeExclamationQuestion.label"] = "Spatium ante ? et !",
    ["frenchCorrections.option.spaceBeforeExclamationQuestion.hint"] = "Spatium addit ante omne ? vel ! quod nondum id habet. In lineis personae title/credits ignoratur.",
    ["frenchCorrections.status.changed"] = "{count} linea(s) mutata(s).",
    ["frenchCorrections.status.unchanged"] = "Nulla linea mutata (iam conveniens).",
    ["frenchCorrections.apply"] = "Applicare",
    ["editorPage.toast.overlapsSelected"] = "{count} linea(s) superposita(s) electa(s).",
    ["editorPage.toast.noOverlaps"] = "Nulla superpositio detecta.",
    ["editorPage.toast.minGapApplied"] = "{count} versus mota/i ut spatium minimum servetur.",
    ["editorPage.toast.noGapIssues"] = "Nullus versus adhaesus vel se tegens in electione.",
  },
  ["ru"] = {
    ["menu.tools.baguettisation"] = "Выравнивание диалога между двумя персонажами",
    ["menu.tools.alignTopCenter"] = "Выровнять по центру сверху (\\an8)",
    ["menu.tools.italicizeLine"] = "Сделать всю строку курсивом",
    ["menu.tools.uppercase"] = "Прописные буквы (вне тегов ASS)",
    ["menu.tools.stripTags"] = "Удалить теги ASS",
    ["menu.tools.stripHonorifics"] = "Убрать японские суффиксы вежливости",
    ["menu.tools.sortChronological"] = "Упорядочить строки по времени",
    ["menu.tools.flagBadDuration"] = "Найти строки с некорректной длительностью",
    ["menu.tools.detectOverlaps"] = "Найти наложения",
    ["menu.tools.enforceMinGap"] = "Раздвинуть слипшиеся или пересекающиеся строки (мин. 4 кадра)",
    ["menu.tools.frenchCorrections"] = "Французский синтаксис и коррекция CPS",
    ["common.cancel"] = "Отмена",
    ["frenchCorrections.noSelection"] = "Выберите хотя бы одну строку в таблице.",
    ["frenchCorrections.appliedToCount"] = "Применено к выбранным строкам: {count}.",
    ["frenchCorrections.option.frenchQuotes.label"] = "Прямые кавычки « французские »",
    ["frenchCorrections.option.frenchQuotes.hint"] = "Заменяет пары прямых кавычек \"...\" на французские кавычки « ... ».",
    ["frenchCorrections.option.ellipsisToThreeDots.label"] = "Многоточие тремя точками",
    ["frenchCorrections.option.ellipsisToThreeDots.hint"] = "Заменяет единый символ многоточия (…) тремя точками (...).",
    ["frenchCorrections.option.trimSpacesAroundLineBreak.label"] = "Пробелы вокруг переноса строки (\\N)",
    ["frenchCorrections.option.trimSpacesAroundLineBreak.hint"] = "Убирает лишние пробелы до/после \\N, даже если их подряд несколько.",
    ["frenchCorrections.option.collapseDoublePunctuation.label"] = "Двойная пунктуация ?!/!?/??/!!",
    ["frenchCorrections.option.collapseDoublePunctuation.hint"] = "Заменяет ?! !? ?? !! одним знаком ? или !. Игнорируется в строках актёра title/credits.",
    ["frenchCorrections.option.spaceBeforeExclamationQuestion.label"] = "Пробел перед ? и !",
    ["frenchCorrections.option.spaceBeforeExclamationQuestion.hint"] = "Добавляет пробел перед любым ? или !, если его ещё нет. Игнорируется в строках актёра title/credits.",
    ["frenchCorrections.status.changed"] = "Изменено строк: {count}.",
    ["frenchCorrections.status.unchanged"] = "Ни одна строка не изменена (уже соответствует).",
    ["frenchCorrections.apply"] = "Применить",
    ["editorPage.toast.overlapsSelected"] = "Выделено строк с наложением: {count}.",
    ["editorPage.toast.noOverlaps"] = "Наложений не обнаружено.",
    ["editorPage.toast.minGapApplied"] = "{count} стр. сдвинуто для соблюдения минимального интервала.",
    ["editorPage.toast.noGapIssues"] = "В выделении нет слипшихся или пересекающихся строк.",
  },
  ["zh-Hans"] = {
    ["menu.tools.baguettisation"] = "双角色对话排版对齐",
    ["menu.tools.alignTopCenter"] = "顶部居中对齐 (\\an8)",
    ["menu.tools.italicizeLine"] = "整行设为斜体",
    ["menu.tools.uppercase"] = "转为大写（ASS 标签外）",
    ["menu.tools.stripTags"] = "删除 ASS 标签",
    ["menu.tools.stripHonorifics"] = "去除日语敬语后缀",
    ["menu.tools.sortChronological"] = "按时间顺序重新排列字幕行",
    ["menu.tools.flagBadDuration"] = "检测时长异常的字幕行",
    ["menu.tools.detectOverlaps"] = "检测重叠",
    ["menu.tools.enforceMinGap"] = "拉开粘连或重叠的行(最少4帧)",
    ["menu.tools.frenchCorrections"] = "法语语法与 CPS 校正",
    ["common.cancel"] = "取消",
    ["frenchCorrections.noSelection"] = "请在表格中至少选择一行。",
    ["frenchCorrections.appliedToCount"] = "已应用于所选的 {count} 行。",
    ["frenchCorrections.option.frenchQuotes.label"] = "直角引号 « 法式 »",
    ["frenchCorrections.option.frenchQuotes.hint"] = "将成对的直角引号 \"...\" 替换为法式引号 « ... »。",
    ["frenchCorrections.option.ellipsisToThreeDots.label"] = "省略号改为三个点",
    ["frenchCorrections.option.ellipsisToThreeDots.hint"] = "将单字符省略号 (…) 替换为三个点 (...)。",
    ["frenchCorrections.option.trimSpacesAroundLineBreak.label"] = "换行符 (\\N) 前后的空格",
    ["frenchCorrections.option.trimSpacesAroundLineBreak.hint"] = "删除 \\N 前后多余的空格，即使连续出现多个也会全部删除。",
    ["frenchCorrections.option.collapseDoublePunctuation.label"] = "重复标点 ?!/!?/??/!!",
    ["frenchCorrections.option.collapseDoublePunctuation.hint"] = "将 ?! !? ?? !! 替换为单个 ? 或 !。在角色为 title/credits 的行中忽略此项。",
    ["frenchCorrections.option.spaceBeforeExclamationQuestion.label"] = "? 和 ! 前的空格",
    ["frenchCorrections.option.spaceBeforeExclamationQuestion.hint"] = "为尚未带有空格的 ? 或 ! 添加空格。在角色为 title/credits 的行中忽略此项。",
    ["frenchCorrections.status.changed"] = "已修改 {count} 行。",
    ["frenchCorrections.status.unchanged"] = "没有字幕行被修改（已符合规范）。",
    ["frenchCorrections.apply"] = "应用",
    ["editorPage.toast.overlapsSelected"] = "已选中 {count} 行重叠字幕。",
    ["editorPage.toast.noOverlaps"] = "未检测到重叠。",
    ["editorPage.toast.minGapApplied"] = "已移动{count}行以保持最小间隔。",
    ["editorPage.toast.noGapIssues"] = "所选内容中没有粘连或重叠的行。",
  },
  ["zh-Hant"] = {
    ["menu.tools.baguettisation"] = "雙角色對話排版對齊",
    ["menu.tools.alignTopCenter"] = "對齊頂部置中 (\\an8)",
    ["menu.tools.italicizeLine"] = "整行設為斜體",
    ["menu.tools.uppercase"] = "轉為大寫（ASS 標籤外）",
    ["menu.tools.stripTags"] = "刪除 ASS 標籤",
    ["menu.tools.stripHonorifics"] = "移除日語敬語後綴",
    ["menu.tools.sortChronological"] = "依時間順序重新排列字幕行",
    ["menu.tools.flagBadDuration"] = "偵測時長異常的字幕行",
    ["menu.tools.detectOverlaps"] = "偵測重疊",
    ["menu.tools.enforceMinGap"] = "拉開黏連或重疊的行(最少4幀)",
    ["menu.tools.frenchCorrections"] = "法文語法與 CPS 校正",
    ["common.cancel"] = "取消",
    ["frenchCorrections.noSelection"] = "請在表格中至少選取一行。",
    ["frenchCorrections.appliedToCount"] = "已套用至選取的 {count} 行。",
    ["frenchCorrections.option.frenchQuotes.label"] = "直角引號 « 法式 »",
    ["frenchCorrections.option.frenchQuotes.hint"] = "將成對的直角引號 \"...\" 取代為法式引號 « ... »。",
    ["frenchCorrections.option.ellipsisToThreeDots.label"] = "刪節號改為三個點",
    ["frenchCorrections.option.ellipsisToThreeDots.hint"] = "將單一字元的刪節號 (…) 取代為三個點 (...)。",
    ["frenchCorrections.option.trimSpacesAroundLineBreak.label"] = "換行符號 (\\N) 前後的空格",
    ["frenchCorrections.option.trimSpacesAroundLineBreak.hint"] = "移除 \\N 前後多餘的空格，即使連續出現多個也會一併移除。",
    ["frenchCorrections.option.collapseDoublePunctuation.label"] = "重複標點 ?!/!?/??/!!",
    ["frenchCorrections.option.collapseDoublePunctuation.hint"] = "將 ?! !? ?? !! 取代為單一個 ? 或 !。角色為 title/credits 的行則忽略此項。",
    ["frenchCorrections.option.spaceBeforeExclamationQuestion.label"] = "? 與 ! 前的空格",
    ["frenchCorrections.option.spaceBeforeExclamationQuestion.hint"] = "為尚未加上空格的 ? 或 ! 補上空格。角色為 title/credits 的行則忽略此項。",
    ["frenchCorrections.status.changed"] = "已修改 {count} 行。",
    ["frenchCorrections.status.unchanged"] = "沒有任何字幕行被修改（已符合規範）。",
    ["frenchCorrections.apply"] = "套用",
    ["editorPage.toast.overlapsSelected"] = "已選取 {count} 行重疊字幕。",
    ["editorPage.toast.noOverlaps"] = "未偵測到重疊。",
    ["editorPage.toast.minGapApplied"] = "已移動{count}行以保持最小間隔。",
    ["editorPage.toast.noGapIssues"] = "所選內容中沒有黏連或重疊的行。",
  },
  ["ko"] = {
    ["menu.tools.baguettisation"] = "두 화자 대사 자동 정렬",
    ["menu.tools.alignTopCenter"] = "위쪽 가운데 정렬 (\\an8)",
    ["menu.tools.italicizeLine"] = "줄 전체를 기울임꼴로",
    ["menu.tools.uppercase"] = "대문자로 바꾸기 (ASS 태그 제외)",
    ["menu.tools.stripTags"] = "ASS 태그 삭제",
    ["menu.tools.stripHonorifics"] = "일본어 존칭 접미사 제거",
    ["menu.tools.sortChronological"] = "시간 순서대로 줄 재배열",
    ["menu.tools.flagBadDuration"] = "길이가 비정상적인 줄 찾기",
    ["menu.tools.detectOverlaps"] = "겹치는 구간 찾기",
    ["menu.tools.enforceMinGap"] = "붙거나 겹친 줄 간격 벌리기 (최소 4프레임)",
    ["menu.tools.frenchCorrections"] = "프랑스어 문법 및 CPS 교정",
    ["common.cancel"] = "취소",
    ["frenchCorrections.noSelection"] = "표에서 줄을 하나 이상 선택하세요.",
    ["frenchCorrections.appliedToCount"] = "선택한 {count}개 줄에 적용했습니다.",
    ["frenchCorrections.option.frenchQuotes.label"] = "직선 따옴표 « 프랑스식 »",
    ["frenchCorrections.option.frenchQuotes.hint"] = "직선 따옴표 쌍 \"...\"을 프랑스식 따옴표 « ... »로 바꿉니다.",
    ["frenchCorrections.option.ellipsisToThreeDots.label"] = "줄임표를 점 세 개로",
    ["frenchCorrections.option.ellipsisToThreeDots.hint"] = "한 글자 줄임표(…)를 점 세 개(...)로 바꿉니다.",
    ["frenchCorrections.option.trimSpacesAroundLineBreak.label"] = "줄바꿈 기호(\\N) 앞뒤 공백",
    ["frenchCorrections.option.trimSpacesAroundLineBreak.hint"] = "\\N 앞뒤에 남아 있는 공백을 제거합니다. 여러 개가 연이어 있어도 모두 제거됩니다.",
    ["frenchCorrections.option.collapseDoublePunctuation.label"] = "중복 문장 부호 ?!/!?/??/!!",
    ["frenchCorrections.option.collapseDoublePunctuation.hint"] = "?! !? ?? !!를 ? 또는 ! 하나로 바꿉니다. 화자가 title/credits인 줄에는 적용되지 않습니다.",
    ["frenchCorrections.option.spaceBeforeExclamationQuestion.label"] = "? 와 ! 앞의 공백",
    ["frenchCorrections.option.spaceBeforeExclamationQuestion.hint"] = "아직 공백이 없는 ? 또는 ! 앞에 공백을 추가합니다. 화자가 title/credits인 줄에는 적용되지 않습니다.",
    ["frenchCorrections.status.changed"] = "{count}개 줄을 수정했습니다.",
    ["frenchCorrections.status.unchanged"] = "수정된 줄이 없습니다 (이미 규정에 맞음).",
    ["frenchCorrections.apply"] = "적용",
    ["editorPage.toast.overlapsSelected"] = "겹치는 줄 {count}개를 선택했습니다.",
    ["editorPage.toast.noOverlaps"] = "겹치는 구간이 없습니다.",
    ["editorPage.toast.minGapApplied"] = "최소 간격을 위해 {count}개 줄을 이동했습니다.",
    ["editorPage.toast.noGapIssues"] = "선택 항목에 붙거나 겹친 줄이 없습니다.",
  },
  ["hi"] = {
    ["menu.tools.baguettisation"] = "दो पात्रों के बीच संवाद संरेखण",
    ["menu.tools.alignTopCenter"] = "ऊपर केंद्र में संरेखित करें (\\an8)",
    ["menu.tools.italicizeLine"] = "पूरी पंक्ति को इटैलिक करें",
    ["menu.tools.uppercase"] = "बड़े अक्षर (ASS टैग को छोड़कर)",
    ["menu.tools.stripTags"] = "ASS टैग हटाएं",
    ["menu.tools.stripHonorifics"] = "जापानी सम्मानसूचक शब्द हटाएं",
    ["menu.tools.sortChronological"] = "पंक्तियों को कालानुक्रमिक क्रम में व्यवस्थित करें",
    ["menu.tools.flagBadDuration"] = "गलत अवधि वाली पंक्तियों का पता लगाएं",
    ["menu.tools.detectOverlaps"] = "ओवरलैप का पता लगाएं",
    ["menu.tools.enforceMinGap"] = "चिपकी या ओवरलैप हुई पंक्तियों के बीच जगह बनाएं (न्यूनतम 4 फ़्रेम)",
    ["menu.tools.frenchCorrections"] = "फ्रेंच वाक्य-विन्यास और CPS सुधार",
    ["common.cancel"] = "रद्द करें",
    ["frenchCorrections.noSelection"] = "ग्रिड में कम से कम एक पंक्ति चुनें।",
    ["frenchCorrections.appliedToCount"] = "चयनित {count} पंक्ति(यों) पर लागू किया गया।",
    ["frenchCorrections.option.frenchQuotes.label"] = "सीधे उद्धरण चिह्न « फ्रेंच »",
    ["frenchCorrections.option.frenchQuotes.hint"] = "सीधे उद्धरण चिह्न जोड़ों \"...\" को फ्रेंच उद्धरण चिह्नों « ... » से बदलता है।",
    ["frenchCorrections.option.ellipsisToThreeDots.label"] = "दीर्घवृत्त को 3 बिंदुओं में बदलें",
    ["frenchCorrections.option.ellipsisToThreeDots.hint"] = "एकल दीर्घवृत्त वर्ण (…) को तीन बिंदुओं (...) से बदलता है।",
    ["frenchCorrections.option.trimSpacesAroundLineBreak.label"] = "लाइन ब्रेक (\\N) के आसपास रिक्त स्थान",
    ["frenchCorrections.option.trimSpacesAroundLineBreak.hint"] = "\\N से पहले/बाद के अतिरिक्त रिक्त स्थान हटाता है, भले ही कई हों।",
    ["frenchCorrections.option.collapseDoublePunctuation.label"] = "दोहरे विराम चिह्न ?!/!?/??/!!",
    ["frenchCorrections.option.collapseDoublePunctuation.hint"] = "?! !? ?? !! को एकल ? या ! से बदलता है। title/credits पात्र वाली पंक्तियों पर लागू नहीं होता।",
    ["frenchCorrections.option.spaceBeforeExclamationQuestion.label"] = "? और ! से पहले रिक्त स्थान",
    ["frenchCorrections.option.spaceBeforeExclamationQuestion.hint"] = "बिना रिक्त स्थान वाले किसी भी ? या ! से पहले एक रिक्त स्थान जोड़ता है। title/credits पात्र वाली पंक्तियों पर लागू नहीं होता।",
    ["frenchCorrections.status.changed"] = "{count} पंक्ति(याँ) संपादित की गईं।",
    ["frenchCorrections.status.unchanged"] = "कोई पंक्ति संपादित नहीं हुई (पहले से ही सही)।",
    ["frenchCorrections.apply"] = "लागू करें",
    ["editorPage.toast.overlapsSelected"] = "{count} ओवरलैपिंग पंक्ति(याँ) चुनी गईं।",
    ["editorPage.toast.noOverlaps"] = "कोई ओवरलैप नहीं मिला।",
    ["editorPage.toast.minGapApplied"] = "न्यूनतम अंतर बनाए रखने के लिए {count} पंक्ति(याँ) स्थानांतरित की गईं।",
    ["editorPage.toast.noGapIssues"] = "चयन में कोई चिपकी या ओवरलैप हुई पंक्ति नहीं है।",
  },
  ["de"] = {
    ["menu.tools.baguettisation"] = "Zweipersonen-Dialogausrichtung",
    ["menu.tools.alignTopCenter"] = "Oben zentriert ausrichten (\\an8)",
    ["menu.tools.italicizeLine"] = "Gesamte Zeile kursiv setzen",
    ["menu.tools.uppercase"] = "Großbuchstaben (außerhalb von ASS-Tags)",
    ["menu.tools.stripTags"] = "ASS-Tags entfernen",
    ["menu.tools.stripHonorifics"] = "Japanische Honorativpartikel entfernen",
    ["menu.tools.sortChronological"] = "Zeilen chronologisch neu ordnen",
    ["menu.tools.flagBadDuration"] = "Zeilen mit fehlerhafter Dauer erkennen",
    ["menu.tools.detectOverlaps"] = "Überlappungen erkennen",
    ["menu.tools.enforceMinGap"] = "Verklebte oder überlappende Zeilen trennen (min. 4 Frames)",
    ["menu.tools.frenchCorrections"] = "Französische Syntax und CPS-Korrekturen",
    ["common.cancel"] = "Abbrechen",
    ["frenchCorrections.noSelection"] = "Wählen Sie mindestens eine Zeile in der Tabelle aus.",
    ["frenchCorrections.appliedToCount"] = "Auf {count} ausgewählte Zeile(n) angewendet.",
    ["frenchCorrections.option.frenchQuotes.label"] = "Gerade Anführungszeichen „französisch\"",
    ["frenchCorrections.option.frenchQuotes.hint"] = "Ersetzt Paare gerader Anführungszeichen \"...\" durch französische Anführungszeichen « ... ».",
    ["frenchCorrections.option.ellipsisToThreeDots.label"] = "Auslassungspunkte als 3 Punkte",
    ["frenchCorrections.option.ellipsisToThreeDots.hint"] = "Ersetzt das einzelne Auslassungszeichen (…) durch drei Punkte (...).",
    ["frenchCorrections.option.trimSpacesAroundLineBreak.label"] = "Leerzeichen um Zeilenumbruch (\\N)",
    ["frenchCorrections.option.trimSpacesAroundLineBreak.hint"] = "Entfernt überzählige Leerzeichen vor/nach \\N, auch bei mehreren aufeinanderfolgenden.",
    ["frenchCorrections.option.collapseDoublePunctuation.label"] = "Doppelte Satzzeichen ?!/!?/??/!!",
    ["frenchCorrections.option.collapseDoublePunctuation.hint"] = "Ersetzt ?! !? ?? !! durch ein einzelnes ? oder !. Wird bei Sprecherzeilen title/credits ignoriert.",
    ["frenchCorrections.option.spaceBeforeExclamationQuestion.label"] = "Leerzeichen vor ? und !",
    ["frenchCorrections.option.spaceBeforeExclamationQuestion.hint"] = "Fügt vor jedem ? oder ! ohne vorhandenes Leerzeichen eines hinzu. Wird bei Sprecherzeilen title/credits ignoriert.",
    ["frenchCorrections.status.changed"] = "{count} Zeile(n) geändert.",
    ["frenchCorrections.status.unchanged"] = "Keine Zeile geändert (bereits konform).",
    ["frenchCorrections.apply"] = "Anwenden",
    ["editorPage.toast.overlapsSelected"] = "{count} überlappende Zeile(n) ausgewählt.",
    ["editorPage.toast.noOverlaps"] = "Keine Überlappung erkannt.",
    ["editorPage.toast.minGapApplied"] = "{count} Zeile(n) verschoben, um den Mindestabstand einzuhalten.",
    ["editorPage.toast.noGapIssues"] = "Keine verklebten oder überlappenden Zeilen in der Auswahl.",
  },
  ["pl"] = {
    ["menu.tools.baguettisation"] = "Wyrównanie dialogu między dwiema postaciami",
    ["menu.tools.alignTopCenter"] = "Wyrównaj do góry, na środku (\\an8)",
    ["menu.tools.italicizeLine"] = "Ustaw kursywę dla całej linii",
    ["menu.tools.uppercase"] = "Wielkie litery (poza tagami ASS)",
    ["menu.tools.stripTags"] = "Usuń tagi ASS",
    ["menu.tools.stripHonorifics"] = "Usuń japońskie honoryfikatywy",
    ["menu.tools.sortChronological"] = "Uporządkuj linie chronologicznie",
    ["menu.tools.flagBadDuration"] = "Wykryj linie z błędnym czasem trwania",
    ["menu.tools.detectOverlaps"] = "Wykryj nakładające się linie",
    ["menu.tools.enforceMinGap"] = "Rozsuń sklejone lub nakładające się linie (min. 4 klatki)",
    ["menu.tools.frenchCorrections"] = "Składnia francuska i korekty CPS",
    ["common.cancel"] = "Anuluj",
    ["frenchCorrections.noSelection"] = "Zaznacz co najmniej jedną linię w tabeli.",
    ["frenchCorrections.appliedToCount"] = "Zastosowano do {count} zaznaczonej/zaznaczonych linii.",
    ["frenchCorrections.option.frenchQuotes.label"] = "Cudzysłowy proste na „francuskie”",
    ["frenchCorrections.option.frenchQuotes.hint"] = "Zamienia pary cudzysłowów prostych \"...\" na cudzysłowy francuskie « ... ».",
    ["frenchCorrections.option.ellipsisToThreeDots.label"] = "Wielokropek jako 3 kropki",
    ["frenchCorrections.option.ellipsisToThreeDots.hint"] = "Zamienia pojedynczy znak wielokropka (…) na trzy kropki (...).",
    ["frenchCorrections.option.trimSpacesAroundLineBreak.label"] = "Spacje wokół podziału linii (\\N)",
    ["frenchCorrections.option.trimSpacesAroundLineBreak.hint"] = "Usuwa zbędne spacje przed/po \\N, nawet gdy występuje ich kilka pod rząd.",
    ["frenchCorrections.option.collapseDoublePunctuation.label"] = "Podwójne znaki interpunkcyjne ?!/!?/??/!!",
    ["frenchCorrections.option.collapseDoublePunctuation.hint"] = "Zamienia ?! !? ?? !! na pojedynczy znak ? lub !. Pomijane w liniach aktora title/credits.",
    ["frenchCorrections.option.spaceBeforeExclamationQuestion.label"] = "Spacja przed ? i !",
    ["frenchCorrections.option.spaceBeforeExclamationQuestion.hint"] = "Dodaje spację przed każdym znakiem ? lub !, który jej jeszcze nie ma. Pomijane w liniach aktora title/credits.",
    ["frenchCorrections.status.changed"] = "Zmieniono {count} linię/linii.",
    ["frenchCorrections.status.unchanged"] = "Żadna linia nie została zmieniona (już zgodna).",
    ["frenchCorrections.apply"] = "Zastosuj",
    ["editorPage.toast.overlapsSelected"] = "Zaznaczono {count} nakładającą(-e) się linię/linie.",
    ["editorPage.toast.noOverlaps"] = "Nie wykryto nakładania się linii.",
    ["editorPage.toast.minGapApplied"] = "Przesunięto {count} linię(-e), aby zachować minimalny odstęp.",
    ["editorPage.toast.noGapIssues"] = "Brak sklejonych lub nakładających się linii w zaznaczeniu.",
  },
  ["nl"] = {
    ["menu.tools.baguettisation"] = "Uitlijning van dialogen tussen twee personages",
    ["menu.tools.alignTopCenter"] = "Bovenaan gecentreerd uitlijnen (\\an8)",
    ["menu.tools.italicizeLine"] = "Hele regel cursief maken",
    ["menu.tools.uppercase"] = "Hoofdletters (buiten ASS-tags)",
    ["menu.tools.stripTags"] = "ASS-tags verwijderen",
    ["menu.tools.stripHonorifics"] = "Japanse eretitels verwijderen",
    ["menu.tools.sortChronological"] = "Regels chronologisch ordenen",
    ["menu.tools.flagBadDuration"] = "Regels met foutieve duur detecteren",
    ["menu.tools.detectOverlaps"] = "Overlappingen detecteren",
    ["menu.tools.enforceMinGap"] = "Aan elkaar plakkende of overlappende regels uit elkaar zetten (min. 4 frames)",
    ["menu.tools.frenchCorrections"] = "Franse syntaxis en CPS-correcties",
    ["common.cancel"] = "Annuleren",
    ["frenchCorrections.noSelection"] = "Selecteer minstens één regel in de tabel.",
    ["frenchCorrections.appliedToCount"] = "Toegepast op {count} geselecteerde regel(s).",
    ["frenchCorrections.option.frenchQuotes.label"] = "Rechte aanhalingstekens naar \"Franse\"",
    ["frenchCorrections.option.frenchQuotes.hint"] = "Vervangt paren rechte aanhalingstekens \"...\" door Franse aanhalingstekens « ... ».",
    ["frenchCorrections.option.ellipsisToThreeDots.label"] = "Beletselteken als 3 punten",
    ["frenchCorrections.option.ellipsisToThreeDots.hint"] = "Vervangt het enkele beletselteken (…) door drie punten (...).",
    ["frenchCorrections.option.trimSpacesAroundLineBreak.label"] = "Spaties rond regeleinde (\\N)",
    ["frenchCorrections.option.trimSpacesAroundLineBreak.hint"] = "Verwijdert overtollige spaties voor/na \\N, zelfs bij meerdere opeenvolgende.",
    ["frenchCorrections.option.collapseDoublePunctuation.label"] = "Dubbele leestekens ?!/!?/??/!!",
    ["frenchCorrections.option.collapseDoublePunctuation.hint"] = "Vervangt ?! !? ?? !! door één enkele ? of !. Wordt genegeerd op acteurregels title/credits.",
    ["frenchCorrections.option.spaceBeforeExclamationQuestion.label"] = "Spatie voor ? en !",
    ["frenchCorrections.option.spaceBeforeExclamationQuestion.hint"] = "Voegt een spatie toe voor elke ? of ! die er nog geen heeft. Wordt genegeerd op acteurregels title/credits.",
    ["frenchCorrections.status.changed"] = "{count} regel(s) gewijzigd.",
    ["frenchCorrections.status.unchanged"] = "Geen enkele regel gewijzigd (al conform).",
    ["frenchCorrections.apply"] = "Toepassen",
    ["editorPage.toast.overlapsSelected"] = "{count} overlappende regel(s) geselecteerd.",
    ["editorPage.toast.noOverlaps"] = "Geen overlapping gedetecteerd.",
    ["editorPage.toast.minGapApplied"] = "{count} regel(s) verschoven om de minimale afstand te respecteren.",
    ["editorPage.toast.noGapIssues"] = "Geen aan elkaar plakkende of overlappende regels in de selectie.",
  },
  ["th"] = {
    ["menu.tools.baguettisation"] = "จัดเรียงบทสนทนาระหว่างสองตัวละคร",
    ["menu.tools.alignTopCenter"] = "จัดกึ่งกลางด้านบน (\\an8)",
    ["menu.tools.italicizeLine"] = "ทำตัวเอียงทั้งบรรทัด",
    ["menu.tools.uppercase"] = "ตัวพิมพ์ใหญ่ (ไม่รวมแท็ก ASS)",
    ["menu.tools.stripTags"] = "ลบแท็ก ASS",
    ["menu.tools.stripHonorifics"] = "ลบคำยกย่องภาษาญี่ปุ่น",
    ["menu.tools.sortChronological"] = "เรียงบรรทัดตามลำดับเวลา",
    ["menu.tools.flagBadDuration"] = "ตรวจหาบรรทัดที่มีระยะเวลาผิดปกติ",
    ["menu.tools.detectOverlaps"] = "ตรวจหาการซ้อนทับ",
    ["menu.tools.enforceMinGap"] = "เว้นระยะบรรทัดที่ติดกันหรือซ้อนทับ (ขั้นต่ำ 4 เฟรม)",
    ["menu.tools.frenchCorrections"] = "ไวยากรณ์ภาษาฝรั่งเศสและการแก้ไข CPS",
    ["common.cancel"] = "ยกเลิก",
    ["frenchCorrections.noSelection"] = "เลือกอย่างน้อยหนึ่งบรรทัดในตาราง",
    ["frenchCorrections.appliedToCount"] = "ใช้กับ {count} บรรทัดที่เลือกแล้ว",
    ["frenchCorrections.option.frenchQuotes.label"] = "เครื่องหมายคำพูดตรง « แบบฝรั่งเศส »",
    ["frenchCorrections.option.frenchQuotes.hint"] = "แทนที่คู่เครื่องหมายคำพูดตรง \"...\" ด้วยเครื่องหมายคำพูดแบบฝรั่งเศส « ... »",
    ["frenchCorrections.option.ellipsisToThreeDots.label"] = "จุดไข่ปลาเป็น 3 จุด",
    ["frenchCorrections.option.ellipsisToThreeDots.hint"] = "แทนที่อักขระจุดไข่ปลาตัวเดียว (…) ด้วยจุดสามจุด (...)",
    ["frenchCorrections.option.trimSpacesAroundLineBreak.label"] = "ช่องว่างรอบการขึ้นบรรทัดใหม่ (\\N)",
    ["frenchCorrections.option.trimSpacesAroundLineBreak.hint"] = "ลบช่องว่างที่ค้างอยู่ก่อน/หลัง \\N แม้จะมีหลายช่องว่างติดกัน",
    ["frenchCorrections.option.collapseDoublePunctuation.label"] = "เครื่องหมายวรรคตอนซ้ำ ?!/!?/??/!!",
    ["frenchCorrections.option.collapseDoublePunctuation.hint"] = "แทนที่ ?! !? ?? !! ด้วยเครื่องหมาย ? หรือ ! เดียว ไม่ใช้กับบรรทัดตัวละคร title/credits",
    ["frenchCorrections.option.spaceBeforeExclamationQuestion.label"] = "เว้นวรรคก่อน ? และ !",
    ["frenchCorrections.option.spaceBeforeExclamationQuestion.hint"] = "เพิ่มช่องว่างก่อนเครื่องหมาย ? หรือ ! ที่ยังไม่มีช่องว่างนำหน้า ไม่ใช้กับบรรทัดตัวละคร title/credits",
    ["frenchCorrections.status.changed"] = "{count} บรรทัดถูกแก้ไขแล้ว",
    ["frenchCorrections.status.unchanged"] = "ไม่มีบรรทัดใดถูกแก้ไข (ถูกต้องอยู่แล้ว)",
    ["frenchCorrections.apply"] = "นำไปใช้",
    ["editorPage.toast.overlapsSelected"] = "เลือกบรรทัดที่ซ้อนทับแล้ว {count} บรรทัด",
    ["editorPage.toast.noOverlaps"] = "ไม่พบการซ้อนทับ",
    ["editorPage.toast.minGapApplied"] = "ย้าย {count} บรรทัดเพื่อรักษาระยะห่างขั้นต่ำ",
    ["editorPage.toast.noGapIssues"] = "ไม่มีบรรทัดที่ติดกันหรือซ้อนทับในส่วนที่เลือก",
  },
  ["vi"] = {
    ["menu.tools.baguettisation"] = "Căn chỉnh hội thoại giữa hai nhân vật",
    ["menu.tools.alignTopCenter"] = "Căn giữa trên cùng (\\an8)",
    ["menu.tools.italicizeLine"] = "In nghiêng toàn bộ dòng",
    ["menu.tools.uppercase"] = "Chữ hoa (ngoài thẻ ASS)",
    ["menu.tools.stripTags"] = "Xóa thẻ ASS",
    ["menu.tools.stripHonorifics"] = "Xóa kính ngữ tiếng Nhật",
    ["menu.tools.sortChronological"] = "Sắp xếp dòng theo thứ tự thời gian",
    ["menu.tools.flagBadDuration"] = "Phát hiện dòng có thời lượng lỗi",
    ["menu.tools.detectOverlaps"] = "Phát hiện chồng lấn",
    ["menu.tools.enforceMinGap"] = "Giãn cách các dòng dính hoặc chồng lấn (tối thiểu 4 khung hình)",
    ["menu.tools.frenchCorrections"] = "Cú pháp tiếng Pháp và sửa CPS",
    ["common.cancel"] = "Hủy",
    ["frenchCorrections.noSelection"] = "Hãy chọn ít nhất một dòng trong bảng.",
    ["frenchCorrections.appliedToCount"] = "Đã áp dụng cho {count} dòng đã chọn.",
    ["frenchCorrections.option.frenchQuotes.label"] = "Dấu ngoặc kép thẳng thành « kiểu Pháp »",
    ["frenchCorrections.option.frenchQuotes.hint"] = "Thay thế các cặp dấu ngoặc kép thẳng \"...\" bằng dấu ngoặc kép kiểu Pháp « ... ».",
    ["frenchCorrections.option.ellipsisToThreeDots.label"] = "Dấu chấm lửng thành 3 dấu chấm",
    ["frenchCorrections.option.ellipsisToThreeDots.hint"] = "Thay thế ký tự chấm lửng đơn (…) bằng ba dấu chấm (...).",
    ["frenchCorrections.option.trimSpacesAroundLineBreak.label"] = "Khoảng trắng quanh dấu xuống dòng (\\N)",
    ["frenchCorrections.option.trimSpacesAroundLineBreak.hint"] = "Xóa khoảng trắng thừa trước/sau \\N, kể cả khi có nhiều khoảng trắng liên tiếp.",
    ["frenchCorrections.option.collapseDoublePunctuation.label"] = "Dấu câu kép ?!/!?/??/!!",
    ["frenchCorrections.option.collapseDoublePunctuation.hint"] = "Thay thế ?! !? ?? !! bằng một dấu ? hoặc ! duy nhất. Bỏ qua trên dòng diễn viên title/credits.",
    ["frenchCorrections.option.spaceBeforeExclamationQuestion.label"] = "Khoảng trắng trước ? và !",
    ["frenchCorrections.option.spaceBeforeExclamationQuestion.hint"] = "Thêm khoảng trắng trước mỗi dấu ? hoặc ! chưa có sẵn. Bỏ qua trên dòng diễn viên title/credits.",
    ["frenchCorrections.status.changed"] = "Đã sửa {count} dòng.",
    ["frenchCorrections.status.unchanged"] = "Không có dòng nào được sửa (đã đúng chuẩn).",
    ["frenchCorrections.apply"] = "Áp dụng",
    ["editorPage.toast.overlapsSelected"] = "Đã chọn {count} dòng chồng lấn.",
    ["editorPage.toast.noOverlaps"] = "Không phát hiện chồng lấn nào.",
    ["editorPage.toast.minGapApplied"] = "Đã dịch chuyển {count} dòng để đảm bảo khoảng cách tối thiểu.",
    ["editorPage.toast.noGapIssues"] = "Không có dòng nào dính hoặc chồng lấn trong lựa chọn.",
  },
  ["cs"] = {
    ["menu.tools.baguettisation"] = "Baguettisace",
    ["menu.tools.alignTopCenter"] = "Zarovnat nahoru na střed (\\an8)",
    ["menu.tools.italicizeLine"] = "Kurzíva pro celý řádek",
    ["menu.tools.uppercase"] = "Velká písmena (mimo značky ASS)",
    ["menu.tools.stripTags"] = "Odstranit značky ASS",
    ["menu.tools.stripHonorifics"] = "Odstranit japonské honorifikace",
    ["menu.tools.sortChronological"] = "Seřadit řádky chronologicky",
    ["menu.tools.flagBadDuration"] = "Zjistit řádky s vadnou délkou",
    ["menu.tools.detectOverlaps"] = "Zjistit překryvy",
    ["menu.tools.enforceMinGap"] = "Oddálit slepené nebo překrývající se řádky (min. 4 snímky)",
    ["menu.tools.frenchCorrections"] = "Francouzská syntaxe a opravy CPS",
    ["common.cancel"] = "Zrušit",
    ["frenchCorrections.noSelection"] = "Vyberte v mřížce alespoň jeden řádek.",
    ["frenchCorrections.appliedToCount"] = "Použito na {count} vybraných řádků.",
    ["frenchCorrections.option.frenchQuotes.label"] = "Rovné uvozovky „francouzsky“",
    ["frenchCorrections.option.frenchQuotes.hint"] = "Nahradí páry rovných uvozovek \"...\" francouzskými uvozovkami « ... ».",
    ["frenchCorrections.option.ellipsisToThreeDots.label"] = "Výpustka jako tři tečky",
    ["frenchCorrections.option.ellipsisToThreeDots.hint"] = "Nahradí jeden znak výpustky (…) třemi tečkami (...).",
    ["frenchCorrections.option.trimSpacesAroundLineBreak.label"] = "Mezery okolo zalomení řádku (\\N)",
    ["frenchCorrections.option.trimSpacesAroundLineBreak.hint"] = "Odstraní mezery, které přebývají před/za \\N, i pokud jich je za sebou víc.",
    ["frenchCorrections.option.collapseDoublePunctuation.label"] = "Dvojitá interpunkce ?!/!?/??/!!",
    ["frenchCorrections.option.collapseDoublePunctuation.hint"] = "Nahradí ?! !? ?? !! jediným ? nebo !. Ignorováno u řádků s hercem title/credits.",
    ["frenchCorrections.option.spaceBeforeExclamationQuestion.label"] = "Mezera před ? a !",
    ["frenchCorrections.option.spaceBeforeExclamationQuestion.hint"] = "Přidá mezeru před každé ? nebo !, které ji ještě nemá. Ignorováno u řádků s hercem title/credits.",
    ["frenchCorrections.status.changed"] = "Změněno {count} řádků.",
    ["frenchCorrections.status.unchanged"] = "Žádný řádek nebyl změněn (již vyhovuje).",
    ["frenchCorrections.apply"] = "Použít",
    ["editorPage.toast.overlapsSelected"] = "Vybráno {count} překrývajících se řádků.",
    ["editorPage.toast.noOverlaps"] = "Nebyl zjištěn žádný překryv.",
    ["editorPage.toast.minGapApplied"] = "Posunuto {count} řádek(ů), aby byla dodržena minimální mezera.",
    ["editorPage.toast.noGapIssues"] = "Ve výběru nejsou žádné slepené ani překrývající se řádky.",
  },
  ["sh"] = {
    ["menu.tools.baguettisation"] = "Bagetizacija",
    ["menu.tools.alignTopCenter"] = "Poravnaj gore na sredini (\\an8)",
    ["menu.tools.italicizeLine"] = "Kurziv za ceo red",
    ["menu.tools.uppercase"] = "Velika slova (osim ASS oznaka)",
    ["menu.tools.stripTags"] = "Ukloni ASS oznake",
    ["menu.tools.stripHonorifics"] = "Ukloni japanske počasne titule",
    ["menu.tools.sortChronological"] = "Sortiraj redove hronološki",
    ["menu.tools.flagBadDuration"] = "Otkrij redove sa lošim trajanjem",
    ["menu.tools.detectOverlaps"] = "Otkrij preklapanja",
    ["menu.tools.enforceMinGap"] = "Razdvoji zalepljene ili preklapajuće linije (min. 4 kadra)",
    ["menu.tools.frenchCorrections"] = "Francuska sintaksa i CPS ispravke",
    ["common.cancel"] = "Otkaži",
    ["frenchCorrections.noSelection"] = "Izaberite bar jedan red u mreži.",
    ["frenchCorrections.appliedToCount"] = "Primenjeno na {count} izabranih redova.",
    ["frenchCorrections.option.frenchQuotes.label"] = "Pravi navodnici u „francuske“",
    ["frenchCorrections.option.frenchQuotes.hint"] = "Zamenjuje parove pravih navodnika \"...\" francuskim navodnicima « ... ».",
    ["frenchCorrections.option.ellipsisToThreeDots.label"] = "Trotačka kao tri tačke",
    ["frenchCorrections.option.ellipsisToThreeDots.hint"] = "Zamenjuje jedinstveni znak trotačke (…) sa tri tačke (...).",
    ["frenchCorrections.option.trimSpacesAroundLineBreak.label"] = "Razmaci oko preloma reda (\\N)",
    ["frenchCorrections.option.trimSpacesAroundLineBreak.hint"] = "Uklanja razmake koji ostaju pre/posle \\N, čak i ako ih ima više zaredom.",
    ["frenchCorrections.option.collapseDoublePunctuation.label"] = "Dvostruka interpunkcija ?!/!?/??/!!",
    ["frenchCorrections.option.collapseDoublePunctuation.hint"] = "Zamenjuje ?! !? ?? !! jednim znakom ? ili !. Ignorisano na redovima sa glumcem title/credits.",
    ["frenchCorrections.option.spaceBeforeExclamationQuestion.label"] = "Razmak pre ? i !",
    ["frenchCorrections.option.spaceBeforeExclamationQuestion.hint"] = "Dodaje razmak pre svakog ? ili ! koje ga još nema. Ignorisano na redovima sa glumcem title/credits.",
    ["frenchCorrections.status.changed"] = "Izmenjeno {count} redova.",
    ["frenchCorrections.status.unchanged"] = "Nijedan red nije izmenjen (već usklađen).",
    ["frenchCorrections.apply"] = "Primeni",
    ["editorPage.toast.overlapsSelected"] = "Izabrano {count} preklapajućih redova.",
    ["editorPage.toast.noOverlaps"] = "Nije otkriveno nijedno preklapanje.",
    ["editorPage.toast.minGapApplied"] = "Pomereno {count} linija radi minimalnog razmaka.",
    ["editorPage.toast.noGapIssues"] = "Nema zalepljenih ili preklapajućih linija u izboru.",
  },
  ["hu"] = {
    ["menu.tools.baguettisation"] = "Baguettizálás",
    ["menu.tools.alignTopCenter"] = "Igazítás felülre, középre (\\an8)",
    ["menu.tools.italicizeLine"] = "Teljes sor dőltté tétele",
    ["menu.tools.uppercase"] = "Nagybetűk (ASS-címkéken kívül)",
    ["menu.tools.stripTags"] = "ASS-címkék eltávolítása",
    ["menu.tools.stripHonorifics"] = "Japán megszólítások eltávolítása",
    ["menu.tools.sortChronological"] = "Sorok rendezése időrendben",
    ["menu.tools.flagBadDuration"] = "Hibás időtartamú sorok felismerése",
    ["menu.tools.detectOverlaps"] = "Átfedések felismerése",
    ["menu.tools.enforceMinGap"] = "Összeérő vagy átfedő sorok szétválasztása (min. 4 képkocka)",
    ["menu.tools.frenchCorrections"] = "Francia szintaxis és CPS-javítások",
    ["common.cancel"] = "Mégse",
    ["frenchCorrections.noSelection"] = "Jelöljön ki legalább egy sort a táblázatban.",
    ["frenchCorrections.appliedToCount"] = "Alkalmazva {count} kijelölt sorra.",
    ["frenchCorrections.option.frenchQuotes.label"] = "Egyenes idézőjelek „franciára”",
    ["frenchCorrections.option.frenchQuotes.hint"] = "Az egyenes idézőjel-párokat \"...\" francia idézőjelekre « ... » cseréli.",
    ["frenchCorrections.option.ellipsisToThreeDots.label"] = "Kihagyásjel három pontra",
    ["frenchCorrections.option.ellipsisToThreeDots.hint"] = "Az egyetlen kihagyásjel-karaktert (…) három pontra (...) cseréli.",
    ["frenchCorrections.option.trimSpacesAroundLineBreak.label"] = "Szóközök a sortörés (\\N) körül",
    ["frenchCorrections.option.trimSpacesAroundLineBreak.hint"] = "Eltávolítja a \\N előtt/után maradt szóközöket, akkor is, ha egymás után több van belőlük.",
    ["frenchCorrections.option.collapseDoublePunctuation.label"] = "Kettős írásjelek ?!/!?/??/!!",
    ["frenchCorrections.option.collapseDoublePunctuation.hint"] = "A ?! !? ?? !! kombinációkat egyetlen ? vagy ! jelre cseréli. Figyelmen kívül hagyva a title/credits szereplőjű sorokon.",
    ["frenchCorrections.option.spaceBeforeExclamationQuestion.label"] = "Szóköz a ? és ! előtt",
    ["frenchCorrections.option.spaceBeforeExclamationQuestion.hint"] = "Szóközt szúr be minden ? vagy ! elé, amelyik előtt még nincs. Figyelmen kívül hagyva a title/credits szereplőjű sorokon.",
    ["frenchCorrections.status.changed"] = "{count} sor módosítva.",
    ["frenchCorrections.status.unchanged"] = "Egy sor sem módosult (már megfelel).",
    ["frenchCorrections.apply"] = "Alkalmaz",
    ["editorPage.toast.overlapsSelected"] = "{count} átfedő sor kijelölve.",
    ["editorPage.toast.noOverlaps"] = "Nem található átfedés.",
    ["editorPage.toast.minGapApplied"] = "{count} sor eltolva a minimális térköz betartásához.",
    ["editorPage.toast.noGapIssues"] = "A kijelölésben nincsenek összeérő vagy átfedő sorok.",
  },
  ["x-hilichurl"] = {
    ["menu.tools.baguettisation"] = "Baguettisation ! Upa mosi !",
    ["menu.tools.alignTopCenter"] = "Hop haut-haut (\\an8)",
    ["menu.tools.italicizeLine"] = "Lini upa penchou",
    ["menu.tools.uppercase"] = "GRO GRO BLA (nye balises ASS)",
    ["menu.tools.stripTags"] = "Biat balises ASS",
    ["menu.tools.stripHonorifics"] = "Biat -san, -kun, -chan",
    ["menu.tools.sortChronological"] = "Lini hop tiktak unu-unu",
    ["menu.tools.flagBadDuration"] = "Snif lini tiktak nye dada",
    ["menu.tools.detectOverlaps"] = "Snif lini kolle-kolle",
    ["menu.tools.enforceMinGap"] = "Lini kolle ? Pousse pousse ! (min. 4 oko)",
    ["menu.tools.frenchCorrections"] = "Blabla frança dada + CPS",
    ["common.cancel"] = "Nye !",
    ["frenchCorrections.noSelection"] = "Pik unu lini dans grille, min !",
    ["frenchCorrections.appliedToCount"] = "Hop sur {count} lini pik. Dada !",
    ["frenchCorrections.option.frenchQuotes.label"] = "Guillemets « frança »",
    ["frenchCorrections.option.frenchQuotes.hint"] = "\"...\" biat → « ... » hop.",
    ["frenchCorrections.option.ellipsisToThreeDots.label"] = "… → ...",
    ["frenchCorrections.option.ellipsisToThreeDots.hint"] = "Unu bla … biat → trois points ... hop.",
    ["frenchCorrections.option.trimSpacesAroundLineBreak.label"] = "Vide autour \\N",
    ["frenchCorrections.option.trimSpacesAroundLineBreak.hint"] = "Biat vide avant/après \\N, même upa vide.",
    ["frenchCorrections.option.collapseDoublePunctuation.label"] = "?!/!?/??/!! → unu",
    ["frenchCorrections.option.collapseDoublePunctuation.hint"] = "?! !? ?? !! → unu ? ou !. Nye pour ya title/credits.",
    ["frenchCorrections.option.spaceBeforeExclamationQuestion.label"] = "Vide avant ? et !",
    ["frenchCorrections.option.spaceBeforeExclamationQuestion.hint"] = "Hop vide avant ? ou ! seul. Nye pour ya title/credits.",
    ["frenchCorrections.status.changed"] = "{count} lini bidou. Dada !",
    ["frenchCorrections.status.unchanged"] = "Nye bidou (déjà dada).",
    ["frenchCorrections.apply"] = "Hop !",
    ["editorPage.toast.overlapsSelected"] = "{count} lini kolle-kolle, pik !",
    ["editorPage.toast.noOverlaps"] = "Snif snif… nye kolle-kolle. Dada !",
    ["editorPage.toast.minGapApplied"] = "{count} lini pousse pousse. Dada !",
    ["editorPage.toast.noGapIssues"] = "Nye lini kolle-kolle dans pik. Dada !",
  },
}
-- FIN DES TEXTES

local function strings()
  local lang = K and K.language() or "en"
  return I18N[lang] or I18N[lang:match("^[^-]+") or ""] or I18N.en
end

local function tr(key, vars)
  local s = strings()[key] or I18N.en[key] or key
  if vars then
    for name, value in pairs(vars) do
      s = s:gsub("{" .. name .. "}", (tostring(value):gsub("%%", "%%%%")))
    end
  end
  return s
end

-- Message bref en fin de commande (Kumolys), sinon dans le journal du script.
local function notify(text)
  if K then K.notify(text) else aegisub.log(text .. "\n") end
end

-- --- Outils communs -------------------------------------------------------------------------

-- Espaces au sens de JavaScript (\s et trim()) : ASCII + espaces Unicode.
local WS = {
  [" "] = true, ["\t"] = true, ["\n"] = true, ["\v"] = true, ["\f"] = true, ["\r"] = true,
  ["\194\160"] = true, ["\225\154\128"] = true, ["\226\128\168"] = true, ["\226\128\169"] = true,
  ["\226\128\175"] = true, ["\226\129\159"] = true, ["\227\128\128"] = true, ["\239\187\191"] = true,
}
for c = 0x80, 0x8A do WS["\226\128" .. string.char(c)] = true end -- U+2000 à U+200A

local UTF8_CHAR = "[%z\1-\127\194-\244][\128-\191]*"

local function chars(s)
  local out = {}
  for ch in s:gmatch(UTF8_CHAR) do out[#out + 1] = ch end
  return out
end

local function js_trim(s)
  local c = chars(s)
  local a, b = 1, #c
  while a <= b and WS[c[a]] do a = a + 1 end
  while b >= a and WS[c[b]] do b = b - 1 end
  return table.concat(c, "", a, b)
end

-- Longueur comme en JavaScript (unités UTF-16).
local function js_length(s)
  local n = 0
  for ch in s:gmatch(UTF8_CHAR) do n = n + (#ch == 4 and 2 or 1) end
  return n
end

local function js_round(x) return math.floor(x + 0.5) end

-- Applique fn aux portions du texte hors balises {…}, laissées telles quelles.
local function map_outside_tags(text, fn)
  local out, pos = {}, 1
  while true do
    local s, e = text:find("{[^}]*}", pos)
    if not s then
      out[#out + 1] = fn(text:sub(pos))
      break
    end
    out[#out + 1] = fn(text:sub(pos, s - 1))
    out[#out + 1] = text:sub(s, e)
    pos = e + 1
  end
  return table.concat(out)
end

local function strip_tags(text) return (text:gsub("{[^}]*}", "")) end

-- Jetons de l'acteur (« a; Sign ») en minuscules.
local function actor_tokens(actor)
  local set = {}
  for token in ((actor or "") .. ";"):gmatch("([^;]*);") do
    token = js_trim(token):lower()
    if token ~= "" then set[token] = true end
  end
  return set
end

local function is_title_or_credits(actor)
  local t = actor_tokens(actor)
  return t.title or t.credits
end

local function is_sign_or_title(actor)
  local t = actor_tokens(actor)
  return t.sign or t.title
end

-- Remplace le texte des lignes sélectionnées par transform(texte) quand il change.
local function transform_selection(subs, sel, transform)
  for _, i in ipairs(sel) do
    local line = subs[i]
    local text = transform(line.text)
    if text ~= line.text then
      line.text = text
      subs[i] = line
    end
  end
end

-- Indices des lignes de dialogue (et commentaires) du fichier.
local function dialogue_indices(subs)
  local out = {}
  for i = 1, #subs do
    if subs[i].class == "dialogue" then out[#out + 1] = i end
  end
  return out
end

-- Tri stable par début.
local function sort_by_start(list, start_of)
  local order = {}
  for k = 1, #list do order[k] = k end
  table.sort(order, function(a, b)
    local sa, sb = start_of(list[a]), start_of(list[b])
    if sa ~= sb then return sa < sb end
    return a < b
  end)
  local out = {}
  for k, o in ipairs(order) do out[k] = list[o] end
  return out
end

-- --- Texte et balises -----------------------------------------------------------------------

-- Baguettisation : répliques « - A\N- B » en tirets demi-cadratins, style TiretsDefault (an1),
-- bloc centré par une marge gauche calculée sur la plus longue des deux répliques.
-- Après le tiret : une espace normale, jamais d'espace fine insécable (choix de Yukimi).
-- Une espace insécable (U+00A0), fine insécable (U+202F) ou fine (U+2009) déjà présente après un
-- tiret devient elle aussi une espace normale.
local SPACES_AFTER_DASH = { "\194\160", "\226\128\175", "\226\128\137" }

local function baguettisation_text(raw)
  local text = raw:gsub("–", "-"):gsub("—", "-")
  for _, sp in ipairs(SPACES_AFTER_DASH) do text = text:gsub("%-" .. sp, "- ") end
  if text:sub(1, 2) ~= "- " then return nil end
  text = text:gsub("%- ", "– ")
  local clean = strip_tags(text)
  local cut = clean:find("\\N", 1, true)
  if not cut then return nil end
  local first = clean:sub(1, cut - 1)
  local rest = clean:sub(cut + 2)
  local next_cut = rest:find("\\N", 1, true)
  local second = next_cut and rest:sub(1, next_cut - 1) or rest
  local longest = js_length(first) >= js_length(second) and first or second
  return text, longest
end

local function copy(t)
  local c = {}
  for k, v in pairs(t) do c[k] = v end
  return c
end

local function text_width(style, text)
  if text == "" then return 0 end
  -- Espacement compté entre les caractères (n − 1), comme la mesure de Substation.
  local s = copy(style)
  s.spacing = 0
  local w = aegisub.text_extents(s, text)
  local scale = (tonumber(style.scale_x) or 0) ~= 0 and tonumber(style.scale_x) or 100
  local len = js_length(text)
  return w + (tonumber(style.spacing) or 0) * math.max(len - 1, 0) * scale / 100
end

local function play_res_x(subs)
  for i = 1, #subs do
    local l = subs[i]
    if l.class == "info" and l.key == "PlayResX" then return tonumber(l.value) or 0 end
  end
  return (subs.script_resolution()) or 0
end

local function baguettisation(subs, sel)
  if #sel == 0 then return end
  local styles, first_style, tirets = {}, nil, nil
  for i = 1, #subs do
    local l = subs[i]
    if l.class == "style" then
      first_style = first_style or l
      if styles[l.name] == nil then styles[l.name] = l end
      if not tirets and l.name:lower() == "tiretsdefault" then tirets = l end
    end
  end
  local width_res = play_res_x(subs)
  local new_style = nil
  for _, i in ipairs(sel) do
    local line = subs[i]
    local text, longest = baguettisation_text(line.text)
    local source = styles[line.style] or first_style
    if text and source then
      local ok, err = pcall(function()
        if not tirets then
          tirets = copy(source)
          tirets.name = "TiretsDefault"
          tirets.align = 1
          new_style = tirets
        end
        local width = text_width(source, longest)
        line.text = text
        line.margin_l = js_round(width_res / 2 - width / 2)
        line.style = tirets.name
        subs[i] = line
      end)
      if not ok then aegisub.log(4, "Baguettisation : ligne laissée inchangée (%s)\n", tostring(err)) end
    end
  end
  if new_style then
    -- Après le dernier style, comme un style créé dans le gestionnaire de styles.
    local last = 0
    for i = 1, #subs do if subs[i].class == "style" then last = i end end
    if last > 0 then subs.insert(last + 1, new_style) else subs.append(new_style) end
  end
end

local function align_top_center(subs, sel)
  transform_selection(subs, sel, function(text)
    return "{\\an8}" .. text:gsub("{\\an%d+}", "")
  end)
end

local function italicize(subs, sel)
  transform_selection(subs, sel, function(text) return "{\\i1}" .. text end)
end

local function to_upper(s)
  if K and K.upper then return K.upper(s) end
  return s:upper()
end

local function uppercase(subs, sel)
  transform_selection(subs, sel, function(text) return map_outside_tags(text, to_upper) end)
end

local function remove_tags(subs, sel)
  transform_selection(subs, sel, strip_tags)
end

local HONORIFICS = { "chan", "kun", "sama", "senpai", "dono", "tan", "san" }

-- Retire « -chan », « -kun »… (sans tenir compte de la casse) suivis d'une fin de mot.
local function strip_honorifics_chunk(chunk)
  local out, start, i = {}, 1, 1
  while true do
    local dash = chunk:find("-", i, true)
    if not dash then break end
    local found = nil
    for _, h in ipairs(HONORIFICS) do
      if chunk:sub(dash + 1, dash + #h):lower() == h then
        local after = chunk:sub(dash + #h + 1, dash + #h + 1)
        if after == "" or not after:find("^[%w_]") then
          found = h
          break
        end
      end
    end
    if found then
      out[#out + 1] = chunk:sub(start, dash - 1)
      start = dash + #found + 1
      i = start
    else
      i = dash + 1
    end
  end
  out[#out + 1] = chunk:sub(start)
  return table.concat(out)
end

local function strip_honorifics(subs, sel)
  transform_selection(subs, sel, function(text)
    return map_outside_tags(text, strip_honorifics_chunk)
  end)
end

-- --- Temps et enchaînement ------------------------------------------------------------------

local function sort_chronological(subs)
  local idx = dialogue_indices(subs)
  local lines = {}
  for k, i in ipairs(idx) do lines[k] = subs[i] end
  local sorted = sort_by_start(lines, function(l) return l.start_time end)
  for k, i in ipairs(idx) do
    if sorted[k] ~= lines[k] then subs[i] = sorted[k] end
  end
end

local DURATION_MIN, DURATION_MAX = 1000, 6000

local function flag_bad_duration(subs, sel)
  for _, i in ipairs(sel) do
    local line = subs[i]
    local d = line.end_time - line.start_time
    if not line.comment and (d < DURATION_MIN or d > DURATION_MAX) then
      line.comment = true
      subs[i] = line
    end
  end
end

local function detect_overlaps(subs)
  local idx = dialogue_indices(subs)
  local candidates = {}
  for _, i in ipairs(idx) do
    local l = subs[i]
    if not l.comment then candidates[#candidates + 1] = { i = i, s = l.start_time, e = l.end_time } end
  end
  candidates = sort_by_start(candidates, function(c) return c.s end)
  local hit = {}
  for a = 1, #candidates do
    for b = a + 1, #candidates do
      if candidates[b].s >= candidates[a].e then break end
      hit[candidates[a].i] = true
      hit[candidates[b].i] = true
    end
  end
  local selection = {}
  for _, i in ipairs(idx) do
    if hit[i] then selection[#selection + 1] = i end
  end
  if #selection > 0 then
    notify(tr("editorPage.toast.overlapsSelected", { count = #selection }))
    return selection, selection[1]
  end
  notify(tr("editorPage.toast.noOverlaps"))
end

local MIN_GAP_FRAMES = 4

-- 4 images en millisecondes, arrondies comme Substation (cadence 23,976 sans vidéo).
local function min_gap_ms()
  local a, b = aegisub.ms_from_frame(1), aegisub.ms_from_frame(1000001)
  local frame_ms = (a and b) and (b - a) / 1000000 or 1001 / 24
  return js_round(MIN_GAP_FRAMES * frame_ms)
end

local function enforce_min_gap(subs, sel)
  if #sel == 0 then return end
  local targets = {}
  for _, i in ipairs(sel) do
    local l = subs[i]
    if not l.comment and not is_sign_or_title(l.actor) then
      targets[#targets + 1] = { i = i, s = l.start_time, e = l.end_time }
    end
  end
  targets = sort_by_start(targets, function(t) return t.s end)
  local gap_ms = min_gap_ms()
  local shifted, count = {}, 0
  for k = 2, #targets do
    local prev, cur = targets[k - 1], targets[k]
    local prev_end = shifted[prev.i] and shifted[prev.i].e or prev.e
    local gap = cur.s - prev_end
    if gap <= 0 then
      local start = cur.s + (gap_ms - gap)
      shifted[cur.i] = { s = start, e = start + (cur.e - cur.s) }
      count = count + 1
    end
  end
  if count == 0 then
    notify(tr("editorPage.toast.noGapIssues"))
    return
  end
  for i, t in pairs(shifted) do
    local line = subs[i]
    line.start_time, line.end_time = t.s, t.e
    subs[i] = line
  end
  notify(tr("editorPage.toast.minGapApplied", { count = count }))
end

-- --- Relecture : syntaxe française et corrections CPS ---------------------------------------

local function french_quotes(text)
  local out, i, n = {}, 1, #text
  while i <= n do
    local s = text:find('[{"]', i)
    if not s then
      out[#out + 1] = text:sub(i)
      break
    end
    out[#out + 1] = text:sub(i, s - 1)
    local close = text:find(text:sub(s, s) == "{" and "}" or '"', s + 1, true)
    if not close then
      out[#out + 1] = text:sub(s, s)
      i = s + 1
    elseif text:sub(s, s) == "{" then
      out[#out + 1] = text:sub(s, close)
      i = close + 1
    else
      local inner = js_trim(text:sub(s + 1, close - 1))
      out[#out + 1] = inner ~= "" and ("« " .. inner .. " »") or "« »"
      i = close + 1
    end
  end
  return table.concat(out)
end

local function space_before_punctuation(chunk)
  local c, out, k = chars(chunk), {}, 1
  while k <= #c do
    local nxt = c[k + 1]
    if (nxt == "!" or nxt == "?") and not WS[c[k]] then
      out[#out + 1] = c[k] .. " " .. nxt
      k = k + 2
    else
      out[#out + 1] = c[k]
      k = k + 1
    end
  end
  return table.concat(out)
end

local function french_corrections_text(text, actor, o)
  if o.frenchQuotes then text = french_quotes(text) end
  if o.ellipsisToThreeDots then
    text = map_outside_tags(text, function(s) return (s:gsub("…", "...")) end)
  end
  if o.trimSpacesAroundLineBreak then
    text = text:gsub("[ \t]+\\N", "\\N"):gsub("\\N[ \t]+", "\\N")
  end
  local skip = is_title_or_credits(actor)
  if o.collapseDoublePunctuation and not skip then
    text = map_outside_tags(text, function(s)
      return (s:gsub("[!?][!?]+", function(run) return run:find("?", 1, true) and "?" or "!" end))
    end)
  end
  if o.spaceBeforeExclamationQuestion and not skip then
    text = map_outside_tags(text, space_before_punctuation)
  end
  return text
end

local FRENCH_OPTIONS = {
  "frenchQuotes",
  "ellipsisToThreeDots",
  "trimSpacesAroundLineBreak",
  "collapseDoublePunctuation",
  "spaceBeforeExclamationQuestion",
}

local function french_corrections(subs, sel)
  if #sel == 0 then
    notify(tr("frenchCorrections.noSelection"))
    return
  end
  local dialog = {
    { class = "label", x = 0, y = 0, width = 2, label = tr("frenchCorrections.appliedToCount", { count = #sel }) },
  }
  for k, name in ipairs(FRENCH_OPTIONS) do
    local key = "frenchCorrections.option." .. name
    dialog[#dialog + 1] = { class = "checkbox", name = name, x = 0, y = k * 2 - 1, width = 2, label = tr(key .. ".label"), value = false }
    dialog[#dialog + 1] = { class = "label", x = 0, y = k * 2, width = 2, label = tr(key .. ".hint") }
  end
  local apply, cancel = tr("frenchCorrections.apply"), tr("common.cancel")
  local button, options = aegisub.dialog.display(dialog, { apply, cancel }, { ok = apply, cancel = cancel })
  if button ~= apply then aegisub.cancel() end
  local changed = 0
  for _, i in ipairs(sel) do
    local line = subs[i]
    local text = french_corrections_text(line.text, line.actor, options)
    if text ~= line.text then
      line.text = text
      subs[i] = line
      changed = changed + 1
    end
  end
  notify(changed > 0 and tr("frenchCorrections.status.changed", { count = changed })
    or tr("frenchCorrections.status.unchanged"))
end

-- --- Commandes (même ordre que le menu Boîte à outils de Substation) ------------------------

local COMMANDS = {
  { "menu.tools.baguettisation", baguettisation },
  { "menu.tools.alignTopCenter", align_top_center },
  { "menu.tools.italicizeLine", italicize },
  { "menu.tools.uppercase", uppercase },
  { "menu.tools.stripTags", remove_tags },
  { "menu.tools.stripHonorifics", strip_honorifics },
  { "menu.tools.sortChronological", sort_chronological },
  { "menu.tools.flagBadDuration", flag_bad_duration },
  { "menu.tools.detectOverlaps", detect_overlaps },
  { "menu.tools.enforceMinGap", enforce_min_gap },
  { "menu.tools.frenchCorrections", french_corrections },
}

for _, c in ipairs(COMMANDS) do
  local name = tr(c[1]):gsub("…$", ""):gsub("%.%.%.$", "")
  aegisub.register_macro(script_name .. "/" .. name, script_description, c[2])
end

