/**
 * Kumolys Code (IDE) : types partagés entre le bureau et le serveur.
 * Un « projet » est un dossier d'un espace de Fichiers ; ses réglages vivent dans
 * `.kumolys/project.json`, à côté du code, pour voyager avec lui (Git, copie).
 */

/** Dossier des réglages du projet, à sa racine. */
export const CODE_SETTINGS_DIR = '.kumolys';
export const CODE_SETTINGS_FILE = '.kumolys/project.json';

/** Dossiers ignorés par défaut par la recherche et « Aller au fichier ». */
export const CODE_DEFAULT_EXCLUDES: readonly string[] = [
  '.git',
  'node_modules',
  'vendor',
  '__pycache__',
  '.venv',
  'venv',
  'dist',
  'build',
  'target',
  'out',
  '.idea',
  '.vscode',
];

/** Une configuration d'exécution (livraison 3 : bac à sable serveur). */
export interface CodeRunConfig {
  name: string;
  /** Commande lancée par le shell du bac à sable, depuis `cwd`. */
  command: string;
  /** Dossier de travail, relatif à la racine du projet. */
  cwd?: string;
}

/** Contenu de `.kumolys/project.json` (tout est facultatif). */
export interface CodeProjectSettings {
  /** Nom affiché (par défaut : celui du dossier). */
  name?: string;
  /** Indentation : nombre d'espaces, ou « tab ». */
  indent?: number | 'tab';
  /** Dossiers exclus de la recherche et de « Aller au fichier ». */
  exclude?: string[];
  /** Formater à l'enregistrement. */
  formatOnSave?: boolean;
  /** Longueur de ligne visée par le formatage. */
  printWidth?: number;
  /** Configurations d'exécution. */
  run?: CodeRunConfig[];
  /** Fichier ouvert par l'aperçu dans le navigateur (par défaut : index.html). */
  previewEntry?: string;
}

/** `GET /code/files` : tous les fichiers du projet (chemins relatifs à l'espace). */
export interface CodeFilesResponse {
  files: string[];
  /** La liste a été coupée (projet très gros). */
  truncated: boolean;
}

export interface CodeSearchMatch {
  /** Chemin relatif à l'espace. */
  path: string;
  /** Ligne (à partir de 1) et colonne (à partir de 0) du début. */
  line: number;
  column: number;
  length: number;
  /** Texte de la ligne (coupé à 300 caractères). */
  preview: string;
}

/** `GET /code/search` : recherche dans le contenu des fichiers du projet. */
export interface CodeSearchResponse {
  matches: CodeSearchMatch[];
  /** Fichiers lus. */
  scanned: number;
  /** Trop de résultats ou de fichiers : la recherche s'est arrêtée avant la fin. */
  truncated: boolean;
}

/** Limites de la recherche dans le projet. */
export const CODE_SEARCH_MAX_MATCHES = 2000;
export const CODE_SEARCH_MAX_FILES = 20_000;
export const CODE_SEARCH_MAX_FILE_BYTES = 1024 * 1024;

/** `POST /code/open` : le dossier ouvert comme projet. */
export interface CodeOpenResponse {
  space: string;
  /** Chemin de la racine du projet dans l'espace. */
  path: string;
  name: string;
  canWrite: boolean;
}

// ---------------------------------------------------------------- Git (livraison 2)

export interface CodeGitFile {
  /** Chemin relatif au projet. */
  path: string;
  status: 'modified' | 'added' | 'deleted' | 'renamed' | 'untracked' | 'conflicted';
  /** Déjà dans l'index (git add). */
  staged: boolean;
  /** Renommage : ancien chemin. */
  from?: string;
}

/** `GET /code/git/status`. */
export interface CodeGitStatus {
  /** Le projet est un dépôt Git (à sa racine). */
  repo: boolean;
  /** Branche courante ; null si détachée ou pas de dépôt. */
  branch: string | null;
  upstream: string | null;
  ahead: number;
  behind: number;
  files: CodeGitFile[];
}

export interface CodeGitCommit {
  hash: string;
  author: string;
  /** ISO 8601. */
  date: string;
  subject: string;
}

export interface CodeGitBranch {
  name: string;
  current: boolean;
}

// ---------------------------------------------------------------- serveurs de langage

/** État d'un serveur de langage, vu par l'administration et par l'éditeur. */
export interface CodeLanguageServerInfo {
  /** Identifiant (« typescript », « python »…). */
  id: string;
  label: string;
  /** Langages servis (identifiants de Kumolys Code). */
  languages: string[];
  available: boolean;
  /** Commande trouvée, ou comment l'installer. */
  detail: string;
}

/** `GET /code/status` : ce que l'instance sait faire pour Kumolys Code. */
export interface CodeStatusResponse {
  sandbox: { ok: boolean; reason?: string };
  languageServers: CodeLanguageServerInfo[];
  /** Exécution (terminal, configurations, PHP de l'aperçu) permise à cette personne. */
  canRun: boolean;
  /** Le bac à sable de cette personne a le réseau. */
  network: boolean;
  /** Terminal possible (python3 présent sur le serveur pour le pseudo-terminal). */
  terminal: boolean;
}

// ---------------------------------------------------------------- exécution

/** `term:open` : un terminal (shell) ou une commande dans le bac à sable du projet. */
export interface CodeTerminalOpen {
  space: string;
  /** Racine du projet dans l'espace. */
  root: string;
  /** Commande lancée par `bash -lc` ; absente : shell interactif. */
  command?: string;
  /** Dossier de travail, relatif au projet. */
  cwd?: string;
  name?: string;
  cols: number;
  rows: number;
}

/** Réponse de `term:open`. */
export interface CodeTerminalInfo {
  id: string;
  name: string;
  network: boolean;
}

/** `POST /code/preview` : adresse de l'aperçu du projet (jeton à durée limitée). */
export interface CodePreviewResponse {
  /** Adresse de base, se termine par « / » ; ajouter le chemin relatif au projet. */
  base: string;
  /** Les fichiers PHP sont exécutés (sinon servis comme texte). */
  php: boolean;
}

/** Préfixe des adresses d'aperçu (hors de l'API : pages du projet, pas de cookie). */
export const CODE_PREVIEW_PREFIX = '/code-preview';

// ---------------------------------------------------------------- langages

const CODE_BY_EXTENSION: Record<string, string> = {
  html: 'html',
  htm: 'html',
  xhtml: 'html',
  vue: 'html',
  xml: 'xml',
  xsl: 'xml',
  xslt: 'xml',
  xsd: 'xml',
  dtd: 'xml',
  wsdl: 'xml',
  xul: 'xml',
  svg: 'xml',
  plist: 'xml',
  pom: 'xml',
  css: 'css',
  scss: 'scss',
  less: 'less',
  php: 'php',
  phtml: 'php',
  js: 'javascript',
  mjs: 'javascript',
  cjs: 'javascript',
  jsx: 'javascriptreact',
  ts: 'typescript',
  mts: 'typescript',
  cts: 'typescript',
  tsx: 'typescriptreact',
  json: 'json',
  jsonc: 'json',
  py: 'python',
  pyw: 'python',
  pyi: 'python',
  java: 'java',
  c: 'c',
  h: 'c',
  cpp: 'cpp',
  cc: 'cpp',
  cxx: 'cpp',
  hpp: 'cpp',
  hh: 'cpp',
  hxx: 'cpp',
  yml: 'yaml',
  yaml: 'yaml',
  md: 'markdown',
  markdown: 'markdown',
  sh: 'shell',
  bash: 'shell',
  toml: 'ini',
  ini: 'ini',
  cfg: 'ini',
  env: 'ini',
  sql: 'sql',
};

const CODE_BY_NAME: Record<string, string> = {
  Makefile: 'shell',
  Dockerfile: 'shell',
  '.bashrc': 'shell',
  '.gitignore': 'ini',
  '.editorconfig': 'ini',
};

/**
 * Langage de Kumolys Code d'un fichier, d'après son nom (« typescript », « python »…,
 * « plaintext » par défaut). Le bureau en tire le mode de l'éditeur, le serveur le serveur
 * de langage à lancer.
 */
export function codeLanguageOf(name: string): string {
  if (Object.hasOwn(CODE_BY_NAME, name)) return CODE_BY_NAME[name]!;
  const ext = /\.([^./]+)$/.exec(name)?.[1]?.toLowerCase();
  return ext && Object.hasOwn(CODE_BY_EXTENSION, ext) ? CODE_BY_EXTENSION[ext]! : 'plaintext';
}

/** Réglages de Kumolys Code dans l'administration (`GET/PUT /admin/code`). */
export interface CodeAdminSettings {
  /** Groupes dont les membres peuvent exécuter du code (terminal, configurations). */
  runGroups: number[];
  /** Parmi eux, groupes dont le bac à sable a accès au réseau. */
  networkGroups: number[];
  /** Mémoire par processus du bac à sable, en Mio. */
  memoryMb: number;
  /** Temps processeur par processus, en secondes. */
  cpuSeconds: number;
  /** Taille maximale d'un fichier écrit, en Mio. */
  fileSizeMb: number;
  /** Durée maximale d'une exécution, ou d'un terminal sans activité, en minutes. */
  runTimeoutMinutes: number;
  /** Exécutions et terminaux ouverts en même temps par personne. */
  maxSessionsPerUser: number;
}

export interface CodeAdminResponse {
  settings: CodeAdminSettings;
  sandbox: { ok: boolean; reason?: string };
  languageServers: CodeLanguageServerInfo[];
}
