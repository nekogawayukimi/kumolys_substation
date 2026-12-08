import { useEffect, useState } from 'react';
import { catalogs } from '@kumolys-web/i18n';
import { setLanguage as setEditorLanguage } from '@kumolys-web/apps/substation/ui/lib/language';
import { effectiveLanguage, languageOfTag } from '../../shared/languages';
import { ROW_LANGUAGES } from '@kumolys-web/i18n/apps/table';
import { DESKTOP_TABLE } from './desktopTable';

/** Langue du système : « zh-TW »/« zh-HK » → chinois traditionnel, autre « zh » → simplifié. */
export function systemLanguage(): string {
  return languageOfTag(navigator.language);
}

/** Textes propres à l'app de bureau, ajoutés aux catalogues de Kumolys. */
export function installDesktopTexts(): void {
  for (const [fr, row] of Object.entries(DESKTOP_TABLE))
    ROW_LANGUAGES.forEach((lang, i) => {
      catalogs[lang][fr] ??= row[i]!;
    });
}

/**
 * Langue choisie dans Affichage › Langue (toutes les fenêtres) : appliquée à l'éditeur, qui
 * la garde dans le stockage de sa page (une origine par instance), et rendue pour l'interface
 * de Kumolys (accueil, préférences, connexion).
 */
export async function loadAppLanguage(): Promise<string> {
  const choice = await window.kumolysDesktop.language().catch(() => 'system');
  setEditorLanguage(choice);
  return choice;
}

/** Langue de l'interface, suivie au fil des changements faits dans le menu. */
export function useAppLanguage(initialChoice: string): string {
  const [choice, setChoice] = useState(initialChoice);
  useEffect(
    () =>
      window.kumolysDesktop.onLanguageChange((next) => {
        setEditorLanguage(next);
        setChoice(next);
      }),
    [],
  );
  const lang = effectiveLanguage(choice, navigator.language);
  // Langue que l'interface de Kumolys n'a pas (latin, thaï…) : l'anglais, comme les menus.
  return lang === 'fr' || lang in catalogs ? lang : 'en';
}
