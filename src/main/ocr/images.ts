/**
 * OCR d'images de sous-titres (PGS des Blu-ray) : chaque image est déjà le sous-titre seul,
 * texte sombre sur fond clair (préparé par l'éditeur). Détection des lignes, reconnaissance,
 * puis une ligne de texte par ligne de l'image, avec la confiance moyenne.
 */
import { readFile } from 'node:fs/promises';
import type { OcrAcceleration } from '../../shared/ocr';
import { chooseModels, type ModelStore } from './models';
import { cropBoxes, Detector, openSession, Recognizer, type TextBox } from './engine';
import type { Rgb } from './image';
import { readOnnxMetadata } from './onnxMeta';

export interface ImageText {
  text: string;
  /** Confiance de 0 à 1 (0 si aucun texte). */
  confidence: number;
}

export interface ImageEngines {
  detector: Pick<Detector, 'detect'>;
  recognizer: Pick<Recognizer, 'recognize'>;
}

/** Modèles ouverts pour une langue et une accélération (gardés entre deux lots d'images). */
export async function openImageEngines(
  models: ModelStore,
  lang: string,
  backend: Exclude<OcrAcceleration, 'auto'>,
): Promise<ImageEngines> {
  const choice = chooseModels(lang, false);
  const det = await openSession(models.pathOf(choice.det), backend);
  const recPath = models.pathOf(choice.rec);
  const rec = await openSession(recPath, backend);
  const dictionary = readOnnxMetadata(await readFile(recPath)).character;
  if (!dictionary) throw new Error('Modèle de reconnaissance sans dictionnaire.');
  return {
    detector: new Detector(det.session),
    recognizer: new Recognizer(rec.session, dictionary),
  };
}

/** RGBA (canvas de l'éditeur) → RVB. */
export function rgbaToRgb(width: number, height: number, rgba: Uint8Array): Rgb {
  const data = new Uint8Array(width * height * 3);
  for (let i = 0, j = 0; i < width * height; i++, j += 3) {
    data[j] = rgba[i * 4]!;
    data[j + 1] = rgba[i * 4 + 1]!;
    data[j + 2] = rgba[i * 4 + 2]!;
  }
  return { width, height, data };
}

/**
 * Regroupe les boîtes en lignes : une boîte rejoint la ligne qu'elle chevauche sur au moins la
 * moitié de la plus petite hauteur ; lignes de haut en bas, boîtes de gauche à droite.
 */
export function groupLines(boxes: TextBox[]): TextBox[][] {
  const lines: TextBox[][] = [];
  const sorted = [...boxes].sort((a, b) => (a.y0 + a.y1) / 2 - (b.y0 + b.y1) / 2);
  for (const box of sorted) {
    const line = lines.find((l) => {
      const top = Math.min(...l.map((b) => b.y0));
      const bottom = Math.max(...l.map((b) => b.y1));
      const overlap = Math.min(bottom, box.y1) - Math.max(top, box.y0);
      return overlap >= 0.5 * Math.min(bottom - top, box.y1 - box.y0);
    });
    if (line) line.push(box);
    else lines.push([box]);
  }
  for (const l of lines) l.sort((a, b) => a.x0 - b.x0);
  return lines.sort((a, b) => Math.min(...a.map((x) => x.y0)) - Math.min(...b.map((x) => x.y0)));
}

export async function recognizeImage(engines: ImageEngines, img: Rgb): Promise<ImageText> {
  const boxes = await engines.detector.detect(img);
  if (!boxes.length) return { text: '', confidence: 0 };
  const lines = groupLines(boxes);
  const flat = lines.flat();
  const words = await engines.recognizer.recognize(cropBoxes(img, flat));
  let k = 0;
  let weighted = 0;
  let chars = 0;
  const texts: string[] = [];
  for (const line of lines) {
    const parts: string[] = [];
    for (let i = 0; i < line.length; i++, k++) {
      const w = words[k]!;
      const t = w.text.trim();
      if (!t) continue;
      parts.push(t);
      weighted += w.confidence * t.length;
      chars += t.length;
    }
    if (parts.length) texts.push(parts.join(' '));
  }
  return { text: texts.join('\n'), confidence: chars ? weighted / chars : 0 };
}
