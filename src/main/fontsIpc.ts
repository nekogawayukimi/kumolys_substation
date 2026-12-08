import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  type IpcMainEvent,
  type IpcMainInvokeEvent,
} from 'electron';
import { FONTS_IPC, type FontPrefs, type FontsStatus } from '../shared/fonts';
import { CloudFontCache, FontPrefsStore, LocalFonts } from './fonts';
import { tr } from './texts';

const SAFE_NAME = /^[^\\/:*?"<>|\0]{1,200}\.(ttf|otf|ttc|otc|woff2?|zip)$/i;

/**
 * Polices de l'ordinateur et cache des polices du cloud (Préférences › Polices). Rend de quoi
 * relayer les polices d'une instance (cache hors ligne) au protocole de l'app.
 */
export async function setupFonts(opts: {
  allowed: (e: IpcMainInvokeEvent | IpcMainEvent) => boolean;
  changed: () => void;
}): Promise<{ cache: CloudFontCache; prefs: FontPrefsStore }> {
  const data = app.getPath('userData');
  const prefs = new FontPrefsStore(path.join(data, 'fonts.json'));
  await prefs.load();
  const local = new LocalFonts(path.join(data, 'fonts-index.json'));
  const cache = new CloudFontCache(path.join(data, 'font-cache'));
  // Lecture des polices en arrière-plan dès le départ : la liste est prête à l'ouverture.
  void local.list();

  const handle = (channel: string, fn: (e: IpcMainInvokeEvent, ...args: unknown[]) => unknown) =>
    ipcMain.handle(channel, (e, ...args) => {
      if (!opts.allowed(e)) throw new Error('Fenêtre inconnue.');
      return fn(e, ...args);
    });

  const status = async (): Promise<FontsStatus> => ({
    prefs: prefs.get(),
    localCount: (await local.list()).length,
    cacheBytes: await cache.size(),
  });

  handle(FONTS_IPC.list, async () => (prefs.get().local ? local.list() : []));
  handle(FONTS_IPC.read, async (_e, key) => {
    if (typeof key !== 'string') throw new Error('Paramètres invalides.');
    return new Uint8Array(await local.read(key));
  });
  handle(FONTS_IPC.status, () => status());
  handle(FONTS_IPC.setPrefs, async (_e, patch) => {
    const next = await prefs.set((patch ?? {}) as Partial<FontPrefs>);
    if (!next.keepCloudCache) await cache.clear();
    opts.changed();
    return next;
  });
  handle(FONTS_IPC.clearCache, async () => {
    await cache.clear();
    opts.changed();
  });
  handle(FONTS_IPC.refresh, async () => {
    const n = (await local.refresh()).length;
    opts.changed();
    return n;
  });
  handle(FONTS_IPC.saveFolder, async (e, files) => {
    if (!Array.isArray(files)) throw new Error('Paramètres invalides.');
    const list = files.filter(
      (f): f is { name: string; data: Uint8Array } =>
        !!f &&
        typeof (f as { name?: unknown }).name === 'string' &&
        SAFE_NAME.test((f as { name: string }).name) &&
        (f as { data?: unknown }).data instanceof Uint8Array,
    );
    if (!list.length) return null;
    const win = BrowserWindow.fromWebContents(e.sender);
    const options: Electron.OpenDialogOptions = {
      title: tr('Dossier où copier les polices'),
      properties: ['openDirectory', 'createDirectory'],
    };
    const res = win
      ? await dialog.showOpenDialog(win, options)
      : await dialog.showOpenDialog(options);
    const dir = res.canceled ? null : (res.filePaths[0] ?? null);
    if (!dir) return null;
    await mkdir(dir, { recursive: true });
    for (const f of list) await writeFile(path.join(dir, path.basename(f.name)), f.data);
    return dir;
  });
  handle(FONTS_IPC.saveZip, async (e, name, bytes) => {
    if (typeof name !== 'string' || !SAFE_NAME.test(name) || !(bytes instanceof Uint8Array))
      throw new Error('Paramètres invalides.');
    const win = BrowserWindow.fromWebContents(e.sender);
    const options: Electron.SaveDialogOptions = {
      title: tr('Enregistrer l’archive des polices'),
      defaultPath: path.join(app.getPath('documents'), path.basename(name)),
      filters: [{ name: 'Zip', extensions: ['zip'] }],
    };
    const res = win
      ? await dialog.showSaveDialog(win, options)
      : await dialog.showSaveDialog(options);
    if (res.canceled || !res.filePath) return null;
    await writeFile(res.filePath, bytes);
    return res.filePath;
  });
  return { cache, prefs };
}
