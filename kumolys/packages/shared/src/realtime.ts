/** Temps réel (étape 9) : Socket.io sur la même origine. */
export const REALTIME_PATH = '/socket.io';

/** Une personne présente sur un fichier ouvert. */
export interface PresenceUser {
  id: number;
  name: string;
  canWrite: boolean;
  /** Version de la photo de profil ; `null` ou absente = initiales. */
  avatarVersion?: string | null;
}

export interface PresenceEvent {
  fileId: number;
  users: PresenceUser[];
}

/** Message d'un éditeur aux autres participants d'un fichier. */
export interface FileMessage {
  fileId: number;
  from: { id: number; name: string };
  type: string;
  data: unknown;
}

export interface FileJoinReply {
  ok?: true;
  error?: string;
  fileId?: number;
  canWrite?: boolean;
  users?: PresenceUser[];
}

/**
 * Co-édition (Yjs) : un document partagé par fichier, échangé en binaire sur le
 * Socket.io du bureau. Événements (après `file:join`) :
 *
 * - `doc:open` `{ fileId, stateVector }` → {@link CollabOpenReply} ;
 * - `doc:update` `{ fileId, update }` (personnes qui peuvent modifier) ;
 * - `doc:awareness` `{ fileId, update }` (curseurs, sélections : tout participant) ;
 * - `doc:saving` `{ fileId }` juste avant que l'application écrive le fichier (son écriture
 *   n'est alors pas prise pour un changement venu d'ailleurs), puis `doc:saved` `{ fileId }`
 *   après l'écriture ;
 * - reçus : `doc:update`, `doc:awareness` ({@link CollabBinaryEvent}) et
 *   `doc:reset` ({@link CollabResetEvent}) quand le fichier a changé hors co-édition.
 */
export const COLLAB_MAX_UPDATE_BYTES = 8 * 1024 * 1024;
export const COLLAB_MAX_AWARENESS_BYTES = 64 * 1024;
/** Taille au-delà de laquelle un document refuse de nouvelles modifications. */
export const COLLAB_MAX_DOC_BYTES = 64 * 1024 * 1024;

export interface CollabOpenReply {
  ok?: true;
  error?: string;
  /** Ce qui manque au client (mise à jour Yjs). */
  update?: ArrayBuffer | Uint8Array;
  /** Vecteur d'état du serveur : le client renvoie ce qui manque au serveur. */
  stateVector?: ArrayBuffer | Uint8Array;
  /**
   * Vrai si le document est vide et que ce client doit le remplir à partir du
   * fichier (un seul client à la fois reçoit cette mission).
   */
  seed?: boolean;
  /** Des modifications n'ont pas encore été enregistrées dans le fichier. */
  dirty?: boolean;
  /**
   * Le fichier a été modifié hors co-édition alors que le document avait des
   * modifications non enregistrées : l'application doit prévenir.
   */
  stale?: boolean;
}

export interface CollabBinaryEvent {
  fileId: number;
  update: ArrayBuffer | Uint8Array;
}

export interface CollabResetEvent {
  fileId: number;
}

/** Ce que le serveur impose dans l'état de présence (awareness) de chaque client. */
export interface CollabAwarenessUser {
  id: number;
  name: string;
}

/**
 * Co-édition par journal de commandes (apps ex-Craft, à commencer par Kumolys Celfighter) :
 * chaque modification est une commande de l'app (« op », texte JSON opaque pour le serveur,
 * `{"cmd":…}`, `{"undo":{"target":{client,cseq}}}` ou `{"redo":…}`). Le serveur les numérote
 * dans un ordre unique et les renvoie à tous ; chaque copie de l'app les rejoue dans cet ordre,
 * à partir de la même base. Événements (après `file:join`) :
 *
 * - `ops:open` `{ fileId, client?, after? }` → {@link OpsOpenReply} (avec `client` et `after` :
 *   reprise après une coupure) ;
 * - `ops:push` `{ fileId, client, ops: [{ cseq, op }] }` (personnes qui peuvent modifier) →
 *   `{ seq, rejected: [{ cseq, error }] }` ;
 * - `ops:saved` `{ fileId, seq, etag }` après l'écriture du fichier, à l'état `seq` ;
 * - `ops:snapshot` `{ fileId, id, seq, bytes }` en réponse à `ops:snapshot-request` ;
 * - reçus : `ops:op` ({@link OpsEvent}), `ops:saved` ({@link OpsSavedEvent}),
 *   `ops:snapshot-request` `{ fileId, id }` et `ops:reset` `{ fileId }` (fichier remplacé
 *   ailleurs : rouvrir).
 */
export const OPS_MAX_OP_BYTES = 8 * 1024 * 1024;
/** Ops envoyées ensemble au plus (8 Mio en tout). */
export const OPS_MAX_BATCH = 64;
/** Plus grosse base acceptée (le fichier tel qu'ouvert, ou un instantané). */
export const OPS_MAX_BASE_BYTES = 48 * 1024 * 1024;
/**
 * Plus gros instantané envoyé par une fenêtre : il passe par le temps réel, dont les messages
 * sont bornés (`COLLAB_MAX_UPDATE_BYTES`). Au-delà, la base se renouvelle à l'enregistrement.
 */
export const OPS_MAX_SNAPSHOT_BYTES = COLLAB_MAX_UPDATE_BYTES - 64 * 1024;
/** Annuler ne remonte pas au-delà de ce nombre d'ops (toutes les copies les gardent). */
export const OPS_UNDO_WINDOW = 500;

export interface OpsEntry {
  seq: number;
  client: string;
  cseq: number;
  op: string;
  by: { id: number; name: string };
}

export interface OpsOpenReply {
  ok?: true;
  error?: string;
  /** Nom de cette copie dans l'ordre (à donner à l'app). */
  client?: string;
  /**
   * Reprise acceptée (`ops:open` avec `client` et `after`) : pas de base, seulement les ops
   * après `after`. Sinon, tout recommencer à partir de la base.
   */
  resumed?: boolean;
  /** Contenu de départ (le fichier à l'état `baseSeq`). */
  base?: ArrayBuffer | Uint8Array;
  baseSeq?: number;
  /** Les ops depuis la base, dans l'ordre. */
  ops?: OpsEntry[];
  /** Position de l'op la plus récente écrite dans le fichier. */
  savedSeq?: number;
  /** Etag du fichier à cet enregistrement. */
  etag?: string | null;
  /** Le fichier a changé ailleurs alors que des ops n'étaient pas enregistrées. */
  stale?: boolean;
}

export interface OpsEvent {
  fileId: number;
  ops: OpsEntry[];
}

export interface OpsSavedEvent {
  fileId: number;
  seq: number;
  etag: string;
  by: { id: number; name: string };
}
