import {
  coversCodepoint,
  FONT_SOURCE_ORDER,
  parseFontFile,
  pickFace,
  sniffFontFormat,
  type CodepointRanges,
  type FontInfo,
  type FontLicence,
  type ParsedFont,
} from '@kumolys/shared';
import type { AssAttachment } from '@kumolys/subtitle-core';
import { decodeAssAttachment } from '@kumolys/subtitle-formats';
import type { HostLocalFont } from '../hostServices';

/** Provenance d'une police, dans l'ordre de recherche. */
export type FontOrigin = 'attached' | 'user' | 'group' | 'instance' | 'builtin' | 'local';

export interface CatalogFace {
  family: string;
  weight: number;
  italic: boolean;
  origin: FontOrigin;
  /** Nom du groupe pour une police de groupe. */
  groupName?: string;
  licence: FontLicence;
  font?: FontInfo;
  local?: HostLocalFont;
  attachment?: { name: string; bytes: Uint8Array; parsed: ParsedFont };
}

/** Polices jointes au script, décodées et lues (cache par contenu). */
const attachedCache = new Map<string, CatalogFace[]>();
export function attachedFaces(fonts: AssAttachment[] | undefined): CatalogFace[] {
  const out: CatalogFace[] = [];
  for (const a of fonts ?? []) {
    const key = `${a.name}:${a.data.length}:${a.data.slice(0, 64)}`;
    let faces = attachedCache.get(key);
    if (!faces) {
      faces = [];
      try {
        const bytes = decodeAssAttachment(a.data);
        for (const parsed of parseFontFile(bytes))
          faces.push({
            family: parsed.family,
            weight: parsed.weight,
            italic: parsed.italic,
            origin: 'attached',
            licence: parsed.licence,
            attachment: { name: a.name, bytes, parsed },
          });
      } catch {
        // pièce jointe illisible
      }
      attachedCache.set(key, faces);
    }
    out.push(...faces);
  }
  return out;
}

export function libraryFaces(fonts: FontInfo[]): CatalogFace[] {
  return fonts.map((f) => ({
    family: f.family,
    weight: f.weight,
    italic: f.italic,
    origin: f.source,
    ...(f.groupName ? { groupName: f.groupName } : {}),
    licence: f.licence,
    font: f,
  }));
}

export function localFaces(fonts: HostLocalFont[]): CatalogFace[] {
  return fonts.map((f) => ({
    family: f.family,
    weight: f.weight,
    italic: f.italic,
    origin: 'local' as const,
    licence: 'inconnue' as const,
    local: f,
  }));
}

/**
 * Toutes les polices dans l'ordre de recherche : jointes au script, mes polices, groupes,
 * instance, fournies, ordinateur (ou l'ordinateur juste après les jointes si la personne
 * préfère ses polices dans l'app pour ordinateur).
 */
export function buildCatalog(
  attached: CatalogFace[],
  library: CatalogFace[],
  local: CatalogFace[],
  preferLocal = false,
): CatalogFace[] {
  const lib = [...library].sort(
    (a, b) =>
      FONT_SOURCE_ORDER.indexOf(a.origin as never) - FONT_SOURCE_ORDER.indexOf(b.origin as never),
  );
  return preferLocal ? [...attached, ...local, ...lib] : [...attached, ...lib, ...local];
}

/** La police qui servira pour (famille, gras, italique) : première provenance qui l'a. */
export function findFace(
  catalog: CatalogFace[],
  family: string,
  bold: boolean,
  italic: boolean,
): CatalogFace | undefined {
  const name = family.trim().replace(/^@/, '').toLowerCase();
  const first = catalog.find(
    (f) =>
      f.family.toLowerCase() === name ||
      f.font?.fullName.toLowerCase() === name ||
      f.local?.fullName.toLowerCase() === name,
  );
  if (!first) return undefined;
  const sameOrigin = catalog.filter(
    (f) => f.origin === first.origin && f.groupName === first.groupName,
  );
  return pickFace(sameOrigin, first.family, bold, italic) ?? first;
}

/** Police qui remplace une police introuvable sur la vidéo. */
export function substituteFor(family: string): string {
  const name = family.trim().toLowerCase();
  if (['arial', 'verdana', 'helvetica'].includes(name)) return 'Liberation Sans';
  if (['times new roman', 'times'].includes(name)) return 'Liberation Serif';
  return 'Noto Sans CJK JP';
}

/** Octets d'une police du catalogue (pour copier, joindre au script ou vérifier les glyphes). */
export async function faceBytes(
  face: CatalogFace,
  readLocal?: (key: string) => Promise<Uint8Array>,
): Promise<Uint8Array> {
  if (face.attachment) return face.attachment.bytes;
  if (face.local && readLocal) return readLocal(face.local.key);
  if (face.font) {
    const res = await fetch(face.font.url, { credentials: 'same-origin' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return new Uint8Array(await res.arrayBuffer());
  }
  throw new Error('Police illisible.');
}

/** Caractères d'un ensemble absents d'une plage de couverture. */
export function missingChars(ranges: CodepointRanges, chars: Iterable<number>): number[] {
  const out: number[] = [];
  for (const cp of chars) if (!coversCodepoint(ranges, cp)) out.push(cp);
  return out.sort((a, b) => a - b);
}

/** Nom de fichier d'une police à copier. */
export function faceFileName(face: CatalogFace, bytes?: Uint8Array): string {
  const base =
    face.font?.postscriptName ||
    face.local?.postscriptName ||
    face.attachment?.parsed.postscriptName ||
    face.font?.fullName ||
    face.family;
  const ext =
    (bytes && sniffFontFormat(bytes)) ??
    face.font?.format ??
    (face.attachment ? face.attachment.name.split('.').pop() : 'ttf');
  return `${base.replace(/[\\/:*?"<>|]+/g, '_')}.${ext || 'ttf'}`;
}
