/**
 * Extraction des repères keyframes (images-clé) pour une vidéo LOCALE (§5.5, Ajouté
 * 12/09/2026, prise en charge MKV/WebM ajoutée le même jour) : ffmpeg/ffprobe n'étant
 * disponible que côté serveur (voir apps/server/src/routes/keyframes.ts) et un lien `blob:`
 * local n'étant pas accessible au serveur (fichier choisi via le menu Fichier → Import vidéo
 * locale, §5.3), les keyframes d'un fichier local sont extraites entièrement côté client par
 * un mini-analyseur du conteneur, sans dépendance externe. Deux familles de conteneurs prises
 * en charge, chacune avec son propre analyseur :
 *
 * - **MP4/MOV/M4V (ISO BMFF)** : boîtes `moov > trak` (piste vidéo, détectée via
 *   `mdia > hdlr` = "vide") > `mdia > mdhd` (timescale) et `minf > stbl > stts` (durée par
 *   échantillon, sert à convertir un numéro d'échantillon en temps) + `stbl > stss` (numéros
 *   des échantillons synchrones = images-clé). Absence de `stss` = conteneur sans image
 *   non-clé, chaque échantillon est alors une image-clé (comportement standard ISO BMFF).
 *   **Limite assumée** : un MP4 fragmenté (streaming par `moof`/`mdat`, `moov` sans table
 *   d'échantillons classique) ne fournit pas de repères.
 * - **MKV/WebM (EBML/Matroska — WebM est un profil de Matroska, même structure)** : élément
 *   `Segment > Cues` (index de recherche), chaque `CuePoint > CueTime` pointant par convention
 *   vers une image-clé, converti en millisecondes via `Segment > Info > TimestampScale`
 *   (nanosecondes par unité de temps, 1 000 000 par défaut si l'élément est absent). **Limite
 *   assumée** : un fichier sans élément `Cues` (rare avec les muxers courants type mkvmerge/
 *   ffmpeg, plus fréquent pour un flux Matroska généré en direct/streaming) ne fournit pas de
 *   repères — pas de repli par balayage des `SimpleBlock` du flux (coûteux, TODO si besoin).
 *
 * Dans les deux cas, un échec (conteneur inattendu, boîtes/éléments absents) rend simplement un
 * tableau vide plutôt qu'une erreur bloquante — la timeline reste utilisable sans ce repère.
 */
export async function extractLocalKeyframesMs(file: File): Promise<number[]> {
  const isMp4Like = file.type === 'video/mp4' || /\.(mp4|mov|m4v)$/i.test(file.name);
  const isMkvLike =
    file.type === 'video/x-matroska' ||
    file.type === 'video/webm' ||
    /\.(mkv|webm)$/i.test(file.name);
  if (!isMp4Like && !isMkvLike) return [];

  let buffer: ArrayBuffer;
  try {
    buffer = await file.arrayBuffer();
  } catch {
    return [];
  }
  try {
    return isMp4Like ? parseMp4Keyframes(buffer) : parseMkvKeyframes(buffer);
  } catch {
    // Conteneur inattendu (boîtes/éléments absents, variante non standard...) : pas de repères
    // plutôt qu'une erreur bloquante — voir les limites assumées ci-dessus.
    return [];
  }
}

// ---------------------------------------------------------------------------------------------
// MP4 / MOV / M4V (ISO BMFF)
// ---------------------------------------------------------------------------------------------

interface IsoBox {
  type: string;
  /** Offset (octets) du début du contenu de la boîte, après son en-tête. */
  start: number;
  /** Offset (octets) de fin de la boîte (exclusif). */
  end: number;
}

function readIsoBoxes(view: DataView, start: number, end: number): IsoBox[] {
  const boxes: IsoBox[] = [];
  let offset = start;
  while (offset + 8 <= end) {
    let size = view.getUint32(offset);
    const type = String.fromCharCode(
      view.getUint8(offset + 4),
      view.getUint8(offset + 5),
      view.getUint8(offset + 6),
      view.getUint8(offset + 7),
    );
    let headerSize = 8;
    if (size === 1) {
      // Taille 64 bits (extended size), stockée juste après le type.
      const high = view.getUint32(offset + 8);
      const low = view.getUint32(offset + 12);
      size = high * 2 ** 32 + low;
      headerSize = 16;
    } else if (size === 0) {
      // Taille 0 = la boîte s'étend jusqu'à la fin du parent (dernière boîte).
      size = end - offset;
    }
    if (size < headerSize || offset + size > end) break; // conteneur corrompu/inattendu
    boxes.push({ type, start: offset + headerSize, end: offset + size });
    offset += size;
  }
  return boxes;
}

function findIsoBox(boxes: IsoBox[], type: string): IsoBox | undefined {
  return boxes.find((b) => b.type === type);
}

function isVideoHandler(view: DataView, hdlr: IsoBox): boolean {
  // hdlr (full box) : version(1) + flags(3) + pre_defined(4) + handler_type(4) + ...
  const offset = hdlr.start + 8;
  if (offset + 4 > hdlr.end) return false;
  const type = String.fromCharCode(
    view.getUint8(offset),
    view.getUint8(offset + 1),
    view.getUint8(offset + 2),
    view.getUint8(offset + 3),
  );
  return type === 'vide';
}

function readMdhdTimescale(view: DataView, mdhd: IsoBox): number {
  const version = view.getUint8(mdhd.start);
  // v0 : creation(4) modification(4) timescale(4) duration(4) — v1 : mêmes champs en 8 octets
  // (sauf timescale, toujours 32 bits) : creation(8) modification(8) timescale(4) duration(8).
  const offset = mdhd.start + 4 + (version === 1 ? 16 : 8);
  return view.getUint32(offset);
}

/** Temps (en unités de la timescale de la piste) du début de chaque échantillon, 0-indexé. */
function readSttsSampleTimes(view: DataView, stts: IsoBox): number[] {
  let offset = stts.start + 4; // version(1) + flags(3)
  const entryCount = view.getUint32(offset);
  offset += 4;
  const times: number[] = [];
  let cumulative = 0;
  for (let i = 0; i < entryCount && offset + 8 <= stts.end; i++) {
    const sampleCount = view.getUint32(offset);
    const sampleDelta = view.getUint32(offset + 4);
    offset += 8;
    for (let s = 0; s < sampleCount; s++) {
      times.push(cumulative);
      cumulative += sampleDelta;
    }
  }
  return times;
}

/** Numéros (1-indexés) des échantillons synchrones (images-clé). */
function readStssSamples(view: DataView, stss: IsoBox): number[] {
  let offset = stss.start + 4; // version(1) + flags(3)
  const entryCount = view.getUint32(offset);
  offset += 4;
  const samples: number[] = [];
  for (let i = 0; i < entryCount && offset + 4 <= stss.end; i++) {
    samples.push(view.getUint32(offset));
    offset += 4;
  }
  return samples;
}

function parseMp4Keyframes(buffer: ArrayBuffer): number[] {
  const view = new DataView(buffer);
  const moov = findIsoBox(readIsoBoxes(view, 0, buffer.byteLength), 'moov');
  if (!moov) return [];
  const traks = readIsoBoxes(view, moov.start, moov.end).filter((b) => b.type === 'trak');

  for (const trak of traks) {
    const trakBoxes = readIsoBoxes(view, trak.start, trak.end);
    const mdia = findIsoBox(trakBoxes, 'mdia');
    if (!mdia) continue;
    const mdiaBoxes = readIsoBoxes(view, mdia.start, mdia.end);
    const hdlr = findIsoBox(mdiaBoxes, 'hdlr');
    if (!hdlr || !isVideoHandler(view, hdlr)) continue; // piste audio/sous-titres : pas la nôtre

    const mdhd = findIsoBox(mdiaBoxes, 'mdhd');
    const minf = findIsoBox(mdiaBoxes, 'minf');
    if (!mdhd || !minf) continue;
    const timescale = readMdhdTimescale(view, mdhd);
    if (!timescale) continue;

    const stbl = findIsoBox(readIsoBoxes(view, minf.start, minf.end), 'stbl');
    if (!stbl) continue;
    const stblBoxes = readIsoBoxes(view, stbl.start, stbl.end);
    const stts = findIsoBox(stblBoxes, 'stts');
    if (!stts) continue;
    const stss = findIsoBox(stblBoxes, 'stss');

    const sampleTimes = readSttsSampleTimes(view, stts);
    // Pas de stss = pas d'échantillon non synchrone dans cette piste (tout est image-clé).
    const keySampleNumbers = stss ? readStssSamples(view, stss) : sampleTimes.map((_, i) => i + 1);

    const keyframesMs: number[] = [];
    for (const sampleNumber of keySampleNumbers) {
      const t = sampleTimes[sampleNumber - 1];
      if (t !== undefined) keyframesMs.push(Math.round((t / timescale) * 1000));
    }
    return keyframesMs.sort((a, b) => a - b);
  }
  return [];
}

// ---------------------------------------------------------------------------------------------
// MKV / WebM (EBML / Matroska)
// ---------------------------------------------------------------------------------------------

interface EbmlElement {
  id: number;
  /** Offset (octets) du début des données de l'élément, après ID + taille. */
  start: number;
  /** Offset (octets) de fin de l'élément (exclusif). */
  end: number;
}

const EBML_ID_SEGMENT = 0x18538067;
const EBML_ID_SEGMENT_INFO = 0x1549a966;
const EBML_ID_TIMESTAMP_SCALE = 0x2ad7b1;
const EBML_ID_CUES = 0x1c53bb6b;
const EBML_ID_CUE_POINT = 0xbb;
const EBML_ID_CUE_TIME = 0xb3;

/** ID EBML : les octets bruts (marqueur de longueur inclus) forment directement l'identifiant. */
function readEbmlId(view: DataView, offset: number): { id: number; length: number } | null {
  if (offset >= view.byteLength) return null;
  const first = view.getUint8(offset);
  if (first === 0) return null;
  let length = 1;
  let mask = 0x80;
  while (length <= 4 && !(first & mask)) {
    mask >>= 1;
    length++;
  }
  if (length > 4 || offset + length > view.byteLength) return null; // IDs Matroska tiennent sur ≤4 octets
  let id = first;
  for (let i = 1; i < length; i++) id = id * 256 + view.getUint8(offset + i);
  return { id, length };
}

/** Taille EBML : le marqueur de longueur est retiré pour obtenir la valeur numérique ; une
 *  valeur dont tous les bits utiles sont à 1 signifie « taille inconnue » (flux non clos). */
function readEbmlSize(
  view: DataView,
  offset: number,
): { size: number | null; length: number } | null {
  if (offset >= view.byteLength) return null;
  const first = view.getUint8(offset);
  if (first === 0) return null;
  let length = 1;
  let mask = 0x80;
  while (length <= 8 && !(first & mask)) {
    mask >>= 1;
    length++;
  }
  if (length > 8 || offset + length > view.byteLength) return null;
  const valueBits = first & (mask - 1);
  let allOnes = valueBits === mask - 1;
  let value = valueBits;
  for (let i = 1; i < length; i++) {
    const byte = view.getUint8(offset + i);
    if (byte !== 0xff) allOnes = false;
    value = value * 256 + byte;
  }
  return { size: allOnes ? null : value, length };
}

function readEbmlChildren(view: DataView, start: number, end: number): EbmlElement[] {
  const elements: EbmlElement[] = [];
  let offset = start;
  while (offset < end) {
    const idInfo = readEbmlId(view, offset);
    if (!idInfo) break;
    offset += idInfo.length;
    const sizeInfo = readEbmlSize(view, offset);
    if (!sizeInfo) break;
    offset += sizeInfo.length;
    const dataStart = offset;
    const dataEnd = sizeInfo.size === null ? end : Math.min(end, dataStart + sizeInfo.size);
    elements.push({ id: idInfo.id, start: dataStart, end: dataEnd });
    offset = dataEnd;
    if (sizeInfo.size === null) break; // taille inconnue : impossible de savoir où reprendre après
  }
  return elements;
}

function findEbmlChild(elements: EbmlElement[], id: number): EbmlElement | undefined {
  return elements.find((e) => e.id === id);
}

/** Lit un entier EBML non signé (gros-boutiste) sur toute la plage de l'élément. */
function readEbmlUint(view: DataView, el: EbmlElement): number {
  let value = 0;
  for (let i = el.start; i < el.end; i++) value = value * 256 + view.getUint8(i);
  return value;
}

function parseMkvKeyframes(buffer: ArrayBuffer): number[] {
  const view = new DataView(buffer);
  // On ne parcourt que les enfants directs du niveau racine puis de Segment (Cluster compris,
  // dont on saute juste la plage via sa taille sans lire son contenu) : rapide même sur un
  // fichier volumineux, puisqu'on ne descend jamais dans les Cluster (l'essentiel du poids du
  // fichier).
  const segment = findEbmlChild(readEbmlChildren(view, 0, buffer.byteLength), EBML_ID_SEGMENT);
  if (!segment) return [];
  const segmentChildren = readEbmlChildren(view, segment.start, segment.end);

  let timestampScaleNs = 1_000_000; // valeur par défaut Matroska (1ms par unité de CueTime)
  const infoEl = findEbmlChild(segmentChildren, EBML_ID_SEGMENT_INFO);
  if (infoEl) {
    const tsEl = findEbmlChild(
      readEbmlChildren(view, infoEl.start, infoEl.end),
      EBML_ID_TIMESTAMP_SCALE,
    );
    if (tsEl) timestampScaleNs = readEbmlUint(view, tsEl) || timestampScaleNs;
  }

  const cuesEl = findEbmlChild(segmentChildren, EBML_ID_CUES);
  if (!cuesEl) return []; // pas d'index Cues — voir la limite assumée dans le commentaire d'en-tête

  const keyframesMs = readEbmlChildren(view, cuesEl.start, cuesEl.end)
    .filter((e) => e.id === EBML_ID_CUE_POINT)
    .map((cuePoint) =>
      findEbmlChild(readEbmlChildren(view, cuePoint.start, cuePoint.end), EBML_ID_CUE_TIME),
    )
    .filter((el): el is EbmlElement => el !== undefined)
    .map((timeEl) => Math.round((readEbmlUint(view, timeEl) * timestampScaleNs) / 1_000_000));

  return keyframesMs.sort((a, b) => a - b);
}
