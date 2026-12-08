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

export interface SubstationHostServices {
  media?: HostMedia;
  whisper?: HostWhisper;
  ai?: HostAi;
}

let services: SubstationHostServices = {};

/** Appelé une fois par l'hôte, avant d'afficher l'éditeur. */
export function setSubstationHost(next: SubstationHostServices): void {
  services = next;
}

export function substationHost(): SubstationHostServices {
  return services;
}
