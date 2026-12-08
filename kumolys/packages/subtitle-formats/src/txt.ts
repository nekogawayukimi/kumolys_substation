import type { SubtitleLine } from '@kumolys/subtitle-core';
import { stripAssOverrideTags } from '@kumolys/subtitle-core';

/**
 * Convertit le texte ASS d'une ligne en texte brut tenant sur UNE SEULE ligne physique : retire
 * les balises de forme ({\...}, voir `stripAssOverrideTags`), remplace les retours \N (forcé) et
 * \n (conditionnel) par un espace — PAS par un vrai retour à la ligne, contrairement à
 * `assTextToPlain` dans srt.ts/vtt.ts : le format TXT (voir `serializeTxt` ci-dessous) doit
 * garder exactement une ligne de FICHIER par ligne de SOUS-TITRAGE, un vrai retour à la ligne ici
 * casserait cette correspondance 1:1. \h (espace insécable ASS) est lui aussi remplacé par un
 * espace normal, comme pour le calcul du CPS (voir `countCharacters`,
 * packages/shared/src/cps.ts). Espaces multiples résultants réduits à un seul, texte final
 * "trim".
 */
function assTextToSingleLine(text: string): string {
  return stripAssOverrideTags(text)
    .replace(/\\N|\\n/g, ' ')
    .replace(/\\h/g, ' ')
    .replace(/[ \t]+/g, ' ')
    .trim();
}

/**
 * Export TXT (§5.2, Ajouté 30/09/2026, sur demande explicite : « Pouvoir aussi exporter un
 * fichier txt avec seulement le texte de chaque ligne sous-titres (une ligne par ligne) en
 * retirant les retours \N et les balises ASS, il doit rester que les lignes brutes »).
 *
 * Une ligne de FICHIER par ligne de SOUS-TITRAGE, texte brut uniquement — ni numéro, ni
 * minutage, ni acteur/calque/style/commentaire, contrairement à `serializeSrt`/`serializeVtt`.
 * Le filtre de catégories de lignes (`ExportOptionsModal`, `matchesExportLineFilter`) s'applique
 * comme pour les autres formats, EN AMONT de cet appel — voir
 * `apps/web/src/lib/importExport.ts` (`exportSubtitleFile`). Une ligne dont le texte devient vide
 * après nettoyage (ex. ligne ne contenant qu'une balise de positionnement) produit quand même une
 * ligne de fichier vide : préserve la correspondance 1:1 avec les lignes du projet plutôt que de
 * la rompre silencieusement en la sautant.
 *
 * Format export-only (voir le commentaire sur `SubtitleFormat`, packages/shared/src/types.ts) :
 * aucun `parseTxt` correspondant, un fichier texte brut n'ayant ni minutage ni découpage en
 * lignes de sous-titrage fiable pour un import.
 */
export function serializeTxt(lines: SubtitleLine[]): string {
  return lines.map((l) => assTextToSingleLine(l.text)).join('\n');
}
