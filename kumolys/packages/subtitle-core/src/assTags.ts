import { isTitleOrCreditsActor } from './actor.js';

/**
 * Petits utilitaires de transformation de texte ASS pour le menu « Boîte à
 * outils » (voir docs/CAHIER_DES_CHARGES.md §5.16) : appliqués aux lignes
 * sélectionnées dans la grille, indépendamment du reste du texte/des autres
 * tags qu'il contient.
 */

/**
 * Force l'alignement (\an) d'une ligne en préfixant le texte par {\anN} et en
 * retirant tout tag \anN déjà présent (pour éviter les doublons/conflits).
 */
export function setLineAlignmentTag(text: string, an: number): string {
  const withoutAn = text.replace(/\{\\an\d+\}/g, '');
  return `{\\an${an}}${withoutAn}`;
}

/**
 * Met toute la ligne en italique en préfixant le texte de {\i1} — pas de balise de fin {\i0}
 * (Retiré 13/09/2026, sur demande) : inutile en fin de ligne, chaque Dialogue:/Comment: repart
 * de toute façon des réglages par défaut du style suivant.
 */
export function italicizeWholeLine(text: string): string {
  return `{\\i1}${text}`;
}

/**
 * Applique `fn` à chaque portion de `text` hors des tags ASS ({\...}), qui sont laissés
 * inchangés. Factorisé (13/09/2026) à partir de `uppercaseOutsideTags` pour être réutilisé par
 * les autres transformations de la Boîte à outils qui doivent, elles aussi, ignorer les balises
 * (honorifiques japonais, corrections de syntaxe française).
 */
export function mapOutsideTags(text: string, fn: (chunk: string) => string): string {
  return text
    .split(/(\{[^}]*\})/g)
    .map((chunk) => (chunk.startsWith('{') && chunk.endsWith('}') ? chunk : fn(chunk)))
    .join('');
}

/**
 * Met en majuscules tous les caractères de la ligne, sauf ceux à l'intérieur
 * des tags ASS ({\...}), qui restent inchangés.
 */
export function uppercaseOutsideTags(text: string): string {
  return mapOutsideTags(text, (chunk) => chunk.toUpperCase());
}

// Honorifiques japonais les plus courants, retranscrits en romaji avec le trait d'union qui les
// rattache d'ordinaire au nom (ex. "Yuki-chan") — voir §5.16, « Retirer les honorifiques
// japonais ». `\b` suffit comme limite de fin (pas de limite de début : on veut retirer
// l'honorifique même collé à un nom qui contiendrait des caractères non latins).
const JAPANESE_HONORIFICS = ['chan', 'kun', 'sama', 'senpai', 'dono', 'tan', 'san'];
const HONORIFIC_REGEX = new RegExp(`-(?:${JAPANESE_HONORIFICS.join('|')})\\b`, 'gi');

/** Retire les honorifiques japonais (-chan, -kun, -sama, -senpai, -dono, -tan, -san) du texte. */
export function stripJapaneseHonorifics(text: string): string {
  return mapOutsideTags(text, (chunk) => chunk.replace(HONORIFIC_REGEX, ''));
}

/** Options du groupe « Syntaxe française et corrections CPS » (§5.16), une par case à cocher. */
export interface FrenchCorrectionOptions {
  /** Guillemets droits "..." -> guillemets français « ... ». */
  frenchQuotes: boolean;
  /** Point de suspension unique (…) -> trois points (...). */
  ellipsisToThreeDots: boolean;
  /** Retire les espaces qui traînent avant/après \N (même s'il y en a plusieurs à la suite). */
  trimSpacesAroundLineBreak: boolean;
  /** Doubles ponctuations ?!/!?/??/!! -> une seule (? ou !). Ignoré sur les lignes title/credits. */
  collapseDoublePunctuation: boolean;
  /** Ajoute un espace avant tout ? ou ! qui n'en a pas déjà un. Ignoré sur les lignes title/credits. */
  spaceBeforeExclamationQuestion: boolean;
}

/**
 * Applique le groupe de corrections « Syntaxe française et corrections CPS » sélectionnées dans
 * la modale (§5.16) au texte d'une ligne. `actor` sert uniquement à ignorer les deux dernières
 * corrections (doubles ponctuations, espace avant ?/!) sur les lignes title/credits, comme
 * demandé — les cartons/génériques n'ont pas à suivre la ponctuation dialoguée.
 */
export function applyFrenchCorrections(
  text: string,
  actor: string,
  options: FrenchCorrectionOptions,
): string {
  let result = text;

  if (options.frenchQuotes) {
    result = result.replace(
      /(\{[^}]*\})|"([^"]*)"/g,
      (_match, tag: string | undefined, inner: string | undefined) => {
        if (tag !== undefined) return tag;
        const trimmed = (inner ?? '').trim();
        return trimmed ? `« ${trimmed} »` : '« »';
      },
    );
  }

  if (options.ellipsisToThreeDots) {
    result = mapOutsideTags(result, (chunk) => chunk.replace(/…/g, '...'));
  }

  if (options.trimSpacesAroundLineBreak) {
    result = result.replace(/[ \t]+\\N/g, '\\N').replace(/\\N[ \t]+/g, '\\N');
  }

  const skipPunctuationFixes = isTitleOrCreditsActor(actor);

  if (options.collapseDoublePunctuation && !skipPunctuationFixes) {
    // Généralise ?!→?, !?→?, ??→?, !!→! à toute suite de 2 « ? »/« ! » ou plus : le résultat est
    // « ? » dès qu'il y a au moins un « ? » dans la suite, sinon « ! » (ex. "?!!" -> "?").
    result = mapOutsideTags(result, (chunk) =>
      chunk.replace(/[!?]{2,}/g, (run) => (run.includes('?') ? '?' : '!')),
    );
  }

  if (options.spaceBeforeExclamationQuestion && !skipPunctuationFixes) {
    // Insère un espace entre tout caractère non-blanc et un ? ou ! qui le suit immédiatement
    // (donc sans effet si un espace précède déjà). S'applique aussi entre deux ponctuations
    // collées (ex. "?!" -> "? !") si la fusion ci-dessus est désactivée.
    result = mapOutsideTags(result, (chunk) =>
      chunk.replace(/(\S)([!?])/g, (_m, before: string, punct: string) => `${before} ${punct}`),
    );
  }

  return result;
}
