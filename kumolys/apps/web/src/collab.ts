import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import {
  Awareness,
  applyAwarenessUpdate,
  encodeAwarenessUpdate,
  removeAwarenessStates,
} from 'y-protocols/awareness';
import * as Y from 'yjs';
import type {
  CollabBinaryEvent,
  CollabOpenReply,
  CollabResetEvent,
  FileJoinReply,
  PresenceEvent,
  PresenceUser,
} from '@kumolys/shared';
import { realtime, realtimeSelfId } from './realtime';

/** Origine des changements venus du serveur (jamais renvoyés). */
export const REMOTE = Symbol('kumolys-remote');

/** Ce dont la session a besoin du Socket.io du bureau (remplaçable en test). */
export interface CollabSocket {
  readonly connected: boolean;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- signature de Socket.io
  on(event: string, handler: (...args: any[]) => void): unknown;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- signature de Socket.io
  off(event: string, handler: (...args: any[]) => void): unknown;
  emit(event: string, payload?: unknown, ack?: (reply: never) => void): unknown;
}

export type CollabStatus = 'connecting' | 'synced' | 'offline' | 'error';

export interface CollabState {
  status: CollabStatus;
  /** Ce client doit remplir le document vide à partir du fichier ({@link CollabSession.seed}). */
  needsSeed: boolean;
  /** Des modifications ne sont pas encore enregistrées dans le fichier. */
  dirty: boolean;
  /** Le fichier a changé ailleurs alors que le document avait des modifications. */
  stale: boolean;
  error?: string;
}

const UPDATE_DELAY_MS = 100;
const AWARENESS_DELAY_MS = 200;
const RETRY_MS = 500;
/**
 * Coupure affichée « Hors ligne » seulement au-delà de ce délai (Kumolys 1.0.8) : une
 * reconnexion de quelques secondes (réseau qui change, mise en veille courte, redémarrage du
 * serveur) passait aussitôt l'éditeur hors ligne alors que tout allait bien.
 */
const OFFLINE_GRACE_MS = 10_000;

const bin = (u: ArrayBuffer | Uint8Array) => (u instanceof Uint8Array ? u : new Uint8Array(u));

/**
 * Un document Yjs partagé pour un fichier ouvert (salon `file:<id>` déjà
 * rejoint). Les modifications locales sont regroupées et envoyées ; celles des
 * autres sont appliquées dès qu'elles arrivent. Après une coupure, la
 * réouverture échange les vecteurs d'état : les modifications faites hors
 * ligne, des deux côtés, sont fusionnées sans rien perdre.
 */
export class CollabSession {
  readonly doc = new Y.Doc();
  readonly awareness = new Awareness(this.doc);
  private state: CollabState = {
    status: 'connecting',
    needsSeed: false,
    dirty: false,
    stale: false,
  };
  private readonly listeners = new Set<() => void>();
  private pending: Uint8Array | null = null;
  private updateTimer: ReturnType<typeof setTimeout> | null = null;
  private awarenessTimer: ReturnType<typeof setTimeout> | null = null;
  private destroyed = false;
  private wasReset = false;
  /** Document ouvert côté serveur sur la connexion actuelle (faux dès une coupure). */
  private linked = false;
  private offlineTimer: ReturnType<typeof setTimeout> | null = null;
  /** Appelé quand le serveur a oublié le document (fichier remplacé ailleurs). */
  onReset: (() => void) | null = null;

  constructor(
    private readonly socket: CollabSocket,
    readonly fileId: number,
    readonly canWrite: boolean,
  ) {
    this.doc.on('update', this.onLocalUpdate);
    this.awareness.on('update', this.onLocalAwareness);
    socket.on('doc:update', this.onRemoteUpdate);
    socket.on('doc:awareness', this.onRemoteAwareness);
    socket.on('doc:reset', this.onRemoteReset);
    socket.on('doc:saved', this.onRemoteSaved);
    socket.on('disconnect', this.onDisconnect);
  }

  // ---- état observable (useSyncExternalStore)
  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
  getState = (): CollabState => this.state;
  private set(patch: Partial<CollabState>): void {
    this.state = { ...this.state, ...patch };
    for (const l of this.listeners) l();
  }

  /** Ouvre (ou rouvre après une coupure) le document côté serveur. */
  open(): Promise<void> {
    return new Promise((resolve) => {
      this.socket.emit(
        'doc:open',
        { fileId: this.fileId, stateVector: Y.encodeStateVector(this.doc) },
        (reply: CollabOpenReply) => {
          if (this.destroyed) return resolve();
          if (reply.error || !reply.update || !reply.stateVector) {
            this.set({ status: 'error', error: reply.error ?? 'Document indisponible.' });
            return resolve();
          }
          Y.applyUpdate(this.doc, bin(reply.update), REMOTE);
          this.linked = true;
          if (this.offlineTimer) clearTimeout(this.offlineTimer);
          this.offlineTimer = null;
          // Ce que le serveur n'a pas encore (modifications faites hors ligne).
          if (this.canWrite) {
            const missing = Y.encodeStateAsUpdate(this.doc, bin(reply.stateVector));
            this.pending = null;
            if (missing.length > 2) this.queue(missing);
          }
          this.set({
            status: 'synced',
            needsSeed: reply.seed === true,
            dirty: reply.dirty === true || this.state.dirty,
            stale: reply.stale === true,
            error: undefined,
          });
          if (this.awareness.getLocalState() !== null) this.sendAwareness();
          resolve();
        },
      );
    });
  }

  /**
   * Remplit le document vide à partir du contenu du fichier, en une seule
   * transaction. Ne fait rien si ce client n'a pas reçu cette mission.
   * `clean` : le document est alors identique au fichier (éditeurs de texte) et
   * n'est pas « modifié » ; sinon (conversion, Substation) il reste à enregistrer.
   */
  seed(fill: (doc: Y.Doc) => void, options: { clean?: boolean } = {}): void {
    if (!this.state.needsSeed) return;
    this.doc.transact(() => fill(this.doc));
    this.set({ needsSeed: false });
    this.flush();
    if (options.clean) void this.markSaved();
  }

  /**
   * À appeler juste avant d'écrire le fichier : le serveur ne prendra pas cette écriture pour un
   * changement fait ailleurs (qui ferait recharger le document chez tout le monde). Toujours
   * suivi de {@link markSaved}, même si l'écriture échoue.
   */
  beginSave(): Promise<void> {
    this.flush();
    if (this.destroyed || !this.socket.connected) return Promise.resolve();
    return new Promise((resolve) => {
      // Sans réponse (coupure), l'enregistrement se fait quand même.
      const timer = setTimeout(resolve, 3000);
      this.socket.emit('doc:saving', { fileId: this.fileId }, () => {
        clearTimeout(timer);
        resolve();
      });
    });
  }

  /** La session a été remplacée parce que le fichier a changé ailleurs (doc:reset). */
  get replaced(): boolean {
    return this.wasReset;
  }

  /** À appeler après avoir écrit le fichier : le document est enregistré. */
  markSaved(): Promise<void> {
    this.flush();
    return new Promise((resolve) => {
      this.socket.emit('doc:saved', { fileId: this.fileId }, () => resolve());
    });
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    if (this.updateTimer) clearTimeout(this.updateTimer);
    if (this.awarenessTimer) clearTimeout(this.awarenessTimer);
    if (this.offlineTimer) clearTimeout(this.offlineTimer);
    this.flush();
    this.socket.off('doc:update', this.onRemoteUpdate);
    this.socket.off('doc:awareness', this.onRemoteAwareness);
    this.socket.off('doc:reset', this.onRemoteReset);
    this.socket.off('doc:saved', this.onRemoteSaved);
    this.socket.off('disconnect', this.onDisconnect);
    removeAwarenessStates(this.awareness, [this.doc.clientID], 'destroy');
    this.awareness.destroy();
    this.doc.destroy();
    this.listeners.clear();
  }

  // ---- envoi
  private onLocalUpdate = (update: Uint8Array, origin: unknown): void => {
    if (origin === REMOTE || !this.canWrite || this.destroyed) return;
    if (!this.state.dirty) this.set({ dirty: true });
    this.queue(update);
  };

  private queue(update: Uint8Array): void {
    this.pending = this.pending ? Y.mergeUpdates([this.pending, update]) : update;
    this.updateTimer ??= setTimeout(() => {
      this.updateTimer = null;
      this.flush();
    }, UPDATE_DELAY_MS);
  }

  private flush(): void {
    if (!this.pending) return;
    // Hors ligne : la réouverture renverra tout ce qui manque au serveur.
    if (!this.socket.connected || !this.linked || this.state.status !== 'synced') {
      this.pending = null;
      return;
    }
    const update = this.pending;
    this.pending = null;
    this.socket.emit('doc:update', { fileId: this.fileId, update }, (reply: { error?: string }) => {
      if (!reply?.error || this.destroyed) return;
      if (reply.error === 'Trop de messages.') {
        // Rejoué plus tard, fusionné avec ce qui a suivi.
        this.pending = this.pending ? Y.mergeUpdates([update, this.pending]) : update;
        this.updateTimer ??= setTimeout(() => {
          this.updateTimer = null;
          this.flush();
        }, RETRY_MS);
      } else this.set({ status: 'error', error: reply.error });
    });
  }

  private onLocalAwareness = (
    change: { added: number[]; updated: number[]; removed: number[] },
    origin: unknown,
  ): void => {
    if (origin === REMOTE || this.destroyed) return;
    const mine = [...change.added, ...change.updated, ...change.removed];
    if (!mine.includes(this.doc.clientID)) return;
    this.awarenessTimer ??= setTimeout(() => {
      this.awarenessTimer = null;
      this.sendAwareness();
    }, AWARENESS_DELAY_MS);
  };

  private sendAwareness(): void {
    if (!this.socket.connected || !this.linked || this.state.status !== 'synced') return;
    this.socket.emit('doc:awareness', {
      fileId: this.fileId,
      update: encodeAwarenessUpdate(this.awareness, [this.doc.clientID]),
    });
  }

  // ---- réception
  private onRemoteUpdate = (e: CollabBinaryEvent): void => {
    if (e.fileId !== this.fileId || this.destroyed) return;
    Y.applyUpdate(this.doc, bin(e.update), REMOTE);
    if (!this.state.dirty) this.set({ dirty: true });
  };
  private onRemoteAwareness = (e: CollabBinaryEvent): void => {
    if (e.fileId !== this.fileId || this.destroyed) return;
    applyAwarenessUpdate(this.awareness, bin(e.update), REMOTE);
  };
  private onRemoteReset = (e: CollabResetEvent): void => {
    if (e.fileId !== this.fileId || this.destroyed) return;
    this.wasReset = true;
    this.onReset?.();
  };
  private onRemoteSaved = (e: { fileId: number }): void => {
    if (e.fileId === this.fileId && !this.destroyed) this.set({ dirty: false, stale: false });
  };
  private onDisconnect = (): void => {
    if (this.destroyed) return;
    // Les curseurs des autres ne sont plus à jour.
    const others = [...this.awareness.getStates().keys()].filter((id) => id !== this.doc.clientID);
    removeAwarenessStates(this.awareness, others, REMOTE);
    this.linked = false;
    if (this.state.status !== 'synced') {
      this.set({ status: 'offline' });
      return;
    }
    // Les modifications restent dans le document et repartent à la réouverture.
    this.offlineTimer ??= setTimeout(() => {
      this.offlineTimer = null;
      if (!this.destroyed && !this.linked && this.state.status === 'synced')
        this.set({ status: 'offline' });
    }, OFFLINE_GRACE_MS);
  };

  /** Connexion coupée en ce moment (même si « Hors ligne » n'est pas encore affiché). */
  get disconnected(): boolean {
    return !this.linked;
  }
}

export interface CollabDoc {
  session: CollabSession | null;
  state: CollabState;
  fileId: number | null;
  canWrite: boolean;
  /** Les autres personnes qui ont le fichier ouvert. */
  others: PresenceUser[];
}

const IDLE: CollabState = { status: 'connecting', needsSeed: false, dirty: false, stale: false };
const noopSubscribe = () => () => undefined;

/**
 * Co-édition d'un fichier : entre dans son salon, ouvre son document Yjs et le
 * garde synchronisé tant que le composant est monté. Plusieurs personnes et
 * plusieurs appareils modifient en même temps, sans verrou.
 */
export function useCollabDoc(space: string, path: string): CollabDoc {
  const [session, setSession] = useState<CollabSession | null>(null);
  const [users, setUsers] = useState<PresenceUser[]>([]);

  useEffect(() => {
    const s = realtime();
    if (!s) return;
    let current: CollabSession | null = null;
    let closed = false;

    const start = (fileId: number, canWrite: boolean) => {
      current?.destroy();
      const created = new CollabSession(s, fileId, canWrite);
      // Fichier remplacé ailleurs : document neuf, rempli à nouveau depuis le fichier.
      created.onReset = () => {
        if (!closed && current === created) start(fileId, canWrite);
      };
      current = created;
      setSession(created);
      void created.open();
    };

    // Salon du fichier : rejoint à chaque (re)connexion, puis document rouvert.
    const onConnect = () => {
      s.emit('file:join', { space, path }, (reply: FileJoinReply) => {
        if (closed || reply.fileId === undefined) return;
        setUsers(reply.users ?? []);
        const canWrite = reply.canWrite === true;
        if (current && current.fileId === reply.fileId && current.canWrite === canWrite)
          void current.open();
        else start(reply.fileId, canWrite);
      });
    };
    const onPresence = (e: PresenceEvent) => {
      if (e.fileId === current?.fileId) setUsers(e.users);
    };
    s.on('presence', onPresence);
    s.on('connect', onConnect);
    if (s.connected) onConnect();
    return () => {
      closed = true;
      s.off('presence', onPresence);
      s.off('connect', onConnect);
      if (current) {
        s.emit('file:leave', { fileId: current.fileId });
        current.destroy();
      }
      current = null;
    };
  }, [space, path]);

  const state = useSyncExternalStore(
    session?.subscribe ?? noopSubscribe,
    session?.getState ?? (() => IDLE),
  );
  const others = useMemo(() => users.filter((u) => u.id !== realtimeSelfId()), [users]);
  return {
    session,
    state,
    fileId: session?.fileId ?? null,
    canWrite: session?.canWrite ?? false,
    others,
  };
}
