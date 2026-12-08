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
import type { OcrModelInfo } from '../../shared/ocr';
import { modelById, MODELS, type ModelFile } from '../../shared/ocrModels';

export const OCR_RELEASE_TAG = 'ocr-models-1';
const RELEASE_BASE = `https://github.com/nekogawayukimi/kumolys_substation/releases/download/${OCR_RELEASE_TAG}/`;
const MODELSCOPE = 'https://www.modelscope.cn/models/RapidAI/RapidOCR/resolve/v3.10.0/onnx/';

export {
  chooseModels,
  modelById,
  MODELS,
  requiredModels,
  type ModelChoice,
  type ModelFile,
} from '../../shared/ocrModels';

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
