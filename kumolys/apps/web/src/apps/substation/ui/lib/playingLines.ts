/**
 * Lignes affichées à l'image en cours, surlignées dans la liste des lignes (maquettes
 * captures/maquettes-surlignage-lecture). Comme l'aperçu vidéo, les commentaires sont ignorés ;
 * une ligne est affichée de son début (inclus) à sa fin (exclue).
 *
 * Rend une clé texte (identifiants séparés par des retours à la ligne) : tant que les lignes lues
 * ne changent pas, la clé reste identique et la liste n'est pas recalculée à chaque image.
 */
export function playingLinesKey(
  lines: readonly { id: string; startMs: number; endMs: number; isComment: boolean }[],
  timeMs: number,
): string {
  return lines
    .filter((l) => !l.isComment && l.startMs <= timeMs && timeMs < l.endMs)
    .map((l) => l.id)
    .join('\n');
}

export function playingLinesFromKey(key: string): Set<string> {
  return new Set(key ? key.split('\n') : []);
}
