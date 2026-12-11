export interface SupportedLanguage {
  code: string;
  label: string;
}

/**
 * Langues proposées par l'application (§5.17) — toutes intégralement traduites à ce stade.
 * D'autres langues pourront être ajoutées ultérieurement simplement en complétant cette liste
 * (et son fichier de dictionnaire correspondant sous `lib/i18n/strings/`).
 */
// Ordre alphabétique par NOM FRANÇAIS de la langue (Allemand, Anglais, Chinois simplifié...) —
// pas par code ISO ni par label affiché (qui reste dans le script natif de chaque langue et
// rendrait un tri par label incohérent d'un point de vue humain, les scripts n'étant pas tous
// classés dans le même ordre que l'alphabet latin). Choisi car le code/la documentation du
// projet sont en français ; ordre stable à maintenir à chaque ajout de langue (Modifié
// 14/09/2026, sur demande — le menu Langue devenant long, un ordre prévisible aide à repérer
// une langue rapidement). Voir AppHeader.tsx pour l'option « Détecter la langue du système »,
// épinglée en tête du menu séparément de cette liste (elle n'a pas de code dans ce tableau).
export const SUPPORTED_LANGUAGES: SupportedLanguage[] = [
  { code: 'de', label: 'Deutsch' },
  { code: 'en', label: 'English' },
  // Brutocollinus (langue des Hilichurls de Genshin Impact, Ajouté 15/11/2026, sur demande) :
  // langue d'amusement, code d'usage privé BCP-47 (jamais détecté comme langue système).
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

/**
 * Valeur spéciale de préférence (pas un vrai code de SUPPORTED_LANGUAGES) signifiant « détecter
 * automatiquement la langue système » — voir `getLanguagePreference`/`getLanguage` ci-dessous et
 * l'entrée épinglée en tête du menu Langue dans AppHeader.tsx (Ajouté 14/09/2026, sur demande :
 * « avoir en premier dans le menu langue... et en faire le paramètre par défaut »). C'est
 * maintenant la préférence PAR DÉFAUT (aucun choix explicite encore enregistré) — remplace
 * l'ancien `DEFAULT_LANGUAGE` fixé sur 'fr'.
 */
export const SYSTEM_LANGUAGE_CODE = 'system';

/**
 * Langue de repli si la langue système détectée n'est pas prise en charge par l'application (ou
 * si la détection échoue) — l'anglais, sur demande explicite (« la langue fallback... est
 * l'anglais bien entendu »). Distinct de l'ancien `DEFAULT_LANGUAGE` (qui valait 'fr' et servait
 * aussi de repli pour un code invalide passé à `setLanguage` — ce rôle est maintenant tenu par
 * `SYSTEM_LANGUAGE_CODE`, voir plus bas).
 */
export const FALLBACK_LANGUAGE = 'en';

const STORAGE_KEY = 'moetomo-language';

/**
 * Fait correspondre un tag de langue façon BCP-47 (`navigator.language`, ex. "fr-FR", "zh-TW",
 * "pt-BR") à un code de SUPPORTED_LANGUAGES, ou `null` si aucune correspondance. Cas particulier
 * du chinois : la sous-balise de base ("zh") ne suffit pas à distinguer simplifié/traditionnel,
 * il faut regarder la sous-balise de script ("Hant") ou la région (Taïwan/Hong Kong/Macao pour le
 * traditionnel ; tout le reste, y compris "zh" nu, pour le simplifié — cohérent avec le choix
 * déjà documenté dans HistoryPanel.tsx pour zh-CN/zh-TW).
 */
function matchSupportedLanguage(tag: string): string | null {
  const lower = tag.toLowerCase();
  if (lower.startsWith('zh')) {
    return /hant|-tw$|-hk$|-mo$/.test(lower) ? 'zh-Hant' : 'zh-Hans';
  }
  const base = lower.split('-')[0];
  const found = SUPPORTED_LANGUAGES.find((lang) => lang.code.toLowerCase() === base);
  return found ? found.code : null;
}

/**
 * Langue du bureau de Kumolys, que la fenêtre Substation passe dans l'adresse de sa page
 * (`?lang=fr`) ; `null` hors de Kumolys ou pour une langue que Substation n'a pas.
 */
let hostLanguage: string | null = null;

/** Langue du bureau donnée directement (fenêtres de Substation affichées hors de sa page, comme
 *  Réglages › Scripts) ; prioritaire sur l'adresse de la page. */
export function setHostLanguage(code: string | null): void {
  hostLanguage = code ? matchSupportedLanguage(code) : null;
}

export function desktopLanguage(): string | null {
  if (hostLanguage) return hostLanguage;
  try {
    const lang = new URLSearchParams(window.location.search).get('lang');
    return lang ? matchSupportedLanguage(lang) : null;
  } catch {
    return null;
  }
}

/**
 * Détecte la langue système à partir des préférences du navigateur (`navigator.languages`,
 * liste ordonnée par préférence quand disponible, sinon `navigator.language` seul), et la fait
 * correspondre à une langue prise en charge. Repli sur `FALLBACK_LANGUAGE` (anglais) si aucune
 * des langues préférées du navigateur n'est prise en charge, ou si `navigator` est indisponible
 * pour une raison quelconque.
 */
export function detectSystemLanguage(): string {
  // Dans Kumolys, le « système » est le bureau : sa langue arrive dans l'adresse de la page.
  const desktop = desktopLanguage();
  if (desktop) return desktop;
  try {
    const candidates: readonly string[] =
      typeof navigator !== 'undefined' && navigator.languages && navigator.languages.length > 0
        ? navigator.languages
        : typeof navigator !== 'undefined' && navigator.language
          ? [navigator.language]
          : [];
    for (const tag of candidates) {
      const match = matchSupportedLanguage(tag);
      if (match) return match;
    }
  } catch {
    // navigator indisponible/inattendu : repli sur FALLBACK_LANGUAGE ci-dessous.
  }
  return FALLBACK_LANGUAGE;
}

/**
 * Préférence BRUTE actuellement enregistrée (persistée en localStorage) : soit un code explicite
 * de SUPPORTED_LANGUAGES choisi par l'utilisateur, soit `SYSTEM_LANGUAGE_CODE` — valeur par
 * défaut si rien n'est encore enregistré (première visite) ou si le localStorage est
 * indisponible. Distincte de `getLanguage()` ci-dessous, qui renvoie toujours un code concret
 * (résout `SYSTEM_LANGUAGE_CODE` via `detectSystemLanguage`) : cette version brute sert
 * uniquement à savoir si l'utilisateur est en mode détection automatique (pour la coche du menu
 * dans AppHeader.tsx, et pour synchroniser correctement cette préférence entre appareils dans un
 * même compte — voir `lib/preferences.ts`, qui doit propager 'system' tel quel plutôt qu'une
 * langue déjà résolue).
 */
export function getLanguagePreference(): string {
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    if (
      stored &&
      (stored === SYSTEM_LANGUAGE_CODE || SUPPORTED_LANGUAGES.some((lang) => lang.code === stored))
    ) {
      return stored;
    }
  } catch {
    // localStorage indisponible (navigation privée, etc.) : on retombe sur la détection système.
  }
  return SYSTEM_LANGUAGE_CODE;
}

/**
 * Langue EFFECTIVE actuellement utilisée par l'interface (`t()`, horodatage de l'historique,
 * langue par défaut du vérificateur orthographique...) — toujours un code concret de
 * SUPPORTED_LANGUAGES, jamais `SYSTEM_LANGUAGE_CODE` lui-même : résout la préférence brute via
 * `detectSystemLanguage()` si elle vaut `SYSTEM_LANGUAGE_CODE`.
 */
export function getLanguage(): string {
  const pref = getLanguagePreference();
  return pref === SYSTEM_LANGUAGE_CODE ? detectSystemLanguage() : pref;
}

/**
 * Change la préférence de langue et prévient le reste de l'application. `code` peut être un code
 * de SUPPORTED_LANGUAGES ou `SYSTEM_LANGUAGE_CODE` (détection automatique) ; toute autre valeur
 * retombe sur `SYSTEM_LANGUAGE_CODE` plutôt que sur une langue fixe, cohérent avec celui-ci comme
 * préférence par défaut. L'évènement `ms:language-changed` transporte à la fois la langue
 * EFFECTIVE (`code`, ce que `t()`/l'horodatage utilisent déjà) et la préférence BRUTE
 * (`preference`, pour la coche du menu dans AppHeader.tsx).
 */
export function setLanguage(code: string): string {
  const valid =
    code === SYSTEM_LANGUAGE_CODE || SUPPORTED_LANGUAGES.some((lang) => lang.code === code)
      ? code
      : SYSTEM_LANGUAGE_CODE;
  try {
    window.localStorage.setItem(STORAGE_KEY, valid);
  } catch {
    // ignore
  }
  const effective = valid === SYSTEM_LANGUAGE_CODE ? detectSystemLanguage() : valid;
  document.dispatchEvent(
    new CustomEvent('ms:language-changed', { detail: { code: effective, preference: valid } }),
  );
  return effective;
}
