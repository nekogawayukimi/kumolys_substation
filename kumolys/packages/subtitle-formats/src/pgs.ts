/**
 * Sous-titres PGS (Blu-ray, « .sup », pistes « hdmv_pgs_subtitle » des MKV/M2TS) : lecture des
 * segments et décodage des images. Chaque sous-titre affiché devient un `PgsCue` (début, fin,
 * images en RGBA à leur place sur l'écran), sans dépendance au navigateur ni à Node.
 *
 * Format : suite de segments « PG » + PTS + DTS (90 kHz) + type + taille. Un « display set »
 * commence par une composition (PCS) et finit par END ; une composition sans objet efface
 * l'écran. Les palettes (PDS) sont en YCbCr + alpha, les objets (ODS) en RLE.
 */

const SEG_PDS = 0x14;
const SEG_ODS = 0x15;
const SEG_PCS = 0x16;
const SEG_WDS = 0x17;
const SEG_END = 0x80;

/** Garde-fous : un fichier abîmé ou hostile ne fait pas exploser la mémoire. */
const MAX_OBJECT_PIXELS = 4096 * 4096;
const MAX_CUES = 100_000;

export interface PgsBitmap {
  x: number;
  y: number;
  width: number;
  height: number;
  /** Pixels RGBA (non prémultipliés), ligne par ligne. */
  rgba: Uint8ClampedArray;
}

export interface PgsCue {
  startMs: number;
  endMs: number;
  /** Taille de l'écran de la composition (1920×1080 pour un Blu-ray HD). */
  screenWidth: number;
  screenHeight: number;
  /** Sous-titre forcé (affiché même sous-titres désactivés). */
  forced: boolean;
  bitmaps: PgsBitmap[];
}

export class PgsError extends Error {}

interface ObjectData {
  width: number;
  height: number;
  /** Données RLE, morceaux de plusieurs ODS mis bout à bout. */
  chunks: Uint8Array[];
  complete: boolean;
}

interface CompositionObject {
  objectId: number;
  x: number;
  y: number;
  forced: boolean;
  crop: { x: number; y: number; width: number; height: number } | null;
}

/** Palette : 256 couleurs RGBA. */
type Palette = Uint8ClampedArray;

function u16(d: Uint8Array, o: number): number {
  return (d[o] << 8) | d[o + 1];
}

function u32(d: Uint8Array, o: number): number {
  return ((d[o] << 24) >>> 0) + ((d[o + 1] << 16) | (d[o + 2] << 8) | d[o + 3]);
}

function clamp(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : Math.round(v);
}

/** YCbCr en plage limitée (16-235) vers RGB ; BT.709 pour la HD, BT.601 sinon. */
function paletteFrom(seg: Uint8Array, hd: boolean, base: Palette | undefined): Palette {
  const p = base ? new Uint8ClampedArray(base) : new Uint8ClampedArray(256 * 4);
  for (let o = 2; o + 5 <= seg.length; o += 5) {
    const id = seg[o];
    const y = (seg[o + 1] - 16) * (255 / 219);
    const cr = (seg[o + 2] - 128) * (255 / 224);
    const cb = (seg[o + 3] - 128) * (255 / 224);
    const a = seg[o + 4];
    const r = hd ? y + 1.5748 * cr : y + 1.402 * cr;
    const g = hd ? y - 0.1873 * cb - 0.4681 * cr : y - 0.344136 * cb - 0.714136 * cr;
    const b = hd ? y + 1.8556 * cb : y + 1.772 * cb;
    p[id * 4] = clamp(r);
    p[id * 4 + 1] = clamp(g);
    p[id * 4 + 2] = clamp(b);
    p[id * 4 + 3] = a;
  }
  return p;
}

/** Décode le RLE d'un objet en indices de palette. */
export function decodePgsRle(data: Uint8Array, width: number, height: number): Uint8Array {
  const out = new Uint8Array(width * height);
  let x = 0;
  let y = 0;
  let i = 0;
  const put = (color: number, count: number) => {
    if (y >= height) return;
    const n = Math.min(count, width - x);
    if (n > 0 && color !== 0) out.fill(color, y * width + x, y * width + x + n);
    x += Math.max(n, 0);
  };
  while (i < data.length && y < height) {
    const b = data[i++];
    if (b !== 0) {
      put(b, 1);
      continue;
    }
    const f = data[i++] ?? 0;
    if (f === 0) {
      // Fin de ligne.
      x = 0;
      y++;
      continue;
    }
    const kind = f & 0xc0;
    let len = f & 0x3f;
    if (kind === 0x40 || kind === 0xc0) len = (len << 8) | (data[i++] ?? 0);
    const color = kind === 0x80 || kind === 0xc0 ? (data[i++] ?? 0) : 0;
    put(color, len);
  }
  return out;
}

function render(obj: ObjectData, palette: Palette): Uint8ClampedArray {
  const total = obj.chunks.reduce((n, c) => n + c.length, 0);
  const rle = new Uint8Array(total);
  let o = 0;
  for (const c of obj.chunks) {
    rle.set(c, o);
    o += c.length;
  }
  const idx = decodePgsRle(rle, obj.width, obj.height);
  const rgba = new Uint8ClampedArray(obj.width * obj.height * 4);
  for (let p = 0; p < idx.length; p++) {
    const c = idx[p] * 4;
    rgba[p * 4] = palette[c]!;
    rgba[p * 4 + 1] = palette[c + 1]!;
    rgba[p * 4 + 2] = palette[c + 2]!;
    rgba[p * 4 + 3] = palette[c + 3]!;
  }
  return rgba;
}

function cropBitmap(b: PgsBitmap, c: NonNullable<CompositionObject['crop']>): PgsBitmap {
  const x0 = Math.max(0, Math.min(b.width, c.x));
  const y0 = Math.max(0, Math.min(b.height, c.y));
  const w = Math.max(0, Math.min(b.width - x0, c.width));
  const h = Math.max(0, Math.min(b.height - y0, c.height));
  const rgba = new Uint8ClampedArray(w * h * 4);
  for (let row = 0; row < h; row++)
    rgba.set(
      b.rgba.subarray(((y0 + row) * b.width + x0) * 4, ((y0 + row) * b.width + x0 + w) * 4),
      row * w * 4,
    );
  return { x: b.x, y: b.y, width: w, height: h, rgba };
}

/** Vrai si une image a au moins un pixel visible. */
function visible(b: PgsBitmap): boolean {
  for (let i = 3; i < b.rgba.length; i += 4) if (b.rgba[i] > 0) return true;
  return false;
}

/** Vrai si les données commencent comme un fichier .sup (segment « PG »). */
export function isPgs(data: Uint8Array): boolean {
  return data.length >= 13 && data[0] === 0x50 && data[1] === 0x47;
}

/** Lit un fichier .sup entier. */
export function parsePgs(data: Uint8Array): PgsCue[] {
  if (!isPgs(data)) throw new PgsError('Ce fichier n’est pas un sous-titre PGS (.sup).');
  const cues: PgsCue[] = [];
  const objects = new Map<number, ObjectData>();
  const palettes = new Map<number, Palette>();
  let open: PgsCue | null = null;
  // Composition en cours (jusqu'à END).
  let pcs: {
    pts: number;
    width: number;
    height: number;
    paletteId: number;
    objects: CompositionObject[];
  } | null = null;

  let o = 0;
  while (o + 13 <= data.length) {
    if (data[o] !== 0x50 || data[o + 1] !== 0x47) {
      // Octets parasites : on cherche le segment suivant.
      o++;
      continue;
    }
    const pts = u32(data, o + 2);
    const type = data[o + 10];
    const size = u16(data, o + 11);
    const seg = data.subarray(o + 13, Math.min(data.length, o + 13 + size));
    o += 13 + size;
    switch (type) {
      case SEG_PCS: {
        if (seg.length < 11) break;
        const width = u16(seg, 0);
        const height = u16(seg, 2);
        const state = seg[7];
        // Début d'époque : objets et palettes repartent de zéro.
        if (state & 0x80) {
          objects.clear();
          palettes.clear();
        }
        const count = seg[10];
        const list: CompositionObject[] = [];
        let p = 11;
        for (let k = 0; k < count && p + 8 <= seg.length; k++) {
          const flags = seg[p + 3];
          const cropped = (flags & 0x80) !== 0 && p + 16 <= seg.length;
          list.push({
            objectId: u16(seg, p),
            x: u16(seg, p + 4),
            y: u16(seg, p + 6),
            forced: (flags & 0x40) !== 0,
            crop: cropped
              ? {
                  x: u16(seg, p + 8),
                  y: u16(seg, p + 10),
                  width: u16(seg, p + 12),
                  height: u16(seg, p + 14),
                }
              : null,
          });
          p += cropped ? 16 : 8;
        }
        pcs = { pts, width, height, paletteId: seg[9], objects: list };
        break;
      }
      case SEG_WDS:
        break;
      case SEG_PDS: {
        if (seg.length < 2 || !pcs) break;
        const id = seg[0];
        palettes.set(id, paletteFrom(seg, pcs.height > 576, palettes.get(id)));
        break;
      }
      case SEG_ODS: {
        if (seg.length < 4) break;
        const id = u16(seg, 0);
        const seq = seg[3];
        if (seq & 0x80) {
          if (seg.length < 11) break;
          const width = u16(seg, 7);
          const height = u16(seg, 9);
          if (width * height > MAX_OBJECT_PIXELS) throw new PgsError('Image PGS trop grande.');
          objects.set(id, {
            width,
            height,
            chunks: [seg.slice(11)],
            complete: (seq & 0x40) !== 0,
          });
        } else {
          const obj = objects.get(id);
          if (obj) {
            obj.chunks.push(seg.slice(4));
            if (seq & 0x40) obj.complete = true;
          }
        }
        break;
      }
      case SEG_END: {
        if (!pcs) break;
        const ms = Math.round(pcs.pts / 90);
        if (open) {
          open.endMs = Math.max(open.startMs, ms);
          cues.push(open);
          open = null;
        }
        const palette = palettes.get(pcs.paletteId);
        const bitmaps: PgsBitmap[] = [];
        let forced = pcs.objects.length > 0;
        if (palette)
          for (const c of pcs.objects) {
            const obj = objects.get(c.objectId);
            if (!obj || obj.width === 0 || obj.height === 0) continue;
            let b: PgsBitmap = {
              x: c.x,
              y: c.y,
              width: obj.width,
              height: obj.height,
              rgba: render(obj, palette),
            };
            if (c.crop) b = cropBitmap(b, c.crop);
            if (visible(b)) bitmaps.push(b);
            forced &&= c.forced;
          }
        if (bitmaps.length > 0)
          open = {
            startMs: ms,
            endMs: ms,
            screenWidth: pcs.width,
            screenHeight: pcs.height,
            forced,
            bitmaps,
          };
        pcs = null;
        if (cues.length > MAX_CUES) throw new PgsError('Trop de sous-titres dans ce fichier.');
        break;
      }
      default:
        break;
    }
  }
  // Dernier sous-titre sans effacement : 5 s par défaut.
  if (open) {
    open.endMs = open.startMs + 5000;
    cues.push(open);
  }
  return cues;
}

/** Rectangle qui englobe toutes les images d'un sous-titre. */
export function pgsBounds(cue: PgsCue): { x: number; y: number; width: number; height: number } {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const b of cue.bitmaps) {
    x0 = Math.min(x0, b.x);
    y0 = Math.min(y0, b.y);
    x1 = Math.max(x1, b.x + b.width);
    y1 = Math.max(y1, b.y + b.height);
  }
  if (!Number.isFinite(x0)) return { x: 0, y: 0, width: 0, height: 0 };
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
}

/** Toutes les images d'un sous-titre réunies dans une seule (rectangle englobant). */
export function composePgsCue(cue: PgsCue): PgsBitmap {
  const box = pgsBounds(cue);
  const rgba = new Uint8ClampedArray(box.width * box.height * 4);
  for (const b of cue.bitmaps)
    for (let row = 0; row < b.height; row++) {
      const dst = ((b.y - box.y + row) * box.width + (b.x - box.x)) * 4;
      rgba.set(b.rgba.subarray(row * b.width * 4, (row + 1) * b.width * 4), dst);
    }
  return { ...box, rgba };
}

/** Sous-titre placé en haut de l'écran (à garder en haut avec {\an8}). */
export function pgsIsTop(cue: PgsCue): boolean {
  const box = pgsBounds(cue);
  return box.y + box.height / 2 < cue.screenHeight * 0.4;
}

/**
 * Couleur dominante du texte (pixels opaques les plus clairs), en « &HBBGGRR& » d'ASS ; null
 * si elle est proche du blanc.
 */
export function pgsTextColor(cue: PgsCue): string | null {
  let r = 0;
  let g = 0;
  let b = 0;
  let n = 0;
  for (const bm of cue.bitmaps)
    for (let i = 0; i < bm.rgba.length; i += 4) {
      if (bm.rgba[i + 3] < 200) continue;
      const lum = bm.rgba[i] * 0.299 + bm.rgba[i + 1] * 0.587 + bm.rgba[i + 2] * 0.114;
      // Le contour est sombre : on ne garde que l'intérieur des lettres.
      if (lum < 110) continue;
      r += bm.rgba[i];
      g += bm.rgba[i + 1];
      b += bm.rgba[i + 2];
      n++;
    }
  if (n === 0) return null;
  r = Math.round(r / n);
  g = Math.round(g / n);
  b = Math.round(b / n);
  if (r > 225 && g > 225 && b > 225) return null;
  const hex = (v: number) => v.toString(16).padStart(2, '0').toUpperCase();
  return `&H${hex(b)}${hex(g)}${hex(r)}&`;
}

/**
 * Image prête pour l'OCR : texte sombre sur fond blanc (les moteurs lisent mieux ainsi),
 * avec une marge. Rend des pixels RGBA opaques.
 */
export function pgsForOcr(cue: PgsCue, margin = 16): PgsBitmap {
  const src = composePgsCue(cue);
  const width = src.width + margin * 2;
  const height = src.height + margin * 2;
  const rgba = new Uint8ClampedArray(width * height * 4).fill(255);
  for (let y = 0; y < src.height; y++)
    for (let x = 0; x < src.width; x++) {
      const s = (y * src.width + x) * 4;
      const a = src.rgba[s + 3] / 255;
      if (a === 0) continue;
      const lum = src.rgba[s] * 0.299 + src.rgba[s + 1] * 0.587 + src.rgba[s + 2] * 0.114;
      // Lettres claires (contour sombre) → noir ; contour → blanc.
      const ink = lum >= 110 ? 0 : 255;
      const v = Math.round(255 * (1 - a) + ink * a);
      const d = ((y + margin) * width + x + margin) * 4;
      rgba[d] = v;
      rgba[d + 1] = v;
      rgba[d + 2] = v;
    }
  return { x: src.x - margin, y: src.y - margin, width, height, rgba };
}
