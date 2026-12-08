/**
 * Forme d'onde de Substation calculée sur le serveur : même format que celle calculée dans le
 * navigateur (apps/web/src/apps/substation/waveform/peaks.ts, « KWF1 ») : une tranche toutes
 * les 10 ms avec minimum, maximum (-127 à 127) et volume moyen RMS (0 à 255).
 *
 * FFmpeg décode seulement le son (mono, 16 bits) ; les échantillons arrivent par morceaux et
 * ne sont jamais gardés en mémoire.
 */
export const PEAKS_SAMPLE_RATE = 16_000;
export const PEAKS_BUCKET_MS = 10;
const MAGIC = 0x4b574631; // « KWF1 »

const toInt8 = (v: number) =>
  Math.max(-127, Math.min(127, Math.sign(v) * Math.round(Math.abs(v) * 127)));
const toUint8 = (v: number) => Math.max(0, Math.min(255, Math.round(v * 255)));

export class ServerPeakBuilder {
  private readonly perBucket = (PEAKS_SAMPLE_RATE * PEAKS_BUCKET_MS) / 1000;
  private lo = 1;
  private hi = -1;
  private sq = 0;
  private n = 0;
  private count = 0;
  private min = new Int8Array(1 << 16);
  private max = new Int8Array(1 << 16);
  private rms = new Uint8Array(1 << 16);
  /** Octet laissé seul à la fin d'un morceau (échantillon coupé en deux). */
  private carry: number | null = null;
  /** Échantillons lus. */
  samples = 0;

  /** Ajoute des échantillons signés 16 bits petit-boutistes. */
  push(chunk: Buffer): void {
    let buf = chunk;
    if (this.carry !== null) {
      buf = Buffer.concat([Buffer.from([this.carry]), chunk]);
      this.carry = null;
    }
    const usable = buf.length & ~1;
    if (usable !== buf.length) this.carry = buf[buf.length - 1]!;
    // Lecture directe en entiers 16 bits (copie seulement si le morceau est mal aligné).
    const aligned = buf.byteOffset % 2 === 0 ? buf : Buffer.from(buf);
    const pcm = new Int16Array(aligned.buffer, aligned.byteOffset, usable / 2);
    const per = this.perBucket;
    let { lo, hi, sq, n } = this;
    for (let i = 0; i < pcm.length; i++) {
      const v = pcm[i]! / 32768;
      if (v < lo) lo = v;
      if (v > hi) hi = v;
      sq += v * v;
      if (++n >= per) {
        Object.assign(this, { lo, hi, sq, n });
        this.flush();
        ({ lo, hi, sq, n } = this);
      }
    }
    Object.assign(this, { lo, hi, sq, n });
    this.samples += usable / 2;
  }

  private flush(): void {
    if (this.n === 0) return;
    if (this.count === this.min.length) {
      const grow = <T extends Int8Array | Uint8Array>(a: T, make: (n: number) => T): T => {
        const b = make(a.length * 2);
        b.set(a);
        return b;
      };
      this.min = grow(this.min, (n) => new Int8Array(n));
      this.max = grow(this.max, (n) => new Int8Array(n));
      this.rms = grow(this.rms, (n) => new Uint8Array(n));
    }
    this.min[this.count] = toInt8(this.lo);
    this.max[this.count] = toInt8(this.hi);
    this.rms[this.count] = toUint8(Math.sqrt(this.sq / this.n));
    this.count++;
    this.lo = 1;
    this.hi = -1;
    this.sq = 0;
    this.n = 0;
  }

  /** Tranches calculées (la dernière, incomplète, comprise). */
  done(): { min: Int8Array; max: Int8Array; rms: Uint8Array } {
    this.flush();
    const n = this.count;
    return {
      min: this.min.subarray(0, n),
      max: this.max.subarray(0, n),
      rms: this.rms.subarray(0, n),
    };
  }

  /** Format binaire KWF1. */
  finish(): Buffer {
    return encodePeaks([{ first: 0, ...this.done() }], this.samples);
  }
}

/** Tranches d'une partie du film ; `first` : sa première tranche dans le film. */
export interface PeakPart {
  first: number;
  min: Int8Array;
  max: Int8Array;
  rms: Uint8Array;
}

/** Recolle les parties (chacune s'arrête où commence la suivante) au format KWF1. */
export function encodePeaks(parts: PeakPart[], totalSamples: number): Buffer {
  const sorted = [...parts].sort((a, b) => a.first - b.first);
  const ends = sorted.map((p, i) => {
    const end = p.first + p.min.length;
    const next = sorted[i + 1];
    return next ? Math.min(end, next.first) : end;
  });
  const n = Math.max(0, ...ends);
  const out = Buffer.alloc(16 + n * 3);
  out.writeUInt32BE(MAGIC, 0);
  out.writeUInt32BE(PEAKS_BUCKET_MS, 4);
  const durationMs = Math.max(n * PEAKS_BUCKET_MS, (totalSamples * 1000) / PEAKS_SAMPLE_RATE);
  out.writeUInt32BE(Math.round(durationMs), 8);
  out.writeUInt32BE(n, 12);
  sorted.forEach((p, i) => {
    const len = Math.max(0, ends[i]! - p.first);
    out.set(new Uint8Array(p.min.buffer, p.min.byteOffset, len), 16 + p.first);
    out.set(new Uint8Array(p.max.buffer, p.max.byteOffset, len), 16 + n + p.first);
    out.set(p.rms.subarray(0, len), 16 + 2 * n + p.first);
  });
  return out;
}
