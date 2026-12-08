/** WebDAV et mots de passe d'application (étape 7). */

/** Racine WebDAV : /dav/files/<identifiant>/<espace>/… */
export const DAV_PREFIX = '/dav';

/** Mot de passe d'application : pour WebDAV, CalDAV, CardDAV et les clients externes. */
export interface AppPasswordInfo {
  id: number;
  name: string;
  createdAt: string;
  lastUsedAt: string | null;
  lastUsedIp: string | null;
}

export interface AppPasswordsResponse {
  appPasswords: AppPasswordInfo[];
}

export interface AppPasswordCreateRequest {
  name: string;
  /** Mot de passe du compte, redemandé avant de créer un accès durable. */
  password: string;
}

export interface AppPasswordCreated {
  appPassword: AppPasswordInfo;
  /** Affiché une seule fois ; seule son empreinte est gardée. */
  secret: string;
}
