/**
 * Traductions d'une app : texte français → ses traductions, dans l'ordre de `ROW_LANGUAGES`.
 * Une ligne par texte garde ensemble toutes les langues d'un même texte : en ajouter un, c'est
 * ajouter une ligne complète (le test `i18n.test.ts` vérifie qu'aucune langue ne manque).
 */
export const ROW_LANGUAGES = [
  'en',
  'de',
  'es',
  'it',
  'pt',
  'nl',
  'pl',
  'ru',
  'hu',
  'cs',
  'ja',
  'ko',
  'zh-Hans',
  'zh-Hant',
] as const;

export type Row = readonly [
  en: string,
  de: string,
  es: string,
  it: string,
  pt: string,
  nl: string,
  pl: string,
  ru: string,
  hu: string,
  cs: string,
  ja: string,
  ko: string,
  zhHans: string,
  zhHant: string,
];

export type Table = Record<string, Row>;
