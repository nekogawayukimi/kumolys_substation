/**
 * Apparence du bureau : thème, couleur d'accent et fond d'écran.
 *
 * Trois niveaux, du plus général au plus précis : l'instance (Administration › Personnalisation),
 * les groupes (Administration › Groupes) puis le compte (Réglages › Apparence). Chaque champ laissé
 * vide (`null`) suit le niveau au-dessus. Pour un membre de plusieurs groupes, c'est le groupe
 * de plus haute priorité qui fixe chaque champ.
 */

export const DESKTOP_THEMES = [
  { id: 'marine', name: 'Bleu marine' },
  { id: 'graphite', name: 'Graphite' },
  { id: 'prune', name: 'Prune' },
  { id: 'foret', name: 'Forêt' },
  { id: 'ardoise', name: 'Ardoise' },
] as const;

export type DesktopThemeId = (typeof DESKTOP_THEMES)[number]['id'];

export const DESKTOP_THEME_IDS: readonly DesktopThemeId[] = DESKTOP_THEMES.map((t) => t.id);

export const DEFAULT_THEME: DesktopThemeId = 'marine';
export const DEFAULT_ACCENT = '#5b9cff';

/** Fond choisi : celui du thème (ciel étoilé pour le bleu marine), une couleur ou une image. */
export type BackgroundChoice =
  { kind: 'theme' } | { kind: 'color'; color: string } | { kind: 'image' };

/** Réglage d'un niveau ; `null` = suivre le niveau au-dessus. */
export interface AppearanceSettings {
  theme: DesktopThemeId | null;
  accent: string | null;
  background: BackgroundChoice | null;
}

export const EMPTY_APPEARANCE: AppearanceSettings = { theme: null, accent: null, background: null };

/** Fond appliqué ; une image porte son adresse (avec un numéro de version pour le cache). */
export type ResolvedBackground =
  { kind: 'theme' } | { kind: 'color'; color: string } | { kind: 'image'; url: string };

export interface ResolvedAppearance {
  theme: DesktopThemeId;
  accent: string;
  background: ResolvedBackground;
}

/** GET /me/appearance */
export interface AppearanceResponse {
  /** Ce qui est appliqué au bureau. */
  effective: ResolvedAppearance;
  /** Ce que donne « Par défaut » : réglages des groupes, sinon de l'instance. */
  defaults: ResolvedAppearance;
  /** Nom du groupe qui fixe au moins un défaut ; `null` = l'instance seule. */
  defaultsFrom: string | null;
  /** Choix du compte. */
  mine: AppearanceSettings;
  /** Adresse du fond d'écran envoyé par le compte, ou `null`. */
  ownWallpaper: string | null;
}

/** Couleur au format #rrggbb. */
export const HEX_COLOR = /^#[0-9a-f]{6}$/i;
