import type { FrameRate } from './types.js';

export function fpsFromFrameRate(fr: FrameRate): number {
  return fr.numerator / fr.denominator;
}

export function msToFrame(ms: number, fr: FrameRate): number {
  return Math.round((ms / 1000) * fpsFromFrameRate(fr));
}

export function frameToMs(frame: number, fr: FrameRate): number {
  return Math.round((frame / fpsFromFrameRate(fr)) * 1000);
}

/** Format ASS : H:MM:SS.cc (centisecondes). */
export function formatAssTime(ms: number): string {
  const totalCentiseconds = Math.round(ms / 10);
  const cs = totalCentiseconds % 100;
  const totalSeconds = Math.floor(totalCentiseconds / 100);
  const s = totalSeconds % 60;
  const totalMinutes = Math.floor(totalSeconds / 60);
  const m = totalMinutes % 60;
  const h = Math.floor(totalMinutes / 60);
  return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
}

export function parseAssTime(value: string): number {
  const match = value.trim().match(/^(\d+):(\d{2}):(\d{2})\.(\d{2})$/);
  if (!match) throw new Error(`Format de temps ASS invalide: ${value}`);
  const [, h, m, s, cs] = match;
  return (Number(h) * 3600 + Number(m) * 60 + Number(s)) * 1000 + Number(cs) * 10;
}

/** Format SRT : HH:MM:SS,mmm (millisecondes). */
export function formatSrtTime(ms: number): string {
  const totalMs = Math.round(ms);
  const millis = totalMs % 1000;
  const totalSeconds = Math.floor(totalMs / 1000);
  const s = totalSeconds % 60;
  const totalMinutes = Math.floor(totalSeconds / 60);
  const m = totalMinutes % 60;
  const h = Math.floor(totalMinutes / 60);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')},${String(millis).padStart(3, '0')}`;
}

export function parseSrtTime(value: string): number {
  const match = value.trim().match(/^(\d+):(\d{2}):(\d{2})[,.](\d{3})$/);
  if (!match) throw new Error(`Format de temps SRT invalide: ${value}`);
  const [, h, m, s, ms] = match;
  return (Number(h) * 3600 + Number(m) * 60 + Number(s)) * 1000 + Number(ms);
}

/** Format WebVTT : HH:MM:SS.mmm (comme SRT mais séparateur point). */
export function formatVttTime(ms: number): string {
  return formatSrtTime(ms).replace(',', '.');
}

export function parseVttTime(value: string): number {
  const normalized = value.trim().replace(',', '.');
  const match = normalized.match(/^(?:(\d+):)?(\d{2}):(\d{2})\.(\d{3})$/);
  if (!match) throw new Error(`Format de temps VTT invalide: ${value}`);
  const [, h, m, s, ms] = match;
  return (Number(h || 0) * 3600 + Number(m) * 60 + Number(s)) * 1000 + Number(ms);
}
