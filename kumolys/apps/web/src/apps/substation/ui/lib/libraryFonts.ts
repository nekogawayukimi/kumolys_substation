import { weightKeyword, type FontInfo } from '@kumolys/shared';
import type { AssAttachment } from '@kumolys/subtitle-core';
import { decodeAssAttachment } from '@kumolys/subtitle-formats';

/**
 * Polices de Kumolys Polices pour le rendu ASS (JASSUB) : table `availableFonts` au format
 * de JASSUB (« famille » pour la graisse normale, « famille graisse » sinon, en minuscules).
 * `fonts` est déjà dans l'ordre de recherche (mes polices, groupes, instance, fournies) :
 * la première police qui prend une clé la garde. Les styles droits passent avant les
 * italiques (JASSUB ne distingue pas l'italique, libass le synthétise au besoin).
 */
export function libraryFontTable(fonts: FontInfo[]): Record<string, string> {
  const table: Record<string, string> = {};
  const upright = fonts.filter((f) => !f.italic);
  const italic = fonts.filter((f) => f.italic);
  for (const f of [...upright, ...italic]) {
    const family = f.family.trim().toLowerCase();
    const weight = weightKeyword(f.weight);
    const keys = [`${family} ${weight}`];
    if (weight === 'regular') keys.push(family);
    if (f.fullName) keys.push(f.fullName.trim().toLowerCase());
    if (f.postscriptName) keys.push(f.postscriptName.trim().toLowerCase());
    for (const key of keys) if (key && !(key in table)) table[key] = f.url;
  }
  // Une famille sans graisse normale (une seule graisse, comme Kozuka Gothic Pr6N H) reste
  // trouvable par son seul nom.
  for (const f of fonts) {
    const family = f.family.trim().toLowerCase();
    if (!(family in table)) table[family] = f.url;
  }
  return table;
}

/** Polices jointes au script (section [Fonts]), décodées ; une pièce illisible est ignorée. */
export function attachmentFonts(fonts: AssAttachment[] | undefined): Uint8Array[] {
  const out: Uint8Array[] = [];
  for (const f of fonts ?? []) {
    try {
      const bytes = decodeAssAttachment(f.data);
      if (bytes.length > 12) out.push(bytes);
    } catch {
      // pièce jointe abîmée : le rendu continue sans elle
    }
  }
  return out;
}

/** Empreinte courte d'un jeu de polices, pour savoir quand reconstruire le rendu. */
export function fontsSignature(
  library: FontInfo[],
  attachments: AssAttachment[] | undefined,
): string {
  return [
    ...library.map((f) => `${f.id}:${f.url}`),
    ...(attachments ?? []).map((a) => `@${a.name}:${a.data.length}`),
  ].join('|');
}
