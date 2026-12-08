/**
 * Notifications du bureau : centre de notifications (cloche de la barre de menu),
 * bulles à l'arrivée, notifications du navigateur quand l'onglet est caché.
 *
 * Une notification porte un type (`kind`, « app.événement »), un titre, un texte
 * facultatif et un lien `<appId>:<cible>` : le bureau ouvre l'application et lui
 * passe la cible (par exemple `files:sh:12|/`, `mail:INBOX|42`,
 * `calendar:event/3/abc@kumolys`).
 */

/** Types connus, avec leur libellé dans les réglages. D'autres sont acceptés (même forme). */
export const NOTIFICATION_KINDS = {
  'files.share': { app: 'files', label: 'Un fichier ou un dossier est partagé avec moi' },
  'mail.message': { app: 'mail', label: 'Nouveau message dans ma boîte mail' },
  'calendar.share': { app: 'calendar', label: 'Un agenda est partagé avec moi' },
  'calendar.invitation': { app: 'calendar', label: 'Invitation à un événement' },
  'calendar.reply': { app: 'calendar', label: 'Réponse d’un invité' },
  'calendar.update': { app: 'calendar', label: 'Événement modifié par l’organisateur' },
  'calendar.cancel': { app: 'calendar', label: 'Événement annulé' },
  'calendar.reminder': { app: 'calendar', label: 'Rappel d’événement' },
  'contacts.share': { app: 'contacts', label: 'Un carnet d’adresses est partagé avec moi' },
  'torrent.done': { app: 'torrent', label: 'Téléchargement terminé et rangé' },
  'system.announcement': { app: 'system', label: 'Annonce de l’administration' },
} as const satisfies Record<string, { app: string; label: string }>;

export type KnownNotificationKind = keyof typeof NOTIFICATION_KINDS;

/** Forme d'un type : `app.événement` en minuscules. */
export const NOTIFICATION_KIND_PATTERN = /^[a-z][a-z0-9-]{0,29}\.[a-z][a-z0-9_-]{0,39}$/;
/** Forme d'un lien : `<appId>:<cible>`. */
export const NOTIFICATION_LINK_PATTERN = /^[a-z][a-z0-9-]{0,29}:[^\s]{0,1000}$/;

export const NOTIFICATION_TITLE_MAX = 200;
export const NOTIFICATION_BODY_MAX = 1000;
/** Notifications gardées par personne (les plus anciennes partent). */
export const NOTIFICATION_KEEP_MAX = 500;

export interface NotificationItem {
  id: number;
  kind: string;
  app: string;
  title: string;
  body: string | null;
  link: string | null;
  actor: { id: number; name: string; avatarVersion?: string | null } | null;
  createdAt: string;
  readAt: string | null;
}

export interface NotificationsResponse {
  items: NotificationItem[];
  unread: number;
  /** Il y en a d'autres, plus anciennes (`before` = id de la dernière). */
  more: boolean;
}

/** Réglage d'un type : montré dans le centre, et en bulle à l'arrivée. */
export interface NotificationKindPref {
  enabled: boolean;
  popup: boolean;
}

export interface NotificationPrefs {
  /** Par type ; un type absent est activé, avec bulle. */
  kinds: Record<string, NotificationKindPref>;
  /** Ne pas déranger : pas de bulle ni de notification du navigateur (le centre se remplit). */
  doNotDisturb: boolean;
  /** Notifications du navigateur quand l'onglet de Kumolys est caché. */
  browser: boolean;
  /** Son discret à l'arrivée. */
  sound: boolean;
}

export const DEFAULT_NOTIFICATION_PREFS: NotificationPrefs = {
  kinds: {},
  doNotDisturb: false,
  browser: false,
  sound: false,
};

export function kindPref(prefs: NotificationPrefs, kind: string): NotificationKindPref {
  return prefs.kinds[kind] ?? { enabled: true, popup: true };
}

/** Événements temps réel, dans le salon `user:<id>`. */
export interface NotificationNewEvent {
  item: NotificationItem;
  unread: number;
  /** Id de la notification remplacée (même clé de regroupement). */
  replaces?: number;
}
export interface NotificationSyncEvent {
  unread: number;
}

/** Annonce « Important » : passe outre Ne pas déranger, absente des réglages (pas de coupure). */
export const URGENT_NOTIFICATION_KIND = 'system.urgent';

/** Annonces de l'administration (Administration › Annonces). */
export const ANNOUNCEMENT_LEVELS = ['info', 'maintenance', 'important'] as const;
export type AnnouncementLevel = (typeof ANNOUNCEMENT_LEVELS)[number];
export const ANNOUNCEMENT_EXPIRIES = ['never', '1d', '7d', '30d'] as const;
export type AnnouncementExpiry = (typeof ANNOUNCEMENT_EXPIRIES)[number];
export type AnnouncementStatus = 'draft' | 'scheduled' | 'sent' | 'expired' | 'removed';
/** Les annonces envoyées restent dans l'historique 12 mois. */
export const ANNOUNCEMENT_KEEP_MONTHS = 12;

/** Ce que l'administrateur rédige. */
export interface AnnouncementInput {
  title: string;
  body?: string;
  level: AnnouncementLevel;
  /** Groupes destinataires ; vide : tous les comptes actifs. */
  groupIds: number[];
  /** `<appId>:<cible>` ouvert par le bouton d'action, ou rien. */
  link?: string | null;
  banner: boolean;
  login: boolean;
  expiry: AnnouncementExpiry;
  /** Envoi programmé (ISO) ; absent : maintenant. */
  sendAt?: string | null;
}

/** Une annonce de l'historique. */
export interface Announcement {
  id: number;
  status: AnnouncementStatus;
  level: AnnouncementLevel;
  title: string;
  body: string | null;
  link: string | null;
  groups: { id: number; name: string }[];
  banner: boolean;
  login: boolean;
  expiry: AnnouncementExpiry;
  sendAt: string | null;
  sentAt: string | null;
  expiresAt: string | null;
  author: { id: number; name: string } | null;
  createdAt: string;
  /** Destinataires (figés à l'envoi), et ceux qui l'ont lue ou effacée. */
  recipients: number;
  reads: number;
}

/** Bandeau du bureau, ou message de l'écran de connexion. */
export interface AnnouncementNotice {
  id: number;
  level: AnnouncementLevel;
  title: string;
  body: string | null;
  link: string | null;
}

/** Annonce reçue par un compte (fenêtre de bienvenue). */
export interface ReceivedAnnouncement extends AnnouncementNotice {
  sentAt: string;
  read: boolean;
  /** Groupes du compte visés ; vide : tous les comptes. */
  groups: string[];
}

export interface ReceivedAnnouncementsResponse {
  announcements: ReceivedAnnouncement[];
  unread: number;
}

/** Sépare un lien en application et cible. */
export function parseNotificationLink(link: string): { app: string; target: string } | null {
  const i = link.indexOf(':');
  if (i <= 0) return null;
  return { app: link.slice(0, i), target: link.slice(i + 1) };
}
