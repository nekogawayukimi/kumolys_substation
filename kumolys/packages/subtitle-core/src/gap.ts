import type { SubtitleLine } from './types.js';
import { isSignOrTitleActor } from './actor.js';

/**
 * Nombre minimum d'images entre deux lignes sélectionnées consécutives, pour la Boîte à
 * outils « Espacer les lignes collées ou en chevauchement » (§5.16 — Ajouté 16/09/2026, sur
 * demande). Converti en millisecondes via frameToMs(MIN_GAP_FRAMES, project.frameRate) au
 * moment de l'appel : le nombre de ms par image n'est pas fixe, il dépend de la cadence du
 * projet.
 */
export const MIN_GAP_FRAMES = 4;

/**
 * Parmi les lignes de `targetIds` (la sélection courante), repousse en avant toute ligne
 * collée (écart nul) ou en chevauchement (écart négatif) avec la ligne ciblée précédente au
 * sens chronologique, de façon à obtenir un écart d'au moins `minGapMs`.
 *
 * - Sans aucun effet sur les lignes mises en commentaire ou dont l'acteur est « sign » ou
 *   « title » (voir isSignOrTitleActor) : ces lignes sont ignorées à la fois comme cibles et
 *   comme voisines — elles ne comptent pas dans le calcul des écarts — sur demande explicite.
 * - Seule la ligne la PLUS TARDIVE de chaque paire est déplacée, jamais la précédente ; sa
 *   durée (endMs - startMs) est toujours préservée.
 * - Le décalage se propage naturellement en cascade : un écart nul/négatif nouvellement créé
 *   par le décalage d'une ligne est détecté au tour suivant par le même test `gap <= 0`, sans
 *   traitement particulier pour la propagation.
 * - Les lignes hors sélection (ou exclues ci-dessus) ne sont jamais lues comme voisines ni
 *   modifiées, même si un décalage crée un nouveau chevauchement avec une ligne adjacente non
 *   sélectionnée (portée volontairement limitée aux lignes sélectionnées, sur demande).
 *
 * Fonction pure : ne modifie pas `lines`. Retourne uniquement les lignes effectivement
 * déplacées, sous la forme d'une Map id -> { startMs, endMs } (nouvelles valeurs) ; à
 * l'appelant de construire l'historique et le tableau de lignes mis à jour à partir de là.
 */
export function enforceMinimumGap(
  lines: SubtitleLine[],
  targetIds: ReadonlySet<string>,
  minGapMs: number,
): Map<string, { startMs: number; endMs: number }> {
  const targets = lines
    .filter((l) => targetIds.has(l.id) && !l.isComment && !isSignOrTitleActor(l.actor))
    .sort((a, b) => a.startMs - b.startMs);

  const shifted = new Map<string, { startMs: number; endMs: number }>();
  for (let i = 1; i < targets.length; i++) {
    const prev = targets[i - 1];
    const current = targets[i];
    const prevEnd = shifted.get(prev.id)?.endMs ?? prev.endMs;
    const gap = current.startMs - prevEnd;
    if (gap <= 0) {
      const delta = minGapMs - gap;
      const duration = current.endMs - current.startMs;
      const newStart = current.startMs + delta;
      shifted.set(current.id, { startMs: newStart, endMs: newStart + duration });
    }
  }
  return shifted;
}
