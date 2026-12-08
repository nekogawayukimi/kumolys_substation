/**
 * Transformée de Fourier rapide (radix 2) et colonne de spectrogramme : fenêtre de Hann de
 * 2048 échantillons, 96 bandes en échelle logarithmique de 60 Hz à 12 kHz (la voix est
 * entre 100 Hz et 4 kHz), intensité en dB ramenée sur un octet.
 */
export const FFT_SIZE = 2048;
const BINS = 96;
const F_MIN = 60;
const F_MAX = 12000;
const DB_FLOOR = -95;
const DB_CEIL = -15;

const hann = new Float32Array(FFT_SIZE);
for (let i = 0; i < FFT_SIZE; i++)
  hann[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (FFT_SIZE - 1));
const bitrev = new Uint32Array(FFT_SIZE);
for (let i = 0, bits = Math.log2(FFT_SIZE); i < FFT_SIZE; i++) {
  let r = 0;
  for (let b = 0; b < bits; b++) r |= ((i >> b) & 1) << (bits - 1 - b);
  bitrev[i] = r;
}
const re = new Float32Array(FFT_SIZE);
const im = new Float32Array(FFT_SIZE);
const power = new Float32Array(FFT_SIZE / 2);

/** FFT en place sur `re`/`im` (taille FFT_SIZE). */
export function fft(real: Float32Array, imag: Float32Array): void {
  const n = real.length;
  for (let i = 0; i < n; i++) {
    const j = bitrev[i];
    if (j > i) {
      [real[i], real[j]] = [real[j], real[i]];
      [imag[i], imag[j]] = [imag[j], imag[i]];
    }
  }
  for (let size = 2; size <= n; size *= 2) {
    const half = size / 2;
    const step = (-2 * Math.PI) / size;
    for (let start = 0; start < n; start += size) {
      for (let k = 0; k < half; k++) {
        const wr = Math.cos(step * k);
        const wi = Math.sin(step * k);
        const a = start + k;
        const b = a + half;
        const tr = real[b] * wr - imag[b] * wi;
        const ti = real[b] * wi + imag[b] * wr;
        real[b] = real[a] - tr;
        imag[b] = imag[a] - ti;
        real[a] += tr;
        imag[a] += ti;
      }
    }
  }
}

/** Écrit dans `out` (à partir de `offset`) les `BINS` intensités autour de `start`. */
export function spectrumColumn(
  samples: Float32Array,
  start: number,
  sampleRate: number,
  out: Uint8Array,
  offset: number,
): void {
  for (let i = 0; i < FFT_SIZE; i++) {
    const j = start + i;
    re[i] = j >= 0 && j < samples.length ? samples[j] * hann[i] : 0;
    im[i] = 0;
  }
  fft(re, im);
  const norm = 4 / (FFT_SIZE * FFT_SIZE);
  for (let k = 0; k < FFT_SIZE / 2; k++) power[k] = (re[k] * re[k] + im[k] * im[k]) * norm;
  const hzPerBin = sampleRate / FFT_SIZE;
  const ratio = F_MAX / F_MIN;
  for (let b = 0; b < BINS; b++) {
    const f0 = F_MIN * ratio ** (b / BINS);
    const f1 = F_MIN * ratio ** ((b + 1) / BINS);
    const k0 = Math.max(1, Math.floor(f0 / hzPerBin));
    const k1 = Math.min(FFT_SIZE / 2, Math.max(k0 + 1, Math.ceil(f1 / hzPerBin)));
    let p = 0;
    for (let k = k0; k < k1; k++) if (power[k] > p) p = power[k];
    const db = 10 * Math.log10(p + 1e-12);
    out[offset + b] = Math.max(
      0,
      Math.min(255, Math.round(((db - DB_FLOOR) / (DB_CEIL - DB_FLOOR)) * 255)),
    );
  }
}
spectrumColumn.bins = BINS;
