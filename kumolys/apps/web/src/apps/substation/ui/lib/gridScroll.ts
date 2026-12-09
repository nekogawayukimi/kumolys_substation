/**
 * Défilement de la grille des lignes pour la section projet des .ass (« Scroll Position ») :
 * la grille donne sa première ligne visible et sait remonter une ligne tout en haut.
 */
let topLine: (() => string | null) | null = null;
let scrollTo: ((lineId: string) => void) | null = null;

export function registerGridScroll(
  getTop: () => string | null,
  toTop: (lineId: string) => void,
): () => void {
  topLine = getTop;
  scrollTo = toTop;
  return () => {
    if (topLine === getTop) topLine = null;
    if (scrollTo === toTop) scrollTo = null;
  };
}

/** Identifiant de la première ligne visible de la grille, si elle est affichée. */
export function gridTopLine(): string | null {
  return topLine?.() ?? null;
}

/** Met la ligne tout en haut de la grille (sans rien faire si la grille n'est pas affichée). */
export function scrollGridTo(lineId: string): void {
  scrollTo?.(lineId);
}
