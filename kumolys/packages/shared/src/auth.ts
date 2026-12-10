import type { MfaRequirement } from './accounts.js';
import type { DesktopThemeId } from './appearance.js';

/** Nom de l'en-tête exigé sur toute requête qui modifie quelque chose (protection CSRF). */
export const CSRF_HEADER = 'X-Kumolys-Request';

/** Utilisateur connecté, tel que le voit le bureau. */
export interface SessionUser {
  id: number;
  username: string;
  displayName: string;
  isAdmin: boolean;
  /** Sous-administrateur d'au moins un groupe : accès à l'administration des comptes. */
  isGroupAdmin: boolean;
  /** Langue de l'interface (`LanguageCode`) ; absente : français. */
  language?: string;
  /** Version de la photo de profil ; `null` ou absente = pas de photo. */
  avatarVersion?: string | null;
  /** Session qui ne sert qu'à activer la double authentification exigée (délai dépassé). */
  mfaSetupOnly?: boolean;
}

export interface LoginRequest {
  username: string;
  password: string;
}

export interface MeResponse {
  user: SessionUser;
  /** Double authentification exigée mais pas encore activée. */
  mfaRequirement?: MfaRequirement | null;
}

/** Réglages publics de l'instance, affichés sur l'écran de connexion. */
export interface InstanceInfo {
  name: string;
  subtitle: string;
  footer: string;
  /** Couleur du logo de connexion, au format #rrggbb. */
  logoColor: string;
  /** Un logo image a été envoyé (servi par GET /instance/logo). */
  hasLogo: boolean;
  /** Un fond d'écran par défaut a été envoyé (GET /instance/wallpaper). */
  hasWallpaper: boolean;
  /** Inscription libre ouverte. */
  registrationOpen: boolean;
  /** Thème et couleur d'accent par défaut (écran de connexion, bureau sans autre réglage). */
  theme: DesktopThemeId;
  accent: string;
}

export const DEFAULT_INSTANCE_INFO: InstanceInfo = {
  name: 'Kumolys',
  subtitle: 'Votre cloud, chez vous.',
  footer: '',
  logoColor: '#2a55b8',
  hasLogo: false,
  hasWallpaper: false,
  registrationOpen: false,
  theme: 'marine',
  accent: '#5b9cff',
};
