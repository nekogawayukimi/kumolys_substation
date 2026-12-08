/** Espaces, partages et droits (étape 6). */

import type { FileEntry, TrashItem } from './files.js';

/** Droits sur un fichier ou un dossier (masque de bits). */
export const PERM_READ = 1;
export const PERM_CREATE = 2;
export const PERM_UPDATE = 4;
export const PERM_DELETE = 8;
export const PERM_SHARE = 16;
export const PERM_ALL = PERM_READ | PERM_CREATE | PERM_UPDATE | PERM_DELETE | PERM_SHARE;

/** Droits applicables à un fichier (créer et supprimer concernent un dossier). */
export const FILE_PERMS = PERM_READ | PERM_UPDATE | PERM_SHARE;

export const PERMISSION_LABELS: readonly { bit: number; label: string }[] = [
  { bit: PERM_READ, label: 'Lire' },
  { bit: PERM_CREATE, label: 'Créer' },
  { bit: PERM_UPDATE, label: 'Modifier' },
  { bit: PERM_DELETE, label: 'Supprimer' },
  { bit: PERM_SHARE, label: 'Repartager' },
];

export function hasPerm(perms: number, bit: number): boolean {
  return (perms & bit) === bit;
}

/** Nature d'un espace affiché dans Fichiers. */
export type SpaceKind = 'home' | 'group' | 'external' | 'share';

/**
 * Un espace : l'espace personnel (« home »), un dossier de groupe ou un
 * stockage externe (« st:<id> »), ou un partage reçu (« sh:<id> »).
 */
export interface SpaceInfo {
  id: string;
  kind: SpaceKind;
  name: string;
  /** Faux pour un fichier partagé seul. */
  isDir: boolean;
  /** Droits à la racine de l'espace. */
  permissions: number;
  /** Partage reçu : nom de la personne qui partage. */
  owner?: string;
  /** Corbeille et versions disponibles (pas sur un stockage externe). */
  trash: boolean;
  /** Quota propre (dossier de groupe). */
  quota?: { usedBytes: number; totalBytes: number | null };
  /** Dossier de groupe ou du serveur mis en favori en entier. */
  favorite?: boolean;
  /** Partage reçu d'un fichier seul : le fichier. */
  entry?: FileEntry;
}

export interface SpacesResponse {
  spaces: SpaceInfo[];
}

export interface SpaceTrashResponse {
  items: TrashItem[];
  retentionDays: number;
}

/** À qui s'adresse un partage. */
export type ShareKind = 'user' | 'group' | 'link';

export interface ShareInfo {
  id: number;
  kind: ShareKind;
  permissions: number;
  /** Destinataire (compte ou groupe). */
  target?: { id: number; name: string };
  /** Lien public : jeton (adresse /s/<jeton>). */
  token?: string;
  hasPassword: boolean;
  expiresAt: string | null;
  label: string | null;
  owner: { id: number; name: string };
  createdAt: string;
}

export interface SharesResponse {
  shares: ShareInfo[];
}

export interface ShareCreateRequest {
  space: string;
  path: string;
  kind: ShareKind;
  /** Compte ou groupe destinataire. */
  targetId?: number;
  permissions: number;
  password?: string | null;
  /** Date d'expiration (AAAA-MM-JJ, fin de journée UTC). */
  expiresAt?: string | null;
  label?: string | null;
}

export interface ShareUpdateRequest {
  permissions?: number;
  password?: string | null;
  expiresAt?: string | null;
  label?: string | null;
}

/** Préréglages d'un lien public. */
export const LINK_READ = PERM_READ;
export const LINK_EDIT = PERM_READ | PERM_CREATE | PERM_UPDATE | PERM_DELETE;
/** Dépôt seul : on envoie, on ne voit rien. */
export const LINK_DROP = PERM_CREATE;

/** Annuaire pour choisir un destinataire. */
export interface DirectoryEntry {
  kind: 'user' | 'group';
  id: number;
  name: string;
  /** Identifiant de connexion ou nom technique du groupe. */
  handle: string;
  /** Comptes : version de la photo de profil ; `null` ou absente = initiales. */
  avatarVersion?: string | null;
}

export interface DirectoryResponse {
  entries: DirectoryEntry[];
}

/** Règle de droits sur un dossier ou un fichier (dossiers de groupe, stockages externes). */
export interface AclRule {
  kind: 'user' | 'group';
  id: number;
  name?: string;
  /** Droits ajoutés à ce niveau. */
  allow: number;
  /** Droits retirés à ce niveau. */
  deny: number;
}

export interface AclResponse {
  rules: AclRule[];
  /** Droits hérités du parent pour chaque destinataire, avant les règles de ce niveau. */
  inherited: { kind: 'user' | 'group'; id: number; name: string; permissions: number }[];
}

/** Accès à un dossier de groupe ou à un stockage externe. */
export interface StorageAccess {
  kind: 'user' | 'group';
  id: number;
  name?: string;
  permissions: number;
}

export interface AdminStorage {
  id: number;
  kind: 'group' | 'external';
  name: string;
  /** Stockage externe : chemin sur le serveur (administrateurs seulement). */
  path?: string;
  quotaBytes: number | null;
  usedBytes: number;
  access: StorageAccess[];
}

export interface AdminStoragesResponse {
  storages: AdminStorage[];
  /** Dossiers sous lesquels un stockage externe peut être déclaré. */
  externalRoots: string[];
}

export interface AdminStorageRequest {
  kind: 'group' | 'external';
  name: string;
  path?: string;
  quotaBytes?: number | null;
  access: StorageAccess[];
}

/** Page publique d'un lien de partage. */
export interface PublicShareInfo {
  name: string;
  isDir: boolean;
  permissions: number;
  /** Un mot de passe est demandé avant tout le reste. */
  needsPassword: boolean;
  owner?: string;
  expiresAt: string | null;
  size?: number;
  mime?: string;
}
