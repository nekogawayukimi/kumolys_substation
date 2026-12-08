/**
 * Modèles PaddleOCR au format ONNX (conversion RapidOCR, Apache-2.0) : liste, choix selon la
 * langue (même logique que resolve_model_dirs de VideOCR), téléchargement vérifié.
 *
 * Les fichiers sont copiés dans les versions publiées du dépôt (étiquette OCR_RELEASE_TAG) ;
 * si la copie manque, l'app prend le fichier d'origine sur ModelScope. Dans les deux cas
 * l'empreinte SHA-256 est vérifiée avant tout usage.
 */
import { createHash } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { mkdir, readFile, rename, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import { gunzipSync } from 'node:zlib';
import { PADDLE_LANG_GROUPS, SPACING_LANGUAGES, type OcrModelInfo } from '../../shared/ocr';
import MODELS_JSON from './models.json';

export const OCR_RELEASE_TAG = 'ocr-models-1';
const RELEASE_BASE = `https://github.com/nekogawayukimi/kumolys_substation/releases/download/${OCR_RELEASE_TAG}/`;
const MODELSCOPE = 'https://www.modelscope.cn/models/RapidAI/RapidOCR/resolve/v3.10.0/onnx/';

export interface ModelFile {
  id: string;
  group: OcrModelInfo['group'];
  /** Nom du fichier dans la version publiée et dans le cache. */
  file: string;
  /** Repli : chemin sous ModelScope (absent pour les dictionnaires). */
  origin?: string;
  sha256: string;
  /** Taille approximative en octets (affichage avant téléchargement). */
  size: number;
  /** Dictionnaire wordninja : fichier .gz, empreinte du texte décompressé. */
  gzip?: boolean;
}

/**
 * Liste des fichiers (models.json, lue aussi par scripts/ocr-models.mjs qui les publie) :
 * modèles PaddleOCR et dictionnaires de wordninja-enhanced (MIT ; données Leipzig Corpora
 * Collection, CC BY).
 */
export const MODELS: ModelFile[] = MODELS_JSON as ModelFile[];

export function modelById(id: string): ModelFile {
  const m = MODELS.find((x) => x.id === id);
  if (!m) throw new Error(`Modèle OCR inconnu : ${id}`);
  return m;
}

export interface ModelChoice {
  det: string;
  rec: string;
  /** Prétraitement de la détection selon la génération du modèle. */
  detVersion: 'v6' | 'v5' | 'v3';
}

const has = (group: readonly string[], lang: string) => group.includes(lang);

/** Modèles pour une langue (resolve_model_dirs de VideOCR). */
export function chooseModels(lang: string, server: boolean): ModelChoice {
  const v6 =
    ['ch', 'chinese_cht', 'en', 'japan'].includes(lang) ||
    (has(PADDLE_LANG_GROUPS.latin, lang) && lang !== 'pi');
  if (v6) {
    return server
      ? { det: 'det-v6-medium', rec: 'rec-v6-medium', detVersion: 'v6' }
      : { det: 'det-v6-small', rec: 'rec-v6-small', detVersion: 'v6' };
  }
  const det = lang === 'ka' ? 'det-v3-multi' : server ? 'det-v5-server' : 'det-v5-mobile';
  const detVersion = lang === 'ka' ? 'v3' : 'v5';
  let rec: string;
  if (has(PADDLE_LANG_GROUPS.latin, lang)) rec = 'rec-v5-latin';
  else if (has(PADDLE_LANG_GROUPS.arabic, lang)) rec = 'rec-v5-arabic';
  else if (has(PADDLE_LANG_GROUPS.eslav, lang)) rec = 'rec-v5-eslav';
  else if (has(PADDLE_LANG_GROUPS.cyrillic, lang)) rec = 'rec-v5-cyrillic';
  else if (has(PADDLE_LANG_GROUPS.devanagari, lang)) rec = 'rec-v5-devanagari';
  else if (['korean', 'th', 'el', 'te', 'ta'].includes(lang)) rec = `rec-v5-${lang}`;
  else if (lang === 'ka') rec = 'rec-v4-ka';
  else throw new Error(`Pas de modèle de reconnaissance pour la langue « ${lang} ».`);
  return { det, rec, detVersion };
}

/** Modèles à avoir pour lancer un travail. */
export function requiredModels(
  lang: string,
  server: boolean,
  angle: boolean,
  spacing: boolean,
): string[] {
  const c = chooseModels(lang, server);
  const ids = [c.det, c.rec];
  if (angle) ids.push('cls');
  const sp = SPACING_LANGUAGES[lang];
  if (spacing && sp) ids.push(`spacing-${sp}`);
  if (spacing && lang === 'ch') ids.push('spacing-en');
  return ids;
}

export type Fetcher = (url: string) => Promise<Response>;

/** Cache des modèles (dossier « ocr-models » du cache de l'app). */
export class ModelStore {
  constructor(
    readonly dir: string,
    private readonly fetcher: Fetcher = (url) => fetch(url),
  ) {}

  pathOf(id: string): string {
    return path.join(this.dir, modelById(id).file);
  }

  async installed(id: string): Promise<boolean> {
    try {
      await stat(this.pathOf(id));
      return true;
    } catch {
      return false;
    }
  }

  async list(): Promise<OcrModelInfo[]> {
    return Promise.all(
      MODELS.map(async (m) => {
        let size = m.size;
        let installed = false;
        try {
          size = (await stat(this.pathOf(m.id))).size;
          installed = true;
        } catch {
          /* pas téléchargé */
        }
        return { id: m.id, group: m.group, size, installed };
      }),
    );
  }

  async remove(id: string): Promise<void> {
    await rm(this.pathOf(id), { force: true });
  }

  /**
   * Télécharge le modèle s'il manque (copie du dépôt, sinon ModelScope), vérifie l'empreinte,
   * puis le range. `onBytes` reçoit les octets reçus et le total annoncé.
   */
  async ensure(
    id: string,
    onBytes?: (done: number, total: number) => void,
    signal?: AbortSignal,
  ): Promise<string> {
    const m = modelById(id);
    const dest = this.pathOf(id);
    if (await this.installed(id)) return dest;
    await mkdir(this.dir, { recursive: true });
    const urls = [RELEASE_BASE + m.file, ...(m.origin ? [MODELSCOPE + m.origin] : [])];
    let lastError: unknown = null;
    for (const url of urls) {
      try {
        await this.download(m, url, dest, onBytes, signal);
        return dest;
      } catch (err) {
        if (signal?.aborted) throw err;
        lastError = err;
      }
    }
    throw lastError instanceof Error ? lastError : new Error(String(lastError));
  }

  private async download(
    m: ModelFile,
    url: string,
    dest: string,
    onBytes?: (done: number, total: number) => void,
    signal?: AbortSignal,
  ): Promise<void> {
    const res = await this.fetcher(url);
    if (!res.ok || !res.body) throw new Error(`HTTP ${res.status} pour ${url}`);
    const total = Number(res.headers.get('content-length') ?? m.size) || m.size;
    const tmp = `${dest}.part`;
    const hash = createHash('sha256');
    const out = createWriteStream(tmp);
    let done = 0;
    try {
      const reader = res.body.getReader();
      for (;;) {
        if (signal?.aborted) throw new Error('Arrêté.');
        const { value, done: end } = await reader.read();
        if (end) break;
        if (!m.gzip) hash.update(value);
        done += value.byteLength;
        if (!out.write(value)) await new Promise<void>((r) => out.once('drain', () => r()));
        onBytes?.(done, total);
      }
      await new Promise<void>((resolve, reject) =>
        out.end((err?: Error | null) => (err ? reject(err) : resolve())),
      );
      if (m.gzip) hash.update(gunzipSync(await readFile(tmp)));
      const digest = hash.digest('hex');
      if (digest !== m.sha256) {
        throw new Error(`Empreinte SHA-256 inattendue pour ${m.file}.`);
      }
      await rename(tmp, dest);
    } catch (err) {
      out.destroy();
      await rm(tmp, { force: true });
      throw err;
    }
  }
}
