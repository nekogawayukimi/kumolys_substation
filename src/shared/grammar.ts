/**
 * Correcteur de Substation dans l'app (maquettes validées par Yukimi le 09/12/2026) :
 * LanguageTool livré avec l'app et son Java minimal, hors ligne. Mêmes requêtes et réponses
 * que la route /api/v1/substation/grammar de Kumolys.
 */
export const GRAMMAR_IPC = {
  check: 'grammar:check',
  status: 'grammar:status',
  setPrefs: 'grammar:prefs',
} as const;

/** Préférences › Correcteur. */
export interface GrammarPrefs {
  /** Fenêtres d'instance aussi vérifiées par le moteur de l'ordinateur (sinon : l'instance). */
  alwaysLocal: boolean;
}

export const DEFAULT_GRAMMAR_PREFS: GrammarPrefs = { alwaysLocal: true };

export interface GrammarStatus {
  /** Fichiers du moteur et Java présents. */
  available: boolean;
  running: boolean;
  prefs: GrammarPrefs;
}

export interface GrammarCheckInput {
  language: string;
  texts: string[];
  picky?: boolean;
  disabledRules?: string[];
  disabledCategories?: string[];
}

export interface GrammarMatchOut {
  offset: number;
  length: number;
  message: string;
  shortMessage: string;
  ruleId: string;
  ruleDescription: string;
  categoryId: string;
  categoryName: string;
  issueType: string;
  url?: string;
  replacements: string[];
}

/** `none` : moteur absent (Android, ou Java manquant) ; l'éditeur passe alors par l'instance. */
export interface GrammarCheckOutput {
  engine: 'languagetool' | 'none';
  results: GrammarMatchOut[][];
}

/** Bornes des requêtes, comme côté serveur. */
export const GRAMMAR_LIMITS = { texts: 2000, chars: 2000, total: 400_000 } as const;

/** Requête reçue d'une fenêtre, vérifiée ; null si elle sort des bornes. */
export function parseGrammarInput(raw: unknown): GrammarCheckInput | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const strings = (v: unknown, max: number, len: number) =>
    Array.isArray(v) && v.length <= max && v.every((s) => typeof s === 'string' && s.length <= len)
      ? (v as string[])
      : null;
  if (typeof r.language !== 'string' || !/^[a-z]{2}(-[A-Z]{2})?$/.test(r.language)) return null;
  const texts = strings(r.texts, GRAMMAR_LIMITS.texts, GRAMMAR_LIMITS.chars);
  if (!texts || texts.reduce((n, t) => n + t.length, 0) > GRAMMAR_LIMITS.total) return null;
  const rules = r.disabledRules === undefined ? [] : strings(r.disabledRules, 500, 100);
  const cats = r.disabledCategories === undefined ? [] : strings(r.disabledCategories, 100, 100);
  if (!rules || !cats) return null;
  if (r.picky !== undefined && typeof r.picky !== 'boolean') return null;
  return {
    language: r.language,
    texts,
    picky: r.picky === true,
    disabledRules: rules,
    disabledCategories: cats,
  };
}
