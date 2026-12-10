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
  /** Moyens proposés pour la deuxième étape (absent : code seulement, anciennes versions). */
  methods?: MfaMethods;
}

/** Moyens de deuxième étape enregistrés sur un compte. */
export interface MfaMethods {
  totp: boolean;
  passkey: boolean;
  recovery: boolean;
}

/** Double authentification exigée (groupe ou administrateurs) mais pas encore activée. */
export interface MfaRequirement {
  /** Date limite (ISO) ; au-delà, la connexion ne sert plus qu'à l'activer. */
  deadline: string;
  /** Délai dépassé : la session ne permet que d'activer la double authentification. */
  blocked: boolean;
  /** Noms affichés des groupes qui l'exigent. */
  groups: string[];
  /** Exigée parce que le compte administre l'instance. */
  admin: boolean;
}

export interface PasskeyInfo {
  id: number;
  name: string;
  createdAt: string;
  lastUsedAt: string | null;
  /** Synchronisée entre appareils (trousseau iCloud, Google…). */
  synced: boolean;
}

export interface TrustedDeviceInfo {
  id: number;
  label: string;
  createdAt: string;
  lastUsedAt: string | null;
  expiresAt: string;
  /** Le navigateur de la requête. */
  current: boolean;
}

/** GET /me/mfa : état de la double authentification du compte. */
export interface MfaStatusResponse {
  enabled: boolean;
  totp: { enabled: boolean; enabledAt: string | null; usedAt: string | null };
  passkeys: PasskeyInfo[];
  recovery: { remaining: number; total: number };
  trustedDevices: TrustedDeviceInfo[];
  requirement: MfaRequirement | null;
}

/** Codes de secours affichés une seule fois (activation ou renouvellement). */
export interface RecoveryCodesResponse {
  codes: string[];
}

/**
 * Méthode ajoutée (application ou clé d'accès). `recoveryCodes` : la première méthode
 * active la double authentification et crée les codes de secours, montrés une fois.
 */
export interface MfaMethodAddedResponse {
  recoveryCodes: string[] | null;
  passkey?: PasskeyInfo;
}

/** Durée d'un appareil de confiance. */
export const MFA_TRUST_DAYS = 30;
/** Nombre de codes de secours d'une série. */
export const RECOVERY_CODE_COUNT = 10;

/** État de la double authentification d'un compte, vu par l'administration. */
export type AdminMfaState = 'active' | 'off' | 'pending' | 'blocked';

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
  /** Double authentification : active, facultative et absente, à activer, ou bloquée. */
  mfa: AdminMfaState;
  /** Date limite quand `mfa` vaut `pending` ou `blocked`. */
  mfaDeadline: string | null;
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
  /**
   * Retire toute la double authentification (téléphone perdu) : application, clés d'accès,
   * codes de secours, appareils de confiance. Les sessions sont fermées.
   */
  resetTotp?: boolean;
  /** Relance le délai pour activer la double authentification exigée. */
  grantMfaGrace?: boolean;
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
  /** Double authentification exigée pour les membres. */
  requireMfa: boolean;
  /** Jours laissés aux membres pour l'activer. */
  mfaGraceDays: number;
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
  requireMfa?: boolean;
  mfaGraceDays?: number;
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
  /** Double authentification exigée pour les administrateurs de l'instance. */
  requireMfaAdmins: boolean;
}

export type AdminSettingsUpdate = Partial<Omit<AdminSettings, 'hasLogo' | 'hasWallpaper'>>;

export interface RegisterRequest {
  username: string;
  displayName: string;
  email: string;
  password: string;
}
