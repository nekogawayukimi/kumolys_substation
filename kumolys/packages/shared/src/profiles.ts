/** Photos de profil, liens d'invitation et import depuis Nextcloud : types échangés avec l'API. */
import { API_PREFIX } from './api.js';

/** Taille maximale d'une photo de profil envoyée (déjà recadrée par le navigateur). */
export const AVATAR_MAX_BYTES = 1024 * 1024;
/** Côté du carré produit par le recadrage du navigateur. */
export const AVATAR_SIZE = 512;

/**
 * Adresse de la photo d'un compte. `version` change à chaque envoi : l'image se met en cache
 * longtemps sans jamais rester périmée. `null` : pas de photo (afficher les initiales).
 */
export function avatarUrl(userId: number, version: string | null | undefined): string | null {
  if (!version) return null;
  return `${API_PREFIX}/users/${userId}/avatar?v=${encodeURIComponent(version)}`;
}

/**
 * Adresse de la photo d'une personne présente sur le même fichier (co-édition). La version,
 * tirée au hasard à chaque envoi et connue seulement de qui partage le fichier, sert de clé :
 * la photo s'affiche même si cette personne est hors de son annuaire (groupes cloisonnés).
 */
export function presenceAvatarUrl(
  userId: number,
  version: string | null | undefined,
): string | null {
  if (!version || !/^[\w-]{1,16}$/.test(version)) return null;
  return `${API_PREFIX}/avatars/${userId}/${version}`;
}

/** Initiales d'un nom affiché (deux au plus), pour les pastilles sans photo. */
export function nameInitials(name: string): string {
  return (
    name
      .split(/[\s._-]+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((p) => [...p][0]!.toUpperCase())
      .join('') || '?'
  );
}

// ---- Liens d'invitation

/** Durée de validité d'un lien d'invitation. */
export const INVITATION_TTL_DAYS = 14;

export interface InvitationCreated {
  /** Adresse complète à transmettre à la personne (le jeton n'est montré qu'une fois). */
  url: string;
  expiresAt: string;
}

/** Ce que voit la personne qui ouvre son lien. */
export interface InvitationInfo {
  username: string;
  displayName: string;
  instanceName: string;
}

export interface InvitationAccept {
  password: string;
}

// ---- Import depuis Nextcloud

/** Connexion à une instance Nextcloud : compte administrateur et mot de passe d'application. */
export interface NextcloudSource {
  /** Adresse de l'instance, ex. https://cloud.exemple.fr (avec ou sans sous-dossier). */
  url: string;
  username: string;
  /** Mot de passe d'application Nextcloud (Paramètres > Sécurité), jamais enregistré ici. */
  appPassword: string;
}

/** Ce qu'il advient d'un compte Nextcloud à l'import. */
export type NextcloudUserStatus =
  /** Sera créé. */
  | 'new'
  /** Un compte Kumolys porte déjà cet identifiant : ignoré (ou mis à jour sur demande). */
  | 'exists'
  /** Identifiant impossible dans Kumolys (caractères refusés) : ignoré. */
  | 'invalid';

export interface NextcloudUser {
  id: string;
  /** Identifiant qu'aura le compte dans Kumolys (celui de Nextcloud, adapté si besoin). */
  username: string;
  displayName: string;
  email: string | null;
  groups: string[];
  enabled: boolean;
  /** Quota Nextcloud en octets ; `null` = illimité ou par défaut. */
  quotaBytes: number | null;
  status: NextcloudUserStatus;
}

export interface NextcloudGroup {
  id: string;
  /** Nom technique que prendrait le groupe dans Kumolys. */
  name: string;
  /** Un groupe Kumolys de ce nom existe déjà : les membres y sont ajoutés. */
  exists: boolean;
  /** Nom impossible dans Kumolys : le groupe est ignoré. */
  invalid: boolean;
}

export interface NextcloudPreview {
  /** Nom et version de l'instance Nextcloud. */
  server: string;
  users: NextcloudUser[];
  groups: NextcloudGroup[];
}

export interface NextcloudImportRequest extends NextcloudSource {
  /** Identifiants Nextcloud des comptes à importer. */
  userIds: string[];
  /** Créer les groupes manquants et y placer les comptes. */
  groups: boolean;
  /** Reprendre les photos de profil personnalisées. */
  avatars: boolean;
  /** Reprendre les quotas propres aux comptes. */
  quotas: boolean;
  /** Comptes déjà présents : mettre à jour nom, e-mail, groupes (et photo). */
  updateExisting: boolean;
}

export interface NextcloudImportedUser {
  nextcloudId: string;
  /** Compte Kumolys créé ou mis à jour ; absent si ignoré. */
  userId?: number;
  username: string;
  displayName: string;
  email: string | null;
  result: 'created' | 'updated' | 'skipped' | 'failed';
  /** Lien pour choisir son mot de passe (comptes créés). */
  invitation?: InvitationCreated;
  /** Raison, si ignoré ou en échec. */
  message?: string;
  avatar: boolean;
}

export interface NextcloudImportResult {
  users: NextcloudImportedUser[];
  groupsCreated: string[];
}
