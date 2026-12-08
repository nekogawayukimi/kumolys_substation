/** Connexion unique (étape 10) : Kumolys fournisseur OpenID Connect et CAS. */

export type SsoProtocol = 'oidc' | 'cas';

/** Un client (site tiers) vu par l'administrateur. */
export interface SsoClient {
  id: number;
  name: string;
  protocol: SsoProtocol;
  /** Identifiant OIDC (client_id) ; null pour CAS. */
  clientId: string | null;
  /** Client OIDC confidentiel (avec secret) ; sinon public, PKCE obligatoire. */
  confidential: boolean;
  /** Adresses de retour exactes (OIDC) ou services autorisés (CAS). */
  redirectUris: string[];
  postLogoutUris: string[];
  /** Déconnexion unique : back-channel OIDC ou adresse CAS (vide : aucune). */
  logoutUrl: string | null;
  requireConsent: boolean;
  enabled: boolean;
  /** Groupes autorisés ; vide : tous les comptes. */
  groups: { id: number; name: string }[];
  /** Proposée dans « Applications de mes groupes » (fenêtre de bienvenue). */
  showInWelcome: boolean;
  /** Page ouverte par « Ouvrir ». */
  launchUrl: string | null;
  /** À quoi sert l'application, en une phrase. */
  description: string | null;
  /** Image PNG en data URL ; null : l'initiale sur `iconColor`. */
  icon: string | null;
  iconColor: string | null;
  createdAt: string;
}

export interface SsoClientsResponse {
  clients: SsoClient[];
  /** Adresses à donner aux clients. */
  endpoints: {
    issuer: string;
    discovery: string;
    casBase: string;
  };
}

export interface SsoClientInput {
  name: string;
  protocol: SsoProtocol;
  confidential?: boolean;
  redirectUris: string[];
  postLogoutUris?: string[];
  logoutUrl?: string | null;
  requireConsent?: boolean;
  enabled?: boolean;
  groupIds?: number[];
  showInWelcome?: boolean;
  launchUrl?: string | null;
  description?: string | null;
  icon?: string | null;
  iconColor?: string | null;
}

/** Taille maximale de l'icône d'une application (data URL). */
export const SSO_ICON_MAX_LENGTH = 200_000;
export const SSO_ICON_PATTERN = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/;
export const SSO_DESCRIPTION_MAX = 200;
/** Couleurs proposées pour l'initiale d'une application sans image. */
export const SSO_ICON_COLORS = [
  '#e2725b',
  '#4f8fd8',
  '#58b37d',
  '#9b6fd6',
  '#e0a43a',
  '#d65c8f',
  '#3fa7a3',
  '#6b7a99',
] as const;

/** Application à connexion unique proposée à un compte (fenêtre de bienvenue). */
export interface SsoLauncherApp {
  id: number;
  name: string;
  protocol: SsoProtocol;
  description: string | null;
  launchUrl: string;
  icon: string | null;
  iconColor: string;
  /** Groupes du compte qui y donnent accès ; vide : ouverte à tous les comptes. */
  groups: string[];
}

export interface SsoLauncherResponse {
  apps: SsoLauncherApp[];
}

/** Création, ou nouveau secret : le secret n'est montré qu'une fois. */
export interface SsoClientCreated {
  client: SsoClient;
  secret: string | null;
}

/** Application à laquelle un compte a donné son accord. */
export interface SsoConsent {
  clientId: number;
  name: string;
  scope: string;
  createdAt: string;
}

export interface SsoConsentsResponse {
  consents: SsoConsent[];
}

/** Ce que l'écran de connexion ou de consentement affiche d'une demande. */
export interface SsoRequestInfo {
  clientName: string;
  /** Données partagées si l'utilisateur accepte. */
  scopes: string[];
}

export interface SsoDecision {
  /** Adresse où aller ensuite (retour vers le site, avec code ou erreur). */
  redirect: string;
}
