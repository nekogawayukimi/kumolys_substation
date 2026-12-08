/**
 * Rechargement RÉELLEMENT automatique du fichier vidéo/audio local mémorisé pour un projet
 * (§9, Ajouté 21/09/2026, sur demande : « mémoriser l'emplacement exact de la vidéo [...] et la
 * recharger automatiquement sur le lecteur » — reprise explicite de la fonctionnalité du même
 * jour, voir `projectMemory.ts`, jusqu'ici limitée à un nom/empreinte + rechargement en un clic
 * faute de mieux).
 *
 * Contrairement à `projectMemory.ts` (mémorisation PAR COMPTE, côté serveur, donc valable sur
 * n'importe quel appareil/navigateur), ce module s'appuie sur la **File System Access API**
 * (`window.showOpenFilePicker` + `FileSystemFileHandle`, voir `types/file-system-access.d.ts`
 * pour les types manquants du lib DOM de TypeScript) : seule façon, côté navigateur, de conserver
 * un accès RÉELLEMENT réutilisable à un fichier du disque d'une visite à l'autre, SANS repasser
 * par un sélecteur de fichier — mais disponible uniquement sur les navigateurs à base de
 * Chromium (Chrome, Edge, Opera ; ni Firefox ni Safari à ce jour). Le handle est donc mémorisé
 * ICI, localement, dans l'IndexedDB de CE navigateur précis (`FileSystemFileHandle` est
 * sérialisable par l'algorithme de clonage structuré utilisé par IndexedDB, mais PAS par
 * `JSON.stringify` — impossible de le faire transiter par le blob JSON `users.preferences` du
 * serveur comme le reste de la mémorisation par compte) : propre à CE navigateur sur CET
 * appareil, jamais synchronisé entre appareils, contrairement au nom/empreinte de
 * `projectMemory.ts` qui reste donc le seul repli universel (et le seul signal visible sur un
 * autre appareil/navigateur, ou sur Firefox/Safari).
 *
 * Important : même avec un handle valide conservé, l'AUTORISATION d'accès en lecture n'est
 * JAMAIS permanente côté navigateur (`queryPermission`) — elle peut avoir expiré (redémarrage du
 * navigateur, purge de la permission par l'utilisateur...), auquel cas une nouvelle demande
 * explicite (`requestPermission`) est nécessaire, qui DOIT être déclenchée par un geste
 * utilisateur récent (clic) pour fonctionner — voir `EditorPage.tsx` : le rechargement au clic du
 * bandeau appelle `requestPermission` en tout début de gestionnaire, sans `await` intercalé
 * avant, pour ne pas risquer de perdre cette activation. Si la permission est déjà accordée
 * (`queryPermission` répond `'granted'`, typiquement dans la même session de navigation que la
 * dernière sélection), le rechargement est lui réellement automatique et silencieux, sans le
 * moindre clic — c'est le cas visé par la demande.
 */

export type LocalMediaKind = 'video' | 'audio';

const DB_NAME = 'moetomo-local-media-handles';
const STORE_NAME = 'handles';
const DB_VERSION = 1;

function isIndexedDbAvailable(): boolean {
  return typeof indexedDB !== 'undefined';
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE_NAME)) {
        req.result.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

/** À tester avant tout appel à `pickLocalMediaFile`/`showOpenFilePicker` : absent de Firefox et
 *  Safari à ce jour (voir le commentaire de tête ci-dessus). */
export function isFileSystemAccessSupported(): boolean {
  return typeof window !== 'undefined' && typeof window.showOpenFilePicker === 'function';
}

/** Enregistre le handle pour ce projet (écrase un éventuel handle précédent). Échec silencieux
 *  (navigation privée avec IndexedDB désactivée, quota, etc.) — non bloquant : la mémorisation
 *  nom/taille/date côté serveur (`projectMemory.ts`) reste de toute façon posée en parallèle par
 *  l'appelant et sert de repli. */
export async function saveMediaHandle(
  shareToken: string,
  handle: FileSystemFileHandle,
): Promise<void> {
  if (!isIndexedDbAvailable()) return;
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(handle, shareToken);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // Pas bloquant, voir commentaire ci-dessus.
  }
}

/** Relit le handle mémorisé pour ce projet sur CE navigateur, s'il y en a un (jamais le cas sur
 *  un autre appareil/navigateur, ou si jamais mémorisé — ex. Firefox/Safari). Ne préjuge PAS de
 *  la permission d'accès actuelle : voir `queryMediaHandlePermission`/`requestMediaHandlePermission`. */
export async function loadMediaHandle(shareToken: string): Promise<FileSystemFileHandle | null> {
  if (!isIndexedDbAvailable()) return null;
  try {
    const db = await openDb();
    const handle = await new Promise<FileSystemFileHandle | null>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(shareToken);
      req.onsuccess = () => resolve((req.result as FileSystemFileHandle | undefined) ?? null);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return handle;
  } catch {
    return null;
  }
}

/** Oublie le handle mémorisé pour ce projet sur CE navigateur (nouveau fichier choisi sans
 *  passer par la File System Access API — ex. Firefox/Safari, ou repli après échec — ou bandeau
 *  explicitement rejeté). Sans effet si aucun handle n'était mémorisé. */
export async function clearMediaHandle(shareToken: string): Promise<void> {
  if (!isIndexedDbAvailable()) return;
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(shareToken);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // Pas bloquant.
  }
}

/** `queryPermission`/`requestPermission` peuvent tous deux, en pratique, lever une exception
 *  plutôt que de simplement répondre `'denied'` selon les navigateurs/situations (handle
 *  invalide après un redémarrage, API désactivée par une politique...) — ramené ici à `'denied'`
 *  dans tous les cas d'échec, pour que l'appelant n'ait qu'à distinguer `'granted'` du reste. */
export async function queryMediaHandlePermission(
  handle: FileSystemFileHandle,
): Promise<PermissionState> {
  try {
    return await handle.queryPermission({ mode: 'read' });
  } catch {
    return 'denied';
  }
}

/** Comme `queryMediaHandlePermission`, mais DEMANDE l'autorisation si elle n'est pas déjà
 *  accordée : DOIT être appelée depuis un gestionnaire d'évènement déclenché par un geste
 *  utilisateur (clic), sans `await` d'une opération lente intercalé avant cet appel, sous peine
 *  d'échouer silencieusement faute d'« activation utilisateur » encore active côté navigateur —
 *  voir le commentaire de tête de ce fichier. */
export async function requestMediaHandlePermission(
  handle: FileSystemFileHandle,
): Promise<PermissionState> {
  try {
    return await handle.requestPermission({ mode: 'read' });
  } catch {
    return 'denied';
  }
}

export type PickLocalMediaResult =
  { file: File; handle: FileSystemFileHandle } | 'cancelled' | 'unsupported';

/** Ouvre le sélecteur de fichier NATIF de la File System Access API (uniquement si
 *  `isFileSystemAccessSupported()`), qui renvoie — contrairement à `<input type="file">` — un
 *  véritable `FileSystemFileHandle` réutilisable ensuite pour ce projet (voir
 *  `saveMediaHandle`). Renvoie `'unsupported'` si l'API n'existe pas (l'appelant doit alors se
 *  rabattre sur l'`<input type="file">` classique existant), ou `'cancelled'` si l'utilisateur a
 *  fermé le sélecteur sans choisir de fichier (ne PAS se rabattre sur l'input classique dans ce
 *  cas : l'utilisateur a fait un choix explicite de ne rien sélectionner). */
export async function pickLocalMediaFile(kind: LocalMediaKind): Promise<PickLocalMediaResult> {
  if (!isFileSystemAccessSupported()) return 'unsupported';
  try {
    // Filtre large sur le type MIME générique (`video/*`/`audio/*`), extensions volontairement
    // laissées vides (aucune liste figée) — le support de ce caractère générique sans extension
    // varie selon l'OS/le navigateur, mais `excludeAcceptAllOption` reste à `false` par défaut
    // (non précisé ci-dessous), qui garde toujours une option « Tous les fichiers » dans le
    // sélecteur natif en repli, aussi permissif que l'`accept` d'un `<input type="file">` en
    // pratique (jamais strictement bloquant côté navigateur, voir le commentaire sur
    // `IMPORT_ACCEPT` dans `AppHeader.tsx`).
    const mime = kind === 'video' ? 'video/*' : 'audio/*';
    const [handle] = await window.showOpenFilePicker!({
      multiple: false,
      types: [{ accept: { [mime]: [] } }],
    });
    const file = await handle.getFile();
    return { file, handle };
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') return 'cancelled';
    // Échec inattendu (permission navigateur désactivée par une politique, etc.) : on laisse
    // l'appelant se rabattre sur l'`<input type="file">` classique plutôt que de bloquer toute
    // sélection de fichier local.
    return 'unsupported';
  }
}
