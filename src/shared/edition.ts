/**
 * Édition construite : Kumolys Substation (connectée aux instances Kumolys) ou Kumolys SubLime
 * (même éditeur, sans compte ni instance, dépôt github.com/kumolys/SubLime). Choisie à la
 * construction (`KUMOLYS_EDITION=sublime` ou edition.json, voir scripts/edition.mjs) : le code
 * des instances est retiré du paquet de SubLime par élimination du code mort.
 */
declare const __SUBLIME__: boolean;

export const SUBLIME: boolean = typeof __SUBLIME__ !== 'undefined' && __SUBLIME__;

/** Nom complet de l'app. */
export const PRODUCT_NAME = SUBLIME ? 'Kumolys SubLime' : 'Kumolys Substation';

/** Dépôt public de l'app (code source, versions, tickets). */
export const REPOSITORY = SUBLIME
  ? 'https://github.com/kumolys/SubLime'
  : 'https://github.com/nekogawayukimi/kumolys_substation';

/** Site du partenaire de SubLime (À propos). */
export const PARTNER_URL = 'https://www.yuzuki.tv';
