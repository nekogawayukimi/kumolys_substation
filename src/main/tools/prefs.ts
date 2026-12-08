import { readFile, rename, writeFile } from 'node:fs/promises';

/** Fournisseurs de traduction IA (mêmes que dans le cloud). */
export const AI_PROVIDERS = ['openai', 'claude', 'deepseek', 'openrouter', 'mistral'] as const;
export type AiProvider = (typeof AI_PROVIDERS)[number];

/** Modèle Whisper choisi sur le disque (« Autre… »), jamais copié dans le cache. */
export interface CustomModel {
  id: string;
  path: string;
  name: string;
  size: number;
}

/** Préférences des outils (FFmpeg, Whisper, traduction IA), dans le dossier de l'app. */
export interface ToolPrefs {
  /** Taille maximale du cache, en octets (copies, formes d'onde, modèles). */
  cacheLimit: number;
  /** Encodeur des copies : « auto » ou nom FFmpeg (h264_vaapi…). */
  copyEncoder: string;
  /** Accélération de Whisper : « auto », « metal », « cuda », « vulkan » ou « cpu ». */
  whisperAcceleration: string;
  customModels: CustomModel[];
  /** Accélération de l'OCR : « auto », « dml », « coreml » ou « cpu ». */
  ocrAcceleration: string;
  aiProvider: AiProvider | null;
  aiModel: string | null;
  /** Fichiers d'instance : clé du compte sur l'instance si elle en a une, ou toujours la locale. */
  aiKeySource: 'instance' | 'local';
}

export const DEFAULT_PREFS: ToolPrefs = {
  cacheLimit: 20 * 1e9,
  copyEncoder: 'auto',
  whisperAcceleration: 'auto',
  customModels: [],
  ocrAcceleration: 'auto',
  aiProvider: null,
  aiModel: null,
  aiKeySource: 'instance',
};

const CACHE_LIMITS = [5e9, 10e9, 20e9, 50e9, 100e9];
export const CACHE_LIMIT_CHOICES = CACHE_LIMITS;

/** Garde seulement des valeurs connues (fichier modifié à la main, ancienne version). */
export function cleanPrefs(raw: unknown): ToolPrefs {
  const p = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const str = (v: unknown, max = 200) => (typeof v === 'string' && v.length <= max ? v : null);
  const provider = str(p.aiProvider);
  return {
    cacheLimit: CACHE_LIMITS.includes(Number(p.cacheLimit))
      ? Number(p.cacheLimit)
      : DEFAULT_PREFS.cacheLimit,
    copyEncoder: str(p.copyEncoder, 40)?.match(/^[a-z0-9_]+$/) ? (p.copyEncoder as string) : 'auto',
    whisperAcceleration: ['auto', 'metal', 'cuda', 'vulkan', 'cpu'].includes(
      String(p.whisperAcceleration),
    )
      ? String(p.whisperAcceleration)
      : 'auto',
    customModels: Array.isArray(p.customModels)
      ? (p.customModels as unknown[])
          .filter(
            (m): m is CustomModel =>
              !!m &&
              typeof (m as CustomModel).id === 'string' &&
              typeof (m as CustomModel).path === 'string' &&
              typeof (m as CustomModel).name === 'string' &&
              typeof (m as CustomModel).size === 'number',
          )
          .slice(0, 50)
      : [],
    ocrAcceleration: ['auto', 'dml', 'coreml', 'cpu'].includes(String(p.ocrAcceleration))
      ? String(p.ocrAcceleration)
      : 'auto',
    aiProvider: AI_PROVIDERS.includes(provider as AiProvider) ? (provider as AiProvider) : null,
    aiModel: str(p.aiModel)?.trim() || null,
    aiKeySource: p.aiKeySource === 'local' ? 'local' : 'instance',
  };
}

export class PrefsStore {
  private data: ToolPrefs = { ...DEFAULT_PREFS };

  constructor(private readonly file: string) {}

  async load(): Promise<void> {
    try {
      this.data = cleanPrefs(JSON.parse(await readFile(this.file, 'utf8')));
    } catch {
      this.data = { ...DEFAULT_PREFS };
    }
  }

  get(): ToolPrefs {
    return this.data;
  }

  async update(patch: Partial<ToolPrefs>): Promise<ToolPrefs> {
    this.data = cleanPrefs({ ...this.data, ...patch });
    const tmp = `${this.file}.tmp`;
    await writeFile(tmp, JSON.stringify(this.data, null, 1), { mode: 0o600 });
    await rename(tmp, this.file);
    return this.data;
  }
}
