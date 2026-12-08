/** Comptes, groupes, quotas et sécurité du compte : types échangés avec l'API. */
import type { AppearanceSettings, DesktopThemeId } from './appearance.js';
import type { LanguageCode } from './i18n.js';

export interface QuotaInfo {
  /** Octets utilisés (fichiers, à partir de l'étape 5). */
  usedBytes: number;
  /** Quota effectif en octets ; `null` = illimité. */
  totalBytes: number | null;
}

/** Seuil d'alerte du quota (cahier des charges : 90 %). */
export const QUOTA_WARNING_RATIO = 0.9;

export interface ProfileResponse {
  id: number;
  username: string;
  displayName: string;
  email: string | null;
  language: string;
  timezone: string | null;
  isAdmin: boolean;
  isGroupAdmin: boolean;
  totpEnabled: boolean;
  quota: QuotaInfo;
  /** Version de la photo de profil ; `null` = pas de photo (voir `avatarUrl`). */
  avatarVersion: string | null;
}

export interface ProfileUpdate {
  displayName?: string;
  email?: string | null;
  language?: LanguageCode;
  timezone?: string | null;
}

export interface PasswordChange {
  currentPassword: string;
  newPassword: string;
}

export interface SessionInfo {
  /** Identifiant public (pas le jeton). */
  id: string;
  createdAt: string;
  lastSeenAt: string;
  ip: string | null;
  userAgent: string | null;
  current: boolean;
}

export interface TotpSetupResponse {
  /** Secret en base32, pour une saisie manuelle. */
  secret: string;
  /** Adresse otpauth:// à mettre dans un code QR. */
  uri: string;
}

/** Réponse de connexion quand la double authentification est demandée. */
export interface TotpChallengeResponse {
  totpRequired: true;
  challenge: string;
}

export interface AdminGroupRef {
  id: number;
  name: string;
  isGroupAdmin: boolean;
}

export interface AdminUser {
  id: number;
  username: string;
  displayName: string;
  email: string | null;
  isAdmin: boolean;
  disabled: boolean;
  /**
   * Quota propre au compte : `null` = celui des groupes ou de l'instance,
   * 0 = illimité.
   */
  quotaBytes: number | null;
  quota: QuotaInfo;
  totpEnabled: boolean;
  lastLoginAt: string | null;
  createdAt: string;
  groups: AdminGroupRef[];
  /** Version de la photo de profil ; `null` = pas de photo. */
  avatarVersion: string | null;
  /** Le compte n'a pas encore de mot de passe (importé, invitation en attente). */
  passwordPending: boolean;
  /** Origine d'un compte importé (ex. « nextcloud:https://cloud.exemple.fr »). */
  origin: string | null;
}

export interface AdminUserCreate {
  username: string;
  displayName: string;
  email: string | null;
  password: string;
  isAdmin: boolean;
  quotaBytes: number | null;
  groupIds: number[];
  /** Groupes (parmi `groupIds`) dont le compte est sous-administrateur. Administrateur seulement. */
  groupAdminIds?: number[];
}

export interface AdminUserUpdate {
  displayName?: string;
  email?: string | null;
  isAdmin?: boolean;
  disabled?: boolean;
  quotaBytes?: number | null;
  password?: string;
  groupIds?: number[];
  groupAdminIds?: number[];
  /** Désactive la double authentification (téléphone perdu). */
  resetTotp?: boolean;
}

export interface AdminGroup {
  id: number;
  name: string;
  displayName: string;
  /** Quota par défaut des membres : `null` = celui de l'instance, 0 = illimité. */
  defaultQuotaBytes: number | null;
  memberCount: number;
  /** Le demandeur peut gérer les membres de ce groupe. */
  manageable: boolean;
  /** Applications retirées aux membres (en plus de celles désactivées pour tous). */
  disabledApps: string[];
  /** Apparence par défaut des membres ; `null` = celle de l'instance. */
  appearance: AppearanceSettings;
  /** Priorité quand un compte est dans plusieurs groupes : la plus haute l'emporte. */
  appearancePriority: number;
  /** Un fond d'écran a été envoyé pour ce groupe. */
  hasWallpaper: boolean;
}

export interface AdminGroupsResponse {
  groups: AdminGroup[];
}

export interface AdminUsersResponse {
  users: AdminUser[];
}

export interface SessionsResponse {
  sessions: SessionInfo[];
}

export interface AdminGroupInput {
  name: string;
  displayName: string;
  defaultQuotaBytes: number | null;
  disabledApps?: string[];
  appearance?: AppearanceSettings;
  appearancePriority?: number;
}

/**
 * Qui un compte voit dans l'annuaire (Contacts, partages, droits) :
 * - `groups` : les membres de ses propres groupes (usage multi-équipes, par défaut) ;
 * - `all` : tous les comptes de l'instance (comme Nextcloud).
 * Les administrateurs voient toujours tout le monde.
 */
export type DirectoryScope = 'groups' | 'all';

export interface AdminSettings {
  registrationOpen: boolean;
  /** Quota par défaut de l'instance ; `null` = illimité. */
  defaultQuotaBytes: number | null;
  /** Jours avant la suppression définitive des éléments de la corbeille (0 = jamais). */
  trashRetentionDays: number;
  name: string;
  subtitle: string;
  footer: string;
  logoColor: string;
  hasLogo: boolean;
  hasWallpaper: boolean;
  directoryScope: DirectoryScope;
  /** Thème et couleur d'accent par défaut du bureau. */
  theme: DesktopThemeId;
  accent: string;
}

export type AdminSettingsUpdate = Partial<Omit<AdminSettings, 'hasLogo' | 'hasWallpaper'>>;

export interface RegisterRequest {
  username: string;
  displayName: string;
  email: string;
  password: string;
}
