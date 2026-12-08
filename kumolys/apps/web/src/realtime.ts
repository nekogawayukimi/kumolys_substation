import { useEffect, useMemo, useRef, useState } from 'react';
import { io, type Socket } from 'socket.io-client';
import {
  REALTIME_PATH,
  type FileJoinReply,
  type PresenceEvent,
  type PresenceUser,
} from '@kumolys/shared';
import { requestUpdateCheck } from './updateWatch';

/**
 * Connexion temps réel (Socket.io) du bureau : une seule par onglet, ouverte
 * au premier besoin avec le cookie de session, fermée à la déconnexion.
 */
let socket: Socket | null = null;
let selfId: number | null = null;
/** Adresse du serveur temps réel : la page elle-même, sauf dans l'app de bureau. */
let endpoint: string | undefined;
/** Jeton d'appareil de l'app Android, passé dans la poignée de main. */
let deviceToken: string | undefined;

/**
 * Kumolys Substation pour ordinateur : la page n'est pas servie par l'instance, le temps
 * réel se connecte donc à son adresse. Ordinateur : le jeton d'appareil est ajouté par l'app.
 * Android : la page ne peut pas poser d'en-tête, le jeton passe dans la poignée de main.
 */
export function configureRealtime(url: string, token?: string): void {
  endpoint = url;
  deviceToken = token;
}

const enabled = import.meta.env.MODE !== 'test';

export function realtime(): Socket | null {
  if (!enabled) return null;
  if (!socket) {
    socket = io(endpoint, {
      path: REALTIME_PATH,
      withCredentials: endpoint === undefined,
      transports: endpoint === undefined ? ['websocket', 'polling'] : ['websocket'],
      ...(deviceToken ? { auth: { token: deviceToken } } : {}),
    });
    // Le serveur a redémarré (mise à jour ?) : la page vérifie si sa version est toujours la bonne.
    socket.io.on('reconnect', requestUpdateCheck);
    socket.on('hello', (me: { id: number }) => {
      selfId = me.id;
    });
  }
  return socket;
}

/** Identifiant du compte connecté au temps réel (connu après `hello`). */
export function realtimeSelfId(): number | null {
  return selfId;
}

export function closeRealtime(): void {
  socket?.disconnect();
  socket = null;
  selfId = null;
}

/** Écoute un événement du serveur tant que le composant est monté. */
export function useRealtimeEvent<T>(event: string, handler: (payload: T) => void): void {
  const ref = useRef(handler);
  useEffect(() => {
    ref.current = handler;
  }, [handler]);
  useEffect(() => {
    const s = realtime();
    if (!s) return;
    const listener = (payload: T) => ref.current(payload);
    s.on(event, listener);
    return () => {
      s.off(event, listener);
    };
  }, [event]);
}

/** Émet `join` à chaque (re)connexion, et `leave` au démontage. */
function useRoom(join: ((s: Socket) => void) | null, leave: (s: Socket) => void): void {
  const leaveRef = useRef(leave);
  useEffect(() => {
    leaveRef.current = leave;
  }, [leave]);
  useEffect(() => {
    const s = realtime();
    if (!s || !join) return;
    const onConnect = () => join(s);
    if (s.connected) onConnect();
    s.on('connect', onConnect);
    return () => {
      s.off('connect', onConnect);
      leaveRef.current(s);
    };
  }, [join]);
}

/** Fichiers : `onChange` à chaque changement dans l'espace du dossier affiché. */
export function useFilesWatch(space: string | null, path: string, onChange: () => void): void {
  const join = useMemo(
    () => (space ? (s: Socket) => void s.emit('files:watch', { space, path }) : null),
    [space, path],
  );
  useRoom(join, (s) => s.emit('files:unwatch'));
  useRealtimeEvent('files:changed', onChange);
}

/** Kumolys Code : `onChange` à chaque changement dans l'espace du projet ouvert. */
export function useCodeWatch(space: string | null, path: string, onChange: () => void): void {
  const roomRef = useRef<string | null>(null);
  const join = useMemo(
    () =>
      space
        ? (s: Socket) =>
            void s.emit('code:watch', { space, path }, (reply: { room?: string }) => {
              if (reply.room) roomRef.current = reply.room;
            })
        : null,
    [space, path],
  );
  useRoom(join, (s) => {
    if (roomRef.current) s.emit('code:unwatch', { room: roomRef.current });
    roomRef.current = null;
  });
  useRealtimeEvent('files:changed', onChange);
}

/** Qui d'autre a ce fichier ouvert (présence), et l'id du salon. */
export function useFilePresence(
  space: string,
  path: string,
): {
  others: PresenceUser[];
  fileId: number | null;
} {
  const [state, setState] = useState<{ fileId: number | null; users: PresenceUser[] }>({
    fileId: null,
    users: [],
  });
  const fileIdRef = useRef<number | null>(null);
  const join = useMemo(
    () => (s: Socket) =>
      void s.emit('file:join', { space, path }, (reply: FileJoinReply) => {
        if (reply.fileId === undefined) return;
        fileIdRef.current = reply.fileId;
        setState({ fileId: reply.fileId, users: reply.users ?? [] });
      }),
    [space, path],
  );
  useRoom(join, (s) => {
    if (fileIdRef.current !== null) s.emit('file:leave', { fileId: fileIdRef.current });
    fileIdRef.current = null;
  });
  useRealtimeEvent<PresenceEvent>('presence', (e) => {
    if (e.fileId === fileIdRef.current) setState({ fileId: e.fileId, users: e.users });
  });
  return { fileId: state.fileId, others: state.users.filter((u) => u.id !== selfId) };
}

/** Kumolys Cal : qui a ouvert le même événement, et qui vient de l'enregistrer. */
export function useEventPresence(
  calendarId: number | null,
  uid: string | null,
  onChanged: (by: { id: number; name: string } | null) => void,
): PresenceUser[] {
  const [users, setUsers] = useState<PresenceUser[]>([]);
  const join = useMemo(
    () =>
      calendarId !== null && uid !== null
        ? (s: Socket) =>
            void s.emit('cal:open', { calendarId, uid }, (reply: { users?: PresenceUser[] }) => {
              if (reply.users) setUsers(reply.users);
            })
        : null,
    [calendarId, uid],
  );
  useRoom(join, (s) => {
    if (calendarId !== null && uid !== null) s.emit('cal:close', { calendarId, uid });
  });
  useRealtimeEvent<{ calendarId: number; uid: string; users: PresenceUser[] }>(
    'cal:presence',
    (e) => {
      if (e.calendarId === calendarId && e.uid === uid) setUsers(e.users);
    },
  );
  useRealtimeEvent<{ calendarId: number; uid: string; by: { id: number; name: string } | null }>(
    'cal:event-changed',
    (e) => {
      if (e.calendarId === calendarId && e.uid === uid && e.by?.id !== selfId) onChanged(e.by);
    },
  );
  return users.filter((u) => u.id !== selfId);
}
