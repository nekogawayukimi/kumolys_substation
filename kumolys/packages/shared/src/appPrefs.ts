/**
 * Réglages d'une app, par personne (« Réglages de <app> ») : un objet plat, clé → valeur.
 * L'app décrit ses réglages et leurs valeurs par défaut ; le serveur ne garde que les valeurs
 * changées, dans ces limites.
 */
export type AppPrefValue = string | number | boolean | string[];
export type AppPrefs = Record<string, AppPrefValue>;

/** Identifiant d'app accepté (celui du registre des apps). */
export const APP_PREFS_APP_PATTERN = /^[a-z][a-z0-9-]{1,29}$/;
/** Nom d'un réglage : `rubrique.nom` en lettres, chiffres et tirets. */
export const APP_PREFS_KEY_PATTERN =
  /^[A-Za-z][A-Za-z0-9_-]{0,40}(\.[A-Za-z][A-Za-z0-9_-]{0,40}){0,3}$/;
export const APP_PREFS_MAX_KEYS = 300;
export const APP_PREFS_MAX_STRING = 2000;
export const APP_PREFS_MAX_LIST = 200;
/** Taille maximale du JSON gardé pour une app. */
export const APP_PREFS_MAX_BYTES = 64 * 1024;

export interface AppPrefsResponse {
  app: string;
  prefs: AppPrefs;
}

/**
 * Fenêtre « Bienvenue sur Kumolys » : réglage gardé comme ceux des apps (`app_prefs`).
 * `showAtLogin` absent ou vrai : elle s'ouvre à chaque connexion.
 */
export const WELCOME_PREFS_APP = 'welcome';
export const WELCOME_SHOW_AT_LOGIN = 'showAtLogin';
