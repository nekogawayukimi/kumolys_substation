import type {
  MediaSubtitleTrack,
  SubtitleTrackExtension,
  SubtitleTrackFormat,
} from '@kumolys/shared';
import type { RawGrammarMatch } from './ui/lib/grammar';
import type { HostScripts } from './lua/hostScripts';

/**
 * Services que l'hôte de l'éditeur peut lui donner en plus : l'app Kumolys Substation pour
 * ordinateur fournit FFmpeg, Whisper et la traduction IA avec la clé du trousseau. Le bureau
 * Kumolys dans le navigateur n'en fournit aucun : l'éditeur garde alors son fonctionnement du
 * cloud (copie lisible et forme d'onde par le serveur, traduction par l'instance, pas de
 * Whisper).
 */

/** Avancement de la copie de lecture d'un fichier de l'appareil. */
export interface HostCopyProgress {
  progress: number;
  /** Secondes restantes estimées, ou null au début. */
  remaining: number | null;
  /** Noms lisibles des codecs que le lecteur ne lit pas (null : celui-ci est lu). */
  videoCodec: string | null;
  audioCodec: string | null;
  /** Encodeur utilisé pour l'image (« VA-API (carte graphique) »), ou null s'il n'y en a pas. */
  encoder: string | null;
}

export interface HostMedia {
  /**
   * Prépare si besoin une copie lisible d'un fichier de l'appareil. Rend null si le lecteur
   * lit l'original tel quel, sinon l'adresse de la copie une fois prête.
   */
  prepareLocal(
    file: File,
    onProgress: (p: HostCopyProgress) => void,
    signal: AbortSignal,
  ): Promise<{ src: string; type: string } | null>;
  /** Forme d'onde d'un fichier de l'appareil, au format binaire KWF1. */
  peaksLocal(
    file: File,
    onProgress: (ratio: number) => void,
    signal: AbortSignal,
  ): Promise<ArrayBuffer>;
}

export interface HostWhisperModel {
  id: string;
  label: string;
  /** Octets. */
  size: number;
  downloaded: boolean;
  recommended: boolean;
}

export interface HostWhisperInfo {
  models: HostWhisperModel[];
  /** Accélérations possibles sur cet ordinateur (« auto » en premier). */
  accelerations: { id: string; label: string }[];
  /** Accélération choisie dans les préférences. */
  acceleration: string;
}

export type HostWhisperSource =
  | { kind: 'file'; file: File }
  /** Vidéo d'une instance Kumolys (fichier ouvert dans une fenêtre d'instance). */
  | { kind: 'kumolys'; fileId: number; name: string };

export interface HostWhisperRequest {
  source: HostWhisperSource;
  /** Partie à transcrire (millisecondes) ; absente : tout le fichier. */
  range?: { startMs: number; endMs: number };
  model: string;
  /** Code de langue (« fr », « ja »), ou null pour la détection automatique. */
  language: string | null;
  translateToEnglish: boolean;
  acceleration: string;
}

export type HostWhisperEvent =
  | { stage: 'download'; progress: number }
  | { stage: 'extract'; progress: number; durationMs: number }
  | {
      stage: 'transcribe';
      progress: number;
      /** Secondes restantes estimées, ou null. */
      remaining: number | null;
      /** Nom de l'accélération réellement utilisée. */
      acceleration: string;
      /** Langue détectée ou choisie (code). */
      language: string | null;
      count: number;
      /** Dernières lignes reconnues. */
      last: HostWhisperSegment[];
    };

export interface HostWhisperSegment {
  startMs: number;
  endMs: number;
  text: string;
}

export interface HostWhisper {
  info(): Promise<HostWhisperInfo>;
  transcribe(
    request: HostWhisperRequest,
    onEvent: (event: HostWhisperEvent) => void,
    signal: AbortSignal,
  ): Promise<HostWhisperSegment[]>;
}

export interface HostAiSettings {
  /** Fournisseur et modèle utilisés ; null s'il n'y a rien de réglé. */
  provider: string | null;
  model: string | null;
  apiKeySet: boolean;
  /** D'où vient la clé : cet ordinateur (trousseau) ou le compte de l'instance. */
  source: 'local' | 'instance';
}

export interface HostAiRequest {
  text: string;
  targetLanguage: string;
  context: string | null;
  previousContext: string | null;
}

export interface HostAi {
  settings(): Promise<HostAiSettings>;
  /** Texte traduit ; une erreur dont `code` vaut « not_configured » arrête le lot. */
  translate(request: HostAiRequest, signal: AbortSignal): Promise<string>;
  /** Ouvre les réglages de la traduction IA de l'hôte (préférences de l'app). */
  openSettings(): void;
}

/** Vidéo dont on lit le texte incrusté (mêmes sources que Whisper). */
export type HostOcrSource = HostWhisperSource;

export interface HostOcrInfo {
  /** Langues de PaddleOCR (codes de VideOCR) → code BCP 47 pour afficher leur nom. */
  languages: Record<string, string>;
  /** Accélérations possibles sur cet ordinateur (« auto » en premier). */
  accelerations: { id: string; label: string }[];
  acceleration: string;
  /** Modèles déjà téléchargés (identifiants). */
  installed: string[];
  /** Modèles nécessaires pour une langue et des options, avec leur taille en octets. */
  modelsFor(
    lang: string,
    options: { server: boolean; angle: boolean; spacing: boolean },
  ): { id: string; size: number }[];
  /** Langues où l'option « espaces manquants » existe. */
  spacingLanguages: string[];
}

export interface HostOcrVideo {
  /** Taille de l'image affichée (pixels carrés). */
  width: number;
  height: number;
  durationMs: number;
  fps: number;
}

export type HostOcrPosition = 'center' | 'left' | 'right' | 'any';

export interface HostOcrZone {
  x: number;
  y: number;
  width: number;
  height: number;
  position: HostOcrPosition;
  /** \an1 à \an9, absent : aucune balise. */
  alignment?: number;
}

/** Réglages avancés : ceux de VideOCR, mêmes valeurs par défaut. */
export interface HostOcrAdvanced {
  framesToSkip: number;
  ssimThreshold: number;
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
  snapToFrames: boolean;
  saveOcrImages: boolean;
  /** Dossier choisi pour les images de contrôle (jeton de l'hôte). */
  ocrImagesDir?: string;
}

export interface HostOcrRequest {
  source: HostOcrSource;
  lang: string;
  mode: 'one' | 'two' | 'full';
  zones: HostOcrZone[];
  startMs: number;
  endMs?: number;
  postProcessing: boolean;
  acceleration: string;
  advanced: HostOcrAdvanced;
}

export interface HostOcrLine {
  startMs: number;
  endMs: number;
  text: string;
  zone: number;
}

export interface HostOcrProgress {
  stage: 'models' | 'frames' | 'text' | 'done';
  ratio: number;
  positionMs?: number;
  durationMs?: number;
  framesRead?: number;
  framesKept?: number;
  /** Lignes trouvées jusqu'ici. */
  lines?: number;
  /** Accélération réellement utilisée. */
  backend?: string;
  etaSeconds?: number;
  preview?: { startMs: number; text: string; zone: number; thumbnail?: string }[];
}

export interface HostOcr {
  info(): Promise<HostOcrInfo>;
  probe(source: HostOcrSource): Promise<HostOcrVideo>;
  /** Image de la vidéo à cet instant (adresse affichable). */
  frame(source: HostOcrSource, timeMs: number): Promise<string>;
  run(
    request: HostOcrRequest,
    onProgress: (p: HostOcrProgress) => void,
    signal: AbortSignal,
  ): Promise<HostOcrLine[]>;
  /** Écrit un nouveau fichier à côté de la vidéo (sans en écraser un) ; rend son nom. */
  saveBeside(source: HostOcrSource, extension: 'ass' | 'srt', text: string): Promise<string>;
  /** Boîte « Choisir un dossier » ; rend un jeton et un nom affichable, ou null. */
  chooseFolder(): Promise<{ token: string; label: string } | null>;
  /** Empêche la mise en veille pendant un travail (renvoie de quoi la rétablir). */
  keepAwake(): () => void;
  /** Met l'ordinateur en veille (fin de la file d'attente). */
  sleep(): void;
  openSettings(): void;
  /**
   * Lit le texte d'images déjà découpées (sous-titres PGS) : une réponse par image, avec la
   * confiance moyenne (0 à 1). Absent : version de l'app sans cette fonction.
   */
  recognize?(
    request: HostOcrImagesRequest,
    onProgress: (done: number, total: number) => void,
    signal: AbortSignal,
  ): Promise<HostOcrImageText[]>;
}

export interface HostOcrImagesRequest {
  /** Code de langue de PaddleOCR (voir `HostOcrInfo.languages`). */
  lang: string;
  acceleration: string;
  /** Images RGBA opaques (texte sombre sur fond clair). */
  images: { width: number; height: number; rgba: Uint8Array }[];
}

export interface HostOcrImageText {
  text: string;
  confidence: number;
}

/**
 * Pistes de sous-titres des vidéos de l'ordinateur et dossiers de l'ordinateur (app pour
 * ordinateur) : FFmpeg de l'app, fichiers désignés par un jeton, jamais par un chemin.
 */
export interface HostTracks {
  list(file: File): Promise<{ durationMs: number; tracks: MediaSubtitleTrack[] }>;
  extract(
    file: File,
    index: number,
    format: SubtitleTrackFormat,
  ): Promise<{ data: Uint8Array; extension: SubtitleTrackExtension }>;
  /** Désigne un fichier de l'ordinateur pour une autre fenêtre de l'app. */
  share(file: File): Promise<string>;
  /** Fichier désigné par `share`, utilisable comme un fichier choisi. */
  fileFor(id: string, name: string): File;
  /** Boîte « Choisir un dossier » (au départ : celui de `near` s'il est donné). */
  chooseFolder(near?: File): Promise<{ token: string; label: string } | null>;
  /** Dossier de `file` (sans boîte), ou null s'il n'est pas sur l'ordinateur. */
  folderOf(file: File): Promise<{ token: string; label: string } | null>;
  /** Écrit un fichier dans le dossier ; rend le nom réellement écrit. */
  write(
    folder: string,
    name: string,
    data: Uint8Array,
    conflict: 'rename' | 'replace',
  ): Promise<string>;
  showFolder(folder: string): void;
  /** Ouvre un sous-titre dans une nouvelle fenêtre de l'app (document sans nom de fichier). */
  openDocument(name: string, text: string): void;
}

/** Police installée sur l'ordinateur (app pour ordinateur). */
export interface HostLocalFont {
  /** Identifiant opaque donné par l'hôte (chemin et index dans la collection). */
  key: string;
  family: string;
  fullName: string;
  postscriptName: string;
  weight: number;
  italic: boolean;
}

/** Polices de l'ordinateur (Kumolys Fonts, app pour ordinateur seulement). */
export interface HostFonts {
  list(): Promise<HostLocalFont[]>;
  read(key: string): Promise<Uint8Array>;
  /** Réglage « Si une police existe à deux endroits : préférer celle de l'ordinateur ». */
  preferLocal(): boolean;
  /** Sources utilisées (Préférences › Polices) : jointes au script, Kumolys, fournies. */
  sources(): { attached: boolean; cloud: boolean; builtin: boolean };
  /**
   * Boîte « Choisir un dossier » puis écrit les fichiers dedans, ou dans une archive
   * `zipName` s'il est donné ; rend le chemin affichable, ou null si annulé.
   */
  saveFiles(
    files: { name: string; data: Uint8Array }[],
    zipName: string | null,
  ): Promise<string | null>;
  /** Préférences › Polices. */
  openSettings(): void;
}

/** Correcteur (LanguageTool) de l'app pour ordinateur, hors ligne. */
export interface HostGrammar {
  check(
    request: {
      language: string;
      texts: string[];
      picky: boolean;
      disabledRules: string[];
    },
    signal?: AbortSignal,
  ): Promise<{
    engine: 'languagetool' | 'hunspell' | 'none';
    results: RawGrammarMatch[][];
  }>;
}

/**
 * Médias à côté d'un sous-titre de l'ordinateur (section projet des .ass), app pour ordinateur
 * seulement : le fichier ouvert est désigné par son `fileId` local.
 */
export interface HostProjectFiles {
  /**
   * Fichier `relative` (chemin relatif au sous-titre, ou absolu) s'il existe : un `File` que
   * l'app sait lire, copier et analyser comme un fichier choisi. `searchedIn` : le dossier où il
   * a été cherché, pour le message « Vidéo introuvable ».
   */
  openBeside(
    fileId: number,
    relative: string,
  ): Promise<{ file: File | null; searchedIn: string | null }>;
  /** Chemin de `file` relatif au sous-titre (null : sous-titre pas encore enregistré). */
  relativePath(fileId: number, file: File): Promise<string | null>;
}

// Scripts Lua de l'ordinateur (Substation bureau, SubLime) : voir lua/hostScripts.ts.
export type { HostScripts } from './lua/hostScripts';

export interface SubstationHostServices {
  /** Correcteur local (app pour ordinateur) ; absent : celui de l'instance. */
  grammar?: HostGrammar;
  /** Vidéo et audio relatifs aux sous-titres de l'ordinateur (section projet des .ass). */
  project?: HostProjectFiles;
  /** Polices de l'ordinateur, app pour ordinateur seulement. */
  fonts?: HostFonts;
  media?: HostMedia;
  whisper?: HostWhisper;
  ai?: HostAi;
  /** OCR des sous-titres incrustés (reprise de VideOCR), app pour ordinateur seulement. */
  ocr?: HostOcr;
  /** Pistes de sous-titres des vidéos de l'ordinateur et dossiers de l'ordinateur. */
  tracks?: HostTracks;
  /** Scripts Lua de l'ordinateur ; absent : scripts liés au compte (cloud). */
  scripts?: HostScripts;
}

let services: SubstationHostServices = {};

/** Appelé une fois par l'hôte, avant d'afficher l'éditeur. */
export function setSubstationHost(next: SubstationHostServices): void {
  services = next;
}

export function substationHost(): SubstationHostServices {
  return services;
}
