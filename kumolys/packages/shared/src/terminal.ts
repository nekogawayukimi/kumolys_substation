/** Kumolys Terminal : sessions SSH sur ce serveur (127.0.0.1) et sur d'autres serveurs. */

export type TerminalAuth = 'key' | 'password' | 'ask';
export type TerminalRemoteMode = 'all' | 'list' | 'none';
export type TerminalRecording = 'connections' | 'full';

/** Couleurs proposées pour une connexion (le rouge est réservé à root). */
export const TERMINAL_COLORS = ['#5fe08a', '#6fb3ff', '#ffd479', '#c49bff', '#ff9f6b'] as const;

/** Connexion enregistrée par une personne. */
export interface TerminalConnection {
  id: number;
  name: string;
  /** « Ce serveur » : SSH vers 127.0.0.1. */
  local: boolean;
  host: string;
  port: number;
  username: string;
  auth: TerminalAuth;
  /** Clé : chemin dans Personnel (ex. « /.ssh/id_ed25519 »). */
  keyPath: string | null;
  /** Un mot de passe est rangé dans le coffre. */
  savedPassword: boolean;
  /** Connexion de saut (ProxyJump). */
  jumpId: number | null;
  startCommand: string;
  color: string;
  lastUsed: string | null;
}

export interface TerminalConnectionInput {
  name: string;
  local: boolean;
  host: string;
  port: number;
  username: string;
  auth: TerminalAuth;
  keyPath?: string | null;
  /** Mot de passe à ranger dans le coffre (auth « password ») ; absent : inchangé. */
  password?: string;
  /** Retire le mot de passe rangé. */
  forgetPassword?: boolean;
  jumpId?: number | null;
  startCommand?: string;
  color?: string;
}

/** Serveur partagé par un administrateur : une adresse, chacun ses identifiants. */
export interface TerminalSharedServer {
  id: number;
  name: string;
  host: string;
  port: number;
  groupIds: number[];
}

export interface TerminalSharedServerInput {
  name: string;
  host: string;
  port: number;
  groupIds: number[];
}

/** Session ouverte (la sienne, ou partagée par quelqu'un d'autre en lecture seule). */
export interface TerminalSessionInfo {
  id: string;
  connectionId: number | null;
  label: string;
  root: boolean;
  local: boolean;
  color: string;
  ownerId: number;
  ownerName: string;
  /** Partagée en lecture seule avec les personnes qui ont le rôle. */
  shared: boolean;
  startedAt: string;
  /** Enregistrée en entier (réglage de l'administrateur). */
  recorded: boolean;
  /** Une fenêtre l'affiche (sinon elle attend d'être rouverte, quelques minutes). */
  attached: boolean;
}

/** Réglages de l'app utiles à l'interface. */
export interface TerminalClientSettings {
  localEnabled: boolean;
  localRoot: boolean;
  remote: TerminalRemoteMode;
  allowSavedPasswords: boolean;
  confirmRootPaste: boolean;
  sharing: boolean;
  recording: TerminalRecording;
  idleMinutes: number;
  keepMinutes: number;
}

export interface TerminalStatus {
  /** La personne connectée (pour reconnaître ses sessions). */
  userId: number;
  settings: TerminalClientSettings;
  /** Nom du serveur (pour « Ce serveur »). */
  serverName: string;
  connections: TerminalConnection[];
  shared: TerminalSharedServer[];
  sessions: TerminalSessionInfo[];
  /** La personne a la double authentification : demandée avant chaque session root. */
  totp: boolean;
}

/** Ouvrir une session. */
export interface TerminalOpenRequest {
  connectionId: number;
  cols: number;
  rows: number;
  /** Phrase de passe de la clé, gardée en mémoire jusqu'à la déconnexion. */
  passphrase?: string;
  /** Mot de passe (auth « password » sans coffre, ou « ask »). */
  password?: string;
  /** Empreinte SHA256 acceptée après vérification par la personne. */
  trust?: string;
  /** Session root : code de double authentification (ou mot de passe Kumolys sans elle). */
  code?: string;
  kumolysPassword?: string;
}

/**
 * Réponse à l'ouverture : la session, ou ce qu'il manque. `attach` est un jeton à usage
 * unique pour s'y relier par le temps réel (`terminal:attach`).
 */
export type TerminalOpenResponse =
  | { state: 'open'; session: TerminalSessionInfo; attach: string }
  | { state: 'hostkey'; host: string; port: number; keyType: string; fingerprint: string }
  | { state: 'hostkey_changed'; host: string; port: number; fingerprint: string }
  | { state: 'secret'; kind: 'passphrase' | 'password'; error?: string }
  | { state: 'identity'; method: 'code' | 'password'; error?: string };

export interface TerminalKey {
  /** Chemin dans Personnel, ex. « /.ssh/id_ed25519 ». */
  path: string;
  name: string;
  type: string;
  bits: number | null;
  encrypted: boolean;
  fingerprint: string | null;
  publicKey: string | null;
  /** Avertissement : sans phrase de passe, RSA trop court, DSA (refusée). */
  weak: 'unencrypted' | 'short' | 'dsa' | null;
  usedBy: string[];
  /** Comptes du serveur pour lesquels l'autorisation a été demandée (et faite). */
  authorized: { unixUser: string; done: boolean }[];
}

export interface TerminalKnownHost {
  host: string;
  port: number;
  keyType: string;
  fingerprint: string;
  addedAt: string;
}

export interface TerminalAdminSettings extends TerminalClientSettings {
  localPort: number;
  remoteList: string[];
  blockInternal: boolean;
  refuseUnencryptedKeys: boolean;
  maxSessions: number;
  recordingDays: number;
}

export interface TerminalLogEntry {
  id: number;
  userName: string;
  target: string;
  root: boolean;
  result: string;
  startedAt: string;
  endedAt: string | null;
  /** Enregistrement complet lisible. */
  recording: boolean;
}

export interface TerminalAdminResponse {
  settings: TerminalAdminSettings;
  shared: TerminalSharedServer[];
  rootKeys: { userName: string; unixUser: string; fingerprint: string; done: boolean }[];
  log: TerminalLogEntry[];
}
