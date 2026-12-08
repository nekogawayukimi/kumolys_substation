/**
 * OCR des sous-titres incrustés (reprise de VideOCR, github.com/timminator/VideOCR, MIT) :
 * types partagés entre l'interface et le processus principal, langues et réglages par défaut.
 */

/**
 * Langues de PaddleOCR proposées par VideOCR : code PaddleOCR → code BCP 47, qui sert à
 * afficher le nom dans la langue de l'interface (Intl.DisplayNames).
 */
export const OCR_LANGUAGES: Record<string, string> = {
  abq: 'abq',
  ady: 'ady',
  af: 'af',
  ang: 'anp',
  ar: 'ar',
  ava: 'av',
  az: 'az',
  bal: 'bal',
  ba: 'ba',
  eu: 'eu',
  be: 'be',
  bho: 'bho',
  bh: 'bh',
  bs: 'bs',
  bg: 'bg',
  bua: 'bua',
  ca: 'ca',
  che: 'ce',
  ch: 'zh-Hans',
  chinese_cht: 'zh-Hant',
  cv: 'cv',
  hr: 'hr',
  cs: 'cs',
  da: 'da',
  dar: 'dar',
  nl: 'nl',
  en: 'en',
  et: 'et',
  fi: 'fi',
  fr: 'fr',
  gl: 'gl',
  ka: 'kn',
  german: 'de',
  gom: 'gom',
  el: 'el',
  bgc: 'bgc',
  hi: 'hi',
  hu: 'hu',
  is: 'is',
  id: 'id',
  inh: 'inh',
  ga: 'ga',
  it: 'it',
  japan: 'ja',
  kbd: 'kbd',
  xal: 'xal',
  kaa: 'kaa',
  kk: 'kk',
  kv: 'kv',
  korean: 'ko',
  ku: 'ku',
  ky: 'ky',
  lbe: 'lbe',
  la: 'la',
  lv: 'lv',
  lez: 'lez',
  lt: 'lt',
  lb: 'lb',
  mk: 'mk',
  mah: 'mag',
  mai: 'mai',
  ms: 'ms',
  mt: 'mt',
  mi: 'mi',
  mr: 'mr',
  mhr: 'mhr',
  mo: 'ro-MD',
  mn: 'mn',
  sck: 'sck',
  ne: 'ne',
  new: 'new',
  no: 'no',
  oc: 'oc',
  os: 'os',
  pi: 'pi',
  ps: 'ps',
  fa: 'fa',
  pl: 'pl',
  pt: 'pt',
  qu: 'qu',
  rm: 'rm',
  ro: 'ro',
  ru: 'ru',
  sa: 'sa',
  rs_cyrillic: 'sr-Cyrl',
  rs_latin: 'sr-Latn',
  sd: 'sd',
  sk: 'sk',
  sl: 'sl',
  es: 'es',
  sw: 'sw',
  sv: 'sv',
  tab: 'tab',
  tl: 'fil',
  tg: 'tg',
  ta: 'ta',
  tt: 'tt',
  te: 'te',
  th: 'th',
  tr: 'tr',
  tyv: 'tyv',
  udm: 'udm',
  uk: 'uk',
  ur: 'ur',
  ug: 'ug',
  uz: 'uz',
  vi: 'vi',
  cy: 'cy',
  sah: 'sah',
};

/** Familles de langues de PaddleOCR (lang_dictionaries.py de VideOCR). */
export const PADDLE_LANG_GROUPS = {
  latin: [
    'af',
    'az',
    'bs',
    'cs',
    'cy',
    'da',
    'de',
    'es',
    'et',
    'fr',
    'ga',
    'hr',
    'hu',
    'id',
    'is',
    'it',
    'ku',
    'la',
    'lt',
    'lv',
    'mi',
    'ms',
    'mt',
    'nl',
    'no',
    'oc',
    'pi',
    'pl',
    'pt',
    'ro',
    'rs_latin',
    'sk',
    'sl',
    'sq',
    'sv',
    'sw',
    'tl',
    'tr',
    'uz',
    'vi',
    'french',
    'german',
    'fi',
    'eu',
    'gl',
    'lb',
    'rm',
    'ca',
    'qu',
  ],
  arabic: ['ar', 'fa', 'ug', 'ur', 'ps', 'ku', 'sd', 'bal'],
  eslav: ['ru', 'be', 'uk'],
  cyrillic: [
    'ru',
    'rs_cyrillic',
    'be',
    'bg',
    'uk',
    'mn',
    'abq',
    'ady',
    'kbd',
    'ava',
    'dar',
    'inh',
    'che',
    'lbe',
    'lez',
    'tab',
    'kk',
    'ky',
    'tg',
    'mk',
    'tt',
    'cv',
    'ba',
    'mhr',
    'mo',
    'udm',
    'kv',
    'os',
    'bua',
    'xal',
    'tyv',
    'sah',
    'kaa',
  ],
  devanagari: [
    'hi',
    'mr',
    'ne',
    'bh',
    'mai',
    'ang',
    'bho',
    'mah',
    'sck',
    'new',
    'gom',
    'sa',
    'bgc',
  ],
} as const;

/** Langues dont les mots se lisent de droite à gauche. */
export function isRtl(lang: string): boolean {
  return (PADDLE_LANG_GROUPS.arabic as readonly string[]).includes(lang);
}

/** Langues dont l'option « espaces manquants » (wordninja-enhanced) est disponible. */
export const SPACING_LANGUAGES: Record<string, string> = {
  en: 'en',
  fr: 'fr',
  german: 'de',
  it: 'it',
  es: 'es',
  pt: 'pt',
};

export type TextPosition = 'center' | 'left' | 'right' | 'any';

/** Placement ASS \an1 à \an9 (VideOCR : subtitle_alignment). */
export type Alignment = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;

export interface OcrZone {
  /** Rectangle en pixels de la vidéo. */
  x: number;
  y: number;
  width: number;
  height: number;
  position: TextPosition;
  /** Absent : pas de balise de placement. */
  alignment?: Alignment;
  /** Style ASS des lignes de cette zone (éditeur) ; absent : style choisi pour le résultat. */
  style?: string;
}

export type ZoneMode = 'one' | 'two' | 'full';

/** Réglages avancés : mêmes noms et mêmes valeurs par défaut que la CLI de VideOCR. */
export interface OcrAdvanced {
  framesToSkip: number;
  ssimThreshold: number;
  /** `null` : désactivé. */
  brightnessThreshold: number | null;
  ocrImageMaxWidth: number;
  disableStitching: boolean;
  confThreshold: number;
  useAngleCls: boolean;
  useServerModel: boolean;
  normalizeToSimplifiedChinese: boolean;
  simThreshold: number;
  maxMergeGap: number;
  minSubtitleDuration: number;
  /** Temps calés sur les images (arrondis au centième supérieur, convention Aegisub). */
  snapToFrames: boolean;
  saveOcrImages: boolean;
  /** Jeton du dossier choisi pour les images de contrôle. */
  ocrImagesDir?: string;
}

export const OCR_DEFAULTS: OcrAdvanced = {
  framesToSkip: 1,
  ssimThreshold: 94,
  brightnessThreshold: null,
  ocrImageMaxWidth: 720,
  disableStitching: false,
  confThreshold: 75,
  useAngleCls: false,
  useServerModel: false,
  normalizeToSimplifiedChinese: true,
  simThreshold: 80,
  maxMergeGap: 0.1,
  minSubtitleDuration: 0.2,
  snapToFrames: true,
  saveOcrImages: false,
};

export type OcrAcceleration = 'auto' | 'cpu' | 'dml' | 'coreml' | 'cuda';

export interface OcrJobSpec {
  /** Vidéo : jeton d'un fichier de l'ordinateur ou adresse d'une vidéo d'instance. */
  video:
    { kind: 'local'; token: string; name: string } | { kind: 'url'; url: string; name: string };
  lang: string;
  mode: ZoneMode;
  zones: OcrZone[];
  /** Plage en millisecondes ; `end` absent : jusqu'à la fin. */
  start: number;
  end?: number;
  postProcessing: boolean;
  acceleration: OcrAcceleration;
  advanced: OcrAdvanced;
}

/** Ligne produite. */
export interface OcrLine {
  start: number;
  end: number;
  text: string;
  zone: number;
}

export type OcrStage = 'models' | 'frames' | 'text' | 'done';

export interface OcrProgress {
  stage: OcrStage;
  /** 0 à 1. */
  ratio: number;
  /** Temps vidéo atteint, en millisecondes. */
  position?: number;
  duration?: number;
  framesRead?: number;
  framesKept?: number;
  lines?: number;
  /** Moteur réellement utilisé (dml, coreml, cuda, cpu). */
  backend?: string;
  /** Dernières lignes trouvées (aperçu). */
  preview?: { line: OcrLine; thumbnail?: string }[];
  etaSeconds?: number;
}

export interface OcrModelInfo {
  id: string;
  /** Groupe affiché dans les préférences. */
  group:
    | 'det'
    | 'latin'
    | 'cjk'
    | 'korean'
    | 'cyrillic'
    | 'eslav'
    | 'arabic'
    | 'devanagari'
    | 'other'
    | 'server'
    | 'cls'
    | 'spacing';
  size: number;
  installed: boolean;
}

export interface OcrHardware {
  backends: OcrAcceleration[];
  /** Choix automatique sur cet ordinateur. */
  auto: OcrAcceleration;
  gpuName?: string;
  cores: number;
  runtimeVersion: string;
}
