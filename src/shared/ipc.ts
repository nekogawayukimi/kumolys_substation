import type { FontsBridge } from './fonts';
import type { ScriptsBridge } from './scripts';
import type { GrammarCheckInput, GrammarCheckOutput, GrammarPrefs, GrammarStatus } from './grammar';
import type { PreferencesSection, ToolsBridge } from './tools';

/**
 * Pont entre l'interface et le processus principal : une liste fermée de fonctions
 * (cahier des charges, « Sécurité »). Un fichier n'est lu ou écrit que s'il a été choisi par
 * la personne : l'interface ne manipule qu'un jeton, jamais un chemin.
 */

/** Formats ouverts par l'app (cahier des charges, « Formats de sous-titres »). */
export const SUBTITLE_EXTENSIONS = [
  'ass',
  'ssa',
  'srt',
  'vtt',
  'ttml',
  'ttml2',
  'dfxp',
  'xml',
] as const;

export interface OpenedFile {
  /** Jeton du fichier choisi, valable jusqu'à la fermeture de l'app. */
  token: string;
  name: string;
  text: string;
  /** Encodage détecté à la lecture (réutilisé à l'enregistrement). */
  encoding: 'utf-8' | 'utf-8-bom' | 'utf-16le' | 'utf-16be';
  /** Rouvert depuis une copie de secours : modifications pas encore enregistrées. */
  recovered?: boolean;
  /**
   * Vidéo ou .sup choisi avec « Ouvrir… » : la fenêtre montre un nouveau sous-titre vide et
   * l'éditeur ouvre les pistes de la vidéo (ou lit le PGS). `id` : fichier partagé (hostFiles).
   */
  trackSource?: { id: string; name: string };
}

export interface SavedFile {
  token: string;
  name: string;
}

export interface AppInfo {
  version: string;
  platform: 'darwin' | 'win32' | 'linux' | string;
  arch: string;
  /** Nom de la session de l'ordinateur (repli du nom affiché, sans instance connectée). */
  userName?: string;
}

/**
 * Fonction de la page appelée par le processus principal (executeJavaScript avec geste de
 * l'utilisateur) quand on choisit une entrée d'un menu de l'éditeur.
 */
export const EDITOR_MENU_HOOK = '__kumolysEditorMenu';

/** Entrée d'un menu de l'éditeur, rangée dans la barre de menus du système. */
export interface EditorMenuItem {
  /** Identifiant renvoyé à l'éditeur quand on la choisit (chemin « 0.3.1 »). */
  id: string;
  label: string;
  disabled?: boolean;
  checked?: boolean;
  separator?: boolean;
  submenu?: EditorMenuItem[];
}

/**
 * Menus de l'éditeur (Fichier, Édition, Affichage, Vidéo/Audio, Boîte à outils) : `slot` dit
 * à quel menu du système ils se joignent, « save » juste sous « Enregistrer sous… » (Exporter),
 * « extra » pour un menu ajouté avant Fenêtre.
 */
export interface EditorMenu {
  slot: 'save' | 'file' | 'edit' | 'view' | 'extra';
  label: string;
  items: EditorMenuItem[];
}

/** Commandes des menus natifs transmises à l'interface. */
export type MenuCommand =
  | 'new'
  | 'open'
  | 'save'
  | 'save-as'
  | 'open-kumolys'
  | 'save-to-kumolys'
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
  | 'panel-ass'
  /** Enregistrer puis fermer la fenêtre (dialogue de fermeture). */
  | 'save-and-close'
  /** Fenêtre des préférences : afficher cette section. */
  | `prefs-${PreferencesSection}`;

export type LicenceStatus = 'none' | 'ok' | 'expired' | 'clock';

/** Règle des 6 mois (cahier des charges, « Connexion à une instance »). */
export interface LicenceInfo {
  status: LicenceStatus;
  /** Échéance, en millisecondes depuis 1970. */
  deadline?: number;
  daysLeft?: number;
}

export type ProbeResult =
  | { kind: 'ok'; origin: string; version: string }
  | { kind: 'untrusted'; origin: string; host: string; fingerprint: string };

export interface InstanceSummary {
  origin: string;
  /** Nom affiché (km.oyu.li). */
  host: string;
  version: string;
  userName?: string;
  /** Compte sur l'instance et version de sa photo de profil. */
  userId?: number;
  avatarVersion?: string | null;
  connected: boolean;
  revoked: boolean;
  attestedAt?: number;
  lastContact?: number;
  /** Dernière tentative de contact échouée (instance injoignable). */
  unreachable?: boolean;
}

/** Fichier d'une instance, comme le bureau Kumolys le désigne. */
export interface InstanceFile {
  space: string;
  path: string;
  name: string;
}

export interface RecentEntry {
  id: string;
  name: string;
  /** Dossier (ordinateur) ou instance › espace. */
  where: string;
  /** Instance d'origine ; absent pour un fichier de l'ordinateur. */
  host?: string;
  at: number;
}

/** Ce que la fenêtre affiche : accueil, fichier de l'ordinateur ou fichier d'une instance. */
export interface WindowContext {
  kind: 'home' | 'local' | 'instance' | 'preferences';
  /** Fenêtre des préférences : section à afficher. */
  section?: PreferencesSection;
  /** Fenêtre ouverte pour un nouveau fichier d'après ce modèle. */
  template?: string;
  origin?: string;
  file?: InstanceFile;
  userName?: string;
}

/** Préférences › Mises à jour. */
export interface UpdatePrefs {
  /** Rechercher au démarrage puis toutes les 24 h. */
  auto: boolean;
  /** Télécharger en arrière-plan dès qu'une version est trouvée. */
  background: boolean;
  /** Installer à la fermeture de l'app sans demander (décoché par défaut). */
  installOnQuit: boolean;
  /** Versions ignorées (« Ignorer cette version »). */
  skipped: string[];
  lastCheck?: number;
}

/** État des mises à jour (maquettes « installateurs », écrans 1 à 3). */
export type UpdateState =
  | { status: 'idle' }
  | { status: 'checking' }
  | { status: 'current'; checkedAt: number }
  | { status: 'available'; version: string; notes: Record<string, string>; size: number }
  | { status: 'downloading'; version: string; received: number; total: number }
  | { status: 'ready'; version: string; kind: string; scheduled?: boolean }
  | { status: 'rejected'; step: 'manifest' | 'file'; version?: string; url: string }
  | { status: 'error'; message: string };

export interface UpdateInfo {
  state: UpdateState;
  prefs: UpdatePrefs;
  /** Empreinte de la clé publique Ed25519 de Kumolys. */
  keyFingerprint: string;
  /** Format d'installation (dmg, nsis, appimage, deb, rpm). */
  installKind: string;
}

export interface DesktopBridge extends ToolsBridge, FontsBridge, ScriptsBridge {
  /** Android : pas de fenêtre de préférences (réglages gérés dans l'éditeur). */
  noPreferencesWindow?: true;
  info(): Promise<AppInfo>;
  /** Vidéo (ou audio) `relative` au sous-titre ouvert sous ce jeton (section projet .ass). */
  projectOpenBeside(token: string, relative: string): Promise<BesideMedia>;
  /** Chemin de `file` relatif au sous-titre de ce jeton (barres « / »), ou null. */
  projectRelativePath(token: string, file: File): Promise<string | null>;
  /**
   * Boîte « Ouvrir » du système ; `null` si la personne annule, ou si le fichier s'ouvre dans
   * une autre fenêtre (`newWindow`, ou fichier déjà ouvert ailleurs).
   */
  openFile(newWindow: boolean): Promise<OpenedFile | null>;
  /** Nouveau fichier d'après un modèle, dans une nouvelle fenêtre. */
  newWindow(templateId: string): void;
  /** Sous-titre fabriqué par l'éditeur (piste d'une vidéo), dans une nouvelle fenêtre. */
  openDocument(name: string, text: string): void;
  /** Ouvre un fichier passé à l'app (double-clic, glisser sur l'icône). */
  takePendingFile(): Promise<OpenedFile | null>;
  saveFile(token: string, text: string): Promise<void>;
  /** Boîte « Enregistrer sous » ; `null` si la personne annule. */
  saveFileAs(suggestedName: string, text: string): Promise<SavedFile | null>;
  /**
   * Titre et état « modifié » de la fenêtre (point rouge sous macOS) ; `file` : jeton du
   * fichier affiché, `'new'` pour un fichier jamais enregistré, `null` pour l'accueil.
   */
  setDocumentState(title: string, edited: boolean, file: string | null): void;
  /** Copie de secours (toutes les 10 s pendant des modifications) ; `null` l'efface. */
  backup(name: string, text: string | null): void;
  onMenu(listener: (command: MenuCommand) => void): () => void;
  /** Fichier ouvert pendant que l'app tourne (double-clic dans le système). */
  onOpenFile(listener: (file: OpenedFile) => void): () => void;

  windowContext(): Promise<WindowContext>;
  licence(): Promise<LicenceInfo>;
  onLicenceChange(listener: (licence: LicenceInfo) => void): () => void;
  instances(): Promise<InstanceSummary[]>;
  onInstancesChange(listener: (list: InstanceSummary[]) => void): () => void;
  /** Vérifie l'adresse saisie : instance Kumolys compatible avec cette version de l'app. */
  probeInstance(address: string): Promise<ProbeResult>;
  /** Accepte le certificat non reconnu de cette instance (empreinte montrée à la personne). */
  trustCertificate(origin: string, fingerprint: string): Promise<void>;
  /** Connexion dans le navigateur du système ; se termine au retour sur 127.0.0.1. */
  login(origin: string): Promise<void>;
  cancelLogin(): void;
  logout(origin: string): Promise<void>;
  /** Ouvre l'accueil d'une instance, ou un de ses fichiers, dans une fenêtre. */
  openInstance(origin: string, file?: InstanceFile): Promise<void>;
  /** Fenêtre d'instance : le fichier affiché a changé (titre, récents). */
  instanceFileShown(file: InstanceFile | null): void;
  recents(): Promise<RecentEntry[]>;
  openRecent(id: string, newWindow: boolean): Promise<OpenedFile | null>;
  showHome(): void;
  /** Menus de l'éditeur de cette fenêtre (`null` : aucun), joints à ceux du système. */
  setEditorMenus(menus: EditorMenu[] | null): void;
  /** Entrée d'un menu de l'éditeur choisie dans la barre du système. */
  onEditorMenu(listener: (id: string) => void): () => void;
  /**
   * Fichier › Enregistrer sur Kumolys… : envoie le texte dans un dossier de l'instance (nom
   * libre si le fichier existe déjà), puis l'ouvre en co-édition dans une fenêtre de l'instance.
   */
  saveToInstance(origin: string, folder: InstanceFile, text: string): Promise<InstanceFile>;
  /** Langue choisie dans Affichage › Langue (« system » ou un code de APP_LANGUAGES). */
  language(): Promise<string>;
  onLanguageChange(listener: (choice: string) => void): () => void;

  updates(): Promise<UpdateInfo>;
  onUpdateChange(listener: (state: UpdateState) => void): () => void;
  checkForUpdates(): Promise<UpdateState>;
  setUpdatePrefs(patch: Partial<UpdatePrefs>): Promise<UpdatePrefs>;
  downloadUpdate(): Promise<UpdateState>;
  cancelUpdate(): void;
  /** « Plus tard » ou « Ignorer cette version ». */
  dismissUpdate(skip: boolean): Promise<void>;
  /** Installe maintenant (`now`) ou à la fermeture de l'app. */
  installUpdate(now: boolean): Promise<void>;
  /** Ouvre une issue GitHub préremplie (signature refusée). */
  reportUpdateProblem(): void;
  /** Correcteur livré avec l'app (LanguageTool hors ligne) ; `none` s'il ne peut pas servir. */
  grammarCheck(input: GrammarCheckInput): Promise<GrammarCheckOutput>;
  grammarStatus(): Promise<GrammarStatus>;
  grammarSetPrefs(patch: Partial<GrammarPrefs>): Promise<GrammarPrefs>;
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
  context: 'window:context',
  licence: 'licence:get',
  licenceChanged: 'licence:changed',
  instances: 'instances:list',
  instancesChanged: 'instances:changed',
  probe: 'instances:probe',
  trust: 'instances:trust',
  login: 'instances:login',
  cancelLogin: 'instances:cancel-login',
  logout: 'instances:logout',
  openInstance: 'instances:open',
  instanceFile: 'instances:file-shown',
  recents: 'recents:list',
  openRecent: 'recents:open',
  home: 'window:home',
  editorMenus: 'menu:editor',
  editorMenuSelect: 'menu:editor-select',
  saveToInstance: 'instances:save',
  language: 'language:get',
  languageChanged: 'language:changed',
  newWindow: 'window:new',
  openDocument: 'window:open-document',
  backup: 'file:backup',
  updates: 'updates:get',
  updateChanged: 'updates:changed',
  updateCheck: 'updates:check',
  updatePrefs: 'updates:prefs',
  updateDownload: 'updates:download',
  updateCancel: 'updates:cancel',
  updateDismiss: 'updates:dismiss',
  updateInstall: 'updates:install',
  updateReport: 'updates:report',
  projectBeside: 'project:beside',
  projectRelative: 'project:relative',
} as const;

/**
 * Média de l'ordinateur trouvé à côté d'un sous-titre (section projet des .ass) : la page
 * fabrique un `File` vide de ce type, que le pont traduit en fichier connu du processus
 * principal (copie lisible, forme d'onde, Whisper, OCR) sans jamais voir son chemin.
 */
export const HOST_FILE_TYPE = 'application/x-kumolys-host;id=';

/** Réponse de `projectOpenBeside`. */
export interface BesideMedia {
  /** Identifiant du média (null : introuvable). */
  id: string | null;
  name: string;
  lastModified: number;
  /** Dossier où il a été cherché (affiché dans « Vidéo introuvable »). */
  searchedIn: string | null;
}
