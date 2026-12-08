/**
 * Conversion d'une couleur ASS (&HAABBGGRR&) vers une couleur CSS, pour les
 * aperçus visuels (pastilles de couleur) dans l'éditeur de style.
 * Alpha ASS : 00 = opaque, FF = transparent (inverse des conventions CSS).
 */
export function assColorToCss(ass: string): string {
  const match = ass.match(/&H([0-9A-Fa-f]{2})([0-9A-Fa-f]{2})([0-9A-Fa-f]{2})([0-9A-Fa-f]{2})&/);
  if (!match) return '#ffffff';
  const [, aa, bb, gg, rr] = match;
  const alpha = 1 - parseInt(aa, 16) / 255;
  return `rgba(${parseInt(rr, 16)}, ${parseInt(gg, 16)}, ${parseInt(bb, 16)}, ${alpha.toFixed(2)})`;
}
