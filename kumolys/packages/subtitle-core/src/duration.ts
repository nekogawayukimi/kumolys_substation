/**
 * Bornes de durée « normale » d'une ligne, utilisées par la Boîte à outils pour détecter les
 * lignes à la durée défaillante (§5.16) : en dessous, une ligne se lit difficilement (flash trop
 * bref) ; au-dessus, elle traîne probablement une erreur de timing (créneau oublié en fin de
 * plan). Repris des seuils usuels en sous-titrage (Aegisub/Netflix ~5-7s max, ~5/6 de seconde à
 * 1s min) ; valeurs figées ici (1s-6s) sur demande explicite plutôt que rendues configurables.
 */
export const LINE_DURATION_MIN_MS = 1000;
export const LINE_DURATION_MAX_MS = 6000;

/** Vrai si la durée (endMs - startMs) est strictement inférieure à 1s ou strictement supérieure à 6s. */
export function isLineDurationOutOfBounds(startMs: number, endMs: number): boolean {
  const duration = endMs - startMs;
  return duration < LINE_DURATION_MIN_MS || duration > LINE_DURATION_MAX_MS;
}
