/**
 * Kumolys Images : afficheur d'images (fonctions de référence : Aperçu de macOS, la visionneuse
 * de photos de Windows, Eye of GNOME).
 *
 * Les images s'affichent telles que le navigateur les décode : rien n'est converti sur le serveur.
 * Ce module, sans DOM, garde ce qui doit être testé : extensions, tri, zoom et diaporama partagé.
 */

/**
 * Images ouvertes par l'afficheur (double-clic dans Fichiers). Les formats de retouche (PSD, TIFF,
 * XCF…) restent à Kumolys Photosheep et le SVG à Kumolys Porygon : l'afficheur propose
 * « Modifier dans Kumolys Photosheep » pour passer de l'un à l'autre.
 */
export const IMAGE_EXTENSIONS: string[] = [
  'png',
  'apng',
  'jpg',
  'jpeg',
  'jpe',
  'jfif',
  'pjpeg',
  'pjp',
  'gif',
  'webp',
  'avif',
  'bmp',
  'dib',
  'ico',
  'cur',
];

/** Images que Kumolys Photosheep sait aussi modifier (« Modifier dans… »). */
export const IMAGE_EDITABLE_EXTENSIONS: string[] = ['png', 'jpg', 'jpeg', 'jpe', 'jfif', 'webp'];

/** Images que l'afficheur peut réenregistrer pivotées (encodage du navigateur). */
export const IMAGE_ROTATABLE_TYPES: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  jpe: 'image/jpeg',
  jfif: 'image/jpeg',
  webp: 'image/webp',
};

export function imageExtension(name: string): string {
  return /\.([^./]+)$/.exec(name)?.[1]?.toLowerCase() ?? '';
}

export function isImageName(name: string): boolean {
  return IMAGE_EXTENSIONS.includes(imageExtension(name));
}

/** Ordre des images d'un dossier. */
export type ImageSort = 'name' | 'date' | 'size';

/** Trie les images comme Fichiers : noms « naturels » (2 avant 10), sans tenir compte de la casse. */
export function sortImages<T extends { name: string; mtime: string; size: number }>(
  list: readonly T[],
  sort: ImageSort,
  descending = false,
): T[] {
  const byName = (a: T, b: T) =>
    a.name.localeCompare(b.name, 'fr', { numeric: true, sensitivity: 'base' });
  const out = [...list].sort((a, b) => {
    if (sort === 'date') return Date.parse(a.mtime) - Date.parse(b.mtime) || byName(a, b);
    if (sort === 'size') return a.size - b.size || byName(a, b);
    return byName(a, b);
  });
  return descending ? out.reverse() : out;
}

/** Paliers du zoom (+ et −), en facteur d'agrandissement. */
export const ZOOM_STEPS = [
  0.05, 0.1, 0.15, 0.2, 0.25, 0.33, 0.5, 0.67, 0.75, 0.9, 1, 1.25, 1.5, 2, 3, 4, 6, 8, 12, 16, 24,
  32,
];
export const ZOOM_MIN = ZOOM_STEPS[0]!;
export const ZOOM_MAX = ZOOM_STEPS[ZOOM_STEPS.length - 1]!;

export function clampZoom(z: number): number {
  return Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, z));
}

/** Palier suivant (`dir` = 1) ou précédent (-1) à partir du zoom actuel. */
export function stepZoom(current: number, dir: 1 | -1): number {
  if (dir > 0) return ZOOM_STEPS.find((s) => s > current * 1.001) ?? ZOOM_MAX;
  return [...ZOOM_STEPS].reverse().find((s) => s < current * 0.999) ?? ZOOM_MIN;
}

/** Dimensions d'une image tournée de `rotation` degrés (multiple de 90). */
export function rotatedSize(
  width: number,
  height: number,
  rotation: number,
): { width: number; height: number } {
  return normalizeRotation(rotation) % 180 === 0
    ? { width, height }
    : { width: height, height: width };
}

/** Ramène un angle entre 0 et 270. */
export function normalizeRotation(rotation: number): number {
  return (((Math.round(rotation / 90) * 90) % 360) + 360) % 360;
}

/**
 * Zoom « ajusté à la fenêtre » : l'image entière visible, jamais agrandie au-delà de 100 %
 * (une petite icône reste nette), sauf `fill` qui remplit toujours la zone.
 */
export function fitZoom(
  image: { width: number; height: number },
  view: { width: number; height: number },
  rotation = 0,
  fill = false,
): number {
  const r = rotatedSize(image.width, image.height, rotation);
  if (r.width <= 0 || r.height <= 0 || view.width <= 0 || view.height <= 0) return 1;
  const fit = Math.min(view.width / r.width, view.height / r.height);
  return clampZoom(fill ? fit : Math.min(1, fit));
}

/**
 * Nouveau décalage (centre de l'image par rapport au centre de la vue) pour que le point sous
 * le pointeur (`at`, relatif au centre de la vue) reste en place quand on passe de `from` à `to`.
 */
export function zoomAround(
  offset: { x: number; y: number },
  at: { x: number; y: number },
  from: number,
  to: number,
): { x: number; y: number } {
  const k = to / from;
  return { x: at.x - (at.x - offset.x) * k, y: at.y - (at.y - offset.y) * k };
}

/**
 * Garde l'image dans la vue : une image plus petite que la vue reste centrée sur cet axe,
 * une plus grande ne laisse pas de vide sur ses bords.
 */
export function clampOffset(
  offset: { x: number; y: number },
  shown: { width: number; height: number },
  view: { width: number; height: number },
): { x: number; y: number } {
  const axis = (o: number, s: number, v: number) => {
    if (s <= v) return 0;
    const max = (s - v) / 2;
    return Math.max(-max, Math.min(max, o));
  };
  return {
    x: axis(offset.x, shown.width, view.width),
    y: axis(offset.y, shown.height, view.height),
  };
}

/** Durées proposées pour le diaporama, en secondes. */
export const SLIDESHOW_INTERVALS = [2, 3, 5, 10, 20, 30];

/** Image suivante (`step` = 1) ou précédente (-1) ; `loop` repart de l'autre bout. */
export function nextImage(length: number, current: number, step: 1 | -1, loop: boolean): number {
  if (length === 0) return -1;
  const next = current + step;
  if (next >= 0 && next < length) return next;
  if (!loop) return current;
  return (next + length) % length;
}

// ------------------------------------------------------------ présenter à plusieurs

/**
 * « Présenter à plusieurs » : une personne fait défiler les images d'un dossier, les autres
 * personnes qui regardent le même dossier suivent. Le serveur garde l'état de la séance par
 * dossier ; il ne transmet que le **nom** de l'image : chacun la retrouve dans le dossier avec
 * ses propres droits (un espace partagé n'a pas le même chemin chez chacun).
 */
export interface ImageShowState {
  /** Nom de l'image montrée, dans le dossier de la séance. */
  name: string;
  /** Rotation d'affichage, en degrés (0, 90, 180, 270). */
  rotation: number;
  /** Diaporama en cours, et sa cadence en secondes. */
  playing: boolean;
  interval: number;
  /** Horloge du serveur (ms) au dernier changement. */
  at: number;
  by: { id: number; name: string } | null;
}

export interface ImageShowSessionEvent {
  dirId: number;
  /** Qui présente (null : plus de séance). */
  presenter: { id: number; name: string } | null;
  /** Personnes qui suivent. */
  viewers: { id: number; name: string }[];
}

export interface ImageShowSyncEvent {
  dirId: number;
  state: ImageShowState;
}

export interface ImageShowReply {
  error?: string;
  dirId?: number;
  state?: ImageShowState | null;
  presenter?: { id: number; name: string } | null;
  viewers?: { id: number; name: string }[];
}
