import { createContext, useCallback, useContext, useEffect, type ReactNode } from 'react';
import { DEFAULT_LANGUAGE, isLanguage, localeOf, type LanguageCode } from '@kumolys/shared';
import { cs } from './cs';
import { de } from './de';
import { en } from './en';
import { es } from './es';
import { hu } from './hu';
import { it } from './it';
import { ja } from './ja';
import { ko } from './ko';
import { nl } from './nl';
import { pl } from './pl';
import { pt } from './pt';
import { ru } from './ru';
import { zhHans } from './zh-Hans';
import { zhHant } from './zh-Hant';
import { APP_TABLES, COMMON_TABLE } from './apps';
import { ROW_LANGUAGES } from './apps/table';

/**
 * Traduction de l'interface du bureau. Le texte français est la clé : `t('Fichiers')`. Une
 * langue est un catalogue « français → traduction » ; un texte absent du catalogue est en
 * anglais s'il y est traduit, sinon en français : il n'empêche rien de fonctionner. Les variables s'écrivent `{nom}` :
 * `t('{n} résultats', { n: 3 })`.
 */
const CATALOGS: Record<Exclude<LanguageCode, 'fr'>, Record<string, string>> = {
  en,
  de,
  es,
  it,
  pt,
  nl,
  pl,
  ru,
  hu,
  cs,
  ja,
  ko,
  'zh-Hans': zhHans,
  'zh-Hant': zhHant,
};

// Les apps ont leurs textes dans `./apps` (une ligne par texte, toutes les langues) : on les
// ajoute aux catalogues. Le bureau garde la main sur un texte qu'il traduit déjà.
for (const table of [COMMON_TABLE, ...Object.values(APP_TABLES)])
  for (const [fr, row] of Object.entries(table))
    ROW_LANGUAGES.forEach((lang, i) => {
      CATALOGS[lang][fr] ??= row[i]!;
    });

/**
 * Marque un texte à traduire là où `t` n'existe pas encore (constante de module) : il est
 * traduit plus tard, à l'affichage, par `t(texte)`. Le test vérifie qu'il a sa traduction.
 */
export const N_ = (text: string): string => text;

export type Vars = Record<string, string | number>;

/**
 * Un même mot français peut avoir deux sens (« Présentation » : le menu, ou un diaporama) : la
 * clé du sens rare commence par son contexte entre crochets, `[diaporama] Présentation`, que le
 * français n'affiche pas.
 */
const withoutContext = (text: string) => text.replace(/^\[[^\]]+\] /, '');

export function translate(language: string, text: string, vars?: Vars): string {
  const lang = isLanguage(language) ? language : DEFAULT_LANGUAGE;
  const out =
    lang === 'fr'
      ? withoutContext(text)
      : (CATALOGS[lang][text] ?? en[text] ?? withoutContext(text));
  return vars ? out.replace(/\{(\w+)\}/g, (m, k: string) => String(vars[k] ?? m)) : out;
}

/** Les textes de toutes les langues, pour vérifier les catalogues. */
export const catalogs = CATALOGS;

const LanguageContext = createContext<LanguageCode>(DEFAULT_LANGUAGE);

/** Langue de la personne connectée, pour le code hors composants (formats de date, tailles). */
let currentLanguage: LanguageCode = DEFAULT_LANGUAGE;

/** `t` hors composant : dans la langue de la personne connectée. */
export const tNow = (text: string, vars?: Vars): string => translate(currentLanguage, text, vars);

/** Paramètres régionaux de la langue de la personne (« de-DE »…), pour les dates et nombres. */
export const currentLocale = (): string => localeOf(currentLanguage);

function setCurrentLanguage(lang: LanguageCode): void {
  currentLanguage = lang;
}

/**
 * Langue du navigateur, pour les écrans sans compte (connexion, installation, partage public) :
 * la première langue de Kumolys parmi celles que la personne préfère, sinon le français.
 */
export function browserLanguage(): LanguageCode {
  if (typeof navigator === 'undefined' || import.meta.env.MODE === 'test') return DEFAULT_LANGUAGE;
  const tags = navigator.languages?.length ? navigator.languages : [navigator.language];
  for (const tag of tags) {
    const [base = '', ...rest] = tag.split('-');
    if (base === 'zh')
      return rest.some((r) => /^(hant|tw|hk|mo)$/i.test(r)) ? 'zh-Hant' : 'zh-Hans';
    if (isLanguage(base)) return base;
  }
  return DEFAULT_LANGUAGE;
}

/** Langue de la personne connectée, pour tout ce qui est en dessous. */
export function LanguageProvider({
  language,
  children,
}: {
  language?: string;
  children: ReactNode;
}) {
  const lang = isLanguage(language) ? language : DEFAULT_LANGUAGE;
  // Avant le rendu des enfants : leurs formats de date suivent déjà la langue.
  setCurrentLanguage(lang);
  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);
  return <LanguageContext.Provider value={lang}>{children}</LanguageContext.Provider>;
}

export function useLanguage(): LanguageCode {
  return useContext(LanguageContext);
}

/** `t` dans la langue de la personne, et ses paramètres régionaux pour les dates. */
export function useT(): { t: (text: string, vars?: Vars) => string; locale: string } {
  const lang = useLanguage();
  const t = useCallback((text: string, vars?: Vars) => translate(lang, text, vars), [lang]);
  return { t, locale: localeOf(lang) };
}
