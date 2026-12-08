/** Agenda et contacts (étape 8). */

/** Destinataire d'un partage d'agenda ou de carnet. */
export interface PimShare {
  kind: 'user' | 'group';
  id: number;
  name?: string;
  canWrite: boolean;
}

export interface CalendarInfo {
  id: number;
  name: string;
  color: string;
  description: string | null;
  /** Propriétaire (agenda partagé avec moi). */
  owner: { id: number; name: string };
  isOwner: boolean;
  writable: boolean;
  /** Adresse de l'abonnement public (lecture seule), si activé. */
  publicUrl: string | null;
  /** Partages (pour le propriétaire seulement). */
  shares: PimShare[];
  /** Agenda abonné par lien (lecture seule, relu régulièrement), sinon null. */
  subscription: CalendarSubscription | null;
}

/** Abonnement d'un agenda à un agenda distant (.ics, webcal://). */
export interface CalendarSubscription {
  /** Adresse de l'agenda distant (propriétaire seulement : elle peut contenir un secret). */
  url: string | null;
  /** Relu toutes les… (minutes). */
  refreshMinutes: number;
  /** Les rappels de l'agenda distant sonnent-ils ? */
  keepAlarms: boolean;
  /** Dernière lecture réussie (ISO), dernière tentative, et l'erreur de celle-ci. */
  lastSyncAt: string | null;
  lastAttemptAt: string | null;
  error: string | null;
  /** Nombre d'éléments copiés. */
  events: number;
}

export interface SubscriptionRequest {
  url: string;
  name?: string | null;
  color: string;
  refreshMinutes: number;
  keepAlarms: boolean;
}

/** Aperçu d'un agenda distant avant de s'y abonner. */
export interface SubscriptionPreview {
  url: string;
  name: string | null;
  color: string | null;
  events: number;
}

export interface CalendarsResponse {
  calendars: CalendarInfo[];
}

export interface CalendarRequest {
  name: string;
  color: string;
  description?: string | null;
}

export type RecurrenceFrequency = 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'YEARLY';

export interface RecurrenceRule {
  freq: RecurrenceFrequency;
  interval: number;
  /** Nombre d'occurrences, ou date de fin (AAAA-MM-JJ), ou ni l'un ni l'autre. */
  count?: number | null;
  until?: string | null;
  /** Jours de la semaine (MO, TU…) pour une répétition hebdomadaire. */
  byDay?: string[];
}

/** Une occurrence d'événement, prête à afficher. */
export interface CalendarEvent {
  calendarId: number;
  uid: string;
  /** Occurrence d'une série : son début d'origine (ISO), sinon null. */
  recurrenceId: string | null;
  title: string;
  /** Événement à l'heure : ISO UTC ; jour entier : AAAA-MM-JJ (fin exclue). */
  start: string;
  end: string;
  allDay: boolean;
  location: string | null;
  description: string | null;
  rrule: RecurrenceRule | null;
  /** Début de la première occurrence de la série (même format que `start`), si série. */
  seriesStart: string | null;
  /** Rappels, en minutes avant le début. */
  reminders: number[];
  /** Fuseau d'origine de l'événement, s'il en a un. */
  timezone: string | null;
  /** Organisateur d'une réunion (absent pour un simple événement). */
  organizer: CalendarPerson | null;
  /** Invités, organisateur compris s'il figure dans la liste. */
  attendees: Attendee[];
  /** Ma réponse, si je suis invité (et pas organisateur) ; sinon null. */
  myStatus: ParticipationStatus | null;
  /** Annulé par l'organisateur (STATUS:CANCELLED). */
  cancelled: boolean;
  /** Version de l'objet (ETag), pour les modifications fusionnées. */
  etag: string;
}

/** Réponse d'un invité (PARTSTAT, RFC 5545). */
export type ParticipationStatus = 'NEEDS-ACTION' | 'ACCEPTED' | 'DECLINED' | 'TENTATIVE';

export interface CalendarPerson {
  email: string;
  name: string | null;
  /** Compte de l'instance qui porte cette adresse, s'il y en a un. */
  userId: number | null;
}

export interface Attendee extends CalendarPerson {
  status: ParticipationStatus;
  /** Présence facultative (ROLE=OPT-PARTICIPANT). */
  optional: boolean;
}

/** Invité saisi dans Kumolys Cal : un compte de l'instance ou une adresse. */
export interface AttendeeInput {
  email?: string;
  userId?: number;
  name?: string | null;
  optional?: boolean;
}

export interface CalendarEventsResponse {
  events: CalendarEvent[];
}

export interface EventInput {
  title: string;
  start: string;
  end: string;
  allDay: boolean;
  location?: string | null;
  description?: string | null;
  rrule?: RecurrenceRule | null;
  reminders?: number[];
  /** Fuseau d'écriture (celui du navigateur) pour un événement à l'heure. */
  timezone?: string;
  /** Invités ; absent : inchangés. Une liste non vide fait de moi l'organisateur. */
  attendees?: AttendeeInput[];
}

/** Modifier une série entière ou une seule occurrence. */
export interface EventUpdate extends EventInput {
  /** Occurrence visée (son recurrenceId) ; absent : toute la série. */
  occurrence?: string | null;
}

/** Champs d'un événement que l'on modifie séparément (fusion sans verrou). */
export type EventField =
  'title' | 'when' | 'location' | 'description' | 'rrule' | 'reminders' | 'attendees';

/**
 * Modification fusionnée : seuls les champs changés sont envoyés, avec leur valeur au
 * moment où l'on a ouvert l'événement. Deux personnes qui modifient des champs différents
 * gardent toutes deux leurs changements ; les notes se fusionnent ligne à ligne et les
 * invités ajout par ajout. « when » regroupe start, end, allDay et timezone.
 */
export interface EventPatch {
  occurrence?: string | null;
  /** Version vue à l'ouverture (ETag) : sert à dire si quelqu'un a modifié entre-temps. */
  etag?: string;
  changes: Partial<EventInput>;
  base: Partial<EventInput>;
}

export interface EventPatchResult {
  /** Quelqu'un d'autre a enregistré entre-temps : ses changements sont gardés. */
  concurrent: boolean;
  /** Champs où les deux ont changé la même chose : la dernière version gagne. */
  overwritten: EventField[];
}

/** Réponse à une invitation. */
export interface ReplyRequest {
  status: Exclude<ParticipationStatus, 'NEEDS-ACTION'>;
}

/** Invitations sans réponse (prochaines d'abord). */
export interface InvitationsResponse {
  invitations: CalendarEvent[];
}

/** Disponibilités : plages occupées par compte, sans détails. */
export interface FreeBusyResponse {
  busy: { userId: number; start: string; end: string }[];
}

export interface ImportResult {
  imported: number;
  skipped: number;
}

// ---------------------------------------------------------------- Contacts

export interface AddressBookInfo {
  /** Identifiant, ou « directory » pour l'annuaire de l'instance. */
  id: number | 'directory';
  name: string;
  description: string | null;
  owner: { id: number; name: string } | null;
  isOwner: boolean;
  writable: boolean;
  shares: PimShare[];
}

export interface AddressBooksResponse {
  addressBooks: AddressBookInfo[];
}

export interface TypedValue {
  /** home, work, cell… (vide si non précisé). */
  type: string;
  value: string;
}

export interface PostalAddress {
  type: string;
  street: string;
  city: string;
  postalCode: string;
  region: string;
  country: string;
}

export interface Contact {
  addressBookId: number | 'directory';
  uid: string;
  fullName: string;
  firstName: string;
  lastName: string;
  organization: string;
  jobTitle: string;
  emails: TypedValue[];
  phones: TypedValue[];
  addresses: PostalAddress[];
  /** AAAA-MM-JJ ou vide. */
  birthday: string;
  note: string;
  urls: string[];
}

export interface ContactsResponse {
  contacts: Contact[];
}

export type ContactInput = Omit<Contact, 'addressBookId' | 'uid'>;
