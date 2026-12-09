/**
 * Section « projet » des fichiers ASS ([Aegisub Project Garbage]) : vidéo et audio du
 * sous-titre (chemins relatifs au fichier), ligne active, défilement de la grille et position
 * de la vidéo. Aegisub l'écrit, Kumolys Substation la lit et l'écrit aussi : les deux logiciels
 * rouvrent ainsi la vidéo et reviennent à la même ligne. Les clés inconnues (zoom, rapport
 * d'image, scripts d'automatisation…) sont gardées telles quelles.
 */

/** Nom de la section dans le fichier (celui d'Aegisub, pour rester compatible). */
export const ASS_PROJECT_SECTION = 'Aegisub Project Garbage';

/** Section telle qu'elle est écrite : paires clé/valeur, dans l'ordre du fichier. */
export type AssProjectSection = [string, string][];

/** Ce que Substation lit et écrit dans la section. */
export interface AssProjectInfo {
  /** Chemin de la vidéo, relatif au fichier de sous-titres (barres obliques « / »). */
  videoFile?: string;
  /** Chemin de l'audio quand ce n'est pas la vidéo elle-même. */
  audioFile?: string;
  /** Ligne active : rang dans la section [Events], à partir de 0. */
  activeLine?: number;
  /** Première ligne visible de la grille, à partir de 0. */
  scrollPosition?: number;
  /** Position de la vidéo, en numéro d'image. */
  videoPosition?: number;
}

/** Ordre des clés d'Aegisub, pour placer celles que Substation ajoute. */
const KEY_ORDER = [
  'Automation Scripts',
  'Export Filters',
  'Export Encoding',
  'Last Style Storage',
  'Audio File',
  'Video File',
  'Timecodes File',
  'Keyframes File',
  'Video AR Mode',
  'Video AR Value',
  'Video Zoom Percent',
  'Scroll Position',
  'Active Line',
  'Video Position',
];

export function parseAssProjectSection(lines: string[]): AssProjectSection {
  const out: AssProjectSection = [];
  for (const line of lines) {
    const i = line.indexOf(':');
    if (i <= 0) continue;
    out.push([line.slice(0, i).trim(), line.slice(i + 1).trim()]);
  }
  return out;
}

export function serializeAssProjectSection(section: AssProjectSection): string {
  return [`[${ASS_PROJECT_SECTION}]`, ...section.map(([k, v]) => `${k}: ${v}`)].join('\n');
}

function get(section: AssProjectSection, key: string): string | undefined {
  const lower = key.toLowerCase();
  return section.find(([k]) => k.toLowerCase() === lower)?.[1];
}

function wholeNumber(v: string | undefined): number | undefined {
  if (v === undefined || !/^\d{1,9}$/.test(v)) return undefined;
  return Number(v);
}

/** Chemin de média utilisable : ni vidé, ni source factice d'Aegisub (« ?dummy… »). */
function mediaPath(v: string | undefined): string | undefined {
  if (!v || v.startsWith('?')) return undefined;
  return v.replace(/\\/g, '/');
}

export function readAssProjectInfo(section: AssProjectSection | undefined): AssProjectInfo {
  if (!section?.length) return {};
  const info: AssProjectInfo = {};
  const video = mediaPath(get(section, 'Video File'));
  if (video) info.videoFile = video;
  // « ?video » : l'audio est celui de la vidéo.
  const audio = mediaPath(get(section, 'Audio File'));
  if (audio && audio !== video) info.audioFile = audio;
  const active = wholeNumber(get(section, 'Active Line'));
  if (active !== undefined) info.activeLine = active;
  const scroll = wholeNumber(get(section, 'Scroll Position'));
  if (scroll !== undefined) info.scrollPosition = scroll;
  const position = wholeNumber(get(section, 'Video Position'));
  if (position !== undefined) info.videoPosition = position;
  return info;
}

/**
 * Section à écrire : celle du fichier, avec les valeurs de `info` à jour. Une valeur absente de
 * `info` retire la clé (plus de vidéo : plus de Video File), sauf pour les clés que `info` ne
 * connaît pas, gardées telles quelles.
 */
export function mergeAssProjectInfo(
  section: AssProjectSection | undefined,
  info: AssProjectInfo,
): AssProjectSection {
  const values: Record<string, string | undefined> = {
    'Video File': info.videoFile,
    // Aegisub écrit l'audio même quand c'est la vidéo : on fait pareil.
    'Audio File': info.audioFile ?? info.videoFile,
    'Active Line': info.activeLine?.toString(),
    'Scroll Position': info.scrollPosition?.toString(),
    'Video Position': info.videoPosition?.toString(),
  };
  const known = new Set(Object.keys(values).map((k) => k.toLowerCase()));
  const kept = (section ?? []).filter(([k]) => !known.has(k.toLowerCase()));
  const added: AssProjectSection = Object.entries(values)
    .filter((e): e is [string, string] => e[1] !== undefined && e[1] !== '')
    .map(([k, v]) => [k, v]);
  const rank = (k: string) => {
    const i = KEY_ORDER.indexOf(k);
    return i < 0 ? KEY_ORDER.length : i;
  };
  // Clés connues à leur place ; les clés inconnues gardent leur ordre, en fin de section.
  return [...kept, ...added].sort((a, b) => rank(a[0]) - rank(b[0]));
}

/** Chemin de `target` relatif au dossier de `from` (chemins absolus, séparateur « / »). */
export function relativeMediaPath(fromFile: string, target: string): string {
  const split = (p: string) => p.replace(/\\/g, '/').split('/').filter(Boolean);
  const from = split(fromFile).slice(0, -1);
  const to = split(target);
  let i = 0;
  // Disque différent sous Windows (C: / D:) : pas de chemin relatif possible.
  if (from[0] && to[0] && /:$/.test(from[0]) && from[0].toLowerCase() !== to[0].toLowerCase())
    return target.replace(/\\/g, '/');
  while (i < from.length && i < to.length && from[i] === to[i]) i++;
  return [...from.slice(i).map(() => '..'), ...to.slice(i)].join('/') || '.';
}

/**
 * Résout `relative` depuis le dossier de `fromFile` (chemins d'un espace Kumolys, « /a/b.ass »).
 * Null pour un chemin absolu de l'ordinateur (« C:/… », « /home/… » écrit par Aegisub) ou qui
 * remonte au-dessus de la racine.
 */
export function resolveMediaPath(fromFile: string, relative: string): string | null {
  const rel = relative.replace(/\\/g, '/');
  if (rel.startsWith('/') || /^[a-z]:/i.test(rel)) return null;
  const parts = fromFile.split('/').filter(Boolean).slice(0, -1);
  for (const seg of rel.split('/')) {
    if (!seg || seg === '.') continue;
    if (seg === '..') {
      if (parts.length === 0) return null;
      parts.pop();
    } else parts.push(seg);
  }
  return `/${parts.join('/')}`;
}
