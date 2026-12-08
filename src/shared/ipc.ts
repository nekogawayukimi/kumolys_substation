/**
 * Pont entre l'interface et le processus principal : une liste fermée de fonctions
 * (cahier des charges, « Sécurité »). Un fichier n'est lu ou écrit que s'il a été choisi par
 * la personne : l'interface ne manipule qu'un jeton, jamais un chemin.
 */

/** Formats ouverts par l'app (cahier des charges, « Formats de sous-titres »). */
export const SUBTITLE_EXTENSIONS = ['ass', 'ssa', 'srt', 'vtt', 'ttml', 'ttml2', 'xml'] as const;

export interface OpenedFile {
  /** Jeton du fichier choisi, valable jusqu'à la fermeture de l'app. */
  token: string;
  name: string;
  text: string;
  /** Encodage détecté à la lecture (réutilisé à l'enregistrement). */
  encoding: 'utf-8' | 'utf-8-bom' | 'utf-16le' | 'utf-16be';
}

export interface SavedFile {
  token: string;
  name: string;
}

export interface AppInfo {
  version: string;
  platform: 'darwin' | 'win32' | 'linux' | string;
  arch: string;
}

/** Commandes des menus natifs transmises à l'interface. */
export type MenuCommand =
  | 'new'
  | 'open'
  | 'save'
  | 'save-as'
  | 'close'
  | 'undo'
  | 'redo'
  | 'find'
  | 'replace'
  | 'shortcuts'
  | 'layout-classique'
  | 'layout-calage'
  | 'layout-positionnement'
  | 'layout-relecture'
  | 'panel-ass';

export interface DesktopBridge {
  info(): Promise<AppInfo>;
  /** Boîte « Ouvrir » du système ; `null` si la personne annule. */
  openFile(): Promise<OpenedFile | null>;
  /** Ouvre un fichier passé à l'app (double-clic, glisser sur l'icône). */
  takePendingFile(): Promise<OpenedFile | null>;
  saveFile(token: string, text: string): Promise<void>;
  /** Boîte « Enregistrer sous » ; `null` si la personne annule. */
  saveFileAs(suggestedName: string, text: string): Promise<SavedFile | null>;
  /** Titre et état « modifié » de la fenêtre (point rouge sous macOS). */
  setDocumentState(title: string, edited: boolean): void;
  onMenu(listener: (command: MenuCommand) => void): () => void;
  /** Fichier ouvert pendant que l'app tourne (double-clic dans le système). */
  onOpenFile(listener: (file: OpenedFile) => void): () => void;
}

export const IPC = {
  info: 'app:info',
  open: 'file:open',
  pending: 'file:pending',
  save: 'file:save',
  saveAs: 'file:save-as',
  documentState: 'window:document-state',
  menu: 'menu:command',
  openFile: 'file:opened',
} as const;
