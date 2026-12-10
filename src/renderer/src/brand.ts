import substationLogo from './logo.png';
import sublimeLogo from './sublime-logo.png';
import { PRODUCT_NAME, SUBLIME } from '../../shared/edition';

/** Logo de l'app construite (Kumolys Substation ou Kumolys SubLime). */
export const logo: string = SUBLIME ? sublimeLogo : substationLogo;

if (SUBLIME && typeof document !== 'undefined') {
  document.documentElement.classList.add('sublime');
  document.title = document.title.replace('Kumolys Substation', PRODUCT_NAME);
}

/** Texte traduit qui nomme Kumolys Substation, sous le nom de l'app construite. */
export function productText(text: string): string {
  return SUBLIME ? text.replaceAll('Kumolys Substation', PRODUCT_NAME) : text;
}

/** Résumé d'un modèle de projet : « Substation » devient « SubLime » dans Kumolys SubLime. */
export function templateText(text: string): string {
  return SUBLIME ? text.replaceAll('Substation', 'SubLime') : text;
}
