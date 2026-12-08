import { formatAssTime, parseAssTime, msToFrame, frameToMs } from '@kumolys/subtitle-core';
import type { FrameRate, TimeUnit } from '@kumolys/subtitle-core';

/** Formate un temps (ms) dans l'unité active pour affichage/édition (voir §5.8). */
export function formatMsForUnit(ms: number, unit: TimeUnit, frameRate: FrameRate): string {
  return unit === 'time' ? formatAssTime(ms) : String(msToFrame(ms, frameRate));
}

/** Parse une saisie utilisateur (temps absolu ou durée) dans l'unité active vers des millisecondes. Lève si invalide. */
export function parseUnitToMs(value: string, unit: TimeUnit, frameRate: FrameRate): number {
  if (unit === 'frame') {
    const n = Number(value.trim());
    if (!Number.isFinite(n)) throw new Error(`Frame invalide : ${value}`);
    return frameToMs(Math.round(n), frameRate);
  }
  return parseAssTime(value);
}

/** Comme parseUnitToMs, mais accepte un signe +/- en tête (pour les décalages de retiming). */
export function parseSignedUnitToMs(value: string, unit: TimeUnit, frameRate: FrameRate): number {
  const trimmed = value.trim();
  const negative = trimmed.startsWith('-');
  const magnitudeText = negative || trimmed.startsWith('+') ? trimmed.slice(1) : trimmed;
  const magnitude = parseUnitToMs(magnitudeText || '0', unit, frameRate);
  return negative ? -magnitude : magnitude;
}
