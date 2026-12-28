import type { OcrAdvanced, OcrLine, OcrModelInfo, OcrProgress, OcrZone, ZoneMode } from './ocr';
import type {
  MediaSubtitleTrack,
  SubtitleTrackExtension,
  SubtitleTrackFormat,
} from '@kumolys/shared';

/**
 * Outils de l'app (FFmpeg, Whisper, traduction IA) : types partagés entre le processus
 * principal, le pont et l'interface. Un fichier de l'ordinateur n'est désigné que par un
 * `File` choisi par la personne : le pont en tire le chemin, l'interface ne le voit jamais.
 */

export interface EncoderInfo {
  name: string;
  kind: 'gpu' | 'cpu';
}

export interface CopyProgressInfo {
  progress: number;
  remaining: number | null;
  videoCodec: string | null;
  audioCodec: string | null;
  encoder: EncoderInfo | null;
}

export interface PlayerCaps {
  video: string[];
  audio: string[];
  video10?: string[];
}

export interface WhisperModelInfo {
  id: string;
  label: string;
  size: number;
  downloaded: boolean;
  recommended: boolean;
  custom: boolean;
  /** Mémoire conseillée (octets), absente pour un modèle du disque. */
  memory?: number;
}

export interface WhisperStatus {
  /** whisper.cpp livré avec l'app. */
  available: boolean;
  version: string | null;
  models: WhisperModelInfo[];
  /** Accélérations livrées (metal, cuda, vulkan, cpu). */
  accelerations: string[];
  /** Choix des préférences (« auto » ou une accélération). */
  acceleration: string;
  /** Accélération retenue pour « Automatique ». */
  auto: string | null;
  gpuName: string | null;
  cores: number;
  /** Octets utilisés par les modèles téléchargés. */
  modelsSize: number;
}

export type WhisperSourceInput =
  { kind: 'file'; file: File } | { kind: 'kumolys'; fileId: number; name: string };

export interface WhisperInput {
  source: WhisperSourceInput;
  range?: { startMs: number; endMs: number };
  model: string;
  language: string | null;
  translateToEnglish: boolean;
  acceleration: string;
}

export interface WhisperSegmentInfo {
  startMs: number;
  endMs: number;
  text: string;
}

export type WhisperEventInfo =
  | { stage: 'download'; progress: number }
  | { stage: 'extract'; progress: number; durationMs: number }
  | {
      stage: 'transcribe';
      progress: number;
      remaining: number | null;
      acceleration: string;
      language: string | null;
      count: number;
      last: WhisperSegmentInfo[];
    };

export interface MediaStatus {
  available: boolean;
  version: string | null;
  /** FFmpeg compilé sous GPL (celui du système en développement, jamais celui livré). */
  gpl: boolean;
  encoders: EncoderInfo[];
  /** Choix des préférences (« auto » ou un encodeur). */
  encoder: string;
  /** Encodeur retenu pour « Automatique ». */
  auto: EncoderInfo | null;
  cacheLimit: number;
  cacheLimits: number[];
  usage: { copies: number; peaks: number; models: number; total: number };
}

/** OCR des sous-titres incrustés (reprise de VideOCR). */
export interface OcrStatus {
  /** FFmpeg et ffprobe trouvés. */
  available: boolean;
  /** Version d'ONNX Runtime livrée. */
  runtime: string;
  /** Accélérations possibles ici (dml, coreml, cpu). */
  accelerations: string[];
  /** Choix des préférences (« auto » ou une accélération). */
  acceleration: string;
  /** Accélération retenue pour « Automatique ». */
  auto: string;
  gpuName: string | null;
  cores: number;
  models: OcrModelInfo[];
  /** Octets utilisés par les modèles téléchargés. */
  modelsSize: number;
}

export type OcrSourceInput = WhisperSourceInput;

export interface OcrVideoInfo {
  /** Taille de l'image en pixels carrés. */
  width: number;
  height: number;
  durationMs: number;
  fps: number;
}

export interface OcrRunInput {
  source: OcrSourceInput;
  lang: string;
  mode: ZoneMode;
  zones: OcrZone[];
  startMs: number;
  endMs?: number;
  postProcessing: boolean;
  acceleration: string;
  advanced: OcrAdvanced;
}

export const AI_PROVIDER_IDS = ['openai', 'claude', 'deepseek', 'openrouter', 'mistral'] as const;

export interface AiStatus {
  provider: string | null;
  model: string | null;
  keySet: boolean;
  /** Quatre derniers caractères de la clé, pour la reconnaître. */
  keyEnd: string | null;
  /** Trousseau du système utilisable. */
  keychain: boolean;
  /** Nom du trousseau (Secret Service de GNOME, Trousseau macOS…). */
  keychainName: string;
  keySource: 'instance' | 'local';
}

export interface AiInput {
  text: string;
  targetLanguage: string;
  context: string | null;
  previousContext: string | null;
}

/**
 * Arrêt d'une tâche : un `AbortSignal` ne traverse pas le pont (contextBridge), l'interface
 * reçoit donc une fonction d'arrêt à appeler.
 */
export type OnAbort = (cancel: () => void) => void;

export interface OcrImagesInput {
  lang: string;
  acceleration: string;
  images: { width: number; height: number; rgba: Uint8Array }[];
}

export type PreferencesSection =
  | 'general'
  | 'instances'
  | 'fonts'
  | 'project'
  | 'lines'
  | 'video'
  | 'whisper'
  | 'ocr'
  | 'ai'
  | 'grammar'
  | 'scripts'
  | 'updates';

export interface ToolsBridge {
  mediaStatus(): Promise<MediaStatus>;
  /** Copie lisible si besoin : adresse servie par l'app, ou null si l'original se lit. */
  mediaPrepare(
    file: File,
    caps: PlayerCaps,
    onProgress: (p: CopyProgressInfo) => void,
    onAbort: OnAbort,
  ): Promise<{ src: string; type: string } | null>;
  mediaPeaks(
    file: File,
    onProgress: (ratio: number) => void,
    onAbort: OnAbort,
  ): Promise<ArrayBuffer>;
  setMediaPrefs(prefs: { encoder?: string; cacheLimit?: number }): Promise<void>;
  clearCache(): Promise<void>;
  openCacheFolder(): void;

  whisperStatus(): Promise<WhisperStatus>;
  whisperTranscribe(
    input: WhisperInput,
    onEvent: (e: WhisperEventInfo) => void,
    onAbort: OnAbort,
  ): Promise<WhisperSegmentInfo[]>;
  whisperDownload(id: string, onProgress: (ratio: number) => void, onAbort: OnAbort): Promise<void>;
  whisperRemove(id: string): Promise<void>;
  /** Boîte « Ouvrir » pour un modèle GGML du disque (non copié). */
  whisperAddModel(): Promise<void>;
  setWhisperAcceleration(id: string): Promise<void>;

  /** OCR livré sur cette plateforme (pas sur Android pour le moment). */
  readonly ocrSupported: boolean;
  ocrStatus(): Promise<OcrStatus>;
  ocrProbe(source: OcrSourceInput): Promise<OcrVideoInfo>;
  /** Image de la vidéo à cet instant, en adresse data: (JPEG). */
  ocrFrame(source: OcrSourceInput, timeMs: number): Promise<string>;
  ocrRun(
    input: OcrRunInput,
    onProgress: (p: OcrProgress) => void,
    onAbort: OnAbort,
  ): Promise<OcrLine[]>;
  ocrDownload(id: string, onProgress: (ratio: number) => void, onAbort: OnAbort): Promise<void>;
  ocrRemove(id: string): Promise<void>;
  setOcrAcceleration(id: string): Promise<void>;
  /** Écrit un nouveau fichier à côté d'une vidéo de l'ordinateur ; rend son nom. */
  ocrSaveBeside(video: File, extension: 'ass' | 'srt', text: string): Promise<string>;
  /** Boîte « Choisir un dossier » (images de contrôle) : jeton et nom affichable. */
  ocrChooseFolder(): Promise<{ token: string; label: string } | null>;
  /** Empêche la mise en veille ; rend l'identifiant à passer à `ocrRelease`. */
  ocrKeepAwake(): Promise<number>;
  ocrRelease(id: number): void;
  /** Met l'ordinateur en veille (fin de la file d'attente). */
  ocrSleep(): void;
  /**
   * Lit le texte d'images de sous-titres (PGS) : une ligne de texte par ligne de l'image,
   * avec la confiance moyenne. Images RGBA, texte sombre sur fond clair.
   */
  ocrImages(
    input: OcrImagesInput,
    onProgress: (done: number) => void,
    onAbort: OnAbort,
  ): Promise<{ text: string; confidence: number }[]>;

  /** Pistes de sous-titres d'une vidéo de l'ordinateur (ffprobe de l'app). */
  tracksList(file: File): Promise<{ durationMs: number; tracks: MediaSubtitleTrack[] }>;
  /** Une piste extraite par FFmpeg (format d'origine, .ass, .srt ou .sup). */
  tracksExtract(
    file: File,
    index: number,
    format: SubtitleTrackFormat,
  ): Promise<{ data: Uint8Array; extension: SubtitleTrackExtension }>;
  /** Identifiant d'un fichier de l'ordinateur, valable pour les autres fenêtres de l'app. */
  tracksShare(file: File): Promise<string>;
  /** Boîte « Choisir un dossier » (au départ : celui de `near`). */
  tracksChooseFolder(near?: File): Promise<{ token: string; label: string } | null>;
  /** Dossier d'un fichier de l'ordinateur, sans boîte. */
  tracksFolderOf(file: File): Promise<{ token: string; label: string } | null>;
  /** Écrit un fichier dans un dossier choisi ; rend le nom écrit. */
  tracksWrite(
    folder: string,
    name: string,
    data: Uint8Array,
    conflict: 'rename' | 'replace',
  ): Promise<string>;
  tracksShowFolder(folder: string): void;

  aiStatus(): Promise<AiStatus>;
  setAiPrefs(prefs: {
    provider?: string | null;
    model?: string | null;
    keySource?: 'instance' | 'local';
  }): Promise<void>;
  setAiKey(key: string): Promise<void>;
  clearAiKey(): Promise<void>;
  /** Courte traduction d'essai ; rend le texte traduit. */
  testAiKey(): Promise<string>;
  aiTranslate(input: AiInput, onAbort: OnAbort): Promise<string>;

  openPreferences(section?: PreferencesSection): void;
  onToolsChange(listener: () => void): () => void;
}

export const TOOLS_IPC = {
  mediaStatus: 'tools:media-status',
  mediaPrepare: 'tools:media-prepare',
  mediaPeaks: 'tools:media-peaks',
  mediaPrefs: 'tools:media-prefs',
  clearCache: 'tools:clear-cache',
  openCache: 'tools:open-cache',
  whisperStatus: 'tools:whisper-status',
  whisperTranscribe: 'tools:whisper-transcribe',
  whisperDownload: 'tools:whisper-download',
  whisperRemove: 'tools:whisper-remove',
  whisperAdd: 'tools:whisper-add',
  whisperAccel: 'tools:whisper-accel',
  ocrStatus: 'tools:ocr-status',
  ocrProbe: 'tools:ocr-probe',
  ocrFrame: 'tools:ocr-frame',
  ocrRun: 'tools:ocr-run',
  ocrDownload: 'tools:ocr-download',
  ocrRemove: 'tools:ocr-remove',
  ocrAccel: 'tools:ocr-accel',
  ocrSave: 'tools:ocr-save',
  ocrFolder: 'tools:ocr-folder',
  ocrAwake: 'tools:ocr-awake',
  ocrRelease: 'tools:ocr-release',
  ocrSleep: 'tools:ocr-sleep',
  ocrImages: 'tools:ocr-images',
  tracksList: 'tools:tracks-list',
  tracksExtract: 'tools:tracks-extract',
  tracksShare: 'tools:tracks-share',
  tracksFolder: 'tools:tracks-folder',
  tracksFolderOf: 'tools:tracks-folder-of',
  tracksWrite: 'tools:tracks-write',
  tracksShow: 'tools:tracks-show',
  aiStatus: 'tools:ai-status',
  aiPrefs: 'tools:ai-prefs',
  aiKey: 'tools:ai-key',
  aiClear: 'tools:ai-clear',
  aiTest: 'tools:ai-test',
  aiTranslate: 'tools:ai-translate',
  preferences: 'tools:preferences',
  /** Avancement d'une tâche : (identifiant, valeur). */
  progress: 'tools:progress',
  /** Arrêt d'une tâche : (identifiant). */
  cancel: 'tools:cancel',
  changed: 'tools:changed',
} as const;
