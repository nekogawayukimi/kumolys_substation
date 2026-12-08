import { catalogs } from '@kumolys-web/i18n';
import { ROW_LANGUAGES } from '@kumolys-web/i18n/apps/table';
import { DESKTOP_TABLE } from './desktopTable';

/** Langue du système : « zh-TW »/« zh-HK » → chinois traditionnel, autre « zh » → simplifié. */
export function systemLanguage(): string {
  const tag = navigator.language;
  if (/^zh-(TW|HK|MO|Hant)/i.test(tag)) return 'zh-Hant';
  if (/^zh/i.test(tag)) return 'zh-Hans';
  return tag.split('-')[0] ?? 'fr';
}

/** Textes propres à l'app de bureau, ajoutés aux catalogues de Kumolys. */
export function installDesktopTexts(): void {
  for (const [fr, row] of Object.entries(DESKTOP_TABLE))
    ROW_LANGUAGES.forEach((lang, i) => {
      catalogs[lang][fr] ??= row[i]!;
    });
}
