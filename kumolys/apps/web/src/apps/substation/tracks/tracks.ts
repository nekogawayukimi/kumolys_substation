import type { MediaSubtitleTrack, SubtitleTrackExtension } from '@kumolys/shared';
import { assTime, SUBSTATION_STYLES, writeAss } from '../templates';

/**
 * Pistes de sous-titres des vidéos (MKV, MP4, M2TS, TS) et fichiers .sup : où les lire, comment
 * nommer les fichiers extraits, et le passage d'une fenêtre à l'autre quand une piste s'ouvre
 * dans un nouveau document.
 *
 * Deux sources : une vidéo de Kumolys (le serveur lit les pistes avec FFmpeg) ou une vidéo de
 * l'ordinateur (seulement dans l'app pour ordinateur, avec son FFmpeg).
 */

/** Extensions des vidéos dont on lit les pistes (Fichier › Pistes de sous-titres d'une vidéo). */
export const TRACK_VIDEO_EXTENSIONS = ['mkv', 'mk3d', 'mp4', 'm4v', 'mov', 'm2ts', 'mts', 'ts'];

export type TrackSource =
  | { kind: 'kumolys'; fileId: number; name: string; space?: string; path?: string }
  | { kind: 'file'; file: File; name: string };

export interface TrackList {
  durationMs: number;
  tracks: MediaSubtitleTrack[];
}

export interface ExtractedTrack {
  data: Uint8Array;
  extension: SubtitleTrackExtension;
}

export const API = '/api/v1/substation';

export class TrackError extends Error {
  constructor(
    readonly code: 'unavailable' | 'failed' | 'not_found',
    message: string,
  ) {
    super(message);
  }
}

export function extensionOf(name: string): string {
  const m = /\.([^./\\]+)$/.exec(name);
  return m?.[1] ? m[1].toLowerCase() : '';
}

export function isTrackVideoName(name: string): boolean {
  return TRACK_VIDEO_EXTENSIONS.includes(extensionOf(name));
}

export function isSupName(name: string): boolean {
  return extensionOf(name) === 'sup';
}

/** Piste prise en charge : texte, ou images PGS (VobSub et DVB pas encore). */
export function supportedTrack(t: MediaSubtitleTrack): boolean {
  return !t.bitmap || t.codec === 'hdmv_pgs_subtitle';
}

export function isPgsTrack(t: MediaSubtitleTrack): boolean {
  return t.codec === 'hdmv_pgs_subtitle';
}

/** Contenu d'un fichier .sup de Kumolys. */
export async function readKumolysFile(fileId: number, signal?: AbortSignal): Promise<Uint8Array> {
  const res = await fetch(`/api/v1/files/${fileId}/content`, {
    credentials: 'same-origin',
    ...(signal ? { signal } : {}),
  });
  if (!res.ok)
    throw new TrackError(res.status === 404 ? 'not_found' : 'failed', String(res.status));
  return new Uint8Array(await res.arrayBuffer());
}

/** ISO 639-2 (MKV) → code court quand il existe (« jpn » → « ja »). */
const SHORT_LANG: Record<string, string> = {
  fre: 'fr',
  fra: 'fr',
  eng: 'en',
  jpn: 'ja',
  ger: 'de',
  deu: 'de',
  spa: 'es',
  ita: 'it',
  por: 'pt',
  dut: 'nl',
  nld: 'nl',
  pol: 'pl',
  rus: 'ru',
  hun: 'hu',
  cze: 'cs',
  ces: 'cs',
  kor: 'ko',
  chi: 'zh',
  zho: 'zh',
  ara: 'ar',
  tha: 'th',
  vie: 'vi',
  hin: 'hi',
  swe: 'sv',
  nor: 'no',
  dan: 'da',
  fin: 'fi',
  tur: 'tr',
  gre: 'el',
  ell: 'el',
  heb: 'he',
  ind: 'id',
  may: 'ms',
  msa: 'ms',
  ukr: 'uk',
  rum: 'ro',
  ron: 'ro',
  cat: 'ca',
};

/** Code de langue court d'une piste (« fr », « ja ») ; vide si inconnu. */
export function trackLanguage(t: Pick<MediaSubtitleTrack, 'language'>): string {
  const l = (t.language ?? '').toLowerCase().replace(/[^a-z-]/g, '');
  if (!l || l === 'und') return '';
  return SHORT_LANG[l] ?? l;
}

/** Morceau de nom de fichier sans caractère interdit (Windows compris). */
function safePart(s: string): string {
  return (
    s
      // eslint-disable-next-line no-control-regex -- caractères de contrôle interdits dans un nom
      .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .replace(/\s/g, '-')
      .replace(/\.+$/, '')
      .slice(0, 60)
  );
}

export function baseOf(name: string): string {
  return name.replace(/\.[^.]+$/, '');
}

/** « Phare_E05.2.fr.Complets.ass » : vidéo, numéro de piste, langue, titre, extension. */
export function trackFileName(
  videoName: string,
  track: Pick<MediaSubtitleTrack, 'index' | 'language' | 'title'>,
  extension: string,
): string {
  const parts = [safePart(baseOf(videoName)) || 'video', String(track.index)];
  const lang = safePart(trackLanguage(track));
  if (lang) parts.push(lang);
  const title = safePart(track.title ?? '');
  if (title) parts.push(title);
  return `${parts.join('.')}.${extension}`;
}

/** « Phare_E05 (2).ass » : nom libre quand `taken` dit que le nom existe déjà. */
export function freeName(name: string, taken: (n: string) => boolean): string {
  if (!taken(name)) return name;
  const ext = extensionOf(name);
  const base = ext ? name.slice(0, -ext.length - 1) : name;
  for (let i = 2; i < 1000; i++) {
    const candidate = `${base} (${i})${ext ? `.${ext}` : ''}`;
    if (!taken(candidate)) return candidate;
  }
  return `${base} (${Date.now()})${ext ? `.${ext}` : ''}`;
}

/** Texte d'un sous-titre extrait (UTF-8, BOM retiré). */
export function decodeText(data: Uint8Array): string {
  const text = new TextDecoder('utf-8').decode(data);
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}

/** Ligne d'un sous-titre fabriqué à partir d'un PGS. */
export interface PgsLine {
  startMs: number;
  endMs: number;
  text: string;
}

/** Échappe un texte lu pour une ligne ASS (retours à la ligne en \N, accolades neutralisées). */
export function assEscape(text: string): string {
  return text
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .join('\\N')
    .replace(/[{}]/g, (c) => (c === '{' ? '(' : ')'));
}

/** Fichier ASS (styles de Substation) avec ces lignes ; `extra` : clés de [Script Info]. */
export function assFile(
  title: string,
  lines: PgsLine[] = [],
  extra: Record<string, string> = {},
): string {
  const head = writeAss(title, SUBSTATION_STYLES, [], extra);
  const body = lines
    .map(
      (l) =>
        `Dialogue: 0,${assTime(l.startMs)},${assTime(l.endMs)},Default,,0,0,0,,${l.text.replace(/[\r\n]+/g, '\\N')}`,
    )
    .join('\n');
  return body ? `${head}${body}\n` : head;
}

/**
 * Passage d'une fenêtre à l'autre : un nouveau document reçoit dans son en-tête la clé
 * `Kumolys Import: <id>`, et les détails (piste PGS à lire, vidéo de l'ordinateur à ouvrir)
 * attendent dans le stockage local du navigateur, partagé par les fenêtres de même origine.
 */
export const IMPORT_KEY = 'Kumolys Import';
const IMPORT_STORE = 'kumolys-substation-import:';
/** Une demande non reprise au bout d'une heure est oubliée. */
const IMPORT_TTL_MS = 3_600_000;

/** Source désignable d'une fenêtre à l'autre. */
export type SourceRef =
  { kind: 'kumolys'; fileId: number; name: string } | { kind: 'host'; id: string; name: string };

export interface PendingImport {
  /** PGS à lire : la piste `index` de la vidéo, ou le fichier .sup lui-même (index null). */
  pgs?: { source: SourceRef; index: number | null; language?: string };
  /** Vidéo de l'ordinateur à charger dans le lecteur. */
  video?: SourceRef;
  /** Vidéo choisie avec « Ouvrir… » de l'accueil : la fenêtre « Pistes de sous-titres » s'ouvre. */
  tracks?: SourceRef;
  at: number;
}

export function newImportId(): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`;
}

export function savePendingImport(id: string, pending: Omit<PendingImport, 'at'>): void {
  try {
    localStorage.setItem(IMPORT_STORE + id, JSON.stringify({ ...pending, at: Date.now() }));
  } catch {
    // Stockage plein ou interdit : le document s'ouvre sans la suite.
  }
}

/** Reprend (et efface) la demande d'un document ; null si absente ou trop ancienne. */
export function takePendingImport(id: string): PendingImport | null {
  try {
    const raw = localStorage.getItem(IMPORT_STORE + id);
    localStorage.removeItem(IMPORT_STORE + id);
    if (!raw) return null;
    const p = JSON.parse(raw) as PendingImport;
    if (typeof p.at !== 'number' || Date.now() - p.at > IMPORT_TTL_MS) return null;
    return p;
  } catch {
    return null;
  }
}

/** Sous-titre dont aucune ligne n'a encore de texte : une piste peut le remplir sur place. */
export function isPristine(lines: { text: string; isComment?: boolean }[]): boolean {
  return lines.every((l) => l.isComment || !l.text.trim());
}
