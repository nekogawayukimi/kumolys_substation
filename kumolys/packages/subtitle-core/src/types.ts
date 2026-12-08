// Types du modèle de données partagé entre le client (React) et le serveur (Express).
// Voir docs/CAHIER_DES_CHARGES.md §4 pour la vue d'ensemble.

export type TimeUnit = 'time' | 'frame';

export interface FrameRate {
  numerator: number; // ex: 24000
  denominator: number; // ex: 1001 pour 23.976 fps
}

export interface CpsSettings {
  /** Nombre max de caractères par ligne visuelle (défaut Aegisub : 42). */
  maxCharsPerLine: number;
  /** Seuil d'avertissement en caractères/seconde (défaut : 17). */
  cpsWarningThreshold: number;
  /** Seuil d'erreur en caractères/seconde (défaut : 19). */
  cpsErrorThreshold: number;
  /** Ignore les espaces (blancs) dans le calcul du CPS (Aegisub : "Ignore Whitespace", activé par défaut). */
  ignoreWhitespace: boolean;
  /** Ignore la ponctuation dans le calcul du CPS (Aegisub : "Ignore Punctuation", activé par défaut). */
  ignorePunctuation: boolean;
}

/** Préréglage CPS nommé, géré globalement par un admin (§9 "Compteur de caractères (CPS)",
 * Ajouté 13/09/2026, sur demande) — un sur-ensemble de `CpsSettings` (mêmes 5 champs de
 * réglage), utilisable directement partout où `CpsSettings` est attendu (computeCps,
 * getCpsStatus, cpsBackground...), plus une identité (`id`/`name`) et `isDefault` (au plus un
 * préréglage porte `isDefault: true` à la fois — appliqué automatiquement à tout compte n'ayant
 * pas de préréglage explicitement assigné, voir apps/server/src/store/cpsPresetStore.ts). */
export interface CpsPreset extends CpsSettings {
  id: string;
  name: string;
  isDefault: boolean;
}

export interface SubtitleStyle {
  id: string;
  name: string;
  fontName: string;
  fontSize: number;
  primaryColour: string;
  secondaryColour: string;
  outlineColour: string;
  backColour: string;
  bold: boolean;
  italic: boolean;
  underline: boolean;
  strikeOut: boolean;
  scaleX: number;
  scaleY: number;
  spacing: number;
  angle: number;
  borderStyle: number;
  outline: number;
  shadow: number;
  /** Alignement façon pavé numérique ASS (1-9). */
  alignment: number;
  marginL: number;
  marginR: number;
  marginV: number;
  encoding: number;
}

export type HistoryField =
  | 'text'
  | 'timing'
  | 'style'
  | 'actor'
  | 'effect'
  | 'layer'
  | 'margins'
  | 'comment'
  | 'merge'
  | 'other';

export interface HistoryEntry {
  id: string;
  timestamp: string; // ISO 8601
  author: string;
  field: HistoryField;
  before: unknown;
  after: unknown;
  note?: string;
}

export interface SubtitleLine {
  id: string;
  /** Numérotation d'affichage (recalculée à l'ordre chronologique). */
  index: number;
  startMs: number;
  endMs: number;
  styleId: string;
  actor: string;
  /** Champ Effect d'ASS (« Karaoke », « Banner;… », « Scroll up;… » ou libre). Facultatif :
   *  absent = vide. Sans virgule (séparateur des champs ASS). */
  effect?: string;
  layer: number;
  marginL: number;
  marginR: number;
  marginV: number;
  /** Texte brut, tags de mise en forme ASS inclus (ex: "{\\i1}texte{\\i0}"). */
  text: string;
  /** Ligne "mise en commentaire" (équivalent Comment: en ASS, exclue du rendu/export effectif). */
  isComment: boolean;
  /** Note de production libre, distincte de isComment — voir §9 du cahier des charges. */
  note?: string;
  history: HistoryEntry[];
}

export interface ScriptInfo {
  title: string;
  playResX: number;
  playResY: number;
  wrapStyle: number;
  scaledBorderAndShadow: boolean;
  /** Clés non modélisées explicitement, préservées telles quelles au parsing/à la sérialisation. */
  rawExtra: Record<string, string>;
}

/** Police intégrée au sous-titre (section [Fonts] de l'ASS, encodage UU propre à l'ASS). */
export interface AssAttachment {
  /** Nom du fichier tel qu'écrit (« MaPolice_0.ttf »). */
  name: string;
  /** Données encodées, lignes séparées par « \n », telles qu'écrites dans le fichier. */
  data: string;
}

export interface SubtitleProject {
  id: string;
  /** Jeton non devinable utilisé dans l'URL de partage privé. */
  shareToken: string;
  name: string;
  frameRate: FrameRate;
  defaultTimeUnit: TimeUnit;
  cpsSettings: CpsSettings;
  scriptInfo: ScriptInfo;
  styles: SubtitleStyle[];
  lines: SubtitleLine[];
  /** Polices intégrées au sous-titre ([Fonts]) ; absentes si aucune. */
  fonts?: AssAttachment[];
  videoUrl?: string;
  createdAt: string;
  updatedAt: string;
}

// 'txt' (Ajouté 30/09/2026, §5.2, sur demande : « exporter un fichier txt avec seulement le
// texte de chaque ligne sous-titres ») : EXPORT UNIQUEMENT — `detectFormatFromFilename`
// (packages/subtitle-formats/src/index.ts) ne reconnaît volontairement pas l'extension .txt à
// l'import (un fichier texte brut n'a ni minutage ni découpage en lignes de sous-titrage fiable),
// donc ce format n'apparaît que dans le sous-menu Fichier > Exporter (AppHeader.tsx) — voir
// `serializeTxt`, packages/subtitle-formats/src/txt.ts.
export type SubtitleFormat = 'ass' | 'srt' | 'vtt' | 'xml' | 'ttml2' | 'txt';

/** Fournisseur d'API IA pour la traduction (§5.16 "Traduction IA", Ajoute 14/09/2026, sur
 * demande) — un seul fournisseur actif a la fois par compte (voir AiSettingsModal, menu
 * Compte). Liste alignee sur le script Python de reference fourni par l'utilisateur, sans
 * Ollama (pas de cle API, incompatible avec le formulaire "cle + modele" demande). */
export type AiProvider = 'openai' | 'claude' | 'deepseek' | 'openrouter' | 'mistral';

/** Parametrage IA d'un compte, tel que renvoye au client (§5.16) — JAMAIS la cle API en
 * clair, voir `apiKeySet` (meme logique que `nextcloudClientSecretSet`, §9). */
export interface AiSettings {
  provider: AiProvider | null;
  model: string | null;
  apiKeySet: boolean;
}
