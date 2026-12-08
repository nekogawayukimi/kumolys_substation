import type { Peaks } from './peaks';

/**
 * Détection de la voix à partir de la forme d'onde déjà calculée (volume moyen par tranche de
 * 10 ms) : pas de nouveau décodage, et le résultat est le même pour tous les co-éditeurs
 * puisque la forme d'onde est partagée.
 *
 * Le seuil s'adapte au fichier : bruit de fond (15e centile) et passages forts (95e centile)
 * en dB, avec une hystérésis pour ne pas couper une phrase sur une consonne faible. Les
 * silences courts sont comblés et les bruits brefs ignorés.
 */
export interface VoiceSegment {
  startMs: number;
  endMs: number;
}

const DB_FLOOR = -50;
const SMOOTH_BUCKETS = 5;
/** Silence plus court que ça : même phrase. */
const MERGE_GAP_MS = 250;
/** Son plus court que ça : bruit (claquement, souffle). */
const MIN_VOICE_MS = 150;
/** Écart minimal entre bruit de fond et voix pour oser une détection. */
const MIN_CONTRAST_DB = 6;

function toDb(v: number): number {
  return v <= 0 ? DB_FLOOR : Math.max(DB_FLOOR, 20 * Math.log10(v / 255));
}

function percentile(hist: Uint32Array, total: number, p: number): number {
  const target = total * p;
  let acc = 0;
  for (let i = 0; i < hist.length; i++) {
    acc += hist[i];
    if (acc >= target) return DB_FLOOR + i;
  }
  return 0;
}

export function detectVoice(peaks: Peaks): VoiceSegment[] {
  const { rms, bucketMs } = peaks;
  const n = rms.length;
  if (n === 0) return [];
  // Volume lissé sur 50 ms, en dB.
  const db = new Float32Array(n);
  let sum = 0;
  for (let i = 0; i < n; i++) {
    sum += rms[i] * rms[i];
    if (i >= SMOOTH_BUCKETS) sum -= rms[i - SMOOTH_BUCKETS] * rms[i - SMOOTH_BUCKETS];
    const center = i - (SMOOTH_BUCKETS >> 1);
    if (center >= 0) db[center] = toDb(Math.sqrt(sum / SMOOTH_BUCKETS));
  }
  for (let i = Math.max(0, n - (SMOOTH_BUCKETS >> 1)); i < n; i++) db[i] = toDb(rms[i]);

  const hist = new Uint32Array(-DB_FLOOR + 1);
  for (let i = 0; i < n; i++) hist[Math.round(db[i] - DB_FLOOR)]++;
  const noise = percentile(hist, n, 0.15);
  const loud = percentile(hist, n, 0.95);
  if (loud - noise < MIN_CONTRAST_DB) return [];
  const on = noise + 0.35 * (loud - noise);
  const off = noise + 0.2 * (loud - noise);

  const raw: VoiceSegment[] = [];
  let start = -1;
  for (let i = 0; i < n; i++) {
    if (start < 0 && db[i] >= on) {
      // Recule jusqu'au début de la montée (sous le seuil bas).
      start = i;
      while (start > 0 && db[start - 1] >= off) start--;
      if (raw.length > 0 && start * bucketMs < raw[raw.length - 1].endMs)
        start = Math.ceil(raw[raw.length - 1].endMs / bucketMs);
    } else if (start >= 0 && db[i] < off) {
      raw.push({ startMs: start * bucketMs, endMs: i * bucketMs });
      start = -1;
    }
  }
  if (start >= 0) raw.push({ startMs: start * bucketMs, endMs: n * bucketMs });

  const merged: VoiceSegment[] = [];
  for (const seg of raw) {
    const last = merged[merged.length - 1];
    if (last && seg.startMs - last.endMs < MERGE_GAP_MS) last.endMs = seg.endMs;
    else merged.push({ ...seg });
  }
  return merged.filter((s) => s.endMs - s.startMs >= MIN_VOICE_MS);
}

/** Frontière la plus proche de `ms` parmi des valeurs triées, à `maxMs` au plus. */
export function nearest(sorted: readonly number[], ms: number, maxMs: number): number | null {
  let lo = 0;
  let hi = sorted.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (sorted[mid] < ms) lo = mid + 1;
    else hi = mid;
  }
  let best: number | null = null;
  for (const i of [lo - 1, lo]) {
    const v = sorted[i];
    if (v === undefined || Math.abs(v - ms) > maxMs) continue;
    if (best === null || Math.abs(v - ms) < Math.abs(best - ms)) best = v;
  }
  return best;
}

export interface VoiceBoundaries {
  /** Débuts de voix, triés. */
  onsets: number[];
  /** Fins de voix, triées. */
  offsets: number[];
  /** Les deux, triés (pour l'aimant). */
  all: number[];
}

export function boundaries(segments: readonly VoiceSegment[]): VoiceBoundaries {
  const onsets = segments.map((s) => s.startMs);
  const offsets = segments.map((s) => s.endMs);
  return { onsets, offsets, all: [...onsets, ...offsets].sort((a, b) => a - b) };
}

/** Distance maximale d'un calage automatique. */
export const SNAP_MAX_MS = 600;

/**
 * Cale une ligne sur la voix : le début sur le début de voix le plus proche, la fin sur la fin
 * de voix la plus proche (chacun à `SNAP_MAX_MS` au plus). Rien ne bouge si aucune voix n'est
 * assez proche, ou si le résultat serait trop court.
 */
export function snapToVoice(
  startMs: number,
  endMs: number,
  b: VoiceBoundaries,
  minDurationMs = 100,
): { startMs: number; endMs: number } {
  const s = nearest(b.onsets, startMs, SNAP_MAX_MS) ?? startMs;
  const e = nearest(b.offsets, endMs, SNAP_MAX_MS) ?? endMs;
  if (e - s < minDurationMs) return { startMs, endMs };
  return { startMs: s, endMs: e };
}
