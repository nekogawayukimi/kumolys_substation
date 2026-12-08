/**
 * Forme d'onde fine : une tranche toutes les 10 ms, avec le minimum, le maximum et le
 * volume moyen (RMS) de chaque tranche, sur un octet chacun. Une heure de son tient en
 * environ 1 Mo, assez petit pour être partagé avec les autres personnes du fichier.
 *
 * Des niveaux de plus en plus grossiers (×4 à chaque fois) sont calculés une fois pour
 * que le dessin d'une vue très dézoomée ne parcoure jamais plus de quelques tranches par
 * pixel.
 */
export const BUCKET_MS = 10;

export interface Peaks {
  bucketMs: number;
  durationMs: number;
  /** Minimum de chaque tranche, de -127 à 127. */
  min: Int8Array;
  /** Maximum de chaque tranche, de -127 à 127. */
  max: Int8Array;
  /** Volume moyen (RMS) de chaque tranche, de 0 à 255. */
  rms: Uint8Array;
}

export interface PeakLevel {
  bucketMs: number;
  min: Int8Array;
  max: Int8Array;
  rms: Uint8Array;
}

const toInt8 = (v: number) =>
  Math.max(-127, Math.min(127, Math.sign(v) * Math.round(Math.abs(v) * 127)));
const toUint8 = (v: number) => Math.max(0, Math.min(255, Math.round(v * 255)));

/** Calcul des tranches à partir d'échantillons mono fournis par morceaux. */
export class PeakBuilder {
  private readonly perBucket: number;
  private lo = 1;
  private hi = -1;
  private sq = 0;
  private n = 0;
  private readonly mins: number[] = [];
  private readonly maxs: number[] = [];
  private readonly rmss: number[] = [];

  constructor(
    sampleRateHz: number,
    readonly bucketMs = BUCKET_MS,
  ) {
    this.perBucket = Math.max(1, Math.round((sampleRateHz * bucketMs) / 1000));
  }

  /** Ajoute des échantillons multicanaux (moyenne des canaux). */
  pushChannels(channels: Float32Array[], length: number): void {
    const count = channels.length;
    for (let s = 0; s < length; s++) {
      let v = 0;
      for (let c = 0; c < count; c++) v += channels[c][s];
      this.push(count > 1 ? v / count : v);
    }
  }

  push(v: number): void {
    if (v < this.lo) this.lo = v;
    if (v > this.hi) this.hi = v;
    this.sq += v * v;
    if (++this.n >= this.perBucket) this.flush();
  }

  flush(): void {
    if (this.n === 0) return;
    this.mins.push(toInt8(this.lo));
    this.maxs.push(toInt8(this.hi));
    this.rmss.push(toUint8(Math.sqrt(this.sq / this.n)));
    this.lo = 1;
    this.hi = -1;
    this.sq = 0;
    this.n = 0;
  }

  get bucketCount(): number {
    return this.mins.length;
  }

  finish(durationMs: number): Peaks {
    this.flush();
    return {
      bucketMs: this.bucketMs,
      durationMs: Math.max(durationMs, this.mins.length * this.bucketMs),
      min: Int8Array.from(this.mins),
      max: Int8Array.from(this.maxs),
      rms: Uint8Array.from(this.rmss),
    };
  }
}

/** Tranches d'une partie du film, à partir de la tranche `first`. */
export interface PeakSegment {
  first: number;
  min: Int8Array<ArrayBuffer>;
  max: Int8Array<ArrayBuffer>;
  rms: Uint8Array<ArrayBuffer>;
  /** Fin du dernier échantillon lu (ms). */
  endMs: number;
}

/**
 * Calcul des tranches d'une partie du film (tranches `first` incluse à `last` exclue) : chaque
 * échantillon est rangé selon sa position dans le film, si bien que plusieurs parties calculées
 * séparément se recollent exactement.
 */
export class SegmentBuilder {
  private lo: Float32Array;
  private hi: Float32Array;
  private sq: Float64Array;
  private n: Uint32Array;
  private used = 0;

  constructor(
    private readonly perBucket: number,
    readonly first: number,
    private readonly last: number,
    expected: number,
  ) {
    const size = Math.max(16, Math.ceil(expected) + 16);
    this.lo = new Float32Array(size).fill(1);
    this.hi = new Float32Array(size).fill(-1);
    this.sq = new Float64Array(size);
    this.n = new Uint32Array(size);
  }

  private grow(need: number): void {
    let size = this.n.length;
    while (size <= need) size *= 2;
    const lo = new Float32Array(size).fill(1);
    const hi = new Float32Array(size).fill(-1);
    const sq = new Float64Array(size);
    const n = new Uint32Array(size);
    lo.set(this.lo);
    hi.set(this.hi);
    sq.set(this.sq);
    n.set(this.n);
    Object.assign(this, { lo, hi, sq, n });
  }

  /** Échantillons multicanaux (moyenne des canaux) ; `at` : position du premier dans le film. */
  pushChannels(channels: Float32Array[], length: number, at: number): void {
    const count = channels.length;
    const { perBucket, first, last } = this;
    for (let s = 0; s < length; s++) {
      const b = Math.floor((at + s) / perBucket);
      if (b < first) continue;
      if (b >= last) return;
      let v = 0;
      for (let c = 0; c < count; c++) v += channels[c][s];
      if (count > 1) v /= count;
      const i = b - first;
      if (i >= this.n.length) this.grow(i);
      if (v < this.lo[i]) this.lo[i] = v;
      if (v > this.hi[i]) this.hi[i] = v;
      this.sq[i] += v * v;
      this.n[i]++;
      if (i >= this.used) this.used = i + 1;
    }
  }

  finish(endMs: number): PeakSegment {
    const count = this.used;
    const min = new Int8Array(count);
    const max = new Int8Array(count);
    const rms = new Uint8Array(count);
    for (let i = 0; i < count; i++) {
      if (this.n[i] === 0) continue;
      min[i] = toInt8(this.lo[i]);
      max[i] = toInt8(this.hi[i]);
      rms[i] = toUint8(Math.sqrt(this.sq[i] / this.n[i]));
    }
    return { first: this.first, min, max, rms, endMs };
  }
}

/** Recolle les parties calculées séparément (dans n'importe quel ordre). */
export function joinSegments(segments: PeakSegment[], bucketMs = BUCKET_MS): Peaks {
  const count = Math.max(0, ...segments.map((s) => s.first + s.min.length));
  const min = new Int8Array(count);
  const max = new Int8Array(count);
  const rms = new Uint8Array(count);
  for (const s of segments) {
    min.set(s.min, s.first);
    max.set(s.max, s.first);
    rms.set(s.rms, s.first);
  }
  const endMs = Math.max(0, ...segments.map((s) => s.endMs));
  return { bucketMs, durationMs: Math.max(endMs, count * bucketMs), min, max, rms };
}

/** Ancien format de Moetomo (paires [min, max] flottantes) vers le format fin. */
export function fromMinMaxPairs(bucketMs: number, durationMs: number, pairs: number[]): Peaks {
  const n = Math.floor(pairs.length / 2);
  const min = new Int8Array(n);
  const max = new Int8Array(n);
  const rms = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const lo = pairs[i * 2];
    const hi = pairs[i * 2 + 1];
    min[i] = toInt8(lo);
    max[i] = toInt8(hi);
    // Sans le volume moyen, on l'estime à partir de l'amplitude (signal sinusoïdal).
    rms[i] = toUint8(((hi - lo) / 2) * Math.SQRT1_2);
  }
  return { bucketMs, durationMs, min, max, rms };
}

/** Niveaux de détail : le premier est la forme d'onde elle-même, puis ×4 à chaque fois. */
export function buildLevels(peaks: Peaks): PeakLevel[] {
  const levels: PeakLevel[] = [
    { bucketMs: peaks.bucketMs, min: peaks.min, max: peaks.max, rms: peaks.rms },
  ];
  let prev = levels[0];
  while (prev.min.length > 512) {
    const n = Math.ceil(prev.min.length / 4);
    const min = new Int8Array(n);
    const max = new Int8Array(n);
    const rms = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      let lo = 127;
      let hi = -127;
      let sq = 0;
      let k = 0;
      for (let j = i * 4; j < Math.min(prev.min.length, i * 4 + 4); j++, k++) {
        if (prev.min[j] < lo) lo = prev.min[j]!;
        if (prev.max[j] > hi) hi = prev.max[j]!;
        sq += prev.rms[j] * prev.rms[j];
      }
      min[i] = lo;
      max[i] = hi;
      rms[i] = Math.round(Math.sqrt(sq / Math.max(1, k)));
    }
    prev = { bucketMs: prev.bucketMs * 4, min, max, rms };
    levels.push(prev);
  }
  return levels;
}

/** Le niveau le plus fin qui garde au plus deux tranches par pixel. */
export function pickLevel(levels: PeakLevel[], msPerPx: number): PeakLevel {
  let chosen = levels[0];
  for (const level of levels) {
    if (level.bucketMs <= msPerPx / 2 || level === levels[0]) chosen = level;
    else break;
  }
  return chosen;
}

const MAGIC = 0x4b574631; // « KWF1 »
const HEADER = 16;

/** Format binaire compact, pour l'envoyer au serveur et le partager. */
export function encodePeaks(p: Peaks): Uint8Array<ArrayBuffer> {
  const n = p.min.length;
  const out = new Uint8Array(HEADER + n * 3);
  const view = new DataView(out.buffer);
  view.setUint32(0, MAGIC);
  view.setUint32(4, p.bucketMs);
  view.setUint32(8, Math.round(p.durationMs));
  view.setUint32(12, n);
  out.set(new Uint8Array(p.min.buffer, p.min.byteOffset, n), HEADER);
  out.set(new Uint8Array(p.max.buffer, p.max.byteOffset, n), HEADER + n);
  out.set(p.rms, HEADER + 2 * n);
  return out;
}

export function decodePeaks(data: ArrayBuffer | Uint8Array): Peaks {
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
  if (bytes.length < HEADER) throw new Error('Forme d’onde illisible.');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(0) !== MAGIC) throw new Error('Forme d’onde illisible.');
  const bucketMs = view.getUint32(4);
  const durationMs = view.getUint32(8);
  const n = view.getUint32(12);
  if (bucketMs === 0 || bytes.length !== HEADER + n * 3) throw new Error('Forme d’onde illisible.');
  const copy = bytes.slice(HEADER);
  return {
    bucketMs,
    durationMs,
    min: new Int8Array(copy.buffer, 0, n),
    max: new Int8Array(copy.buffer, n, n),
    rms: new Uint8Array(copy.buffer, 2 * n, n),
  };
}
