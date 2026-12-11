import { create } from 'zustand';
import type { MediaSubtitleTrack } from '@kumolys/shared';
import {
  isPgs,
  parsePgs,
  pgsForOcr,
  pgsIsTop,
  pgsTextColor,
  type PgsCue,
} from '@kumolys/subtitle-formats';
import { substationHost } from '../hostServices';
import { extractTrack } from './source';
import {
  assEscape,
  readKumolysFile,
  TrackError,
  trackLanguage,
  type PgsLine,
  type TrackSource,
} from './tracks';

/** PGS à lire : une piste d'une vidéo, ou un fichier .sup (track absent). */
export interface PgsRequest {
  source: TrackSource;
  track?: MediaSubtitleTrack;
  /** Langue connue de la piste (« ja ») ; vide si inconnue. */
  language?: string;
}

export interface PgsOptions {
  /** Code de langue de PaddleOCR. */
  lang: string;
  keepTop: boolean;
  keepColor: boolean;
  flagUncertain: boolean;
  /** Ouvrir un PGS lance l'OCR sans passer par la fenêtre. */
  autoOcr: boolean;
}

const OPTIONS_KEY = 'kumolys-substation-pgs';

export const UNCERTAIN_BELOW = 0.8;

export function loadPgsOptions(): PgsOptions {
  const base: PgsOptions = {
    lang: '',
    keepTop: true,
    keepColor: false,
    flagUncertain: true,
    autoOcr: false,
  };
  try {
    const raw = JSON.parse(localStorage.getItem(OPTIONS_KEY) ?? '{}') as Partial<PgsOptions>;
    return {
      lang: typeof raw.lang === 'string' ? raw.lang : base.lang,
      keepTop: typeof raw.keepTop === 'boolean' ? raw.keepTop : base.keepTop,
      keepColor: typeof raw.keepColor === 'boolean' ? raw.keepColor : base.keepColor,
      flagUncertain:
        typeof raw.flagUncertain === 'boolean' ? raw.flagUncertain : base.flagUncertain,
      autoOcr: typeof raw.autoOcr === 'boolean' ? raw.autoOcr : base.autoOcr,
    };
  } catch {
    return base;
  }
}

export function savePgsOptions(options: PgsOptions): void {
  try {
    localStorage.setItem(OPTIONS_KEY, JSON.stringify(options));
  } catch {
    // Stockage interdit : les réglages valent pour cette fois.
  }
}

/** L'OCR des PGS existe ici (app pour ordinateur 64 bits). */
export function canOcrPgs(): boolean {
  return typeof substationHost().ocr?.recognize === 'function';
}

/** Lit les sous-titres PGS d'une piste ou d'un fichier .sup. */
export async function loadPgs(req: PgsRequest, signal?: AbortSignal): Promise<PgsCue[]> {
  let data: Uint8Array;
  if (req.track) data = (await extractTrack(req.source, req.track, 'original', signal)).data;
  else if (req.source.kind === 'kumolys') data = await readKumolysFile(req.source.fileId, signal);
  else data = new Uint8Array(await req.source.file.arrayBuffer());
  if (!isPgs(data)) throw new TrackError('failed', 'not-pgs');
  return parsePgs(data);
}

/**
 * Langue de PaddleOCR pour une langue de piste : code BCP 47 cherché dans la table de l'app
 * (« japan » ↔ « ja »).
 */
export function ocrLanguageFor(
  trackLang: string,
  languages: Record<string, string>,
  fallback: string,
): string {
  const short = trackLanguage({ language: trackLang });
  if (short) {
    for (const [code, bcp] of Object.entries(languages))
      if (bcp.toLowerCase() === short || bcp.toLowerCase().split('-')[0] === short) return code;
  }
  return fallback && languages[fallback] ? fallback : (Object.keys(languages)[0] ?? 'en');
}

export interface PgsResult {
  lines: PgsLine[];
  /** Confiance de l'OCR par ligne (null : pas d'OCR). */
  confidence: (number | null)[];
}

/** Balises ajoutées au texte d'un sous-titre (position en haut, couleur). */
export function pgsPrefix(cue: PgsCue, options: Pick<PgsOptions, 'keepTop' | 'keepColor'>): string {
  const tags: string[] = [];
  if (options.keepTop && pgsIsTop(cue)) tags.push('\\an8');
  const color = options.keepColor ? pgsTextColor(cue) : null;
  if (color) tags.push(`\\c${color}`);
  return tags.length ? `{${tags.join('')}}` : '';
}

/** « Seulement les temps » : une ligne vide (balises seules) par sous-titre. */
export function pgsTimingLines(cues: PgsCue[], options: PgsOptions): PgsResult {
  return {
    lines: cues.map((c) => ({
      startMs: c.startMs,
      endMs: c.endMs,
      text: pgsPrefix(c, options),
    })),
    confidence: cues.map(() => null),
  };
}

const BATCH = 16;

/**
 * Lit le texte de chaque sous-titre (OCR de l'app pour ordinateur). `onLine` reçoit chaque
 * sous-titre lu, pour l'aperçu.
 */
export async function pgsOcrLines(
  cues: PgsCue[],
  options: PgsOptions,
  acceleration: string,
  onLine: (index: number, text: string, confidence: number) => void,
  signal: AbortSignal,
): Promise<PgsResult> {
  const ocr = substationHost().ocr;
  if (!ocr?.recognize) throw new TrackError('unavailable', 'ocr');
  const lines: PgsLine[] = [];
  const confidence: number[] = [];
  for (let start = 0; start < cues.length; start += BATCH) {
    if (signal.aborted) throw new DOMException('Arrêté', 'AbortError');
    const batch = cues.slice(start, start + BATCH);
    const images = batch.map((c) => {
      const img = pgsForOcr(c);
      return { width: img.width, height: img.height, rgba: new Uint8Array(img.rgba.buffer) };
    });
    const texts = await ocr.recognize(
      { lang: options.lang, acceleration, images },
      () => undefined,
      signal,
    );
    batch.forEach((c, i) => {
      const found = texts[i] ?? { text: '', confidence: 0 };
      const text = assEscape(found.text);
      lines.push({ startMs: c.startMs, endMs: c.endMs, text: pgsPrefix(c, options) + text });
      confidence.push(found.confidence);
      onLine(start + i, text, found.confidence);
    });
  }
  return { lines, confidence };
}

/**
 * Sous-titres PGS du document ouvert (panneau « Image d'origine (PGS) » et marques « OCR ? ») :
 * gardés en mémoire pour cette fenêtre seulement.
 */
interface PgsSession {
  cues: PgsCue[];
  /** Ligne → sous-titre lu, avec le texte écrit par l'OCR et sa confiance. */
  lines: Record<string, { cue: number; text: string; confidence: number | null }>;
  flagUncertain: boolean;
}

interface PgsStore {
  session: PgsSession | null;
  setSession: (session: PgsSession | null) => void;
}

export const usePgsStore = create<PgsStore>((set) => ({
  session: null,
  setSession: (session) => set({ session }),
}));

/** Ligne à vérifier : lecture peu sûre, et texte pas encore retouché. */
export function needsCheck(
  session: PgsSession | null,
  line: { id: string; text: string },
): boolean {
  if (!session?.flagUncertain) return false;
  const l = session.lines[line.id];
  return !!l && l.confidence !== null && l.confidence < UNCERTAIN_BELOW && l.text === line.text;
}
