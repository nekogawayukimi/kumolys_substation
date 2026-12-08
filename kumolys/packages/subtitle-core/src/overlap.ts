import type { SubtitleLine } from './types.js';

/**
 * Détection des chevauchements temporels entre lignes (§5.6, §5.16 — Ajouté 13/09/2026, sur
 * demande). Deux créneaux [startMs, endMs) se chevauchent s'ils se recouvrent strictement :
 * une ligne qui commence exactement quand l'autre finit (contact bout à bout, cas courant en
 * sous-titrage) n'est PAS considérée en chevauchement.
 */
export function linesOverlap(
  a: Pick<SubtitleLine, 'startMs' | 'endMs'>,
  b: Pick<SubtitleLine, 'startMs' | 'endMs'>,
): boolean {
  return a.startMs < b.endMs && b.startMs < a.endMs;
}

/**
 * Ids de toutes les lignes (hors lignes mises en commentaire, §5.7 — non jouées, donc ne
 * peuvent pas "se chevaucher" au sens de cette fonctionnalité) qui chevauchent au moins une
 * autre ligne du projet. Utilisé par la Boîte à outils (§5.16, "Détecter les chevauchements").
 * Balayage en O(n log n) : tri par début, comparaison des lignes suivantes tant que leur début
 * précède la fin de la ligne courante (au-delà, plus aucune ligne suivante ne peut chevaucher,
 * grâce au tri).
 */
export function findOverlappingLineIds(lines: SubtitleLine[]): Set<string> {
  const candidates = lines.filter((l) => !l.isComment).sort((a, b) => a.startMs - b.startMs);
  const overlapping = new Set<string>();
  for (let i = 0; i < candidates.length; i++) {
    for (let j = i + 1; j < candidates.length; j++) {
      if (candidates[j].startMs >= candidates[i].endMs) break;
      overlapping.add(candidates[i].id);
      overlapping.add(candidates[j].id);
    }
  }
  return overlapping;
}

/**
 * Ids des lignes (hors commentées) qui chevauchent au moins une des lignes actuellement
 * sélectionnées (elles-mêmes exclues du résultat) — utilisé par la grille pour une légère
 * mise en évidence visuelle des lignes jouées en même temps que la sélection (§5.6, Ajouté
 * 13/09/2026, sur demande).
 */
export function findLinesOverlappingSelection(
  lines: SubtitleLine[],
  selectedIds: ReadonlySet<string>,
): Set<string> {
  if (selectedIds.size === 0) return new Set();
  const selectedLines = lines.filter((l) => selectedIds.has(l.id) && !l.isComment);
  if (selectedLines.length === 0) return new Set();
  const result = new Set<string>();
  for (const line of lines) {
    if (line.isComment || selectedIds.has(line.id)) continue;
    if (selectedLines.some((sel) => linesOverlap(sel, line))) {
      result.add(line.id);
    }
  }
  return result;
}
