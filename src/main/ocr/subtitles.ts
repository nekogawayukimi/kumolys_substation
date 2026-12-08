/**
 * Des textes lus image par image aux lignes de sous-titres : portage de models.py et de
 * Video.get_subtitles de VideOCR (regroupement des mots en lignes, fusion des images
 * semblables, durée minimale, fusion des deux zones).
 */
import { isRtl, type Alignment, type OcrLine } from '../../shared/ocr';

export interface Word {
  /** Rectangle [x0, y0, x1, y1]. */
  box: [number, number, number, number];
  text: string;
  /** 0 à 1. */
  confidence: number;
}

export interface TextOptions {
  lang: string;
  /** 0 à 1 (conf_threshold / 100). */
  confThreshold: number;
  /** Conversion des caractères traditionnels en simplifiés (chinois). */
  toSimplified?: (text: string) => string;
}

/** Ce qu'une image (d'une zone) contient : PredictedFrames de VideOCR. */
export class FrameText {
  startIndex: number;
  endIndex: number;
  confidence: number;
  text: string;

  constructor(
    index: number,
    readonly zone: number,
    words: Word[],
    o: TextOptions,
  ) {
    this.startIndex = index;
    this.endIndex = index;
    const kept = words.filter((w) => w.confidence >= o.confThreshold);
    if (!kept.length) {
      this.confidence = words.length ? 0 : 100;
      this.text = '';
      return;
    }
    const lines: Word[][] = [];
    for (const w of kept) {
      const line = lines.find((l) => sameLine(w, l[0]!));
      if (line) line.push(w);
      else lines.push([w]);
    }
    lines.sort((a, b) => a[0]!.box[1] - b[0]!.box[1]);
    const rtl = isRtl(o.lang);
    for (const l of lines) l.sort((a, b) => (rtl ? b.box[0] - a.box[0] : a.box[0] - b.box[0]));
    const all = lines.flat();
    this.confidence = all.reduce((s, w) => s + w.confidence, 0) / all.length;
    this.text = lines.map((l) => l.map((w) => w.text).join(' ')).join('\n');
    if (o.toSimplified && o.lang === 'ch' && this.text) this.text = o.toSimplified(this.text);
  }
}

function sameLine(a: Word, b: Word): boolean {
  const [, a0, , a1] = a.box;
  const [, b0, , b1] = b.box;
  const ma = (a0 + a1) / 2;
  const mb = (b0 + b1) / 2;
  return (a0 < mb && mb < a1) || (b0 < ma && ma < b1);
}

/** Similarité 0-100 (Indel, comme VideOCR.levenshtein_ratio). */
export function levenshteinRatio(s1: string, s2: string, cutoff = 0): number {
  if (s1 === s2) return 100;
  let a = [...s1];
  let b = [...s2];
  if (!a.length || !b.length) return 0;
  const total = a.length + b.length;
  if (cutoff > 0 && ((total - Math.abs(a.length - b.length)) / total) * 100 < cutoff) return 0;
  if (b.length > a.length) [a, b] = [b, a];
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  let curr = new Array<number>(b.length + 1).fill(0);
  for (let i = 0; i < a.length; i++) {
    curr[0] = i + 1;
    for (let j = 0; j < b.length; j++) {
      const cost = a[i] === b[j] ? 0 : 2;
      curr[j + 1] = Math.min(prev[j + 1]! + 1, curr[j]! + 1, prev[j]! + cost);
    }
    [prev, curr] = [curr, prev];
  }
  return Math.round(((total - prev[b.length]!) / total) * 100);
}

class Subtitle {
  frames: FrameText[];
  text: string;

  constructor(
    frames: FrameText[],
    readonly zone: number,
  ) {
    this.frames = frames
      .filter((f) => f.confidence > 0)
      .sort((a, b) => a.startIndex - b.startIndex);
    this.text = this.frames.length
      ? this.frames.reduce((best, f) => (f.confidence > best.confidence ? f : best)).text
      : '';
  }

  get indexStart(): number {
    return this.frames[0]?.startIndex ?? 0;
  }

  get indexEnd(): number {
    return this.frames.length ? Math.max(...this.frames.map((f) => f.endIndex)) : 0;
  }

  similarTo(other: Subtitle, threshold: number): boolean {
    return (
      levenshteinRatio(this.text.replaceAll(' ', ''), other.text.replaceAll(' ', ''), threshold) >=
      threshold
    );
  }

  finalize(spacing?: (text: string) => string): void {
    const counts = new Map<string, { n: number; conf: number }>();
    for (const f of this.frames) {
      const c = counts.get(f.text) ?? { n: 0, conf: 0 };
      c.n++;
      c.conf += f.confidence;
      counts.set(f.text, c);
    }
    let best = '';
    let bestN = -1;
    let bestConf = -1;
    for (const [text, c] of counts) {
      const avg = c.conf / c.n;
      if (c.n > bestN || (c.n === bestN && avg > bestConf)) {
        best = text;
        bestN = c.n;
        bestConf = avg;
      }
    }
    this.text = spacing ? spacing(best) : best;
  }
}

export interface Timeline {
  /** Instant de chaque image lue (indice → ms, depuis le début de la vidéo). */
  timestamps: Map<number, number>;
  avgFrameMs: number;
}

export interface SubtitleOptions {
  simThreshold: number;
  maxMergeGapSec: number;
  minDurationSec: number;
  /** Placement par zone : des placements différents ne sont pas fusionnés. */
  alignments: (Alignment | undefined)[];
  /** Milieu vertical de chaque zone (ordre des textes quand deux zones sont fusionnées). */
  zoneMidY: number[];
  /** Post-traitement « espaces manquants ». */
  spacing?: (text: string) => string;
}

function times(sub: Subtitle, t: Timeline): [number, number] {
  const start = t.timestamps.get(sub.indexStart) ?? 0;
  let end = t.timestamps.get(sub.indexEnd + 1);
  if (end === undefined) end = (t.timestamps.get(sub.indexEnd) ?? start) + t.avgFrameMs;
  return [start, end];
}

function duration(sub: Subtitle, t: Timeline): number {
  const [s, e] = times(sub, t);
  return (e - s) / 1000;
}

function gapMergeable(last: Subtitle, next: Subtitle, t: Timeline, maxGapSec: number): boolean {
  return times(next, t)[0] - times(last, t)[1] <= maxGapSec * 1000;
}

function processZone(frames: FrameText[], t: Timeline, o: SubtitleOptions): Subtitle[] {
  if (!frames.length) return [];
  const subs: Subtitle[] = [];
  for (const f of [...frames].sort((a, b) => a.startIndex - b.startIndex)) {
    const sub = new Subtitle([f], f.zone);
    if (!sub.text) continue;
    const last = subs.at(-1);
    if (
      last &&
      gapMergeable(last, sub, t, o.maxMergeGapSec) &&
      last.similarTo(sub, o.simThreshold)
    ) {
      last.frames.push(...sub.frames);
      last.frames.sort((a, b) => a.startIndex - b.startIndex);
    } else {
      subs.push(sub);
    }
  }
  for (const s of subs) s.finalize(o.spacing);
  const filtered = subs.filter((s) => duration(s, t) >= o.minDurationSec);
  if (!filtered.length) return [];
  const cleaned = [filtered[0]!];
  for (const next of filtered.slice(1)) {
    const last = cleaned.at(-1)!;
    if (gapMergeable(last, next, t, o.maxMergeGapSec) && last.similarTo(next, o.simThreshold)) {
      last.frames.push(...next.frames);
      last.frames.sort((a, b) => a.startIndex - b.startIndex);
      last.finalize(o.spacing);
    } else {
      cleaned.push(next);
    }
  }
  return cleaned;
}

function mergeZones(z1: Subtitle[], z2: Subtitle[], t: Timeline, o: SubtitleOptions): Subtitle[] {
  const zones = [
    [...z1].sort((a, b) => a.indexStart - b.indexStart),
    [...z2].sort((a, b) => a.indexStart - b.indexStart),
  ];
  const all = [...zones[0]!, ...zones[1]!];
  if (!all.length) return [];
  const bounds = [...new Set(all.flatMap((s) => [s.indexStart, s.indexEnd + 1]))].sort(
    (a, b) => a - b,
  );
  const pointers = [0, 0];
  const merged: Subtitle[] = [];
  for (let i = 0; i + 1 < bounds.length; i++) {
    const segStart = bounds[i]!;
    const segNext = bounds[i + 1]!;
    const active: Subtitle[] = [];
    zones.forEach((list, z) => {
      let p = pointers[z]!;
      while (p < list.length && list[p]!.indexEnd < segStart) p++;
      pointers[z] = p;
      if (p < list.length && list[p]!.indexStart <= segStart) active.push(list[p]!);
    });
    if (!active.length) continue;
    active.sort((a, b) => (o.zoneMidY[a.zone] ?? 0) - (o.zoneMidY[b.zone] ?? 0));
    const first = active[0]!;
    const frame = Object.assign(
      Object.create(Object.getPrototypeOf(first.frames[0]!)),
      first.frames[0]!,
    ) as FrameText;
    frame.startIndex = segStart;
    frame.endIndex = segNext - 1;
    const seg = new Subtitle([], first.zone);
    seg.frames = [frame];
    seg.text = active.map((s) => s.text).join('\n');
    if (duration(seg, t) < o.minDurationSec) continue;
    merged.push(seg);
  }
  return merged;
}

/** Lignes finales, dans l'ordre chronologique. */
export function buildSubtitles(
  zoneFrames: FrameText[][],
  t: Timeline,
  o: SubtitleOptions,
): OcrLine[] {
  const z1 = processZone(zoneFrames[0] ?? [], t, o);
  const z2 = processZone(zoneFrames[1] ?? [], t, o);
  let subs: Subtitle[];
  if (z1.length && !z2.length) subs = z1;
  else if (!z1.length && z2.length) subs = z2;
  else if (z1.length && z2.length) {
    subs =
      o.alignments[0] !== o.alignments[1]
        ? [...z1, ...z2].sort((a, b) => a.indexStart - b.indexStart)
        : mergeZones(z1, z2, t, o);
  } else subs = [];
  return subs.map((s) => {
    const [start, end] = times(s, t);
    return { start, end, text: s.text, zone: s.zone };
  });
}

/**
 * Fixe la fin de chaque image (image suivante gardée − 1 ; dernière image lue pour la
 * dernière), comme la fin de Video.run_ocr.
 */
export function closeFrames(frames: FrameText[], lastIndex: number): FrameText[] {
  const sorted = [...frames].sort((a, b) => a.startIndex - b.startIndex);
  for (let i = 0; i + 1 < sorted.length; i++) sorted[i]!.endIndex = sorted[i + 1]!.startIndex - 1;
  if (sorted.length) sorted.at(-1)!.endIndex = lastIndex;
  return sorted;
}

const pad = (n: number, w = 2) => String(n).padStart(w, '0');

export function srtTime(ms: number): string {
  const t = Math.max(0, Math.round(ms));
  return `${pad(Math.floor(t / 3600000))}:${pad(Math.floor(t / 60000) % 60)}:${pad(Math.floor(t / 1000) % 60)},${pad(t % 1000, 3)}`;
}

/** Fichier SRT, avec balise {\anN} si la zone a un placement (comme VideOCR). */
export function toSrt(lines: OcrLine[], alignments: (Alignment | undefined)[]): string {
  return lines
    .map((l, i) => {
      const an = alignments[l.zone];
      return `${i + 1}\n${srtTime(l.start)} --> ${srtTime(l.end)}\n${an ? `{\\an${an}}` : ''}${l.text}\n`;
    })
    .join('\n');
}

/**
 * Temps au centième pour l'ASS. Calé sur les images : arrondi au centième supérieur, pour que
 * la ligne apparaisse bien sur l'image où le texte commence (convention d'Aegisub).
 */
export function assCentiseconds(ms: number, snap: boolean): number {
  return snap ? Math.ceil(ms / 10 - 1e-6) : Math.round(ms / 10);
}
