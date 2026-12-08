/**
 * Messagerie : Kumolys est le client et l'administrateur, par API, d'un serveur Meelu.
 * Chaque compte Kumolys peut avoir une boîte Meelu, que Kumolys ouvre en IMAP/SMTP à sa place.
 */

/** Liaison de l'instance à Meelu (administration). La clé API n'est jamais renvoyée. */
export interface MeeluSettings {
  /** URL de l'API Meelu, ex. https://mail.exemple.fr/api/v1 ; `null` si non reliée. */
  url: string | null;
  apiKeySet: boolean;
  /** Serveurs IMAP (993, TLS) et SMTP (465, TLS) ; par défaut, l'hôte de l'URL. */
  imapHost: string | null;
  smtpHost: string | null;
  /** Autorité de certification à approuver (Meelu en mode local, CA interne). */
  caSet: boolean;
}

export interface MeeluSettingsUpdate {
  url?: string | null;
  /** Absente : la clé enregistrée est gardée. */
  apiKey?: string;
  imapHost?: string | null;
  smtpHost?: string | null;
  /** Certificat PEM ; `null` l'efface. */
  ca?: string | null;
}

/** Résultat d'un test de la liaison. */
export interface MeeluStatus {
  ok: boolean;
  message: string;
  hostname?: string;
  domains?: string[];
  /** L'API répond, mais un serveur IMAP ou SMTP est injoignable (pare-feu, proxy web…). */
  warning?: string;
}

/** Boîte Meelu d'un compte Kumolys. */
export interface MailAccountInfo {
  address: string;
  quotaMb: number;
  sendOnly: boolean;
  active: boolean;
  /** Mio utilisés, si Meelu a répondu. */
  usedMb?: number | null;
  /** Alias Meelu qui distribuent dans cette boîte. */
  aliases: string[];
}

export interface MailAccountCreate {
  localPart: string;
  domain: string;
  quotaMb?: number;
  sendOnly?: boolean;
}

export interface MailAccountUpdate {
  quotaMb?: number;
  sendOnly?: boolean;
  active?: boolean;
}

/** Ce que voit la personne de sa propre boîte. */
export interface MyMailbox {
  address: string;
  sendOnly: boolean;
  active: boolean;
  /** Adresses dont elle peut envoyer : la sienne et ses alias. */
  identities: string[];
}

/** Mot de passe donné une seule fois, pour un client mail externe. */
export interface MailPasswordReset {
  address: string;
  password: string;
  imapHost: string;
  smtpHost: string;
}

/** Un dossier IMAP de la boîte. */
export interface MailFolder {
  path: string;
  name: string;
  /** \Inbox, \Sent, \Drafts, \Trash, \Junk, \Archive… */
  specialUse: string | null;
  /** Profondeur dans l'arbre (0 pour la racine). */
  depth: number;
  unread: number;
  total: number;
}

export interface MailAddress {
  name: string;
  address: string;
}

/** Un message dans une liste. */
export interface MailSummary {
  uid: number;
  subject: string;
  from: MailAddress[];
  to: MailAddress[];
  date: string | null;
  seen: boolean;
  flagged: boolean;
  answered: boolean;
  hasAttachments: boolean;
  size: number;
  messageId: string | null;
  inReplyTo: string | null;
  /** Étiquettes de la boîte posées sur le message. */
  labels: number[];
}

/** Filtre d'une liste : tout, les non lus ou les suivis. */
export type MailListFilter = 'all' | 'unread' | 'flagged';

/** Résultat d'un déplacement : nouveaux UID dans le dossier d'arrivée (ancien → nouveau). */
export interface MailMoved {
  folder: string;
  uids: Record<number, number>;
}

export interface MailListResponse {
  folder: string;
  total: number;
  page: number;
  pageSize: number;
  messages: MailSummary[];
}

export interface MailAttachment {
  index: number;
  filename: string;
  contentType: string;
  size: number;
}

/** Un message ouvert. Le HTML est déjà nettoyé, à afficher dans une iframe isolée. */
export interface MailMessage extends MailSummary {
  folder: string;
  cc: MailAddress[];
  replyTo: MailAddress[];
  references: string[];
  text: string;
  html: string | null;
  /** Des images distantes ont été retirées (à recharger avec `images=1`). */
  remoteImagesBlocked: boolean;
  attachments: MailAttachment[];
}

/** Pièce jointe d'un envoi : un fichier de Kumolys, ou un fichier de l'ordinateur. */
export type MailOutgoingAttachment =
  | { fileId: number }
  | { filename: string; contentType: string; contentBase64: string }
  /** Pièce jointe d'un message existant (transfert, brouillon repris). */
  | { folder: string; uid: number; index: number };

export interface MailSendRequest {
  /** Boîte qui envoie (`me` par défaut). */
  box?: string;
  from: string;
  to: string[];
  cc?: string[];
  bcc?: string[];
  subject: string;
  text: string;
  html?: string;
  inReplyTo?: string;
  references?: string[];
  attachments?: MailOutgoingAttachment[];
  /** Brouillon à retirer une fois envoyé (ou à remplacer si on réenregistre). */
  draftUid?: number;
  /** Message auquel on répond : marqué « répondu » après l'envoi. */
  answers?: { folder: string; uid: number };
}

export interface MailPreferences {
  signature: string;
  loadRemoteImages: boolean;
}

// ---- Plusieurs boîtes, boîtes partagées et étiquettes

/**
 * Identifiant d'une boîte dans Mail : `me` (la boîte Meelu du compte), `x<id>` (une autre boîte
 * ajoutée par la personne) ou `s<id>` (une boîte partagée de l'organisation).
 */
export type MailBoxId = string;
export const MAIL_BOX_ID = /^(me|x[1-9]\d{0,9}|s[1-9]\d{0,9})$/;

/** own : sa boîte ; server : une autre boîte du serveur ; external : un compte ailleurs ; shared : partagée. */
export type MailBoxKind = 'own' | 'server' | 'external' | 'proton' | 'shared';

/** Droits sur une boîte partagée (une boîte à soi : `manage`). */
export type MailBoxRole = 'read' | 'send' | 'manage';
export const MAIL_BOX_ROLES: readonly MailBoxRole[] = ['read', 'send', 'manage'];
export const MAIL_ROLE_LABELS: Record<MailBoxRole, string> = {
  read: 'Lire',
  send: 'Lire et envoyer',
  manage: 'Tout gérer',
};

/** Les dix couleurs d'étiquette. */
export const MAIL_LABEL_COLORS = [
  { id: 'red', name: 'Rouge', hex: '#e5484d' },
  { id: 'orange', name: 'Orange', hex: '#f2921d' },
  { id: 'yellow', name: 'Jaune', hex: '#e8c42b' },
  { id: 'green', name: 'Vert', hex: '#30a46c' },
  { id: 'teal', name: 'Turquoise', hex: '#12a594' },
  { id: 'blue', name: 'Bleu', hex: '#3e8ef7' },
  { id: 'indigo', name: 'Indigo', hex: '#6e6ade' },
  { id: 'violet', name: 'Violet', hex: '#a35bd6' },
  { id: 'pink', name: 'Rose', hex: '#d6409f' },
  { id: 'gray', name: 'Gris', hex: '#8b8d98' },
] as const;
export type MailLabelColor = (typeof MAIL_LABEL_COLORS)[number]['id'];

export interface MailLabel {
  id: number;
  box: MailBoxId;
  name: string;
  color: MailLabelColor;
}

/** Une boîte telle que Mail la montre. */
export interface MailBoxInfo {
  id: MailBoxId;
  kind: MailBoxKind;
  address: string;
  /** Nom affiché (celui d'une boîte partagée, ou donné par la personne). */
  name: string;
  role: MailBoxRole;
  labels: MailLabel[];
}

/** Ajout d'une boîte par une personne. */
export interface MailBoxCreate {
  /** `proton` : un compte Proton Mail ouvert par Proton Mail Bridge, installé sur le serveur. */
  kind: 'server' | 'external' | 'proton';
  address: string;
  password: string;
  name?: string;
  /** Identifiant de connexion, s'il diffère de l'adresse. */
  login?: string;
  imapHost?: string;
  imapPort?: number;
  smtpHost?: string;
  smtpPort?: number;
}

/** Serveurs trouvés pour une adresse (comptes externes). */
export interface MailServersFound {
  imapHost: string;
  imapPort: number;
  smtpHost: string;
  smtpPort: number;
  /** Fournisseur connu (Gmail, Yahoo…), ou null si les serveurs sont devinés. */
  provider: string | null;
  /** Conseil pour la connexion (mot de passe d'application…). */
  note: string | null;
  /** Le fournisseur n'accepte plus de mot de passe (connexion Microsoft, etc.). */
  unsupported: boolean;
}

/** Bandeau d'un message d'une boîte partagée. */
export interface MailSharedInfo {
  members: { id: number; name: string }[];
  readBy: { id: number; name: string; at: string }[];
}

/** Administration › Messagerie › Boîtes partagées. */
export interface MailSharedBoxAdmin {
  id: number;
  address: string;
  name: string;
  members: MailSharedMember[];
  labels: MailLabel[];
}

export interface MailSharedMember {
  userId: number | null;
  groupId: number | null;
  /** Nom du compte ou du groupe. */
  name: string;
  role: MailBoxRole;
}
