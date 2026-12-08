# Polices embarquées (rendu ASS stylé, §5.3)

Polices utilisées par JASSUB (`availableFonts`, voir `VideoPreview.tsx`) pour le rendu fidèle
des sous-titres ASS, en complément de la recherche des polices installées sur la machine de
l'utilisateur (`queryFonts: 'localandremote'`).

## KozukaGothicPr6NH.ttf

Police par défaut des styles ASS du projet (voir `packages/shared/src/constants.ts`). Fournie
directement par l'utilisateur (Yukimi, 13/09/2026) — licence non redistribuée ici, fichier
présent uniquement pour l'usage local de ce projet auto-hébergé.

## Roboto-Regular.ttf / Roboto-Bold.ttf

© Google. Licence Apache License, Version 2.0.
Source : https://fonts.google.com/specimen/Roboto (via fonts.googleapis.com/fonts.gstatic.com,
13/09/2026).

## LiberationSans-Regular.ttf / LiberationSans-Bold.ttf

## LiberationSerif-Regular.ttf / LiberationSerif-Bold.ttf

© 2010 Google Corporation (données numérisées) / © 2012 Red Hat, Inc. Licence SIL Open Font
License 1.1 (OFL-1.1). Polices métriquement compatibles avec Arial (Liberation Sans) et Times
New Roman (Liberation Serif), utilisées comme substituts libres — voir le repli « polices
propriétaires » dans VideoPreview.tsx.
Source : paquet npm `@typopro/web-liberation` v3.7.5 (13/09/2026), qui redistribue les Liberation
Fonts v2.00.1 du Fedora Project (https://github.com/liberationfonts/liberation-fonts).

Verdana n'a pas d'équivalent libre métriquement compatible connu : Liberation Sans est utilisée
comme approximation générique (même famille sans-serif), pas une substitution fidèle.

## Comic Sans MS / Trebuchet MS

Aucun substitut libre bundlé (pas d'équivalent métriquement compatible largement reconnu). Le
rendu s'appuie uniquement sur `queryFonts: 'localandremote'` (police installée sur la machine de
l'utilisateur) ; à défaut, repli sur Liberation Sans (police par défaut de JASSUB).

## NotoSansJP-Regular-subset.otf

Sous-ensemble (ASCII, latin étendu — accents français, espagnols, etc. —, grec, cyrillique,
ponctuation et symboles courants, hiragana/katakana, ponctuation CJK et formes pleine chasse, kanji JIS X
0208 niveaux 1 et 2) de Noto Sans CJK JP Regular, © Adobe / Google. Licence SIL Open Font License
1.1 (OFL-1.1). Police de repli pour l'affichage des caractères japonais dans le rendu ASS stylé
(JASSUB), voir `CJK_FALLBACK_FONT_URL` dans `apps/web/src/lib/embeddedFonts.ts` (Ajoutée
05/10/2026). Générée avec fontTools (`pyftsubset`) à partir de la face « Noto Sans CJK JP » du
paquet Debian `fonts-noto-cjk`. Régénérée le 01/12/2026 pour Kumolys avec le latin étendu et
le cyrillique : libass ne cherche un glyphe manquant que dans la police par défaut, donc sans
eux les lettres accentuées d'un style en Arial s'affichaient en carrés.
