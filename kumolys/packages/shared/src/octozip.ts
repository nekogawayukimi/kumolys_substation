/**
 * Kumolys Octozip : gestionnaire d'archives (ouvrir, parcourir, extraire, créer, modifier).
 * Le travail se fait sur le serveur, au plus près des fichiers ; le bureau n'affiche que
 * la liste des éléments et lance les opérations.
 */

/** Extensions ouvertes par Octozip dans Fichiers (minuscules, sans point). */
export const OCTOZIP_EXTENSIONS: string[] = [
  'zip',
  '7z',
  'rar',
  'tar',
  'gz',
  'tgz',
  'bz2',
  'tbz',
  'tbz2',
  'xz',
  'txz',
  'zst',
  'tzst',
  'lzma',
  'z',
  'cab',
  'iso',
  'arj',
  'lzh',
  'lha',
  'cpio',
  'wim',
  'jar',
  'apk',
];

/** Formats que l'on sait créer. */
export const OCTOZIP_CREATE_FORMATS = ['zip', '7z', 'tar', 'tar.gz', 'tar.xz', 'tar.bz2'] as const;
export type OctozipCreateFormat = (typeof OCTOZIP_CREATE_FORMATS)[number];

/** Formats dont on chiffre le contenu par mot de passe (AES-256). */
export const OCTOZIP_ENCRYPTABLE: readonly OctozipCreateFormat[] = ['zip', '7z'];

/** Un élément de l'archive (fichier ou dossier). */
export interface OctozipEntry {
  /** Chemin dans l'archive, séparé par « / », sans « / » au début ni à la fin. */
  path: string;
  isDir: boolean;
  /** Taille décompressée, en octets. */
  size: number;
  /** Taille compressée (0 si inconnue, archive solide). */
  packed: number;
  /** Date de modification ISO, ou null. */
  mtime: string | null;
  encrypted: boolean;
  /** Méthode de compression (« Deflate », « LZMA2:24 »…), ou vide. */
  method: string;
}

export interface OctozipListResponse {
  /** Format détecté (« zip », « 7z », « rar », « tar.gz »…). */
  format: string;
  entries: OctozipEntry[];
  /** L'archive contient des éléments chiffrés (ou un en-tête chiffré). */
  encrypted: boolean;
  /** On peut y ajouter, renommer, supprimer (zip, 7z, tar non compressé ou compressé). */
  editable: boolean;
  /** Commentaire de l'archive (zip), ou vide. */
  comment: string;
  /** Somme des tailles décompressées. */
  totalSize: number;
  /** Taille de l'archive sur le disque. */
  archiveSize: number;
  /** Étiquette du fichier lu (pour savoir si la liste est à jour). */
  etag: string;
  /** La personne peut modifier l'archive. */
  canWrite: boolean;
}

/** Mode de conflit d'une extraction dans un dossier existant. */
export type OctozipConflict = 'rename' | 'replace' | 'skip';

export interface OctozipExtractRequest {
  space: string;
  path: string;
  password?: string;
  /** Éléments à extraire (fichiers ou dossiers) ; vide = toute l'archive. */
  entries?: string[];
  /** Dossier de l'archive retiré des chemins extraits (« docs/img » → « img »…). */
  base?: string;
  /** Espace et dossier de destination ; par défaut, à côté de l'archive. */
  toSpace?: string;
  to?: string;
  /** Crée un dossier au nom de l'archive dans la destination (défaut : oui). */
  newFolder?: boolean;
  conflict?: OctozipConflict;
}

export interface OctozipExtractResponse {
  /** Dossier où les éléments ont été extraits (chemin dans l'espace de destination). */
  folder: string;
  space: string;
  files: number;
  folders: number;
  skipped: number;
}

export interface OctozipCreateRequest {
  space: string;
  /** Dossier qui contient les éléments à archiver. */
  dir: string;
  /** Noms des éléments (dans `dir`) à mettre dans l'archive. */
  names: string[];
  /** Nom de l'archive, avec ou sans extension. */
  name: string;
  format: OctozipCreateFormat;
  /** 0 (stocker) à 9 (ultra) ; 5 par défaut. */
  level?: number;
  password?: string;
  /** 7z : chiffre aussi la liste des fichiers. */
  encryptNames?: boolean;
}

export interface OctozipTestResponse {
  ok: boolean;
  /** Message de 7-Zip en cas d'erreur (mot de passe, CRC…). */
  errors: string[];
}

/**
 * Message diffusé aux autres personnes qui ont la même archive ouverte : une opération
 * commence ou se termine (`file:broadcast`, type « octozip »).
 */
export interface OctozipActivity {
  action: 'extract' | 'add' | 'delete' | 'rename' | 'test';
  state: 'start' | 'done' | 'error';
  /** Nombre d'éléments concernés. */
  count: number;
}
