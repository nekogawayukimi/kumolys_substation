/**
 * Images RVB en mémoire (3 octets par pixel, lignes contiguës) et opérations dont l'OCR a
 * besoin : découpe, redimensionnement, assemblage en grille, seuil de luminosité, SSIM.
 * Repris de la logique de VideOCR (utils.Frame, blit, fast_ssim), sans OpenCV.
 */

export interface Rgb {
  width: number;
  height: number;
  data: Uint8Array;
}

export function blank(width: number, height: number): Rgb {
  return { width, height, data: new Uint8Array(width * height * 3) };
}

/** Rectangle [x0, y0, x1, y1[ borné à l'image. */
export function crop(img: Rgb, x0: number, y0: number, x1: number, y1: number): Rgb {
  const ax = Math.max(0, Math.min(img.width, Math.floor(x0)));
  const ay = Math.max(0, Math.min(img.height, Math.floor(y0)));
  const bx = Math.max(ax, Math.min(img.width, Math.ceil(x1)));
  const by = Math.max(ay, Math.min(img.height, Math.ceil(y1)));
  const w = bx - ax;
  const h = by - ay;
  const out = blank(w, h);
  for (let y = 0; y < h; y++) {
    const from = ((ay + y) * img.width + ax) * 3;
    out.data.set(img.data.subarray(from, from + w * 3), y * w * 3);
  }
  return out;
}

/** Copie `src` dans `dst` en (x, y). */
export function blit(dst: Rgb, src: Rgb, x: number, y: number): void {
  for (let r = 0; r < src.height; r++) {
    const ty = y + r;
    if (ty < 0 || ty >= dst.height) continue;
    const w = Math.min(src.width, dst.width - x);
    if (w <= 0) return;
    dst.data.set(
      src.data.subarray(r * src.width * 3, (r * src.width + w) * 3),
      (ty * dst.width + x) * 3,
    );
  }
}

/** Redimensionnement bilinéaire. */
export function resize(img: Rgb, width: number, height: number): Rgb {
  width = Math.max(1, Math.round(width));
  height = Math.max(1, Math.round(height));
  if (width === img.width && height === img.height) return img;
  const out = blank(width, height);
  const sx = img.width / width;
  const sy = img.height / height;
  for (let y = 0; y < height; y++) {
    const fy = Math.max(0, (y + 0.5) * sy - 0.5);
    const y0 = Math.min(img.height - 1, Math.floor(fy));
    const y1 = Math.min(img.height - 1, y0 + 1);
    const wy = fy - y0;
    for (let x = 0; x < width; x++) {
      const fx = Math.max(0, (x + 0.5) * sx - 0.5);
      const x0 = Math.min(img.width - 1, Math.floor(fx));
      const x1 = Math.min(img.width - 1, x0 + 1);
      const wx = fx - x0;
      const a = (y0 * img.width + x0) * 3;
      const b = (y0 * img.width + x1) * 3;
      const c = (y1 * img.width + x0) * 3;
      const d = (y1 * img.width + x1) * 3;
      const o = (y * width + x) * 3;
      for (let k = 0; k < 3; k++) {
        const top = img.data[a + k]! * (1 - wx) + img.data[b + k]! * wx;
        const bottom = img.data[c + k]! * (1 - wx) + img.data[d + k]! * wx;
        out.data[o + k] = Math.round(top * (1 - wy) + bottom * wy);
      }
    }
  }
  return out;
}

/** Tourne l'image d'un demi-tour (texte à l'envers, option « Redresser »). */
export function rotate180(img: Rgb): Rgb {
  const out = blank(img.width, img.height);
  const n = img.width * img.height;
  for (let i = 0; i < n; i++) {
    const j = (n - 1 - i) * 3;
    out.data[i * 3] = img.data[j]!;
    out.data[i * 3 + 1] = img.data[j + 1]!;
    out.data[i * 3 + 2] = img.data[j + 2]!;
  }
  return out;
}

/**
 * Seuil de luminosité de VideOCR : les pixels dont la luminance ne dépasse pas le seuil
 * deviennent noirs (filtre lut + blend multiply), le reste est gardé tel quel.
 */
export function applyBrightnessThreshold(img: Rgb, threshold: number): void {
  const d = img.data;
  for (let i = 0; i < d.length; i += 3) {
    const luma = (77 * d[i]! + 150 * d[i + 1]! + 29 * d[i + 2]!) >> 8;
    if (luma <= threshold) {
      d[i] = 0;
      d[i + 1] = 0;
      d[i + 2] = 0;
    }
  }
}

/** Colonnes [x0, x1[ (échantillon de comparaison selon la position du texte). */
export function cropColumns(img: Rgb, x0: number, x1: number): Rgb {
  return crop(img, x0, 0, x1, img.height);
}

function gray(img: Rgb): Float64Array {
  const out = new Float64Array(img.width * img.height);
  for (let i = 0, p = 0; i < out.length; i++, p += 3) {
    out[i] = 0.299 * img.data[p]! + 0.587 * img.data[p + 1]! + 0.114 * img.data[p + 2]!;
  }
  return out;
}

/** Tables cumulées (somme, somme des carrés) pour des moyennes de fenêtre en O(1). */
function integral(v: Float64Array, w: number, h: number, sq: boolean): Float64Array {
  const out = new Float64Array((w + 1) * (h + 1));
  for (let y = 0; y < h; y++) {
    let row = 0;
    for (let x = 0; x < w; x++) {
      const a = v[y * w + x]!;
      row += sq ? a * a : a;
      out[(y + 1) * (w + 1) + x + 1] = out[y * (w + 1) + x + 1]! + row;
    }
  }
  return out;
}

function integralProduct(a: Float64Array, b: Float64Array, w: number, h: number): Float64Array {
  const out = new Float64Array((w + 1) * (h + 1));
  for (let y = 0; y < h; y++) {
    let row = 0;
    for (let x = 0; x < w; x++) {
      row += a[y * w + x]! * b[y * w + x]!;
      out[(y + 1) * (w + 1) + x + 1] = out[y * (w + 1) + x + 1]! + row;
    }
  }
  return out;
}

function boxSum(
  t: Float64Array,
  w: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
): number {
  const s = w + 1;
  return t[y1 * s + x1]! - t[y0 * s + x1]! - t[y1 * s + x0]! + t[y0 * s + x0]!;
}

/**
 * Indice de similarité structurelle (0 à 1) de deux images de même taille, sur la
 * luminance avec des fenêtres 7×7 (valeurs proches de fast_ssim, utilisé par VideOCR).
 */
export function ssim(a: Rgb, b: Rgb): number {
  if (a.width !== b.width || a.height !== b.height) return 0;
  const w = a.width;
  const h = a.height;
  if (w === 0 || h === 0) return 0;
  const ga = gray(a);
  const gb = gray(b);
  const win = Math.min(7, w, h);
  const C1 = (0.01 * 255) ** 2;
  const C2 = (0.03 * 255) ** 2;
  const sa = integral(ga, w, h, false);
  const sb = integral(gb, w, h, false);
  const qa = integral(ga, w, h, true);
  const qb = integral(gb, w, h, true);
  const ab = integralProduct(ga, gb, w, h);
  const n = win * win;
  // Fenêtres espacées pour rester rapide sur de grandes zones.
  const step = Math.max(1, Math.floor(Math.min(w, h) / 48));
  let total = 0;
  let count = 0;
  for (let y = 0; y + win <= h; y += step) {
    for (let x = 0; x + win <= w; x += step) {
      const ma = boxSum(sa, w, x, y, x + win, y + win) / n;
      const mb = boxSum(sb, w, x, y, x + win, y + win) / n;
      const va = boxSum(qa, w, x, y, x + win, y + win) / n - ma * ma;
      const vb = boxSum(qb, w, x, y, x + win, y + win) / n - mb * mb;
      const cov = boxSum(ab, w, x, y, x + win, y + win) / n - ma * mb;
      total += ((2 * ma * mb + C1) * (2 * cov + C2)) / ((ma * ma + mb * mb + C1) * (va + vb + C2));
      count++;
    }
  }
  return count ? total / count : 1;
}
