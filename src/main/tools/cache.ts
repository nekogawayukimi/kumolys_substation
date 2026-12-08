import { mkdir, readdir, rm, stat, utimes } from 'node:fs/promises';
import path from 'node:path';

/** Parties du cache de l'app (cahier des charges, « Stockage local »). */
export type CachePart = 'copies' | 'peaks' | 'models' | 'ocr-models';

export interface CacheUsage {
  copies: number;
  peaks: number;
  /** Modèles Whisper et OCR. */
  models: number;
  /** Dont modèles de l'OCR. */
  ocr: number;
  total: number;
}

/**
 * Cache de l'app : copies de lecture, formes d'onde et modèles Whisper, avec une limite
 * commune. Les plus anciennes copies et formes d'onde partent d'elles-mêmes ; les modèles ne
 * sont retirés qu'à la demande (Préférences › Whisper).
 */
export class AppCache {
  constructor(
    readonly root: string,
    private readonly limit: () => number,
  ) {}

  async dir(part: CachePart): Promise<string> {
    const dir = path.join(this.root, part);
    await mkdir(dir, { recursive: true, mode: 0o700 });
    return dir;
  }

  /** Marque un fichier comme utilisé (il partira en dernier). */
  async touch(file: string): Promise<void> {
    const now = new Date();
    await utimes(file, now, now).catch(() => undefined);
  }

  private async files(part: CachePart): Promise<{ file: string; size: number; used: number }[]> {
    const dir = await this.dir(part);
    const out: { file: string; size: number; used: number }[] = [];
    for (const name of await readdir(dir)) {
      const file = path.join(dir, name);
      const s = await stat(file).catch(() => null);
      if (s?.isFile()) out.push({ file, size: s.size, used: s.mtimeMs });
    }
    return out;
  }

  async usage(): Promise<CacheUsage> {
    const sum = async (p: CachePart) => (await this.files(p)).reduce((n, f) => n + f.size, 0);
    const [copies, peaks, whisper, ocr] = await Promise.all([
      sum('copies'),
      sum('peaks'),
      sum('models'),
      sum('ocr-models'),
    ]);
    // Modèles de Whisper et de l'OCR : retirés seulement à la demande.
    const models = whisper + ocr;
    return { copies, peaks, models, ocr, total: copies + peaks + models };
  }

  /** Retire les plus anciennes copies et formes d'onde au-delà de la limite (sauf `keep`). */
  async prune(keep: string[] = [], running: Set<string> = new Set()): Promise<void> {
    const models = [...(await this.files('models')), ...(await this.files('ocr-models'))].reduce(
      (n, f) => n + f.size,
      0,
    );
    const items = [...(await this.files('copies')), ...(await this.files('peaks'))];
    // Restes d'une préparation interrompue (app fermée en cours de route).
    for (const f of items)
      if (f.file.endsWith('.part') && !running.has(f.file)) await rm(f.file, { force: true });
    let total = models + items.reduce((n, f) => n + f.size, 0);
    for (const f of items.sort((a, b) => a.used - b.used)) {
      if (total <= this.limit()) break;
      if (keep.includes(f.file) || f.file.endsWith('.part')) continue;
      await rm(f.file, { force: true });
      total -= f.size;
    }
  }

  /** « Vider les copies et formes d'onde ». */
  async clear(running: Set<string> = new Set()): Promise<void> {
    for (const part of ['copies', 'peaks'] as const)
      for (const f of await this.files(part))
        if (!running.has(f.file)) await rm(f.file, { force: true });
  }
}
