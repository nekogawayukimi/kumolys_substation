/**
 * Langues de l'interface : le français d'abord, puis l'anglais, les principales langues
 * officielles européennes, le russe, le hongrois, le tchèque, le japonais, le coréen et le chinois (simplifié et traditionnel).
 * Le texte français sert de clé : une langue est un catalogue « texte français → traduction »
 * (apps/web/src/i18n/) ; ce qui y manque est en anglais s'il existe, sinon en français.
 * Substation et les apps ex-Craft ont leurs propres traductions dans ces langues.
 */
export const LANGUAGES = [
  { code: 'fr', name: 'Français', locale: 'fr-FR' },
  { code: 'en', name: 'English', locale: 'en-GB' },
  { code: 'de', name: 'Deutsch', locale: 'de-DE' },
  { code: 'es', name: 'Español', locale: 'es-ES' },
  { code: 'it', name: 'Italiano', locale: 'it-IT' },
  { code: 'pt', name: 'Português', locale: 'pt-PT' },
  { code: 'nl', name: 'Nederlands', locale: 'nl-NL' },
  { code: 'pl', name: 'Polski', locale: 'pl-PL' },
  { code: 'ru', name: 'Русский', locale: 'ru-RU' },
  { code: 'hu', name: 'Magyar', locale: 'hu-HU' },
  { code: 'cs', name: 'Čeština', locale: 'cs-CZ' },
  { code: 'ja', name: '日本語', locale: 'ja-JP' },
  { code: 'ko', name: '한국어', locale: 'ko-KR' },
  { code: 'zh-Hans', name: '简体中文', locale: 'zh-CN' },
  { code: 'zh-Hant', name: '繁體中文', locale: 'zh-TW' },
] as const;

export type LanguageCode = (typeof LANGUAGES)[number]['code'];
export const LANGUAGE_CODES = LANGUAGES.map((l) => l.code) as [LanguageCode, ...LanguageCode[]];
export const DEFAULT_LANGUAGE: LanguageCode = 'fr';

export const isLanguage = (v: unknown): v is LanguageCode =>
  typeof v === 'string' && (LANGUAGE_CODES as string[]).includes(v);

/** Paramètres régionaux (dates, nombres) d'une langue. */
export const localeOf = (code: string | undefined): string =>
  LANGUAGES.find((l) => l.code === code)?.locale ?? 'fr-FR';
