import { useEffect, useState } from 'react';
import { getLanguage } from '../language';
import { fr } from './strings/fr';
import type { StringKey } from './strings/fr';
import { en } from './strings/en';
import { ja } from './strings/ja';
import { es } from './strings/es';
import { pt } from './strings/pt';
import { it } from './strings/it';
import { la } from './strings/la';
import { ru } from './strings/ru';
import { zhHans } from './strings/zh-Hans';
import { zhHant } from './strings/zh-Hant';
import { ko } from './strings/ko';
import { hi } from './strings/hi';
import { de } from './strings/de';
import { pl } from './strings/pl';
import { nl } from './strings/nl';
import { th } from './strings/th';
import { vi } from './strings/vi';
import { cs } from './strings/cs';
import { sh } from './strings/sh';
import { hu } from './strings/hu';
import { hilichurl } from './strings/hilichurl';

export type { StringKey };

/**
 * Traduction de l'interface (§5.17, Ajouté 14/09/2026, sur demande). Un dictionnaire par langue
 * — `Partial` ici (contrairement à `en.ts`/`ja.ts`/`es.ts`/`pt.ts`/`it.ts`/`la.ts`/`ru.ts`/
 * `zh-Hans.ts`/`zh-Hant.ts`/`ko.ts`/`hi.ts`/`de.ts`/`pl.ts`/`nl.ts`/`vi.ts`/`th.ts`/`cs.ts`/`sh.ts`/
 * `hu.ts`, qui forcent chacun `Record<StringKey, string>` une fois leur chantier de traduction
 * terminé à 100 %) pour permettre à une langue future encore en cours d'être ajoutée par étapes
 * (voir docs/CAHIER_DES_CHARGES.md §5.17) sans bloquer la compilation tant qu'elle n'est pas
 * complète — `t()` se replie alors sur le français pour toute clé encore manquante. Les clés
 * `'zh-Hans'`/`'zh-Hant'` (avec tiret) correspondent aux codes utilisés dans `SUPPORTED_LANGUAGES`
 * (`../language.ts`) — distinction par script, voir l'en-tête de `strings/zh-Hant.ts`. `'sh'`
 * (tchèque/serbo-croate/hongrois ajoutés 14/09/2026, sur demande — tchèque `cs`, serbo-croate `sh`
 * en écriture latine unique, hongrois `hu`) suit le code ISO 639-1 historique du serbo-croate.
 */
const DICTIONARIES: Record<string, Partial<Record<StringKey, string>>> = {
  fr,
  en,
  ja,
  es,
  pt,
  it,
  la,
  ru,
  'zh-Hans': zhHans,
  'zh-Hant': zhHant,
  ko,
  hi,
  de,
  pl,
  nl,
  th,
  vi,
  cs,
  sh,
  hu,
  // Brutocollinus (Genshin Impact, Ajouté 15/11/2026, sur demande) : code d'usage privé BCP-47
  // (`x-`), aucune vraie langue ne peut entrer en collision avec lui — voir strings/hilichurl.ts.
  'x-hilichurl': hilichurl,
};

/**
 * Traduit `key` vers la langue actuellement choisie (voir `getLanguage`, `../language.ts`).
 * Fonction "plate" (pas un hook) : utilisable aussi bien dans le corps d'un composant que hors
 * rendu React (ex. un message de `window.confirm`/`window.prompt`, ou un toast déclenché depuis
 * un gestionnaire d'évènement) — dans ces deux derniers cas, la valeur lue est toujours la
 * langue courante au moment de l'appel, jamais périmée (`getLanguage()` lit `localStorage`
 * directement, pas un état React mis en cache). Repli sur le français si la langue choisie n'a
 * pas (encore) cette clé traduite, ou si la clé elle-même est absente de partout (erreur de
 * frappe : `key` reste alors affichée telle quelle, pour la repérer facilement plutôt que de
 * planter silencieusement).
 */
export function t(key: StringKey, vars?: Record<string, string | number>): string {
  const lang = getLanguage();
  const dict = DICTIONARIES[lang];
  let template = dict?.[key] ?? fr[key] ?? key;
  if (vars) {
    for (const [name, value] of Object.entries(vars)) {
      template = template.split(`{${name}}`).join(String(value));
    }
  }
  return template;
}

/**
 * Hook React : force un re-rendu du composant appelant au changement de langue
 * (`ms:language-changed`, déjà émis par `setLanguage`, voir `../language.ts`) — nécessaire pour
 * tout composant qui n'a pas déjà une autre raison de re-rendre à ce moment (ex. `AppHeader`
 * suit déjà sa propre variable d'état `language` pour la coche du menu Langue, donc n'en a pas
 * besoin ; la plupart des autres composants, si). Renvoie `t` lui-même (identique à l'import
 * direct), l'intérêt du hook est uniquement l'abonnement à l'évènement, pas la fonction.
 */
export function useT(): typeof t {
  const [, forceRender] = useState(0);
  useEffect(() => {
    function onLanguageChanged() {
      forceRender((n) => n + 1);
    }
    document.addEventListener('ms:language-changed', onLanguageChanged);
    return () => document.removeEventListener('ms:language-changed', onLanguageChanged);
  }, []);
  return t;
}
