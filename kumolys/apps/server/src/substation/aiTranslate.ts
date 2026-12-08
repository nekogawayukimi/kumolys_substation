/**
 * Traduction d'une ligne de sous-titres par le fournisseur d'IA de la personne (repris de
 * Moetomo). Chaque bloc de balises ASS `{...}` est remplacé par un jeton que le modèle doit
 * recopier tel quel, puis remis à sa place : aucune mise en forme n'est perdue.
 */
export const AI_PROVIDERS = ['openai', 'claude', 'deepseek', 'openrouter', 'mistral'] as const;
export type AiProvider = (typeof AI_PROVIDERS)[number];

const TAG_OPEN = '⦃AITAG';
const TAG_CLOSE = '⦄';
const TAG_PATTERN = /⦃AITAG(\d+)⦄/g;
const TIMEOUT_MS = 60_000;

function extractTags(text: string): { placeholderText: string; tags: string[] } {
  const tags: string[] = [];
  const placeholderText = text.replace(/\{[^}]*\}/g, (match) => {
    const token = `${TAG_OPEN}${tags.length}${TAG_CLOSE}`;
    tags.push(match);
    return token;
  });
  return { placeholderText, tags };
}

function reinsertTags(translated: string, tags: string[]): string {
  return translated.replace(TAG_PATTERN, (_m, i: string) => tags[Number(i)] ?? '');
}

export interface TranslateOptions {
  provider: AiProvider;
  apiKey: string;
  model: string;
  text: string;
  targetLanguage: string;
  /** Synopsis ou contexte donné pour tout le lot. */
  context?: string | null;
  /** Les répliques précédentes déjà traduites, pour la cohérence du dialogue. */
  previousContext?: string | null;
  /** Appels réseau (app pour ordinateur : réseau de Chromium, avec le proxy du système). */
  fetcher?: typeof fetch;
}

function systemPrompt(o: TranslateOptions): string {
  let prompt =
    `You are a professional subtitle translator. Translate the following subtitle text into ${o.targetLanguage}. ` +
    'Output ONLY the translation, with no extra commentary, explanation, or quotation marks around it. ' +
    'The text may contain tokens of the exact form ⦃AITAGn⦄ (n being a number): keep every such token ' +
    'EXACTLY as-is, unmodified, at the same relative position in the sentence — never translate, remove, or alter ' +
    'them. Also preserve any literal \\N or \\n sequence exactly as it appears (these are subtitle line-break codes, ' +
    'not text to translate).';
  if (o.context)
    prompt += `\nContext (episode synopsis, for reference only — do not translate or include it in your output): ${o.context}`;
  if (o.previousContext)
    prompt += `\nPrevious dialogue lines (for context only — do not translate or include them in your output):\n${o.previousContext}`;
  return prompt;
}

/** Erreur du fournisseur, avec un message lisible (sans la clé). */
export class AiProviderError extends Error {}

async function readError(res: Response): Promise<never> {
  const data = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
  const message = data?.error?.message?.slice(0, 300);
  throw new AiProviderError(message || `Erreur du fournisseur (${res.status}).`);
}

const OPENAI_COMPATIBLE: Record<Exclude<AiProvider, 'claude'>, string> = {
  openai: 'https://api.openai.com/v1',
  deepseek: 'https://api.deepseek.com',
  openrouter: 'https://openrouter.ai/api/v1',
  mistral: 'https://api.mistral.ai/v1',
};

async function callOpenAiCompatible(o: TranslateOptions, system: string, user: string) {
  const provider = o.provider as Exclude<AiProvider, 'claude'>;
  const res = await (o.fetcher ?? fetch)(`${OPENAI_COMPATIBLE[provider]}/chat/completions`, {
    method: 'POST',
    signal: AbortSignal.timeout(TIMEOUT_MS),
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${o.apiKey}`,
      ...(provider === 'openrouter' ? { 'X-Title': 'Kumolys Substation' } : {}),
    },
    body: JSON.stringify({
      model: o.model,
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: user },
      ],
      max_tokens: 1024,
    }),
  });
  if (!res.ok) return readError(res);
  const data = (await res.json()) as { choices?: { message?: { content?: string } }[] };
  return data.choices?.[0]?.message?.content?.trim() ?? '';
}

async function callAnthropic(o: TranslateOptions, system: string, user: string) {
  const res = await (o.fetcher ?? fetch)('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    signal: AbortSignal.timeout(TIMEOUT_MS),
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': o.apiKey,
      'anthropic-version': '2023-06-01',
    },
    body: JSON.stringify({
      model: o.model,
      system,
      max_tokens: 1024,
      messages: [{ role: 'user', content: user }],
    }),
  });
  if (!res.ok) return readError(res);
  const data = (await res.json()) as { content?: { type: string; text?: string }[] };
  return data.content?.find((b) => b.type === 'text')?.text?.trim() ?? '';
}

export async function translateLine(o: TranslateOptions): Promise<string> {
  const { placeholderText, tags } = extractTags(o.text);
  const system = systemPrompt(o);
  const raw =
    o.provider === 'claude'
      ? await callAnthropic(o, system, placeholderText)
      : await callOpenAiCompatible(o, system, placeholderText);
  if (!raw) throw new AiProviderError('Réponse vide du fournisseur.');
  return reinsertTags(raw, tags);
}
