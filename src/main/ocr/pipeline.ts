/**
 * Déroulé de VideOCR (Video.run_ocr), en flux :
 *  1. images lues par FFmpeg, écartées si elles ressemblent à la précédente (SSIM sur
 *     l'échantillon où se trouve le texte) ;
 *  2. détection du texte sur des grilles d'images assemblées, regroupement des images dont
 *     les lignes sont au même endroit, puis SSIM serré sur ces lignes (0,85) : une seule image
 *     par texte, celle dont la détection est la plus sûre ;
 *  3. reconnaissance du texte des images gardées.
 * Seules les images du groupe en cours restent en mémoire.
 */
import { applyBrightnessThreshold, blank, blit, crop, cropColumns, ssim, type Rgb } from './image';
import type { AngleClassifier, Detector, Recognizer, TextBox } from './engine';
import { FrameText, type TextOptions, type Word } from './subtitles';
import type { FrameSource } from './frames';
import type { TextPosition } from '../../shared/ocr';

const MAX_STITCH_WIDTH = 1500;
const MAX_STITCH_HEIGHT = 1500;
const GRID_SPACING = 10;
const MAX_STITCH_COLS = 3;
const MAX_STITCH_ROWS = 10;
const TIGHT_BOX_SSIM = 0.85;
/** Garde-fou mémoire : un groupe ne dépasse pas ce nombre d'images. */
const MAX_GROUP = 400;

export interface PipelineZone {
  position: TextPosition;
}

export interface PipelineOptions {
  zones: PipelineZone[];
  /** 0 à 1 ; 1 : pas de filtrage SSIM. */
  ssimThreshold: number;
  brightnessThreshold: number | null;
  disableStitching: boolean;
  text: TextOptions;
  signal?: AbortSignal;
  /** Une image gardée a été lue (aperçu, images de contrôle). */
  onRecognized?: (e: {
    zone: number;
    index: number;
    image: Rgb;
    boxes: TextBox[];
    words: Word[];
  }) => void;
  onKept?: () => void;
}

export interface PipelineEngines {
  detector: Detector;
  recognizer: Recognizer;
  classifier?: AngleClassifier;
}

export interface PipelineResult {
  /** Images lues, par zone (avant fin d'intervalle). */
  frames: FrameText[][];
  /** Dernier indice d'image lu. */
  lastIndex: number;
  framesRead: number;
  framesKept: number;
}

interface Cell {
  index: number;
  image: Rgb;
}

interface Detected {
  index: number;
  image: Rgb;
  boxes: TextBox[];
  score: number;
}

/** Échantillon de comparaison selon la position du texte (VideOCR). */
function sample(img: Rgb, position: TextPosition): Rgb {
  const w = img.width;
  switch (position) {
    case 'center': {
      const m = Math.floor(w * 0.35);
      return cropColumns(img, m, w - m);
    }
    case 'left':
      return cropColumns(img, 0, Math.floor(w * 0.3));
    case 'right':
      return cropColumns(img, Math.floor(w * 0.7), w);
    default:
      return img;
  }
}

export function gridColumns(itemW: number): number {
  return Math.min(
    MAX_STITCH_COLS,
    Math.max(1, Math.floor((MAX_STITCH_WIDTH + GRID_SPACING) / (itemW + GRID_SPACING))),
  );
}

export function batchLimit(cols: number, h: number): number {
  return (
    cols *
    Math.min(
      MAX_STITCH_ROWS,
      Math.max(1, Math.floor((MAX_STITCH_HEIGHT + GRID_SPACING) / (h + GRID_SPACING))),
    )
  );
}

/** Rectangles de lignes fusionnés (get_line_rects). */
export function lineRects(boxes: TextBox[]): [number, number, number, number][] {
  const rects = boxes
    .map((b) => [b.x0, b.y0, b.x1, b.y1] as [number, number, number, number])
    .sort((a, b) => a[1] - b[1]);
  const merged: [number, number, number, number][] = [];
  for (const r of rects) {
    const last = merged.at(-1);
    if (last && Math.max(last[1], r[1]) < Math.min(last[3], r[3])) {
      merged[merged.length - 1] = [
        Math.min(last[0], r[0]),
        Math.min(last[1], r[1]),
        Math.max(last[2], r[2]),
        Math.max(last[3], r[3]),
      ];
    } else merged.push(r);
  }
  return merged;
}

export function rectsSimilar(a: number[][], b: number[][], tolerance: number): boolean {
  if (a.length !== b.length) return false;
  return a.every((r1, i) => {
    const r2 = b[i]!;
    const w1 = r1[2]! - r1[0]!;
    const h1 = r1[3]! - r1[1]!;
    const w2 = r2[2]! - r2[0]!;
    const h2 = r2[3]! - r2[1]!;
    const mw = Math.max(w1, w2, 1);
    const mh = Math.max(h1, h2, 1);
    return (
      Math.abs(w1 - w2) / mw <= tolerance &&
      Math.abs(h1 - h2) / mh <= tolerance &&
      Math.abs(r1[0]! + w1 / 2 - (r2[0]! + w2 / 2)) / mw <= tolerance &&
      Math.abs(r1[1]! + h1 / 2 - (r2[1]! + h2 / 2)) / mh <= tolerance
    );
  });
}

/** Boîtes d'une grille ramenées dans chaque image (unstitch_polygon). */
export function unstitch(
  box: TextBox,
  cells: { x: number; y: number; w: number; h: number }[],
): { cell: number; box: TextBox }[] {
  const out: { cell: number; box: TextBox }[] = [];
  cells.forEach((c, i) => {
    if (box.x0 < c.x + c.w && box.x1 > c.x && box.y0 < c.y + c.h && box.y1 > c.y) {
      const x0 = Math.max(box.x0, c.x);
      const x1 = Math.min(box.x1, c.x + c.w);
      const y0 = Math.max(box.y0, c.y);
      const y1 = Math.min(box.y1, c.y + c.h);
      if (x1 - x0 < 5 || y1 - y0 < 5) return;
      out.push({
        cell: i,
        box: { x0: x0 - c.x, y0: y0 - c.y, x1: x1 - c.x, y1: y1 - c.y, score: box.score },
      });
    }
  });
  if (!out.length && cells.length) {
    const cx = (box.x0 + box.x1) / 2;
    const cy = (box.y0 + box.y1) / 2;
    let best = 0;
    let bestD = Infinity;
    cells.forEach((c, i) => {
      const d = (cx - (c.x + c.w / 2)) ** 2 + (cy - (c.y + c.h / 2)) ** 2;
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    });
    const c = cells[best]!;
    out.push({
      cell: best,
      box: { ...box, x0: box.x0 - c.x, x1: box.x1 - c.x, y0: box.y0 - c.y, y1: box.y1 - c.y },
    });
  }
  return out;
}

export async function runPipeline(
  source: FrameSource,
  engines: PipelineEngines,
  o: PipelineOptions,
): Promise<PipelineResult> {
  const zoneCount = o.zones.length;
  const prevSample: (Rgb | null)[] = new Array(zoneCount).fill(null);
  const batches: Cell[][] = Array.from({ length: zoneCount }, () => []);
  const frames: FrameText[][] = Array.from({ length: zoneCount }, () => []);
  const groups: { union: number[][]; items: Detected[] }[] = Array.from(
    { length: zoneCount },
    () => ({ union: [], items: [] }),
  );
  let limits: number[] | null = null;
  let cols: number[] = [];
  let lastIndex = -1;
  let framesRead = 0;
  let framesKept = 0;

  const aborted = () => o.signal?.aborted === true;

  const recognizeKept = async (zone: number, item: Detected, index: number) => {
    let lines = item.boxes.map((b) => crop(item.image, b.x0, b.y0, b.x1, b.y1));
    if (engines.classifier) lines = await engines.classifier.fix(lines);
    const texts = await engines.recognizer.recognize(lines);
    const words: Word[] = item.boxes.map((b, i) => ({
      box: [b.x0, b.y0, b.x1, b.y1],
      text: texts[i]!.text,
      confidence: texts[i]!.confidence,
    }));
    frames[zone]!.push(new FrameText(index, zone, words, o.text));
    framesKept++;
    o.onKept?.();
    o.onRecognized?.({ zone, index, image: item.image, boxes: item.boxes, words });
  };

  /** Ferme le groupe : SSIM serré, une image par texte (process_ssim_group). */
  const closeGroup = async (zone: number) => {
    const g = groups[zone]!;
    const items = g.items;
    g.items = [];
    if (!items.length) return;
    const cropsOf = (it: Detected) =>
      g.union.map((r) =>
        crop(
          it.image,
          Math.max(0, r[0]!),
          Math.max(0, r[1]!),
          Math.min(it.image.width, r[2]!),
          Math.min(it.image.height, r[3]!),
        ),
      );
    let batch: Detected[] = [items[0]!];
    let prev = cropsOf(items[0]!);
    const flush = async () => {
      const best = batch.reduce((a, b) => (b.score > a.score ? b : a));
      await recognizeKept(zone, best, batch[0]!.index);
    };
    for (const it of items.slice(1)) {
      const cur = cropsOf(it);
      const same = cur.every((c, i) => {
        const p = prev[i]!;
        return c.width && c.height && p.width && p.height && ssim(p, c) > TIGHT_BOX_SSIM;
      });
      if (same) batch.push(it);
      else {
        await flush();
        batch = [it];
        prev = cur;
      }
    }
    await flush();
  };

  const addDetected = async (zone: number, d: Detected) => {
    if (!d.boxes.length) {
      // Image sans texte : elle borne la fin de la ligne précédente.
      frames[zone]!.push(new FrameText(d.index, zone, [], o.text));
      return;
    }
    const rects = lineRects(d.boxes);
    const g = groups[zone]!;
    if (g.items.length && g.items.length < MAX_GROUP && rectsSimilar(g.union, rects, 0.05)) {
      g.items.push(d);
      g.union = g.union.map((u, i) => {
        const l = rects[i]!;
        return [
          Math.min(u[0]!, l[0]),
          Math.min(u[1]!, l[1]),
          Math.max(u[2]!, l[2]),
          Math.max(u[3]!, l[3]),
        ];
      });
    } else {
      await closeGroup(zone);
      g.items = [d];
      g.union = rects;
    }
  };

  const flushBatch = async (zone: number) => {
    const batch = batches[zone]!;
    batches[zone] = [];
    if (!batch.length) return;
    const w = batch[0]!.image.width;
    const h = batch[0]!.image.height;
    const c = Math.min(batch.length, cols[zone]!);
    const rows = Math.ceil(batch.length / cols[zone]!);
    const canvas =
      batch.length === 1
        ? batch[0]!.image
        : blank(c * w + (c - 1) * GRID_SPACING, rows * h + (rows - 1) * GRID_SPACING);
    const cells = batch.map((_, i) => ({
      x: (i % cols[zone]!) * (w + GRID_SPACING),
      y: Math.floor(i / cols[zone]!) * (h + GRID_SPACING),
      w,
      h,
    }));
    if (batch.length > 1)
      batch.forEach((cell, i) => blit(canvas, cell.image, cells[i]!.x, cells[i]!.y));
    const boxes = await engines.detector.detect(canvas);
    const perCell: TextBox[][] = batch.map(() => []);
    for (const b of boxes) for (const u of unstitch(b, cells)) perCell[u.cell]!.push(u.box);
    for (let i = 0; i < batch.length; i++) {
      const list = perCell[i]!;
      const score = list.length ? list.reduce((s, b) => s + b.score, 0) / list.length : 0;
      await addDetected(zone, {
        index: batch[i]!.index,
        image: batch[i]!.image,
        boxes: list,
        score,
      });
    }
  };

  for await (const frame of source.frames()) {
    if (aborted()) {
      source.stop();
      throw new Error('Arrêté.');
    }
    framesRead++;
    lastIndex = frame.index;
    if (!limits) {
      cols = frame.zones.map((z) => (o.disableStitching ? 1 : gridColumns(z.width)));
      limits = frame.zones.map((z, i) => (o.disableStitching ? 1 : batchLimit(cols[i]!, z.height)));
    }
    for (let zone = 0; zone < frame.zones.length; zone++) {
      const img = frame.zones[zone]!;
      if (o.brightnessThreshold !== null) applyBrightnessThreshold(img, o.brightnessThreshold);
      if (o.ssimThreshold < 1) {
        const s = sample(img, o.zones[zone]?.position ?? 'center');
        const prev = prevSample[zone];
        prevSample[zone] = s;
        if (prev && ssim(prev, s) > o.ssimThreshold) continue;
      }
      batches[zone]!.push({ index: frame.index, image: img });
      if (batches[zone]!.length >= limits[zone]!) await flushBatch(zone);
    }
  }
  if (aborted()) throw new Error('Arrêté.');
  for (let zone = 0; zone < zoneCount; zone++) {
    await flushBatch(zone);
    await closeGroup(zone);
  }
  return { frames, lastIndex, framesRead, framesKept };
}
