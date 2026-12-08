/** Rôles : apps réservées (Kumolys NGINX, JSMyData, Torrent…) données à des comptes ou groupes. */

export interface RoleMemberUser {
  id: number;
  displayName: string;
  username: string;
  avatarVersion?: string | null;
}

export interface RoleMemberGroup {
  id: number;
  name: string;
}

export interface RoleInfo {
  id: number;
  name: string;
  description: string;
  /** Un caractère ou un emoji affiché devant le nom. */
  icon: string;
  /** Identifiants des apps réservées que le rôle donne. */
  apps: string[];
  users: RoleMemberUser[];
  groups: RoleMemberGroup[];
  /** Double authentification exigée pour ouvrir les apps du rôle. */
  requireTotp: boolean;
  /** Mot de passe redemandé après ce nombre de minutes d'inactivité ; 0 : jamais. */
  reauthMinutes: number;
  /** Les actions faites dans les apps du rôle sont notées dans le journal d'audit. */
  audit: boolean;
  /** Les administrateurs de Kumolys ont ce rôle d'office. */
  adminsIncluded: boolean;
}

export interface RolesResponse {
  roles: RoleInfo[];
  /** Apps réservées livrées avec cette version (id, nom, icône). */
  reservedApps: { id: string; name: string; icon: string; description: string }[];
}

export interface RoleInput {
  name: string;
  description: string;
  icon: string;
  apps: string[];
  userIds: number[];
  groupIds: number[];
  requireTotp: boolean;
  reauthMinutes: number;
  audit: boolean;
  adminsIncluded: boolean;
}

/** Rôles d'un compte : donnés directement (modifiables) ou reçus par un groupe. */
export interface UserRolesResponse {
  roles: {
    id: number;
    name: string;
    icon: string;
    apps: string[];
    direct: boolean;
    viaGroups: string[];
  }[];
}

export interface RoleAuditEntry {
  id: number;
  at: string;
  app: string;
  action: string;
  detail: string;
  user: { id: number; displayName: string } | null;
}

/**
 * État d'accès à une app réservée pour la session : `ok`, mot de passe ou code à saisir
 * (`reauth`), ou double authentification à activer d'abord (`totp_setup`).
 */
export interface RoleGateResponse {
  state: 'ok' | 'reauth' | 'totp_setup';
  /** Le code de double authentification est demandé (sinon le mot de passe suffit). */
  totp: boolean;
  /** Durée de validité du déverrouillage, en minutes d'inactivité (0 : toute la session). */
  minutes: number;
}

export interface RoleUnlockRequest {
  app: string;
  password?: string;
  code?: string;
}
