import type { FileEntry } from './files.js';

/** Recherche globale (barre du haut) : `GET /api/v1/search?q=`. */
export const SEARCH_MAX_QUERY = 200;
/** Résultats au plus par catégorie. */
export const SEARCH_LIMIT = 20;

export interface SearchContactHit {
  addressBookId: number;
  uid: string;
  name: string;
  /** Carnet qui contient la fiche. */
  book: string;
}

export interface SearchEventHit {
  calendarId: number;
  uid: string;
  title: string;
  /** Début de la première occurrence, ISO 8601 (absent pour une tâche). */
  start: string | null;
  calendar: string;
}

export interface SearchResponse {
  files: FileEntry[];
  /** Absents quand l'app est désactivée pour la personne. */
  contacts: SearchContactHit[];
  events: SearchEventHit[];
}

/** Lien du bureau qui ouvre une fiche dans Contacts. */
export const contactLink = (addressBookId: number, uid: string) =>
  `contacts:card/${addressBookId}/${uid}`;
/** Lien du bureau qui ouvre un événement dans Kumolys Cal. */
export const eventLink = (calendarId: number, uid: string) => `calendar:event/${calendarId}/${uid}`;
