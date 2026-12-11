import { mkdir, readdir, readFile, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  shell,
  type IpcMainEvent,
  type IpcMainInvokeEvent,
} from 'electron';
import type { SubstationScriptMeta } from '@kumolys/shared';
import { SCRIPTS_IPC, type LocalScriptFile, type LocalScriptsList } from '../shared/scripts';
import { tr } from './texts';

/** Taille maximale d'un script (comme dans le cloud). */
const MAX_BYTES = 2 * 1024 * 1024;
/** Fichiers voisins donnés à `include` : 8 Mo au plus en tout. */
const MAX_SIBLINGS_BYTES = 8 * 1024 * 1024;
const SCRIPT_FILE = /^[^\\/:*?"<>|\0]{1,200}\.(lua|moon)$/i;

interface Stored {
  folder: string | null;
  timeoutSec: number;
  nextId: number;
  /** Par nom de fichier : identifiant stable, activé, analyse de la dernière version vue. */
  files: Record<
    string,
    { id: number; enabled: boolean; mtimeMs?: number; size?: number; meta?: SubstationScriptMeta }
  >;
}

/**
 * Scripts Lua de l'ordinateur (Préférences › Scripts) : les fichiers .lua et .moon d'un dossier.
 * Le processus principal ne lit que les fichiers ; l'analyse et l'exécution des scripts se font
 * dans l'interface (Worker isolé), qui renvoie ici le résultat de l'analyse pour le garder.
 */
export async function setupScripts(opts: {
  allowed: (e: IpcMainInvokeEvent | IpcMainEvent) => boolean;
  changed: () => void;
}): Promise<void> {
  const data = app.getPath('userData');
  const storePath = path.join(data, 'scripts.json');
  const defaultFolder = path.join(data, 'Scripts');
  let store: Stored = { folder: null, timeoutSec: 60, nextId: 1, files: {} };
  try {
    store = { ...store, ...(JSON.parse(await readFile(storePath, 'utf8')) as Partial<Stored>) };
  } catch {
    // Premier lancement.
  }
  const save = () => writeFile(storePath, JSON.stringify(store, null, 2));
  const folder = () => store.folder ?? defaultFolder;

  const handle = (channel: string, fn: (e: IpcMainInvokeEvent, ...args: unknown[]) => unknown) =>
    ipcMain.handle(channel, (e, ...args) => {
      if (!opts.allowed(e)) throw new Error('Fenêtre inconnue.');
      return fn(e, ...args);
    });

  /** Fichiers de script du dossier, avec leur fiche (créée au besoin). */
  async function scan(): Promise<{ name: string; mtimeMs: number; size: number }[]> {
    await mkdir(folder(), { recursive: true });
    const out: { name: string; mtimeMs: number; size: number }[] = [];
    for (const entry of await readdir(folder(), { withFileTypes: true })) {
      if (!entry.isFile() || !SCRIPT_FILE.test(entry.name)) continue;
      const s = await stat(path.join(folder(), entry.name));
      out.push({ name: entry.name, mtimeMs: s.mtimeMs, size: s.size });
      if (!store.files[entry.name]) store.files[entry.name] = { id: store.nextId++, enabled: true };
    }
    return out.sort((a, b) => a.name.localeCompare(b.name));
  }

  function nameOf(id: unknown): string {
    const found = Object.entries(store.files).find(([, f]) => f.id === id);
    if (!found) throw new Error(tr('Script introuvable.'));
    return found[0];
  }

  async function info(name: string, mtimeMs: number, size: number): Promise<LocalScriptFile> {
    const f = store.files[name]!;
    const fresh = f.meta && f.mtimeMs === mtimeMs && f.size === size;
    return {
      id: f.id,
      fileName: name,
      enabled: f.enabled,
      modifiedAt: new Date(mtimeMs).toISOString(),
      meta: fresh ? f.meta! : null,
    };
  }

  handle(SCRIPTS_IPC.list, async (): Promise<LocalScriptsList> => {
    const files = await scan();
    await save();
    return {
      folder: folder(),
      timeoutSec: store.timeoutSec,
      files: await Promise.all(files.map((f) => info(f.name, f.mtimeMs, f.size))),
    };
  });

  handle(SCRIPTS_IPC.source, async (_e, id) => {
    const file = path.join(folder(), nameOf(id));
    if ((await stat(file)).size > MAX_BYTES) throw new Error(tr('Script trop volumineux.'));
    return readFile(file, 'utf8');
  });

  handle(SCRIPTS_IPC.siblings, async (_e, id) => {
    const own = nameOf(id);
    const out: Record<string, string> = {};
    let total = 0;
    for (const f of await scan()) {
      if (f.name === own || total + f.size > MAX_SIBLINGS_BYTES) continue;
      total += f.size;
      out[f.name] = await readFile(path.join(folder(), f.name), 'utf8');
    }
    return out;
  });

  handle(SCRIPTS_IPC.saveMeta, async (_e, id, meta) => {
    const name = nameOf(id);
    const s = await stat(path.join(folder(), name));
    store.files[name] = {
      ...store.files[name]!,
      mtimeMs: s.mtimeMs,
      size: s.size,
      meta: meta as SubstationScriptMeta,
    };
    await save();
  });

  handle(SCRIPTS_IPC.add, async (_e, fileName, source, meta) => {
    if (typeof fileName !== 'string' || typeof source !== 'string')
      throw new Error('Paramètres invalides.');
    const base = path.basename(fileName);
    if (!SCRIPT_FILE.test(base))
      throw new Error(tr('Seuls les fichiers .lua et .moon sont acceptés.'));
    if (Buffer.byteLength(source) > MAX_BYTES) throw new Error(tr('Script trop volumineux.'));
    await mkdir(folder(), { recursive: true });
    // Même nom déjà présent : la nouvelle version le remplace (mise à jour d'un script).
    const file = path.join(folder(), base);
    await writeFile(file, source);
    const s = await stat(file);
    const prev = store.files[base];
    store.files[base] = {
      id: prev?.id ?? store.nextId++,
      enabled: prev?.enabled ?? true,
      mtimeMs: s.mtimeMs,
      size: s.size,
      meta: meta as SubstationScriptMeta,
    };
    await save();
    opts.changed();
    return info(base, s.mtimeMs, s.size);
  });

  handle(SCRIPTS_IPC.setEnabled, async (_e, id, enabled) => {
    const name = nameOf(id);
    store.files[name] = { ...store.files[name]!, enabled: enabled === true };
    await save();
    opts.changed();
  });

  handle(SCRIPTS_IPC.remove, async (_e, id) => {
    const name = nameOf(id);
    await shell.trashItem(path.join(folder(), name));
    delete store.files[name];
    await save();
    opts.changed();
  });

  handle(SCRIPTS_IPC.chooseFolder, async (e) => {
    const win = BrowserWindow.fromWebContents(e.sender);
    const options = {
      title: tr('Dossier des scripts'),
      defaultPath: folder(),
      properties: ['openDirectory', 'createDirectory'] as ('openDirectory' | 'createDirectory')[],
    };
    const res = win
      ? await dialog.showOpenDialog(win, options)
      : await dialog.showOpenDialog(options);
    const chosen = res.canceled ? undefined : res.filePaths[0];
    if (!chosen) return null;
    // Autre dossier : autres fichiers, les fiches repartent de zéro.
    store = { ...store, folder: chosen, files: {} };
    await save();
    opts.changed();
    return chosen;
  });

  handle(SCRIPTS_IPC.openFolder, async () => {
    await mkdir(folder(), { recursive: true });
    await shell.openPath(folder());
  });

  handle(SCRIPTS_IPC.setTimeout, async (_e, sec) => {
    const n = Math.round(Number(sec));
    store.timeoutSec = Number.isFinite(n) ? Math.min(600, Math.max(5, n)) : 60;
    await save();
    opts.changed();
  });
}
