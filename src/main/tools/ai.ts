import { readFile, rename, rm, writeFile } from 'node:fs/promises';
import {
  AiProviderError,
  translateLine,
} from '../../../kumolys/apps/server/src/substation/aiTranslate';
import type { AiProvider } from './prefs';

/**
 * Clé d'API de la traduction IA, chiffrée par le trousseau du système (safeStorage :
 * Trousseau macOS, DPAPI Windows, libsecret/KWallet Linux). Sans vrai trousseau (Linux
 * « basic_text »), la clé n'est pas enregistrée : Electron l'écrirait presque en clair.
 */
export interface Crypt {
  available(): boolean;
  encrypt(text: string): Buffer;
  decrypt(data: Buffer): string;
}

export class NotConfiguredError extends Error {
  readonly code = 'not_configured';
}

export class AiKeyStore {
  constructor(
    private readonly file: string,
    private readonly crypt: Crypt,
  ) {}

  available(): boolean {
    return this.crypt.available();
  }

  async has(): Promise<boolean> {
    return (await this.read()) !== null;
  }

  async read(): Promise<string | null> {
    if (!this.crypt.available()) return null;
    try {
      return this.crypt.decrypt(await readFile(this.file));
    } catch {
      return null;
    }
  }

  async set(key: string): Promise<void> {
    const clean = key.trim();
    if (!clean || clean.length > 500 || /\s/.test(clean)) throw new Error('Clé d’API invalide.');
    if (!this.crypt.available())
      throw new Error(
        'Aucun trousseau sécurisé sur cet ordinateur : la clé ne peut pas être enregistrée.',
      );
    const tmp = `${this.file}.tmp`;
    await writeFile(tmp, this.crypt.encrypt(clean), { mode: 0o600 });
    await rename(tmp, this.file);
  }

  async clear(): Promise<void> {
    await rm(this.file, { force: true });
  }
}

export interface AiTranslateInput {
  text: string;
  targetLanguage: string;
  context: string | null;
  previousContext: string | null;
}

export function cleanTranslateInput(v: unknown): AiTranslateInput {
  const o = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
  const str = (x: unknown, max: number) => (typeof x === 'string' && x.length <= max ? x : null);
  const text = str(o.text, 5000);
  const targetLanguage = str(o.targetLanguage, 100)?.trim();
  if (text === null || !targetLanguage) throw new Error('Paramètres invalides.');
  return {
    text,
    targetLanguage,
    context: str(o.context, 5000),
    previousContext: str(o.previousContext, 10000),
  };
}

export async function translateWith(
  keys: AiKeyStore,
  provider: AiProvider | null,
  model: string | null,
  input: AiTranslateInput,
  fetcher?: typeof fetch,
): Promise<string> {
  const apiKey = await keys.read();
  if (!provider || !model || !apiKey)
    throw new NotConfiguredError(
      'La traduction IA n’est pas réglée : choisissez un fournisseur, un modèle et une clé dans les préférences.',
    );
  try {
    return await translateLine({ provider, model, apiKey, ...input, fetcher });
  } catch (err) {
    // Erreur réseau (pas de connexion, proxy, nom inconnu) : message lisible, sans la clé.
    if (
      err instanceof TypeError ||
      (err instanceof Error && /net::|fetch failed/.test(err.message))
    )
      throw new Error(
        'Impossible de joindre le fournisseur d’IA : vérifiez la connexion à Internet.',
      );
    throw err;
  }
}

/** « Tester la clé » : une courte traduction. */
export async function testKey(
  keys: AiKeyStore,
  provider: AiProvider | null,
  model: string | null,
  fetcher?: typeof fetch,
) {
  const out = await translateWith(
    keys,
    provider,
    model,
    { text: 'Bonjour.', targetLanguage: 'English', context: null, previousContext: null },
    fetcher,
  );
  return out.slice(0, 200);
}

export { AiProviderError };
