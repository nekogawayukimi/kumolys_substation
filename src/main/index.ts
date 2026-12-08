import path from 'node:path';
import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  session,
  shell,
  type IpcMainInvokeEvent,
} from 'electron';
import { IPC, SUBTITLE_EXTENSIONS, type AppInfo, type OpenedFile } from '../shared/ipc';
import { ChosenFiles } from './files';
import { buildMenu } from './menu';

/**
 * Processus principal de Kumolys Substation (cahier des charges, « Architecture technique » et
 * « Sécurité ») : fenêtre isolée (contextIsolation, sandbox, sans Node), navigation bloquée,
 * liens externes dans le navigateur du système, pont limité à une liste fermée de fonctions.
 */

app.enableSandbox();
const files = new ChosenFiles();
let mainWindow: BrowserWindow | null = null;
/** Fichiers passés à l'app avant que l'interface soit prête (double-clic, argument). */
const pending: string[] = [];

const RENDERER_URL = process.env.ELECTRON_RENDERER_URL;

function fromArgs(argv: string[]): string[] {
  return argv
    .slice(app.isPackaged ? 1 : 2)
    .filter((a) => !a.startsWith('-') && files.isSubtitle(a));
}

function createWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 960,
    minHeight: 600,
    title: 'Kumolys Substation',
    backgroundColor: '#1b1b1b',
    show: false,
    webPreferences: {
      preload: path.join(import.meta.dirname, '../preload/index.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      webSecurity: true,
      spellcheck: false,
    },
  });
  win.once('ready-to-show', () => win.show());
  // Aucune navigation hors de l'interface, aucune nouvelle fenêtre : les liens https
  // s'ouvrent dans le navigateur du système.
  win.webContents.on('will-navigate', (e, url) => {
    if (url !== win.webContents.getURL()) e.preventDefault();
  });
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\//.test(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });
  if (RENDERER_URL) void win.loadURL(RENDERER_URL);
  else void win.loadFile(path.join(import.meta.dirname, '../renderer/index.html'));
  win.on('closed', () => {
    if (mainWindow === win) mainWindow = null;
  });
  return win;
}

/** N'accepte que les appels de la fenêtre de l'app (et de son interface). */
function trusted(e: IpcMainInvokeEvent): boolean {
  const url = e.senderFrame?.url ?? '';
  const ok = RENDERER_URL ? url.startsWith(RENDERER_URL) : url.startsWith('file://');
  return ok && BrowserWindow.fromWebContents(e.sender) === mainWindow;
}

function guard<A extends unknown[], R>(fn: (...args: A) => Promise<R> | R) {
  return async (e: IpcMainInvokeEvent, ...args: A): Promise<R> => {
    if (!trusted(e)) throw new Error('Appel refusé.');
    return fn(...args);
  };
}

const FILTERS = [
  { name: 'Sous-titres', extensions: [...SUBTITLE_EXTENSIONS] },
  { name: 'ASS / SSA', extensions: ['ass', 'ssa'] },
  { name: 'SRT', extensions: ['srt'] },
  { name: 'WebVTT', extensions: ['vtt'] },
  { name: 'TTML', extensions: ['ttml', 'ttml2', 'xml'] },
];

function registerIpc(): void {
  ipcMain.handle(
    IPC.info,
    guard((): AppInfo => ({
      version: app.getVersion(),
      platform: process.platform,
      arch: process.arch,
    })),
  );
  ipcMain.handle(
    IPC.open,
    guard(async (): Promise<OpenedFile | null> => {
      const res = await dialog.showOpenDialog(mainWindow!, {
        properties: ['openFile'],
        filters: FILTERS,
      });
      const file = res.filePaths[0];
      if (res.canceled || !file) return null;
      app.addRecentDocument(file);
      return files.open(file);
    }),
  );
  ipcMain.handle(
    IPC.pending,
    guard(async (): Promise<OpenedFile | null> => {
      const file = pending.shift();
      return file ? files.open(file) : null;
    }),
  );
  ipcMain.handle(
    IPC.save,
    guard(async (token: unknown, text: unknown) => {
      if (typeof token !== 'string' || typeof text !== 'string')
        throw new Error('Paramètres invalides.');
      await files.save(token, text);
    }),
  );
  ipcMain.handle(
    IPC.saveAs,
    guard(async (name: unknown, text: unknown) => {
      if (typeof name !== 'string' || typeof text !== 'string')
        throw new Error('Paramètres invalides.');
      const res = await dialog.showSaveDialog(mainWindow!, {
        defaultPath: path.basename(name),
        filters: FILTERS,
      });
      if (res.canceled || !res.filePath) return null;
      if (!files.isSubtitle(res.filePath)) throw new Error('Format de fichier non pris en charge.');
      const token = files.register(res.filePath);
      await files.save(token, text);
      app.addRecentDocument(res.filePath);
      return { token, name: path.basename(res.filePath) };
    }),
  );
  ipcMain.on(IPC.documentState, (e, title: unknown, edited: unknown) => {
    if (BrowserWindow.fromWebContents(e.sender) !== mainWindow || !mainWindow) return;
    if (typeof title === 'string') mainWindow.setTitle(title.slice(0, 200));
    if (typeof edited === 'boolean') mainWindow.setDocumentEdited(edited);
  });
}

async function openInWindow(file: string): Promise<void> {
  if (!mainWindow) {
    pending.push(file);
    return;
  }
  try {
    mainWindow.webContents.send(IPC.openFile, await files.open(file));
  } catch (err) {
    dialog.showErrorBox('Ouverture impossible', err instanceof Error ? err.message : String(err));
  }
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  pending.push(...fromArgs(process.argv));
  app.on('second-instance', (_e, argv) => {
    for (const f of fromArgs(argv)) void openInWindow(f);
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });
  // macOS : fichier ouvert depuis le Finder.
  app.on('open-file', (e, file) => {
    e.preventDefault();
    void openInWindow(file);
  });

  void app.whenReady().then(() => {
    // Aucune autorisation (caméra, micro, notifications…) n'est accordée à l'interface.
    session.defaultSession.setPermissionRequestHandler((_wc, _perm, cb) => cb(false));
    registerIpc();
    buildMenu(() => mainWindow);
    mainWindow = createWindow();
    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) mainWindow = createWindow();
    });
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });

  // Aucune page web ne peut s'attacher : seules nos fenêtres existent.
  app.on('web-contents-created', (_e, contents) => {
    contents.on('will-attach-webview', (ev) => ev.preventDefault());
  });
}
