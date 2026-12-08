import type { CpsSettings } from './types.js';

const PUNCTUATION_REGEX = /[.,!?;:'"«»()[\]{}…\-–—]/g;

/** Retire les tags de mise en forme ASS ({\...}) d'un texte brut. */
export function stripAssOverrideTags(raw: string): string {
  return raw.replace(/\{[^}]*\}/g, '');
}

/**
 * Compte les caractères "affichés" d'un texte pour le calcul du CPS, à la façon
 * d'Aegisub. Recalibré le 12/09/2026 sur un cas de référence fourni par
 * l'utilisateur (ligne de 4.51s, réglages 42/17/19, CPS attendu = 15 — voir
 * docs/CAHIER_DES_CHARGES.md §5.11) : la version précédente retirait TOUS les
 * espaces quand `ignoreWhitespace` était actif, ce qui donnait un CPS bien trop
 * bas (~12.9 au lieu de 15). Sur ce cas réel, Aegisub compte bien les espaces
 * internes entre les mots (une ligne se lit avec ses espaces, qui prennent un
 * temps de lecture réel) : `ignoreWhitespace` ne retire que les espaces en
 * début/fin de texte (trim), pas les espaces entre les mots. `ignorePunctuation`
 * retire lui la ponctuation du décompte, comme avant. Par ailleurs, les tags de
 * forme ({\...}) sont retirés, \N et \n (sauts de ligne) ne comptent pas comme
 * des caractères, et \h (espace insécable ASS) compte comme un espace normal.
 */
export function countCharacters(text: string, settings: CpsSettings): number {
  let relevant = stripAssOverrideTags(text)
    .replace(/\\N|\\n/g, '')
    .replace(/\\h/g, ' ');
  if (settings.ignorePunctuation) relevant = relevant.replace(PUNCTUATION_REGEX, '');
  if (settings.ignoreWhitespace) relevant = relevant.trim();
  return relevant.length;
}

export function computeCps(
  text: string,
  startMs: number,
  endMs: number,
  settings: CpsSettings,
): number {
  const durationSeconds = Math.max(endMs - startMs, 1) / 1000;
  return countCharacters(text, settings) / durationSeconds;
}

export type CpsStatus = 'ok' | 'warning' | 'error';

export function getCpsStatus(cps: number, settings: CpsSettings): CpsStatus {
  if (cps >= settings.cpsErrorThreshold) return 'error';
  if (cps >= settings.cpsWarningThreshold) return 'warning';
  return 'ok';
}

/**
 * Une ligne peut être multi-ligne visuellement via \N ; la limite s'applique à chaque
 * segment visuel. Mêmes règles de décompte que countCharacters (voir ci-dessus) :
 * ignorePunctuation retire la ponctuation, ignoreWhitespace ne fait que trimmer
 * chaque segment (les espaces internes restent comptés).
 */
export function exceedsMaxCharsPerLine(text: string, settings: CpsSettings): boolean {
  const withoutOverride = stripAssOverrideTags(text);
  const visualLines = withoutOverride.split(/\\N/);
  return visualLines.some((segment) => {
    let relevant = segment.replace(/\\n/g, '').replace(/\\h/g, ' ');
    if (settings.ignorePunctuation) relevant = relevant.replace(PUNCTUATION_REGEX, '');
    if (settings.ignoreWhitespace) relevant = relevant.trim();
    return relevant.length > settings.maxCharsPerLine;
  });
}
