// Conversions image ↔ temps vues par les scripts (`aegisub.frame_from_ms`, `ms_from_frame`).
//
// Mêmes calculs entiers que l'éditeur d'origine pour une cadence fixe (numérateur/dénominateur),
// en mode « début d'image » : un script obtient ainsi exactement les mêmes valeurs.

import type { FrameRate } from '@kumolys/subtitle-core';

const trunc = Math.trunc;

function frameAtTimeExact(ms: number, fr: FrameRate): number {
  const num = fr.numerator;
  const den = fr.denominator;
  if (ms < 0) return trunc((trunc((ms * num) / den) - 999) / 1000);
  if (ms === 0) return 0;
  return trunc(((ms + 1) * num - trunc(num / 2) + (1000 * den - 1)) / (1000 * den)) - 1;
}

function timeAtFrameExact(frame: number, fr: FrameRate): number {
  const num = fr.numerator;
  const den = fr.denominator;
  if (num === 0) return 0;
  if (frame < 0) return trunc((frame * den * 1000) / num);
  if (frame === 0) return 0;
  return trunc((frame * 1000 * den + trunc(num / 2)) / num);
}

/** Image affichée à partir de `ms` (premier image dont le début est ≥ ms). */
export function scriptFrameFromMs(ms: number, fr: FrameRate): number {
  return frameAtTimeExact(trunc(ms) - 1, fr) + 1;
}

/** Début de l'image `frame`, en millisecondes. */
export function scriptMsFromFrame(frame: number, fr: FrameRate): number {
  const f = trunc(frame);
  const prev = timeAtFrameExact(f - 1, fr);
  const cur = timeAtFrameExact(f, fr);
  return prev + trunc((cur - prev + 1) / 2);
}
