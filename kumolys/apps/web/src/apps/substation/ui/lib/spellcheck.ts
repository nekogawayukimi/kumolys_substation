import { apiFetch } from './http';
import { stripAssOverrideTags } from '@kumolys/subtitle-core';

// Préfixes d'élision français courants : grammaticalement corrects devant une voyelle, on les
// retire du mot à vérifier sans les vérifier eux-mêmes (voir tokenizeLineForSpellcheck ci-dessous,
// §5.16 « Vérifier l'orthographe »).
const ELISION_PREFIXES = new Set([
  'l',
  'd',
  'j',
  'n',
  'm',
  's',
  't',
  'c',
  'qu',
  'jusqu',
  'lorsqu',
  'puisqu',
  'quoiqu',
  'presqu',
  'entr',
]);

// Classes de caractères "lettre" par langue (Ajouté 14/09/2026, sur demande, pour
// anglais/russe/espagnol — voir apps/server/src/lib/spellcheck.ts pour le détail des
// dictionnaires câblés côté serveur). Le français et l'espagnol partagent le même alphabet latin
// accentué (Ñ/ñ notamment déjà couverts par la plage Ø-ö ci-dessous) ; l'anglais n'a besoin que
// des lettres de base, mais réutiliser la même plage latine ne change rien pour lui. Le russe,
// en alphabet cyrillique, nécessite sa propre plage Unicode (Ѐ-ӿ, bloc cyrillique de
// base — couvre notamment Ёё, en dehors de la plage А-я). Le japonais n'a PAS de plage dédiée
// ici : voir spellcheck.ts côté serveur pour pourquoi il n'est de toute façon pas câblé (mots
// non séparés par des espaces, architecture Hunspell inadaptée) — le texte japonais ne
// correspondant à aucune des classes ci-dessous, tokenizeLineForSpellcheck y renvoie simplement
// une liste vide, sans erreur.
const LATIN_WORD_CHARS = 'A-Za-zÀ-ÖØ-öø-ÿ';
const CYRILLIC_WORD_CHARS = 'Ѐ-ӿ';

function wordCharClassForLanguage(language: string): string {
  return language === 'ru' ? CYRILLIC_WORD_CHARS : LATIN_WORD_CHARS;
}

/**
 * Découpe le texte affiché d'une ligne (balises ASS et \N/\n/\h retirés) en mots à vérifier,
 * pour la langue donnée (`language`, un des codes de `SUPPORTED_LANGUAGES` — `'fr'` par défaut,
 * comportement historique inchangé). **Élision propre au français uniquement** : en français,
 * les mots liés par une apostrophe (élision, ex. "qu'il", "l'école") sont scindés — le préfixe
 * d'élision est retiré du décompte, seul le reste est vérifié (voir ELISION_PREFIXES). Pour les
 * autres langues câblées (anglais/russe/espagnol), un mot lié par apostrophe (ex. une contraction
 * anglaise "don't") est vérifié tel quel, en un seul morceau — l'élision française ne se
 * généralise pas telle quelle ailleurs. Les fragments/mots d'un seul caractère sont ignorés
 * (initiales, etc. — limite assumée : quelques mots russes légitimes d'une seule lettre, comme
 * "и"/"в"/"к", ne sont donc jamais vérifiés, simplement pas signalés en cas de faute).
 */
export function tokenizeLineForSpellcheck(rawText: string, language: string = 'fr'): string[] {
  const visible = stripAssOverrideTags(rawText)
    .replace(/\\N|\\n/g, ' ')
    .replace(/\\h/g, ' ');
  const wordChars = wordCharClassForLanguage(language);
  const pattern = new RegExp(`[${wordChars}]+(?:['’][${wordChars}]+)*`, 'g');
  const matches = visible.match(pattern) ?? [];
  const words: string[] = [];
  for (const match of matches) {
    if (language !== 'fr') {
      if (match.length >= 2) words.push(match);
      continue;
    }
    const fragments = match.split(/['’]/);
    fragments.forEach((fragment, i) => {
      if (!fragment) return;
      const isLast = i === fragments.length - 1;
      if (!isLast && ELISION_PREFIXES.has(fragment.toLowerCase())) return;
      if (fragment.length < 2) return;
      words.push(fragment);
    });
  }
  return words;
}

export interface SpellcheckWordResult {
  word: string;
  correct: boolean;
  suggestions: string[];
}

export interface SpellcheckResponse {
  /** false si la langue demandée n'a pas encore de dictionnaire côté serveur. */
  supported: boolean;
  results: SpellcheckWordResult[];
}

/** Appelle POST /api/spellcheck (apps/server/src/routes/spellcheck.ts) pour une liste de mots. */
export async function checkSpelling(
  language: string,
  words: string[],
): Promise<SpellcheckResponse> {
  const res = await apiFetch('/api/spellcheck', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ language, words }),
  });
  if (!res.ok) throw new Error("Le correcteur orthographique n'a pas répondu correctement.");
  return res.json();
}

// Caractères "mots" (accents compris) utilisés pour délimiter un mot lors du remplacement d'une
// suggestion (voir SpellcheckModal) — un remplacement mot-entier, pas une sous-chaîne.
const WORD_BOUNDARY_CHARS = "A-Za-zÀ-ÖØ-öø-ÿ'’";

/** Remplace toutes les occurrences mot-entier de `word` par `replacement` dans `text` (hors balises ASS). */
export function replaceWholeWordOutsideTags(
  text: string,
  word: string,
  replacement: string,
): string {
  const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const regex = new RegExp(
    `(?<![${WORD_BOUNDARY_CHARS}])${escaped}(?![${WORD_BOUNDARY_CHARS}])`,
    'g',
  );
  return text
    .split(/(\{[^}]*\})/g)
    .map((chunk) =>
      chunk.startsWith('{') && chunk.endsWith('}') ? chunk : chunk.replace(regex, replacement),
    )
    .join('');
}
