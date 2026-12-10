import type { SubtitleLine, SubtitleProject } from '@kumolys/subtitle-core';
import { substationHost } from '../../hostServices';
import { apiFetch } from './http';
import { getLanguage } from './language';

/**
 * Correcteur de Substation (maquettes validées par Yukimi le 09/12/2026) : orthographe,
 * grammaire, typographie et style, façon Antidote. Le moteur est LanguageTool, sur l'instance
 * (POST /api/v1/substation/grammar) ou dans l'app pour ordinateur (hostServices.grammar).
 *
 * Le texte d'une ligne est vérifié tel qu'il s'affiche : balises ASS {…} retirées, \N et \n
 * changés en espace, \h en espace insécable. Chaque caractère vérifié garde sa place dans le
 * texte brut, pour souligner et corriger au bon endroit sans toucher aux balises.
 */

export type GrammarKind = 'spelling' | 'grammar' | 'typography' | 'style';
export const GRAMMAR_KINDS: GrammarKind[] = ['spelling', 'grammar', 'typography', 'style'];
export type GrammarEngine = 'languagetool' | 'hunspell' | 'none';

/** Une détection telle que le moteur la donne (positions dans le texte vérifié). */
export interface RawGrammarMatch {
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

/** Une détection rapportée au texte brut d'une ligne. */
export interface GrammarIssue {
  kind: GrammarKind;
  /** Position dans le texte brut (balises comprises), fin exclue. */
  start: number;
  end: number;
  /** Texte visible concerné. */
  text: string;
  message: string;
  ruleId: string;
  ruleDescription: string;
  categoryName: string;
  replacements: string[];
  url?: string;
}

/** Langues proposées (codes de LanguageTool). */
export const GRAMMAR_LANGUAGES = [
  'fr-FR',
  'fr-BE',
  'fr-CH',
  'fr-CA',
  'en-US',
  'en-GB',
  'en-CA',
  'en-AU',
  'es',
  'it',
  // Russe : orthographe seule (dictionnaire Hunspell de l'instance), comme avant le correcteur.
  'ru',
] as const;
export type GrammarLanguage = (typeof GRAMMAR_LANGUAGES)[number];
/** « Ne pas vérifier » (langue d'un style : panneaux, karaoké en japonais…). */
export const NO_CHECK = 'none';

export function isGrammarLanguage(code: string): code is GrammarLanguage {
  return (GRAMMAR_LANGUAGES as readonly string[]).includes(code);
}

/** Règles qui signalent les tournures orales voulues dans un dialogue (« Je sais pas »). */
export const ORAL_RULES = ['P_V_PAS', 'BARBARISME_TU', 'IL_Y_A', 'Y_A'];
const ORAL_WORDS = new Set(['chuis', 'ouais', 'ouaip', 'bah', 'bof', 'hein', 'euh', 'pfff']);
/** Règles des espaces de la typographie française (désactivées si la typographie est « off »). */
export const FRENCH_SPACE_RULES = ['FRENCH_WHITESPACE', 'FRENCH_WHITESPACE_STRICT'];

export type TypographyMode = 'h' | 'unicode' | 'off';

/** Réglages du correcteur, liés au compte (préférences de Substation). */
export interface GrammarSettings {
  /** Soulignés dans « Ligne en cours » pendant la frappe. */
  live: boolean;
  grammar: boolean;
  style: boolean;
  /** Espaces avant ! ? : ; — corrigées en \h, en espace insécable Unicode, ou non signalées. */
  typography: TypographyMode;
  /** Ne pas signaler les tournures orales des dialogues. */
  oral: boolean;
  /** Mon dictionnaire. */
  userWords: string[];
  /** Règles ignorées partout. */
  ignoredRules: string[];
}

export const DEFAULT_GRAMMAR_SETTINGS: GrammarSettings = {
  live: true,
  grammar: true,
  style: true,
  typography: 'h',
  oral: true,
  userWords: [],
  ignoredRules: [],
};

export const USER_WORDS_MAX = 5000;

export function normalizeGrammarSettings(value: unknown): GrammarSettings {
  const v = (value && typeof value === 'object' ? value : {}) as Partial<GrammarSettings>;
  const strings = (x: unknown, max: number) =>
    Array.isArray(x)
      ? [
          ...new Set(
            x.filter((s): s is string => typeof s === 'string' && s.length > 0 && s.length <= 100),
          ),
        ].slice(0, max)
      : [];
  return {
    live: typeof v.live === 'boolean' ? v.live : DEFAULT_GRAMMAR_SETTINGS.live,
    grammar: typeof v.grammar === 'boolean' ? v.grammar : DEFAULT_GRAMMAR_SETTINGS.grammar,
    style: typeof v.style === 'boolean' ? v.style : DEFAULT_GRAMMAR_SETTINGS.style,
    typography:
      v.typography === 'h' || v.typography === 'unicode' || v.typography === 'off'
        ? v.typography
        : DEFAULT_GRAMMAR_SETTINGS.typography,
    oral: typeof v.oral === 'boolean' ? v.oral : DEFAULT_GRAMMAR_SETTINGS.oral,
    userWords: strings(v.userWords, USER_WORDS_MAX),
    ignoredRules: strings(v.ignoredRules, 500),
  };
}

// ---------------------------------------------------------------------------------------------
// Texte vérifié ↔ texte brut

export interface CheckableText {
  /** Texte tel qu'il s'affiche. */
  text: string;
  /** Pour chaque caractère de `text` : début et fin (exclue) dans le texte brut. */
  starts: number[];
  ends: number[];
}

export function toCheckable(raw: string): CheckableText {
  let text = '';
  const starts: number[] = [];
  const ends: number[] = [];
  let i = 0;
  while (i < raw.length) {
    const c = raw[i];
    if (c === '{') {
      const close = raw.indexOf('}', i + 1);
      if (close !== -1) {
        i = close + 1;
        continue;
      }
    }
    if (c === '\\' && i + 1 < raw.length) {
      const n = raw[i + 1];
      if (n === 'N' || n === 'n' || n === 'h') {
        text += n === 'h' ? '\u00a0' : ' ';
        starts.push(i);
        ends.push(i + 2);
        i += 2;
        continue;
      }
    }
    text += c;
    starts.push(i);
    ends.push(i + 1);
    i += 1;
  }
  return { text, starts, ends };
}

export function classifyMatch(m: RawGrammarMatch): GrammarKind {
  const issue = m.issueType.toLowerCase();
  const cat = m.categoryId.toUpperCase();
  if (issue === 'misspelling' || cat === 'TYPOS') return 'spelling';
  if (
    issue === 'typographical' ||
    issue === 'whitespace' ||
    ['TYPOGRAPHY', 'PUNCTUATION', 'CASING'].includes(cat) ||
    /WHITESPACE|ESPACE|APOS|QUOTE|GUILLEMET|TYPO|PUNCT|UPPERCASE|COMMA/.test(m.ruleId)
  )
    return 'typography';
  if (
    issue === 'style' ||
    issue === 'register' ||
    issue === 'locale-violation' ||
    issue === 'duplication' ||
    [
      'STYLE',
      'REDUNDANCY',
      'REPETITIONS',
      'REPETITIONS_STYLE',
      'PLAIN_ENGLISH',
      'CREATIVE_WRITING',
      'REGIONALISMS',
      'CAT_TOURS_CRITIQUES',
      'CAT_PLEONASMES',
      'CAT_ANGLICISMES',
      'CAT_REGIONALISMES',
      'TEXT_ANALYSIS',
    ].includes(cat)
  )
    return 'style';
  return 'grammar';
}

/** Rapporte les détections d'une ligne à son texte brut. */
export function toIssues(
  raw: string,
  checkable: CheckableText,
  matches: RawGrammarMatch[],
): GrammarIssue[] {
  const out: GrammarIssue[] = [];
  for (const m of matches) {
    if (m.length <= 0 || m.offset < 0 || m.offset + m.length > checkable.text.length) continue;
    out.push({
      kind: classifyMatch(m),
      start: checkable.starts[m.offset],
      end: checkable.ends[m.offset + m.length - 1],
      text: checkable.text.slice(m.offset, m.offset + m.length),
      message: m.message,
      ruleId: m.ruleId,
      ruleDescription: m.ruleDescription,
      categoryName: m.categoryName,
      replacements: m.replacements,
      ...(m.url ? { url: m.url } : {}),
    });
  }
  return out;
}

/**
 * Remplace la partie signalée par une suggestion. Les balises ASS prises dans la partie sont
 * gardées (placées devant le remplacement) ; les espaces insécables deviennent \h si réglé.
 */
export function applyReplacement(
  raw: string,
  issue: Pick<GrammarIssue, 'start' | 'end'>,
  replacement: string,
  typography: TypographyMode = 'h',
): string {
  const slice = raw.slice(issue.start, issue.end);
  const tags = (slice.match(/\{[^}]*\}/g) ?? []).join('');
  let value = replacement;
  if (typography === 'h') value = value.replace(/[\u00a0\u202f]/g, '\\h');
  return raw.slice(0, issue.start) + tags + value + raw.slice(issue.end);
}

/** Applique plusieurs corrections d'une même ligne (de la fin vers le début). */
export function applyReplacements(
  raw: string,
  fixes: { issue: Pick<GrammarIssue, 'start' | 'end'>; replacement: string }[],
  typography: TypographyMode = 'h',
): string {
  const sorted = [...fixes].sort((a, b) => b.issue.start - a.issue.start);
  let text = raw;
  let limit = Infinity;
  for (const fix of sorted) {
    if (fix.issue.end > limit) continue; // chevauchement : on garde la plus à droite
    text = applyReplacement(text, fix.issue, fix.replacement, typography);
    limit = fix.issue.start;
  }
  return text;
}

// ---------------------------------------------------------------------------------------------
// Langue et dictionnaire du projet (en-tête [Script Info], communs aux co-éditeurs)

export const INFO_LANGUAGE = 'Kumolys Spellcheck Language';
export const INFO_STYLES = 'Kumolys Spellcheck Styles';
export const INFO_WORDS = 'Kumolys Spellcheck Words';

/** Langue par défaut : celle de l'interface si elle est proposée, sinon le français. */
export function defaultGrammarLanguage(): GrammarLanguage {
  const ui = getLanguage().split('-')[0];
  if (ui === 'en') return 'en-US';
  if (ui === 'es') return 'es';
  if (ui === 'it') return 'it';
  return 'fr-FR';
}

export function projectLanguage(project: SubtitleProject | null): GrammarLanguage {
  const code = project?.scriptInfo.rawExtra[INFO_LANGUAGE]?.trim() ?? '';
  return isGrammarLanguage(code) ? code : defaultGrammarLanguage();
}

/** Langue par nom de style (code ou NO_CHECK). */
export function styleLanguages(project: SubtitleProject | null): Record<string, string> {
  const raw = project?.scriptInfo.rawExtra[INFO_STYLES] ?? '';
  const out: Record<string, string> = {};
  for (const part of raw.split(';')) {
    const eq = part.lastIndexOf('=');
    if (eq <= 0) continue;
    let name: string;
    try {
      name = decodeURIComponent(part.slice(0, eq).trim());
    } catch {
      continue;
    }
    const code = part.slice(eq + 1).trim();
    if (code === NO_CHECK || isGrammarLanguage(code)) out[name] = code;
  }
  return out;
}

export function serializeStyleLanguages(map: Record<string, string>): string {
  return Object.entries(map)
    .map(([name, code]) => `${encodeURIComponent(name)}=${code}`)
    .join(';');
}

export function projectWords(project: SubtitleProject | null): string[] {
  const raw = project?.scriptInfo.rawExtra[INFO_WORDS] ?? '';
  return raw
    .split('|')
    .map((w) => w.trim())
    .filter(Boolean);
}

export function serializeWords(words: string[]): string {
  return [...new Set(words.map((w) => w.replace(/\|/g, '').trim()).filter(Boolean))].join('|');
}

/** Langue de vérification d'une ligne, ou null si elle n'est pas vérifiée. */
export function lineLanguage(project: SubtitleProject, line: SubtitleLine): GrammarLanguage | null {
  const styleName = project.styles.find((s) => s.id === line.styleId)?.name ?? '';
  const byStyle = styleLanguages(project)[styleName];
  if (byStyle === NO_CHECK) return null;
  if (byStyle && isGrammarLanguage(byStyle)) return byStyle;
  return projectLanguage(project);
}

// ---------------------------------------------------------------------------------------------
// Filtres

export interface IssueFilter {
  settings: GrammarSettings;
  projectWords: string[];
  /** Mots ignorés partout dans ce fichier (cette session). */
  ignoredWords: Set<string>;
  /** Détections ignorées ici : clé `issueKey(lineId, issue)`. */
  ignoredHere: Set<string>;
  language: string;
}

export function issueKey(lineId: string, issue: Pick<GrammarIssue, 'ruleId' | 'text'>): string {
  return `${lineId}|${issue.ruleId}|${issue.text}`;
}

export function filterIssues(
  lineId: string,
  issues: GrammarIssue[],
  f: IssueFilter,
): GrammarIssue[] {
  const words = new Set([...f.settings.userWords, ...f.projectWords]);
  const lower = new Set([...words].map((w) => w.toLowerCase()));
  const french = f.language.startsWith('fr');
  return issues.filter((issue) => {
    if (issue.kind === 'grammar' && !f.settings.grammar) return false;
    if (issue.kind === 'style' && !f.settings.style) return false;
    if (f.settings.ignoredRules.includes(issue.ruleId)) return false;
    if (f.ignoredHere.has(issueKey(lineId, issue))) return false;
    if (issue.kind === 'spelling') {
      if (words.has(issue.text) || lower.has(issue.text.toLowerCase())) return false;
      if (f.ignoredWords.has(issue.text)) return false;
      if (french && f.settings.oral && ORAL_WORDS.has(issue.text.toLowerCase())) return false;
    }
    return true;
  });
}

/** Options envoyées au moteur pour des réglages donnés. */
export function engineOptions(settings: GrammarSettings, language: string) {
  const disabledRules = [...settings.ignoredRules];
  if (settings.oral && language.startsWith('fr')) disabledRules.push(...ORAL_RULES);
  if (settings.typography === 'off') disabledRules.push(...FRENCH_SPACE_RULES);
  return { picky: settings.style, disabledRules: [...new Set(disabledRules)] };
}

// ---------------------------------------------------------------------------------------------
// Appel au moteur, avec un cache par texte

export interface GrammarCheckRequest {
  language: string;
  texts: string[];
  picky: boolean;
  disabledRules: string[];
}

export interface GrammarCheckResponse {
  engine: GrammarEngine;
  results: RawGrammarMatch[][];
}

const CHUNK = 150;
const CACHE_MAX = 6000;
const cache = new Map<string, { engine: GrammarEngine; matches: RawGrammarMatch[] }>();

async function callEngine(
  request: GrammarCheckRequest,
  signal?: AbortSignal,
): Promise<GrammarCheckResponse> {
  const host = substationHost().grammar;
  if (host) {
    // App de bureau : moteur livré avec l'app. Sans lui (Android, Java manquant), l'instance
    // connectée prend le relais ; hors ligne, la réponse vide du moteur local reste.
    const local = await host.check(request, signal);
    if (local.engine !== 'none') return local;
    try {
      return await serverCheck(request, signal);
    } catch (err) {
      if (signal?.aborted) throw err;
      return { engine: 'none', results: request.texts.map(() => []) };
    }
  }
  return serverCheck(request, signal);
}

async function serverCheck(
  request: GrammarCheckRequest,
  signal?: AbortSignal,
): Promise<GrammarCheckResponse> {
  const res = await apiFetch('/api/grammar', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(request),
    signal,
  });
  if (!res.ok) throw new Error(`grammar ${res.status}`);
  return (await res.json()) as GrammarCheckResponse;
}

/** Vérifie des textes (déjà mis sous forme affichée) ; rend une liste par texte. */
export async function checkTexts(
  language: string,
  texts: string[],
  settings: GrammarSettings,
  signal?: AbortSignal,
): Promise<{ engine: GrammarEngine; results: RawGrammarMatch[][] }> {
  const opts = engineOptions(settings, language);
  const prefix = `${language}|${opts.picky ? 1 : 0}|${opts.disabledRules.join(',')}|`;
  const results: RawGrammarMatch[][] = new Array(texts.length);
  let engine: GrammarEngine | null = null;
  const missing: number[] = [];
  texts.forEach((text, i) => {
    const hit = cache.get(prefix + text);
    if (hit) {
      results[i] = hit.matches;
      engine ??= hit.engine;
    } else if (!text.trim()) {
      results[i] = [];
    } else {
      missing.push(i);
    }
  });
  const unique = [...new Set(missing.map((i) => texts[i]))];
  for (let k = 0; k < unique.length; k += CHUNK) {
    const part = unique.slice(k, k + CHUNK);
    const res = await callEngine({ language, texts: part, ...opts }, signal);
    engine = res.engine;
    part.forEach((text, j) => {
      const matches = res.results[j] ?? [];
      // L'orthographe seule (Hunspell) n'est pas gardée : le moteur complet peut revenir.
      if (res.engine === 'languagetool') {
        if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value!);
        cache.set(prefix + text, { engine: res.engine, matches });
      }
      for (const i of missing) if (texts[i] === text) results[i] = matches;
    });
  }
  return { engine: engine ?? 'languagetool', results };
}

export function clearGrammarCache(): void {
  cache.clear();
}
