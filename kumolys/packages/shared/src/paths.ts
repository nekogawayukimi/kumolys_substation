/**
 * Règles de nommage et de chemins communes au serveur et au bureau.
 *
 * Ces fonctions ne touchent pas au disque : elles valident la forme d'un chemin
 * « logique » vu par l'utilisateur (ex. « Documents/Factures/2026.pdf »).
 * Le serveur doit en plus résoudre le chemin réel et vérifier qu'il reste sous
 * sa racine (liens symboliques compris) avant tout accès au disque.
 */

/** Longueur maximale d'un nom de fichier ou de dossier, en octets UTF-8. */
export const MAX_NAME_BYTES = 255;

/** Profondeur maximale d'un chemin logique. */
export const MAX_PATH_DEPTH = 64;

// Caractères interdits : séparateurs, caractères réservés sous Windows
// (pour que WebDAV et les clients restent cohérents) et caractères de contrôle.
// eslint-disable-next-line no-control-regex
const FORBIDDEN_CHARS = /[/\\:*?"<>|\u0000-\u001f\u007f]/;

// Noms réservés par Windows, avec ou sans extension.
const WINDOWS_RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i;

// Avec le drapeau « u », ne reconnaît que les demi-paires (surrogates) isolées.
const LONE_SURROGATE = /[\uD800-\uDFFF]/u;

/** Longueur d'une chaîne bien formée en octets UTF-8 (sans dépendre de TextEncoder). */
function utf8Length(value: string): number {
  let bytes = 0;
  for (const char of value) {
    const cp = char.codePointAt(0) ?? 0;
    bytes += cp < 0x80 ? 1 : cp < 0x800 ? 2 : cp < 0x10000 ? 3 : 4;
  }
  return bytes;
}

/** Indique pourquoi un nom est refusé, ou `null` s'il est valide. */
export function fileNameProblem(name: string): string | null {
  if (name.length === 0) return 'Le nom est vide.';
  if (LONE_SURROGATE.test(name)) return 'Le nom contient un caractère invalide.';
  if (name !== name.normalize('NFC')) return "Le nom n'est pas normalisé (NFC).";
  if (name === '.' || name === '..') return 'Ce nom est réservé.';
  if (FORBIDDEN_CHARS.test(name)) return 'Le nom contient un caractère interdit.';
  if (name.trim() !== name) return 'Le nom ne peut pas commencer ou finir par un espace.';
  if (name.endsWith('.')) return 'Le nom ne peut pas finir par un point.';
  if (WINDOWS_RESERVED.test(name)) return 'Ce nom est réservé.';
  if (utf8Length(name) > MAX_NAME_BYTES) return 'Le nom est trop long.';
  return null;
}

/** Vrai si `name` peut être utilisé comme nom de fichier ou de dossier. */
export function isValidFileName(name: string): boolean {
  return fileNameProblem(name) === null;
}

/**
 * Découpe un chemin logique en segments validés.
 * Accepte « a/b », « /a/b/ » et « a//b » ; refuse « .. », « . » et tout nom invalide.
 * Le chemin vide ou « / » désigne la racine et donne `[]`.
 *
 * @throws {Error} si un segment est invalide ou si le chemin est trop profond.
 */
export function splitLogicalPath(path: string): string[] {
  const segments = path.split('/').filter((s) => s.length > 0);
  if (segments.length > MAX_PATH_DEPTH) {
    throw new Error('Le chemin est trop profond.');
  }
  for (const segment of segments) {
    const problem = fileNameProblem(segment);
    if (problem !== null) {
      throw new Error(`Chemin invalide : ${problem}`);
    }
  }
  return segments;
}

/** Forme canonique d'un chemin logique : « /a/b » (racine : « / »). */
export function normalizeLogicalPath(path: string): string {
  return '/' + splitLogicalPath(path).join('/');
}
