/** Fichiers : types échangés entre le serveur et le bureau. */

export interface FileEntry {
  id: number;
  name: string;
  /** Chemin logique dans l'espace : « /Documents/a.pdf » (racine : « / »). */
  path: string;
  isDir: boolean;
  /** Octets (0 pour un dossier). */
  size: number;
  mime: string;
  /** Date de modification, ISO 8601. */
  mtime: string;
  /** Change à chaque modification du contenu. */
  etag: string;
  favorite: boolean;
  /** Espace qui contient l'élément (« home », « st:<id> », « sh:<id> »). */
  space: string;
  /** Droits de la personne connectée (PERM_*). */
  permissions: number;
}

export interface FileListResponse {
  dir: FileEntry;
  entries: FileEntry[];
}

export interface FileEntriesResponse {
  entries: FileEntry[];
}

/** Que faire si la cible existe déjà. */
export type ConflictMode = 'fail' | 'replace' | 'rename';

export interface MoveRequest {
  space?: string;
  from: string;
  /** Espace de destination (par défaut, le même). */
  toSpace?: string;
  to: string;
  conflict?: ConflictMode;
}

export interface UploadStartRequest {
  space?: string;
  /** Chemin complet du fichier à créer ; les dossiers manquants sont créés. */
  path: string;
  size: number;
  /** Date de modification d'origine (ms depuis 1970), si connue. */
  mtime?: number;
  conflict?: ConflictMode;
}

export interface UploadStatus {
  id: string;
  /** Octets déjà reçus : reprendre l'envoi à partir d'ici. */
  received: number;
  size: number;
  /** Taille maximale d'un morceau. */
  chunkSize: number;
}

export interface TrashItem {
  id: number;
  name: string;
  /** Emplacement d'origine. */
  originalPath: string;
  isDir: boolean;
  size: number;
  deletedAt: string;
  /** Date de suppression définitive automatique. */
  expiresAt: string | null;
}

export interface TrashResponse {
  items: TrashItem[];
  retentionDays: number;
}

export interface FileVersion {
  id: number;
  size: number;
  mtime: string;
  createdAt: string;
}

export interface VersionsResponse {
  file: FileEntry;
  versions: FileVersion[];
}

/** Code d'erreur renvoyé quand la cible existe déjà (mode « fail »). */
export const FILE_EXISTS = 'file_exists';
/** Code d'erreur renvoyé quand le quota est dépassé. */
export const QUOTA_EXCEEDED = 'quota_exceeded';

const MIME: Record<string, string> = {
  txt: 'text/plain',
  md: 'text/markdown',
  csv: 'text/csv',
  json: 'application/json',
  xml: 'application/xml',
  html: 'text/html',
  htm: 'text/html',
  css: 'text/css',
  js: 'text/javascript',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  avif: 'image/avif',
  bmp: 'image/bmp',
  svg: 'image/svg+xml',
  ico: 'image/x-icon',
  heic: 'image/heic',
  psd: 'image/vnd.adobe.photoshop',
  ai: 'application/postscript',
  pdf: 'application/pdf',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ppt: 'application/vnd.ms-powerpoint',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  odt: 'application/vnd.oasis.opendocument.text',
  ods: 'application/vnd.oasis.opendocument.spreadsheet',
  odp: 'application/vnd.oasis.opendocument.presentation',
  zip: 'application/zip',
  gz: 'application/gzip',
  tar: 'application/x-tar',
  '7z': 'application/x-7z-compressed',
  rar: 'application/vnd.rar',
  mp3: 'audio/mpeg',
  ogg: 'audio/ogg',
  opus: 'audio/opus',
  flac: 'audio/flac',
  wav: 'audio/wav',
  m4a: 'audio/mp4',
  mp4: 'video/mp4',
  m4v: 'video/mp4',
  webm: 'video/webm',
  mkv: 'video/x-matroska',
  mov: 'video/quicktime',
  avi: 'video/x-msvideo',
  ass: 'text/x-ssa',
  ssa: 'text/x-ssa',
  srt: 'application/x-subrip',
  vtt: 'text/vtt',
  ttf: 'font/ttf',
  otf: 'font/otf',
  woff: 'font/woff',
  woff2: 'font/woff2',
};

export const DIRECTORY_MIME = 'inode/directory';

/** Extension en minuscules, sans le point (« » si aucune). */
export function extensionOf(name: string): string {
  const dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : '';
}

/** Type MIME d'après l'extension ; application/octet-stream par défaut. */
export function mimeTypeFor(name: string): string {
  return MIME[extensionOf(name)] ?? 'application/octet-stream';
}

/** Chemin du parent : « /a/b » → « /a », « /a » → « / ». */
export function parentPath(path: string): string {
  const i = path.lastIndexOf('/');
  return i <= 0 ? '/' : path.slice(0, i);
}

/** Dernier segment : « /a/b.txt » → « b.txt » (racine : « »). */
export function baseName(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1);
}

/** Enfant d'un dossier : (« / », « a ») → « /a ». */
export function childPath(dir: string, name: string): string {
  return dir === '/' ? `/${name}` : `${dir}/${name}`;
}

/** « rapport.pdf » → « rapport (2).pdf » ; « dossier » → « dossier (2) ». */
export function numberedName(name: string, n: number, isDir = false): string {
  const dot = isDir ? -1 : name.lastIndexOf('.');
  if (dot > 0) return `${name.slice(0, dot)} (${n})${name.slice(dot)}`;
  return `${name} (${n})`;
}

/** Jeton d'un lien interne : 128 bits aléatoires en base64url. */
export const LINK_TOKEN_PATTERN = /^[A-Za-z0-9_-]{22}$/;

/**
 * Lien interne d'un fichier ou d'un dossier (`/f/<jeton>`) : il ne sert qu'aux
 * comptes Kumolys qui ont déjà accès à l'élément, et ouvre Fichiers dessus.
 */
export function internalLinkPath(token: string): string {
  return `/f/${token}`;
}

/** Jeton d'un lien interne lu dans l'adresse de la page, sinon null. */
export function internalLinkTokenFromPath(pathname: string): string | null {
  const m = /^\/f\/([^/]+)\/?$/.exec(pathname);
  return m && LINK_TOKEN_PATTERN.test(m[1]!) ? m[1]! : null;
}

export interface FileLinkToken {
  token: string;
  /** Chemin à ajouter à l'adresse du serveur : `/f/<jeton>`. */
  path: string;
}

/** Où ouvrir un lien interne, vu par la personne connectée. */
export interface FileLinkResponse {
  /** L'élément, dans l'espace par lequel la personne le voit. */
  entry: FileEntry;
  /** Espace à ouvrir dans Fichiers. */
  space: string;
  /** Dossier à ouvrir : le dossier lui-même, ou celui qui contient le fichier. */
  folder: string;
  /** Fichier à sélectionner dans ce dossier (null pour un dossier). */
  select: string | null;
  /** Fichier partagé seul : il s'ouvre dans « Partagés avec moi ». */
  sharedFile: boolean;
}
