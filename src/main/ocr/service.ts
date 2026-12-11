/**
 * Service d'OCR du processus principal : état (modèles, accélérations), téléchargements et
 * travaux, chacun dans son propre fil de travail (worker.ts).
 */
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { cpus } from 'node:os';
import { Worker } from 'node:worker_threads';
import type {
  OcrAcceleration,
  OcrHardware,
  OcrJobSpec,
  OcrModelInfo,
  OcrProgress,
} from '../../shared/ocr';
import type { JobResult } from './job';
import { ModelStore, requiredModels } from './models';
import type { ImagesRequest, WorkerEnv, WorkerMessage } from './workerTypes';

export interface OcrServiceDeps {
  modelsDir: string;
  /** Chemin du fil de travail compilé (out/main/ocrWorker.js). */
  workerFile: string;
  ffmpeg: () => string | null;
  ffprobe: () => string | null;
  gpuName: () => Promise<string | null>;
  platform?: NodeJS.Platform;
  /** Téléchargement des modèles (session réseau de l'app). */
  fetch?: (url: string) => Promise<Response>;
}

function runtimeVersion(): string {
  try {
    const req = createRequire(import.meta.url);
    const file = req.resolve('onnxruntime-node/package.json');
    return (JSON.parse(readFileSync(file, 'utf8')) as { version: string }).version;
  } catch {
    return '';
  }
}

export class OcrService {
  readonly store: ModelStore;

  constructor(private readonly deps: OcrServiceDeps) {
    this.store = new ModelStore(deps.modelsDir, deps.fetch);
  }

  /**
   * Accélérations possibles ici : DirectML (Windows, toute carte graphique), CoreML (Mac).
   * Sous Linux, processeur : le module CUDA d'ONNX Runtime (284 Mo) n'est pas embarqué.
   */
  async hardware(): Promise<OcrHardware> {
    const platform = this.deps.platform ?? process.platform;
    const backends: OcrAcceleration[] = ['auto'];
    let auto: OcrAcceleration = 'cpu';
    if (platform === 'win32') {
      backends.push('dml');
      auto = 'dml';
    } else if (platform === 'darwin') {
      backends.push('coreml');
      auto = 'coreml';
    }
    backends.push('cpu');
    return {
      backends,
      auto,
      gpuName: (await this.deps.gpuName()) ?? undefined,
      cores: cpus().length,
      runtimeVersion: runtimeVersion(),
    };
  }

  models(): Promise<OcrModelInfo[]> {
    return this.store.list();
  }

  async download(
    id: string,
    onProgress: (ratio: number) => void,
    signal: AbortSignal,
  ): Promise<void> {
    await this.store.ensure(id, (done, total) => onProgress(total ? done / total : 0), signal);
  }

  remove(id: string): Promise<void> {
    return this.store.remove(id);
  }

  /** Fil de travail des images PGS, gardé quelques instants entre deux lots. */
  private images: { worker: Worker; timer: NodeJS.Timeout | null; next: number } | null = null;

  private imagesWorker(): { worker: Worker; next: number } {
    if (this.images) {
      if (this.images.timer) clearTimeout(this.images.timer);
      this.images.timer = null;
      return this.images;
    }
    const worker = new Worker(this.deps.workerFile);
    const entry = { worker, timer: null as NodeJS.Timeout | null, next: 1 };
    worker.on('error', () => {
      if (this.images?.worker === worker) this.images = null;
    });
    worker.on('exit', () => {
      if (this.images?.worker === worker) this.images = null;
    });
    this.images = entry;
    return entry;
  }

  private releaseImagesWorker(): void {
    const entry = this.images;
    if (!entry) return;
    entry.timer = setTimeout(() => {
      if (this.images === entry) this.images = null;
      void entry.worker.terminate();
    }, 120_000);
    entry.timer.unref();
  }

  /**
   * Lit le texte d'images de sous-titres (PGS) : une entrée par image, lignes séparées par
   * « \n ». Les modèles (détection et reconnaissance de la langue) sont téléchargés au besoin.
   */
  async recognizeImages(
    lang: string,
    acceleration: OcrAcceleration,
    images: ImagesRequest['images'],
    onProgress: (ratio: number) => void,
    signal: AbortSignal,
  ): Promise<{ text: string; confidence: number }[]> {
    const ids = requiredModels(lang, false, false, false);
    for (let i = 0; i < ids.length; i++)
      await this.store.ensure(
        ids[i]!,
        (done, total) => onProgress((i + (total ? done / total : 0)) / ids.length),
        signal,
      );
    signal.throwIfAborted();
    const hw = await this.hardware();
    const auto = hw.auto === 'auto' ? 'cpu' : hw.auto;
    const backend = acceleration === 'auto' ? auto : acceleration;
    const entry = this.imagesWorker();
    const id = entry.next++;
    const { worker } = entry;
    return new Promise((resolve, reject) => {
      const finish = () => {
        worker.off('message', onMessage);
        worker.off('exit', onExit);
        signal.removeEventListener('abort', onAbort);
      };
      const onMessage = (m: WorkerMessage) => {
        if (m.type === 'images' && m.id === id) {
          finish();
          this.releaseImagesWorker();
          resolve(m.texts);
        } else if (m.type === 'images-error' && m.id === id) {
          finish();
          this.releaseImagesWorker();
          reject(new Error(m.message));
        }
      };
      const onExit = () => {
        finish();
        reject(new Error(signal.aborted ? 'Arrêté.' : 'OCR interrompu.'));
      };
      // Arrêt : le fil de travail s'arrête (les modèles seront rouverts au prochain lot).
      const onAbort = () => {
        if (this.images?.worker === worker) this.images = null;
        void worker.terminate();
      };
      worker.on('message', onMessage);
      worker.on('exit', onExit);
      signal.addEventListener('abort', onAbort, { once: true });
      const request: ImagesRequest = {
        type: 'images',
        id,
        modelsDir: this.store.dir,
        lang,
        backend,
        images,
      };
      worker.postMessage(request);
    });
  }

  /** Lance un travail ; `input` : chemin local ou adresse servie par le relais local. */
  async run(
    spec: OcrJobSpec,
    input: string,
    options: { headers?: string; imagesDir?: string },
    onProgress: (p: OcrProgress) => void,
    signal: AbortSignal,
  ): Promise<JobResult> {
    const ffmpeg = this.deps.ffmpeg();
    const ffprobe = this.deps.ffprobe();
    if (!ffmpeg || !ffprobe) throw new Error('FFmpeg est introuvable.');
    // Modèles téléchargés ici, par la session réseau de l'app (proxy et certificats du
    // système) : le fetch de Node, dans le fil de travail, ne les connaît pas.
    const ids = requiredModels(
      spec.lang,
      spec.advanced.useServerModel,
      spec.advanced.useAngleCls,
      spec.postProcessing,
    );
    for (let i = 0; i < ids.length; i++) {
      await this.store.ensure(
        ids[i]!,
        (done, total) =>
          onProgress({ stage: 'models', ratio: (i + (total ? done / total : 0)) / ids.length }),
        signal,
      );
    }
    const hw = await this.hardware();
    const env: WorkerEnv = {
      ffmpeg,
      ffprobe,
      modelsDir: this.store.dir,
      input,
      headers: options.headers,
      imagesDir: options.imagesDir,
      autoBackend: hw.auto === 'auto' ? 'cpu' : hw.auto,
    };
    const worker = new Worker(this.deps.workerFile);
    return new Promise<JobResult>((resolve, reject) => {
      const onAbort = () => worker.postMessage({ type: 'cancel' });
      signal.addEventListener('abort', onAbort, { once: true });
      const done = () => {
        signal.removeEventListener('abort', onAbort);
        void worker.terminate();
      };
      worker.on('message', (m: WorkerMessage) => {
        if (m.type === 'progress') onProgress(m.progress);
        else if (m.type === 'result') {
          done();
          resolve(m.result);
        } else if (m.type === 'error') {
          done();
          reject(new Error(m.message));
        }
      });
      worker.on('error', (err) => {
        done();
        reject(err);
      });
      worker.postMessage({ type: 'run', spec, env });
    });
  }
}
