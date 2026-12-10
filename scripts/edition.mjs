/**
 * Édition à construire (src/shared/edition.ts) : variable KUMOLYS_EDITION, sinon edition.json à
 * la racine du dépôt (le dépôt de Kumolys SubLime en contient un), sinon Kumolys Substation.
 */
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');

export function edition() {
  const env = process.env.KUMOLYS_EDITION;
  if (env) return env === 'sublime' ? 'sublime' : 'substation';
  const file = resolve(root, 'edition.json');
  if (existsSync(file)) {
    const { edition: e } = JSON.parse(readFileSync(file, 'utf8'));
    return e === 'sublime' ? 'sublime' : 'substation';
  }
  return 'substation';
}

export const isSublime = () => edition() === 'sublime';

/** Constantes données au code à la construction. */
export function editionDefines() {
  const sublime = isSublime();
  return {
    __SUBLIME__: JSON.stringify(sublime),
    __KUMOLYS_PRODUCT__: JSON.stringify(sublime ? 'Kumolys SubLime' : 'Kumolys Substation'),
  };
}
