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
  | { type: 'result'; result: JobResult }
  | { type: 'error'; message: string; aborted: boolean };
