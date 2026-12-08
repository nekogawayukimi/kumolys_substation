/**
 * PaddleOCR exécuté par ONNX Runtime : détection du texte (DBNet), redressement facultatif
 * (classement 0°/180°) et reconnaissance (CTC). Prétraitements et seuils de PaddleOCR 3
 * (ceux qu'utilise VideOCR), sans Python ni OpenCV.
 */
import type { InferenceSession, Tensor } from 'onnxruntime-node';
import type { OcrAcceleration } from '../../shared/ocr';
import { crop, resize, rotate180, type Rgb } from './image';

type Ort = typeof import('onnxruntime-node');
let ortModule: Promise<Ort> | null = null;
export function loadOrt(): Promise<Ort> {
  ortModule ??= import('onnxruntime-node');
  return ortModule;
}

/** Rectangle de texte détecté, en pixels de l'image analysée. */
export interface TextBox {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  score: number;
}

export interface Recognized {
  text: string;
  /** Confiance de 0 à 1. */
  confidence: number;
}

const PROVIDERS: Record<Exclude<OcrAcceleration, 'auto'>, string> = {
  cpu: 'cpu',
  dml: 'dml',
  coreml: 'coreml',
  cuda: 'cuda',
};

/** Ouvre un modèle avec l'accélération demandée, repli sur le processeur si elle échoue. */
export async function openSession(
  file: string,
  backend: Exclude<OcrAcceleration, 'auto'>,
): Promise<{ session: InferenceSession; backend: string }> {
  const ort = await loadOrt();
  const threads = 0; // ONNX Runtime choisit selon les cœurs.
  if (backend !== 'cpu') {
    try {
      const session = await ort.InferenceSession.create(file, {
        executionProviders: [PROVIDERS[backend]],
        graphOptimizationLevel: 'all',
      });
      return { session, backend };
    } catch {
      /* accélération indisponible ici : processeur */
    }
  }
  const session = await ort.InferenceSession.create(file, {
    executionProviders: ['cpu'],
    graphOptimizationLevel: 'all',
    intraOpNumThreads: threads,
  });
  return { session, backend: 'cpu' };
}

/** Normalise une image RVB en tenseur [1, 3, h, w] dans l'ordre BGR de PaddleOCR. */
function toTensorData(
  img: Rgb,
  mean: readonly [number, number, number],
  std: readonly [number, number, number],
  out: Float32Array,
  offset: number,
  padWidth = img.width,
): void {
  const plane = img.height * padWidth;
  for (let y = 0; y < img.height; y++) {
    for (let x = 0; x < img.width; x++) {
      const p = (y * img.width + x) * 3;
      const q = y * padWidth + x;
      // BGR : canal 0 = bleu.
      out[offset + q] = (img.data[p + 2]! / 255 - mean[0]) / std[0];
      out[offset + plane + q] = (img.data[p + 1]! / 255 - mean[1]) / std[1];
      out[offset + 2 * plane + q] = (img.data[p]! / 255 - mean[2]) / std[2];
    }
  }
}

const IMAGENET_MEAN = [0.485, 0.456, 0.406] as const;
const IMAGENET_STD = [0.229, 0.224, 0.225] as const;
const HALF = [0.5, 0.5, 0.5] as const;

export interface DetOptions {
  /** Seuil de binarisation de la carte de probabilité. */
  thresh: number;
  /** Score moyen minimal d'une boîte. */
  boxThresh: number;
  unclipRatio: number;
  /** Côté minimal (PaddleOCR 3 : limit_side_len 64, limit_type « min »). */
  limitSideLen: number;
  maxSide: number;
}

export const DET_DEFAULTS: DetOptions = {
  thresh: 0.3,
  boxThresh: 0.6,
  unclipRatio: 1.5,
  limitSideLen: 64,
  maxSide: 4000,
};

export class Detector {
  constructor(
    private readonly session: InferenceSession,
    private readonly options: DetOptions = DET_DEFAULTS,
  ) {}

  async detect(img: Rgb): Promise<TextBox[]> {
    const ort = await loadOrt();
    const { limitSideLen, maxSide } = this.options;
    let ratio = 1;
    const minSide = Math.min(img.width, img.height);
    if (minSide < limitSideLen) ratio = limitSideLen / minSide;
    if (Math.max(img.width, img.height) * ratio > maxSide)
      ratio = maxSide / Math.max(img.width, img.height);
    const w = Math.max(32, Math.round((img.width * ratio) / 32) * 32);
    const h = Math.max(32, Math.round((img.height * ratio) / 32) * 32);
    const resized = resize(img, w, h);
    const data = new Float32Array(3 * w * h);
    toTensorData(resized, IMAGENET_MEAN, IMAGENET_STD, data, 0);
    const input = new ort.Tensor('float32', data, [1, 3, h, w]);
    const result = await this.session.run({ [this.session.inputNames[0]!]: input });
    const out = result[this.session.outputNames[0]!] as Tensor;
    const map = out.data as Float32Array;
    const mh = out.dims[2]!;
    const mw = out.dims[3]!;
    const boxes = dbPostprocess(map, mw, mh, this.options);
    const sx = img.width / mw;
    const sy = img.height / mh;
    return boxes
      .map((b) => ({
        x0: Math.max(0, b.x0 * sx),
        y0: Math.max(0, b.y0 * sy),
        x1: Math.min(img.width, b.x1 * sx),
        y1: Math.min(img.height, b.y1 * sy),
        score: b.score,
      }))
      .filter((b) => b.x1 - b.x0 >= 3 && b.y1 - b.y0 >= 3);
  }
}

/**
 * Post-traitement DBNet : zones connexes de la carte binarisée, score moyen, élargissement
 * (« unclip ») de distance aire × ratio / périmètre. Boîtes alignées sur les axes, ce qui
 * suffit pour des sous-titres horizontaux.
 */
export function dbPostprocess(map: Float32Array, w: number, h: number, o: DetOptions): TextBox[] {
  const seen = new Uint8Array(w * h);
  const boxes: TextBox[] = [];
  const stack: number[] = [];
  for (let start = 0; start < w * h; start++) {
    if (seen[start] || map[start]! <= o.thresh) continue;
    let x0 = w;
    let y0 = h;
    let x1 = -1;
    let y1 = -1;
    seen[start] = 1;
    stack.push(start);
    while (stack.length) {
      const p = stack.pop()!;
      const x = p % w;
      const y = (p - x) / w;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
      const n = [
        x > 0 ? p - 1 : -1,
        x < w - 1 ? p + 1 : -1,
        y > 0 ? p - w : -1,
        y < h - 1 ? p + w : -1,
      ];
      for (const q of n) {
        if (q >= 0 && !seen[q] && map[q]! > o.thresh) {
          seen[q] = 1;
          stack.push(q);
        }
      }
    }
    const bw = x1 - x0 + 1;
    const bh = y1 - y0 + 1;
    if (Math.min(bw, bh) < 3) continue;
    let sum = 0;
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) sum += map[y * w + x]!;
    const score = sum / (bw * bh);
    if (score < o.boxThresh) continue;
    const d = (bw * bh * o.unclipRatio) / (2 * (bw + bh));
    const box = { x0: x0 - d, y0: y0 - d, x1: x1 + 1 + d, y1: y1 + 1 + d, score };
    if (Math.min(box.x1 - box.x0, box.y1 - box.y0) < 5) continue;
    boxes.push(box);
  }
  return boxes;
}

/** Classement 0°/180° des lignes (option « Redresser le texte »). */
export class AngleClassifier {
  constructor(private readonly session: InferenceSession) {}

  async fix(images: Rgb[]): Promise<Rgb[]> {
    if (!images.length) return images;
    const ort = await loadOrt();
    const H = 80;
    const W = 160;
    const data = new Float32Array(images.length * 3 * H * W);
    images.forEach((img, i) => {
      const r = resize(img, W, H);
      toTensorData(r, IMAGENET_MEAN, IMAGENET_STD, data, i * 3 * H * W);
    });
    const res = await this.session.run({
      [this.session.inputNames[0]!]: new ort.Tensor('float32', data, [images.length, 3, H, W]),
    });
    const out = res[this.session.outputNames[0]!]!.data as Float32Array;
    return images.map((img, i) => (out[i * 2 + 1]! > 0.9 ? rotate180(img) : img));
  }
}

export class Recognizer {
  private readonly characters: string[];

  constructor(
    private readonly session: InferenceSession,
    dictionary: string,
  ) {
    // Indice 0 : « blanc » de CTC ; l'espace est ajouté à la fin (use_space_char).
    const list = dictionary.split(/\r?\n/);
    if (list.at(-1) === '') list.pop();
    this.characters = ['', ...list, ' '];
  }

  /** Reconnaît chaque image de ligne (par lots de 6, triés par largeur comme PaddleOCR). */
  async recognize(lines: Rgb[]): Promise<Recognized[]> {
    const ort = await loadOrt();
    const H = 48;
    const order = lines.map((_, i) => i).sort((a, b) => ratioOf(lines[a]!) - ratioOf(lines[b]!));
    const results: Recognized[] = new Array(lines.length);
    for (let s = 0; s < order.length; s += 6) {
      const batch = order.slice(s, s + 6);
      const maxRatio = Math.max(320 / 48, ...batch.map((i) => ratioOf(lines[i]!)));
      const W = Math.ceil(H * maxRatio);
      const data = new Float32Array(batch.length * 3 * H * W);
      batch.forEach((idx, k) => {
        const img = lines[idx]!;
        const rw = Math.min(W, Math.ceil(H * ratioOf(img)));
        const r = resize(img, rw, H);
        toTensorData(r, HALF, HALF, data, k * 3 * H * W, W);
      });
      const res = await this.session.run({
        [this.session.inputNames[0]!]: new ort.Tensor('float32', data, [batch.length, 3, H, W]),
      });
      const out = res[this.session.outputNames[0]!] as Tensor;
      const [n, T, C] = out.dims as [number, number, number];
      const probs = out.data as Float32Array;
      for (let k = 0; k < n; k++) results[batch[k]!] = this.decode(probs, k * T * C, T, C);
    }
    return results;
  }

  private decode(p: Float32Array, offset: number, T: number, C: number): Recognized {
    let text = '';
    let sum = 0;
    let count = 0;
    let prev = -1;
    for (let t = 0; t < T; t++) {
      let best = 0;
      let bestP = -Infinity;
      const base = offset + t * C;
      for (let c = 0; c < C; c++) {
        const v = p[base + c]!;
        if (v > bestP) {
          bestP = v;
          best = c;
        }
      }
      if (best !== 0 && best !== prev) {
        text += this.characters[best] ?? '';
        sum += bestP;
        count++;
      }
      prev = best;
    }
    return { text, confidence: count ? sum / count : 0 };
  }
}

function ratioOf(img: Rgb): number {
  return img.width / Math.max(1, img.height);
}

/** Découpe les lignes détectées dans l'image. */
export function cropBoxes(img: Rgb, boxes: TextBox[]): Rgb[] {
  return boxes.map((b) => crop(img, b.x0, b.y0, b.x1, b.y1));
}
