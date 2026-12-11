import type { SubstationScriptMeta } from '@kumolys/shared';
import type { LocalScriptFile, LocalScriptsList, ScriptsBridge } from '../shared/scripts';

/**
 * Scripts Lua sur Android : pas de dossier visible, les scripts ajoutés depuis Préférences ›
 * Scripts sont gardés par l'app (IndexedDB, un script peut peser 2 Mo).
 */
interface StoredScript {
  id: number;
  fileName: string;
  source: string;
  enabled: boolean;
  modifiedAt: string;
  meta: SubstationScriptMeta | null;
}

const DB = 'kumolys-scripts';
const STORE = 'scripts';
const TIMEOUT_KEY = 'kumolys.scripts.timeoutSec';
const MAX_BYTES = 2 * 1024 * 1024;
const SCRIPT_FILE = /^[^\\/:*?"<>|\0]{1,200}\.(lua|moon)$/i;

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore(STORE, { keyPath: 'id', autoIncrement: true });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB'));
  });
}

async function run<T>(
  mode: IDBTransactionMode,
  fn: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const db = await open();
  return new Promise<T>((resolve, reject) => {
    const req = fn(db.transaction(STORE, mode).objectStore(STORE));
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB'));
  });
}

const all = () => run<StoredScript[]>('readonly', (s) => s.getAll() as IDBRequest<StoredScript[]>);

async function get(id: number): Promise<StoredScript> {
  const found = await run<StoredScript | undefined>(
    'readonly',
    (s) => s.get(id) as IDBRequest<StoredScript | undefined>,
  );
  if (!found) throw new Error('Script introuvable.');
  return found;
}

const put = (script: Omit<StoredScript, 'id'> & { id?: number }) =>
  run<IDBValidKey>('readwrite', (s) => s.put(script));

const info = (s: StoredScript): LocalScriptFile => ({
  id: s.id,
  fileName: s.fileName,
  enabled: s.enabled,
  modifiedAt: s.modifiedAt,
  meta: s.meta,
});

function timeoutSec(): number {
  const n = Number(localStorage.getItem(TIMEOUT_KEY));
  return Number.isFinite(n) && n >= 5 ? n : 60;
}

export const androidScripts: ScriptsBridge = {
  scriptsList: async (): Promise<LocalScriptsList> => ({
    folder: '',
    timeoutSec: timeoutSec(),
    files: (await all()).sort((a, b) => a.fileName.localeCompare(b.fileName)).map(info),
  }),
  scriptsSource: async (id) => (await get(id)).source,
  scriptsSiblings: async (id) => {
    const out: Record<string, string> = {};
    for (const s of await all()) if (s.id !== id) out[s.fileName] = s.source;
    return out;
  },
  scriptsSaveMeta: async (id, meta) => {
    await put({ ...(await get(id)), meta });
  },
  scriptsAdd: async (fileName, source, meta) => {
    if (!SCRIPT_FILE.test(fileName))
      throw new Error('Seuls les fichiers .lua et .moon sont acceptés.');
    if (new Blob([source]).size > MAX_BYTES) throw new Error('Script trop volumineux.');
    // Même nom déjà présent : la nouvelle version le remplace.
    const prev = (await all()).find((s) => s.fileName === fileName);
    const script = {
      ...(prev ? { id: prev.id } : {}),
      fileName,
      source,
      enabled: prev?.enabled ?? true,
      modifiedAt: new Date().toISOString(),
      meta,
    };
    const id = Number(await put(script));
    return info({ ...script, id });
  },
  scriptsSetEnabled: async (id, enabled) => {
    await put({ ...(await get(id)), enabled });
  },
  scriptsRemove: async (id) => {
    await run('readwrite', (s) => s.delete(id));
  },
  scriptsChooseFolder: async () => null,
  scriptsOpenFolder: async () => undefined,
  scriptsSetTimeout: async (sec) => {
    localStorage.setItem(TIMEOUT_KEY, String(Math.min(600, Math.max(5, Math.round(sec) || 60))));
  },
};
