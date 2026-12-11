import type { OcrAcceleration, OcrProgress } from '../../shared/ocr';
import type { JobResult } from './job';

/** Ce que le fil de travail reçoit (sérialisable). */
export interface WorkerEnv {
  ffmpeg: string;
  ffprobe: string;
  modelsDir: string;
  input: string;
  headers?: string;
  imagesDir?: string;
  autoBackend: Exclude<OcrAcceleration, 'auto'>;
}

export type WorkerMessage =
  | { type: 'progress'; progress: OcrProgress }
  | { type: 'images'; id: number; texts: { text: string; confidence: number }[] }
  | { type: 'images-error'; id: number; message: string }
  | { type: 'result'; result: JobResult }
  | { type: 'error'; message: string; aborted: boolean };

/** Lot d'images de sous-titres (PGS) à lire ; le fil de travail garde ses modèles ouverts. */
export interface ImagesRequest {
  type: 'images';
  id: number;
  modelsDir: string;
  lang: string;
  backend: Exclude<OcrAcceleration, 'auto'>;
  images: { width: number; height: number; rgba: Uint8Array }[];
}
