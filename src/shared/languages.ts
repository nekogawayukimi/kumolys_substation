/**
 * Langue de l'app, choisie dans Affichage › Langue (Yukimi, 1.1.2 : aussi depuis l'accueil).
 * Une seule langue pour toutes les fenêtres : menus du système, accueil, éditeur, instances.
 * Même liste que l'éditeur (SUPPORTED_LANGUAGES de Substation, vérifié par un test).
 */
export const SYSTEM_LANGUAGE = 'system';

export const APP_LANGUAGES: readonly { code: string; label: string }[] = [
  { code: 'de', label: 'Deutsch' },
  { code: 'en', label: 'English' },
  { code: 'x-hilichurl', label: 'Brutocollinus' },
  { code: 'zh-Hans', label: '简体中文' },
  { code: 'zh-Hant', label: '繁體中文' },
  { code: 'ko', label: '한국어' },
  { code: 'es', label: 'Español' },
  { code: 'fr', label: 'Français' },
  { code: 'hi', label: 'हिन्दी' },
  { code: 'hu', label: 'Magyar' },
  { code: 'it', label: 'Italiano' },
  { code: 'ja', label: '日本語' },
  { code: 'la', label: 'Latina' },
  { code: 'nl', label: 'Nederlands' },
  { code: 'pl', label: 'Polski' },
  { code: 'pt', label: 'Português' },
  { code: 'ru', label: 'Русский' },
  { code: 'sh', label: 'Srpskohrvatski' },
  { code: 'cs', label: 'Čeština' },
  { code: 'th', label: 'ไทย' },
  { code: 'vi', label: 'Tiếng Việt' },
];

/** Choix valide : « system » ou une langue de la liste. */
export function isLanguageChoice(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    (value === SYSTEM_LANGUAGE || APP_LANGUAGES.some((l) => l.code === value))
  );
}

/** Langue d'une étiquette BCP 47 (« zh-TW » → chinois traditionnel, autre « zh » → simplifié). */
export function languageOfTag(tag: string): string {
  if (/^zh-(TW|HK|MO|Hant)/i.test(tag)) return 'zh-Hant';
  if (/^zh/i.test(tag)) return 'zh-Hans';
  return tag.split('-')[0]?.toLowerCase() || 'fr';
}

/** Langue réellement employée pour un choix (« system » : celle de l'ordinateur). */
export function effectiveLanguage(choice: string, systemTag: string): string {
  return choice === SYSTEM_LANGUAGE ? languageOfTag(systemTag) : choice;
}
