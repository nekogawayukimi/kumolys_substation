import { stripAssOverrideTags } from './cps.js';

/**
 * Le champ acteur (SubtitleLine.actor) accepte plusieurs acteurs séparés par `;` (voir
 * LineEditor). Par convention (voir SubtitleGrid, teintes de ligne), certains jetons ont un
 * sens spécial indépendant d'un nom d'acteur réel : `title`/`credits` (générique/carton de fin)
 * et `sign` (panneau/texte incrusté). Regroupé ici (13/09/2026) pour que la Boîte à outils
 * (§5.16 — corrections orthographiques/CPS) puisse réutiliser exactement la même détection que
 * la coloration de la grille, plutôt que de dupliquer le parsing des jetons.
 */
export function parseActorTokens(actor: string): string[] {
  return actor
    .split(';')
    .map((t) => t.trim().toLowerCase())
    .filter(Boolean);
}

/** Vrai si l'acteur de la ligne est (entre autres) « title » ou « credits ». */
export function isTitleOrCreditsActor(actor: string): boolean {
  const tokens = parseActorTokens(actor);
  return tokens.includes('title') || tokens.includes('credits');
}

/**
 * Vrai si l'acteur de la ligne est (entre autres) « sign » ou « title » — utilisé par la
 * Boîte à outils « Espacer les lignes collées ou en chevauchement » (§5.16, Ajouté
 * 16/09/2026, sur demande : l'espacement automatique ne doit avoir aucun effet sur les
 * panneaux/textes incrustés ni les cartons de titre/générique). Jeu de jetons différent de
 * isTitleOrCreditsActor ci-dessus (« sign » au lieu de « credits »), d'où une fonction dédiée
 * plutôt qu'une réutilisation/extension de celle-ci.
 */
export function isSignOrTitleActor(actor: string): boolean {
  const tokens = parseActorTokens(actor);
  return tokens.includes('sign') || tokens.includes('title');
}

/** Catégories de lignes reconnues par le filtre d'export (§5.2, voir `ExportLineFilter`
 *  ci-dessous) — les trois mêmes jetons spéciaux que ci-dessus (`sign`/`title`/`credits`), plus
 *  `dialogue` pour tout le reste (acteur vide, ou nom de personnage qui n'est aucun des trois). */
export type ExportLineCategory = 'sign' | 'title' | 'credits' | 'dialogue';

/**
 * Catégories auxquelles appartient une ligne d'après son champ Acteur (Ajouté 28/09/2026, sur
 * demande : « à l'export, pouvoir cocher pour exporter toutes les lignes, ou seulement les
 * acteurs sign/title/credits, ou les dialogues, ou les lignes commentées ») — réutilise
 * exactement les mêmes jetons que `isTitleOrCreditsActor`/`isSignOrTitleActor` ci-dessus (valeur
 * EXACTE du jeton, insensible à la casse via `parseActorTokens`, décidé explicitement plutôt
 * qu'une correspondance approximative). Un acteur peut cumuler plusieurs jetons spéciaux (rare
 * mais possible, ex. `"sign;title"`) : la ligne appartient alors à CHACUNE des catégories
 * correspondantes — jamais `'dialogue'` en plus dans ce cas, qui n'apparaît que si AUCUN jeton
 * spécial n'est trouvé. */
export function getExportLineCategories(actor: string): ExportLineCategory[] {
  const tokens = parseActorTokens(actor);
  const categories: ExportLineCategory[] = [];
  if (tokens.includes('sign')) categories.push('sign');
  if (tokens.includes('title')) categories.push('title');
  if (tokens.includes('credits')) categories.push('credits');
  if (categories.length === 0) categories.push('dialogue');
  return categories;
}

/** Vrai si le texte d'une ligne est VIDE à l'affichage : rien ne reste une fois les balises ASS
 *  ({...}), les retours \N/\n, les espaces insécables \h et les espaces retirés (Ajouté
 *  05/10/2026, filtre d'export « lignes vides », voir `ExportLineFilter.empty`). */
export function isEmptyLineText(text: string): boolean {
  return (
    stripAssOverrideTags(text)
      .replace(/\\N|\\n|\\h/g, '')
      .trim().length === 0
  );
}

/** État des cases à cocher du filtre d'export (§5.2, `ExportOptionsModal.tsx`) — une case par
 *  catégorie de `ExportLineCategory` ci-dessus, plus `commented` (indépendante de l'acteur, voir
 *  `matchesExportLineFilter`). */
export interface ExportLineFilter {
  sign: boolean;
  title: boolean;
  credits: boolean;
  dialogue: boolean;
  commented: boolean;
  /** Lignes VIDES (texte visible vide une fois balises ASS, \N/\n/\h et espaces retirés) —
   *  Ajouté 05/10/2026, sur demande (« à l'export, rajouter une case pour les lignes vides, non
   *  cochée par défaut »). Comme `commented`, ne fait que restreindre : une ligne vide n'est
   *  incluse que si SA catégorie ET `empty` sont cochées. */
  empty: boolean;
}

/** Filtre par défaut, équivalent au comportement d'avant l'ajout de cette fonctionnalité :
 *  toutes les lignes NON commentées, quelle que soit leur catégorie (les lignes commentées
 *  restent exclues par défaut, comme c'était déjà le cas pour tous les formats sauf ASS, qui les
 *  gardait comme `Comment:` — voir `matchesExportLineFilter` et `serializeAss`). */
export const DEFAULT_EXPORT_LINE_FILTER: ExportLineFilter = {
  sign: true,
  title: true,
  credits: true,
  dialogue: true,
  commented: false,
  empty: false,
};

/**
 * Vrai si `line` doit être incluse dans l'export selon ce filtre. Deux axes INDÉPENDANTS mais
 * COMBINÉS (décidé explicitement, pas un simple OU) : la catégorie de la ligne
 * (`getExportLineCategories`, ci-dessus) ET son statut de commentaire — une ligne commentée
 * n'est incluse que si SA catégorie ET `commented` sont tous deux cochés ; une ligne non
 * commentée n'est incluse que si sa catégorie est cochée (peu importe `commented`). Prend une
 * ligne complète plutôt que juste `actor`/`isComment` pour rester facile à passer directement à
 * `Array.prototype.filter` depuis `project.lines`. */
export function matchesExportLineFilter(
  line: { actor: string; isComment: boolean; text: string },
  filter: ExportLineFilter,
): boolean {
  if (line.isComment && !filter.commented) return false;
  if (isEmptyLineText(line.text) && !filter.empty) return false;
  return getExportLineCategories(line.actor).some((category) => filter[category]);
}
