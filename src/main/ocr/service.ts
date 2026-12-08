/**
 * Service d'OCR du processus principal : état (modèles, accélérations), téléchargements et
 * travaux, chacun dans son propre fil de travail (worker.ts).
 */
import { existsSync, readFileSync } from 'node:fs';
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
import { ModelStore } from './models';
import type { WorkerEnv, WorkerMessage } from './workerTypes';

export interface OcrServiceDeps {
  modelsDir: string;
  /** Chemin du fil de travail compilé (out/main/ocrWorker.js). */
  workerFile: string;
  ffmpeg: () => string | null;
  ffprobe: () => string | null;
  gpuName: () => Promise<string | null>;
  platform?: NodeJS.Platform;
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
    this.store = new ModelStore(deps.modelsDir);
  }

  /** Accélérations possibles ici : DirectML (Windows), CoreML (Mac), CUDA (NVIDIA sous Linux). */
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
    } else if (
      platform === 'linux' &&
      process.arch === 'x64' &&
      existsSync('/proc/driver/nvidia/version')
    ) {
      backends.push('cuda');
      auto = 'cuda';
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
        } else {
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
