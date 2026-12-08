import type { MediaInput } from './media';
import type { SpectrumReply, SpectrumRequest } from './spectrum.worker';
import { spectrumColumn } from './fft';

export interface SpectrumImage {
  startMs: number;
  endMs: number;
  /** Image prête à dessiner : une colonne par pixel, aiguës en haut. */
  image: HTMLCanvasElement;
}

/** Portion la plus longue calculée d'un coup : au-delà, il faut zoomer. */
export const MAX_SPECTRUM_SPAN_MS = 10 * 60 * 1000;

/** Palette sombre vers clair (noir, violet, orange, jaune pâle), 256 teintes. */
const PALETTE = (() => {
  const stops: [number, number, number, number][] = [
    [0, 0, 0, 4],
    [0.25, 60, 15, 110],
    [0.5, 160, 40, 105],
    [0.75, 245, 120, 30],
    [1, 252, 250, 170],
  ];
  const out = new Uint8ClampedArray(256 * 3);
  for (let i = 0; i < 256; i++) {
    const t = i / 255;
    let s = 0;
    while (s < stops.length - 2 && t > stops[s + 1][0]) s++;
    const [t0, r0, g0, b0] = stops[s];
    const [t1, r1, g1, b1] = stops[s + 1];
    const k = (t - t0) / (t1 - t0);
    out[i * 3] = r0 + (r1 - r0) * k;
    out[i * 3 + 1] = g0 + (g1 - g0) * k;
    out[i * 3 + 2] = b0 + (b1 - b0) * k;
  }
  return out;
})();

function toImage(columns: number, data: Uint8Array): HTMLCanvasElement {
  const bins = spectrumColumn.bins;
  const canvas = document.createElement('canvas');
  canvas.width = columns;
  canvas.height = bins;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;
  const img = ctx.createImageData(columns, bins);
  for (let x = 0; x < columns; x++) {
    for (let b = 0; b < bins; b++) {
      const v = data[x * bins + b];
      const p = ((bins - 1 - b) * columns + x) * 4;
      img.data[p] = PALETTE[v * 3];
      img.data[p + 1] = PALETTE[v * 3 + 1];
      img.data[p + 2] = PALETTE[v * 3 + 2];
      img.data[p + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}

/** Calcul du spectrogramme à la demande, dans un worker gardé ouvert. */
export class SpectrumClient {
  private worker: Worker | null = null;
  private next = 1;
  private readonly pending = new Map<number, (img: SpectrumImage | null) => void>();

  request(
    media: MediaInput,
    startMs: number,
    endMs: number,
    columns: number,
  ): Promise<SpectrumImage | null> {
    if (!this.worker) {
      this.worker = new Worker(new URL('./spectrum.worker.ts', import.meta.url), {
        type: 'module',
      });
      this.worker.onmessage = (e: MessageEvent<SpectrumReply>) => {
        const msg = e.data;
        const resolve = this.pending.get(msg.id);
        if (!resolve) return;
        this.pending.delete(msg.id);
        resolve(
          msg.type === 'done'
            ? { startMs: msg.startMs, endMs: msg.endMs, image: toImage(msg.columns, msg.data) }
            : null,
        );
      };
    }
    // Une seule demande utile à la fois : les précédentes sont abandonnées.
    for (const resolve of this.pending.values()) resolve(null);
    this.pending.clear();
    const id = this.next++;
    const req: SpectrumRequest = { id, media, startMs, endMs, columns };
    return new Promise((resolve) => {
      this.pending.set(id, resolve);
      this.worker?.postMessage(req);
    });
  }

  dispose(): void {
    this.worker?.terminate();
    this.worker = null;
    for (const resolve of this.pending.values()) resolve(null);
    this.pending.clear();
  }
}
