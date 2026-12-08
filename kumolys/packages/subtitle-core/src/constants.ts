import type { CpsSettings, SubtitleStyle } from './types.js';

/**
 * Valeurs par défaut du calcul CPS. `ignoreWhitespace`/`ignorePunctuation` sont
 * alignés sur les réglages par défaut d'Aegisub (voir default_config.json
 * d'Aegisub : "Ignore Whitespace": true, "Ignore Punctuation": true — note :
 * une note précédente de ce fichier affirmait à tort qu'Aegisub désactivait ce
 * réglage par défaut, corrigé le 12/09/2026 après vérification sur les sources
 * d'Aegisub). `maxCharsPerLine`/`cpsWarningThreshold`/`cpsErrorThreshold`
 * restent aux valeurs 42/17/19 explicitement choisies par l'utilisateur
 * (décision du 12/09/2026), qui diffèrent des valeurs par défaut d'Aegisub
 * (respectivement 40/15/30).
 */
export const DEFAULT_CPS_SETTINGS: CpsSettings = {
  maxCharsPerLine: 42,
  cpsWarningThreshold: 17,
  cpsErrorThreshold: 19,
  ignoreWhitespace: true,
  ignorePunctuation: true,
};

/** Injecté comme commentaire d'en-tête dans chaque fichier exporté (formats le permettant). */
export const EXPORT_HEADER_COMMENT = 'Généré par Substation (Kumolys) - Édition Himawari';

/**
 * Styles intégrés d'office à chaque nouveau projet (Décidé 12/09/2026).
 * Reprend les deux styles fournis par l'utilisateur (Default, TiretsDefault),
 * équivalents aux lignes `Style:` suivantes en ASS :
 *
 *   Style: Default,Kozuka Gothic Pr6N H,70,&H00FFFFFF,&H000000FF,&H00444444,&H00000000,-1,0,0,0,100,100,0.5,0,1,4.5,0,2,6,6,75,1
 *   Style: TiretsDefault,Kozuka Gothic Pr6N H,70,&H00FFFFFF,&H000000FF,&H00444444,&H00FFFFFF,-1,0,0,0,100,100,0.5,0,1,4.5,0,1,650,6,75,1
 */
/**
 * Tailles de modèle Whisper standard (§5.16/§10, whisper.cpp — inférence locale, Basculé
 * 15/09/2026) — liste canonique PARTAGÉE entre le client (filtrage du sélecteur de
 * WhisperModal.tsx selon les réglages admin) et le serveur (validation de la taille demandée
 * dans `whisper:run`, `apps/server/src/socket.ts`, en plus de `resolveModelPath` qui valide
 * déjà le FORMAT d'une taille arbitraire — ceci valide qu'elle fait partie des tailles
 * standard proposées, distinctement d'une variante en saisie libre). Chaque taille correspond
 * à un fichier `ggml-<taille>.bin` attendu dans `WHISPER_MODELS_DIR` (voir
 * docs/DEPLOIEMENT.md) — à télécharger manuellement par un administrateur.
 */
export const WHISPER_MODEL_SIZES = ['tiny', 'base', 'small', 'medium', 'large-v3'] as const;

export const DEFAULT_PROJECT_STYLES: SubtitleStyle[] = [
  {
    id: 'Default',
    name: 'Default',
    fontName: 'Kozuka Gothic Pr6N H',
    fontSize: 70,
    primaryColour: '&H00FFFFFF',
    secondaryColour: '&H000000FF',
    outlineColour: '&H00444444',
    backColour: '&H00000000',
    bold: true,
    italic: false,
    underline: false,
    strikeOut: false,
    scaleX: 100,
    scaleY: 100,
    spacing: 0.5,
    angle: 0,
    borderStyle: 1,
    outline: 4.5,
    shadow: 0,
    alignment: 2,
    marginL: 6,
    marginR: 6,
    marginV: 75,
    encoding: 1,
  },
  {
    id: 'TiretsDefault',
    name: 'TiretsDefault',
    fontName: 'Kozuka Gothic Pr6N H',
    fontSize: 70,
    primaryColour: '&H00FFFFFF',
    secondaryColour: '&H000000FF',
    outlineColour: '&H00444444',
    backColour: '&H00FFFFFF',
    bold: true,
    italic: false,
    underline: false,
    strikeOut: false,
    scaleX: 100,
    scaleY: 100,
    spacing: 0.5,
    angle: 0,
    borderStyle: 1,
    outline: 4.5,
    shadow: 0,
    alignment: 1,
    marginL: 650,
    marginR: 6,
    marginV: 75,
    encoding: 1,
  },
];
