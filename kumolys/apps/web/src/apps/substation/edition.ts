/**
 * Édition de l'app de bureau donnée à la construction (kumolys_substation, scripts/edition.mjs) :
 * vrai pour Kumolys SubLime, l'édition libre sans instance. Toujours faux dans le cloud.
 */
declare const __SUBLIME__: boolean;
export const SUBLIME: boolean = typeof __SUBLIME__ !== 'undefined' && __SUBLIME__;
