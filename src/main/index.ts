import os from 'node:os';
import path from 'node:path';
import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  safeStorage,
  session,
  shell,
  type IpcMainEvent,
  type IpcMainInvokeEvent,
} from 'electron';
import {
  IPC,
  SUBTITLE_EXTENSIONS,
  type AppInfo,
  type InstanceFile,
  type InstanceSummary,
  type LicenceInfo,
  type OpenedFile,
  type ProbeResult,
  type WindowContext,
} from '../shared/ipc';
import { ChosenFiles } from './files';
import { InstanceStore } from './instances';
import { buildMenu } from './menu';
import { fetchFingerprint, PinnedCerts, pemFingerprint } from './certs';
import { loopbackLogin, normalizeInstance, probeInstance, UntrustedCertificateError } from './oidc';
import {
  handleScheme,
  injectRealtimeAuth,
  LOCAL_ORIGIN,
  registerScheme,
  SCHEME,
  type InstanceAccess,
} from './protocol';
import { Recents } from './recents';
import { setupUpdates } from './updates/ipc';

/**
 * Processus principal de Kumolys Substation (cahier des charges, « Architecture technique » et
 * « Sécurité ») : fenêtres isolées (contextIsolation, sandbox, sans Node), navigation bloquée,
 * liens externes dans le navigateur du système, pont limité à une liste fermée de fonctions,
 * jetons d'appareil chiffrés par le trousseau du système et jamais donnés à l'interface.
 */

app.enableSandbox();
registerScheme();

const files = new ChosenFiles();
/**
 * Appels réseau du processus principal : par Chromium (proxy et certificats du système), dans
 * une session à part. Chromium garde en cache le refus d'un certificat : après l'approbation
 * d'un certificat non reconnu, on passe à une nouvelle session, sans ce cache.
 */
let netGeneration = 0;
let netSession: Electron.Session | undefined;
const netFetch = ((input: string | Request, init?: RequestInit) =>
  (netSession ?? session.defaultSession).fetch(input, init)) as unknown as typeof fetch;
let store: InstanceStore;
let recents: Recents;
let certs: PinnedCerts;
let licence: LicenceInfo = { status: 'none' };
const unreachable = new Set<string>();

/** Fichiers passés à l'app avant que l'interface soit prête (double-clic, argument). */
const pending: string[] = [];
const RENDERER_URL = process.env.ELECTRON_RENDERER_URL;
const RENDERER_DIR = path.join(import.meta.dirname, '../renderer');

interface Win {
  win: BrowserWindow;
  ctx: WindowContext;
}
const windows = new Map<number, Win>();

const usable = () => licence.status === 'ok';

/**
 * Hôte de la fenêtre d'une instance dans `kumolys-app://` : ce protocole ne garde pas le port,
 * qui devient un nom (`localhost:3000` → `localhost.port3000`).
 */
function pageHost(origin: string): string {
  const u = new URL(origin);
  return u.port ? `${u.hostname}.port${u.port}` : u.hostname;
}

function hostOf(origin: string): string {
  return new URL(origin).host;
}

/** Jeton de l'instance servie à cette adresse `kumolys-app://<hôte>/`. */
function access(host: string): InstanceAccess | undefined {
  if (!usable()) return undefined;
  for (const i of store.list()) {
    if (pageHost(i.origin) !== host || !i.connected) continue;
    const token = store.token(i.origin);
    return token ? { origin: i.origin, token } : undefined;
  }
  return undefined;
}

function fromArgs(argv: string[]): string[] {
  return argv
    .slice(app.isPackaged ? 1 : 2)
    .filter((a) => !a.startsWith('-') && files.isSubtitle(a));
}

function createWindow(ctx: WindowContext): BrowserWindow {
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
  const id = win.webContents.id;
  windows.set(id, { win, ctx });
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
  if (ctx.kind === 'instance' && ctx.origin) {
    void win.loadURL(`${SCHEME}://${pageHost(ctx.origin)}/instance.html`);
  } else if (RENDERER_URL) {
    void win.loadURL(RENDERER_URL);
  } else {
    void win.loadURL(`${LOCAL_ORIGIN}/index.html`);
  }
  win.on('closed', () => windows.delete(id));
  return win;
}

/** Fenêtre « ordinateur » au premier plan (accueil ou fichier de l'ordinateur). */
function localWindow(): BrowserWindow | null {
  const focused = BrowserWindow.getFocusedWindow();
  const entry = focused ? windows.get(focused.webContents.id) : undefined;
  if (entry && entry.ctx.kind !== 'instance') return focused;
  for (const w of windows.values()) if (w.ctx.kind !== 'instance') return w.win;
  return null;
}

function focusedWindow(): BrowserWindow | null {
  return BrowserWindow.getFocusedWindow() ?? localWindow();
}

/** N'accepte que les appels de nos fenêtres, depuis l'adresse attendue pour chacune. */
function sender(e: IpcMainInvokeEvent | IpcMainEvent): Win | undefined {
  const entry = windows.get(e.sender.id);
  if (!entry) return undefined;
  const url = e.senderFrame?.url ?? '';
  if (entry.ctx.kind === 'instance')
    return entry.ctx.origin && url.startsWith(`${SCHEME}://${pageHost(entry.ctx.origin)}/`)
      ? entry
      : undefined;
  const ok = RENDERER_URL ? url.startsWith(RENDERER_URL) : url.startsWith(`${LOCAL_ORIGIN}/`);
  return ok ? entry : undefined;
}

type Kind = 'local' | 'instance' | 'any';

function guard<A extends unknown[], R>(kind: Kind, fn: (w: Win, ...args: A) => Promise<R> | R) {
  return async (e: IpcMainInvokeEvent, ...args: A): Promise<R> => {
    const w = sender(e);
    const isInstance = w?.ctx.kind === 'instance';
    if (!w || (kind === 'local' && isInstance) || (kind === 'instance' && !isInstance))
      throw new Error('Appel refusé.');
    return fn(w, ...args);
  };
}

function requireLicence(): void {
  if (!usable()) throw new Error('Connectez-vous à une instance Kumolys pour continuer.');
}

const FILTERS = [
  { name: 'Sous-titres', extensions: [...SUBTITLE_EXTENSIONS] },
  { name: 'ASS / SSA', extensions: ['ass', 'ssa'] },
  { name: 'SRT', extensions: ['srt'] },
  { name: 'WebVTT', extensions: ['vtt'] },
  { name: 'TTML', extensions: ['ttml', 'ttml2', 'xml'] },
];

function summaries(): InstanceSummary[] {
  return store.list().map((i) => ({
    ...i,
    host: hostOf(i.origin),
    unreachable: unreachable.has(i.origin),
  }));
}

function broadcast(): void {
  const list = summaries();
  for (const { win } of windows.values()) {
    win.webContents.send(IPC.instancesChanged, list);
    win.webContents.send(IPC.licenceChanged, licence);
  }
}

async function updateLicence(): Promise<void> {
  licence = await store.licence();
  broadcast();
}

/** Renouvelle l'attestation de chaque instance joignable (au lancement, puis toutes les 6 h). */
async function refreshAll(): Promise<void> {
  for (const i of store.list()) {
    if (!i.connected) continue;
    try {
      await store.refresh(i.origin);
      unreachable.delete(i.origin);
    } catch {
      if (store.list().find((x) => x.origin === i.origin)?.connected) unreachable.add(i.origin);
    }
  }
  await updateLicence();
}

/**
 * Certificat non reconnu : accepté seulement s'il est celui que la personne a approuvé pour
 * cette instance ; sinon, vérification habituelle de Chromium. Chromium garde en cache les
 * résultats : on réinstalle la vérification après chaque approbation.
 */
function installCertificateCheck(): void {
  netSession = session.fromPartition(`kumolys-net-${++netGeneration}`);
  for (const ses of [session.defaultSession, netSession]) {
    ses.setCertificateVerifyProc((req, cb) => {
      if (
        req.verificationResult !== 'net::OK' &&
        certs.matches(req.hostname, pemFingerprint(req.certificate.data))
      )
        return cb(0);
      cb(-3);
    });
  }
}

function osName(): string {
  const names: Record<string, string> = { darwin: 'macOS', win32: 'Windows', linux: 'Linux' };
  return `${names[process.platform] ?? process.platform} ${os.release()}`;
}

let loginAbort: AbortController | null = null;

function openInstanceWindow(origin: string, file?: InstanceFile): void {
  // Déjà ouvert : on ramène la fenêtre.
  for (const { win, ctx } of windows.values()) {
    if (ctx.kind !== 'instance' || ctx.origin !== origin) continue;
    if (file ? ctx.file?.space === file.space && ctx.file.path === file.path : !ctx.file) {
      win.focus();
      return;
    }
  }
  const userName = store.list().find((i) => i.origin === origin)?.userName;
  createWindow({ kind: 'instance', origin, file, userName });
}

function registerIpc(): void {
  ipcMain.handle(
    IPC.info,
    guard('any', (): AppInfo => ({
      version: app.getVersion(),
      platform: process.platform,
      arch: process.arch,
    })),
  );
  ipcMain.handle(
    IPC.context,
    guard('any', (w) => w.ctx),
  );
  ipcMain.handle(
    IPC.licence,
    guard('any', () => licence),
  );
  ipcMain.handle(
    IPC.instances,
    guard('any', () => summaries()),
  );

  ipcMain.handle(
    IPC.open,
    guard('local', async (w): Promise<OpenedFile | null> => {
      requireLicence();
      const res = await dialog.showOpenDialog(w.win, {
        properties: ['openFile'],
        filters: FILTERS,
      });
      const file = res.filePaths[0];
      if (res.canceled || !file) return null;
      return openLocal(file);
    }),
  );
  ipcMain.handle(
    IPC.pending,
    guard('local', async (): Promise<OpenedFile | null> => {
      if (!usable()) return null;
      const file = pending.shift();
      return file ? openLocal(file) : null;
    }),
  );
  ipcMain.handle(
    IPC.save,
    guard('local', async (_w, token: unknown, text: unknown) => {
      if (typeof token !== 'string' || typeof text !== 'string')
        throw new Error('Paramètres invalides.');
      await files.save(token, text);
    }),
  );
  ipcMain.handle(
    IPC.saveAs,
    guard('local', async (w, name: unknown, text: unknown) => {
      if (typeof name !== 'string' || typeof text !== 'string')
        throw new Error('Paramètres invalides.');
      const res = await dialog.showSaveDialog(w.win, {
        defaultPath: path.basename(name),
        filters: FILTERS,
      });
      if (res.canceled || !res.filePath) return null;
      if (!files.isSubtitle(res.filePath)) throw new Error('Format de fichier non pris en charge.');
      const token = files.register(res.filePath);
      await files.save(token, text);
      app.addRecentDocument(res.filePath);
      await recents.add({ kind: 'local', path: res.filePath }, path.basename(res.filePath));
      return { token, name: path.basename(res.filePath) };
    }),
  );
  ipcMain.on(IPC.documentState, (e, title: unknown, edited: unknown) => {
    const w = sender(e);
    if (!w) return;
    if (typeof title === 'string') w.win.setTitle(title.slice(0, 200));
    if (typeof edited === 'boolean') w.win.setDocumentEdited(edited);
  });

  ipcMain.handle(
    IPC.probe,
    guard('local', async (_w, address: unknown): Promise<ProbeResult> => {
      if (typeof address !== 'string' || address.length > 300) throw new Error('Adresse invalide.');
      const origin = normalizeInstance(address);
      try {
        return { kind: 'ok', ...(await probeInstance(origin, app.getVersion(), netFetch)) };
      } catch (err) {
        if (!(err instanceof UntrustedCertificateError)) throw err;
        return {
          kind: 'untrusted',
          origin,
          host: new URL(origin).hostname,
          fingerprint: await fetchFingerprint(origin),
        };
      }
    }),
  );
  ipcMain.handle(
    IPC.trust,
    guard('local', async (_w, origin: unknown, fingerprint: unknown) => {
      if (typeof origin !== 'string' || typeof fingerprint !== 'string')
        throw new Error('Paramètres invalides.');
      const target = normalizeInstance(origin);
      // Le certificat n'a pas changé depuis qu'il a été montré.
      if ((await fetchFingerprint(target)) !== fingerprint)
        throw new Error('Le certificat de l’instance a changé : recommencez.');
      await certs.pin(new URL(target).hostname, fingerprint);
      installCertificateCheck();
    }),
  );
  ipcMain.handle(
    IPC.login,
    guard('local', async (_w, origin: unknown) => {
      if (typeof origin !== 'string') throw new Error('Adresse invalide.');
      const target = normalizeInstance(origin);
      const info = await probeInstance(target, app.getVersion(), netFetch);
      loginAbort?.abort();
      const abort = new AbortController();
      loginAbort = abort;
      try {
        const res = await loopbackLogin({
          origin: target,
          openExternal: (url) => shell.openExternal(url),
          device: { name: os.hostname(), os: osName(), appVersion: app.getVersion() },
          signal: abort.signal,
          fetcher: netFetch,
        });
        await store.add(target, info.version, res.token, res.deviceId);
        await store.refresh(target);
        unreachable.delete(target);
      } finally {
        if (loginAbort === abort) loginAbort = null;
      }
      await updateLicence();
      // On revient dans l'app après le navigateur.
      const w = localWindow();
      if (w) {
        if (w.isMinimized()) w.restore();
        w.focus();
      }
      app.focus({ steal: true });
    }),
  );
  ipcMain.on(IPC.cancelLogin, (e) => {
    if (sender(e)) loginAbort?.abort();
  });
  ipcMain.handle(
    IPC.logout,
    guard('local', async (_w, origin: unknown) => {
      if (typeof origin !== 'string') throw new Error('Adresse invalide.');
      for (const { win, ctx } of windows.values())
        if (ctx.kind === 'instance' && ctx.origin === origin) win.close();
      await store.remove(origin);
      unreachable.delete(origin);
      await updateLicence();
    }),
  );
  ipcMain.handle(
    IPC.openInstance,
    guard('any', (w, origin: unknown, file: unknown) => {
      requireLicence();
      if (
        typeof origin !== 'string' ||
        !store.list().some((i) => i.origin === origin && i.connected)
      )
        throw new Error('Instance non connectée.');
      // Une fenêtre d'instance n'ouvre que des fichiers de sa propre instance.
      if (w.ctx.kind === 'instance' && w.ctx.origin !== origin) throw new Error('Appel refusé.');
      openInstanceWindow(origin, parseInstanceFile(file));
    }),
  );
  ipcMain.on(IPC.instanceFile, (e, file: unknown) => {
    const w = sender(e);
    if (!w || w.ctx.kind !== 'instance' || !w.ctx.origin) return;
    const origin = w.ctx.origin;
    const f = parseInstanceFile(file);
    w.ctx = { ...w.ctx, file: f };
    w.win.setTitle(`${f ? f.name : 'Kumolys Substation'} — ${hostOf(origin)}`);
    if (f) void recents.add({ kind: 'instance', origin, file: f }, f.name);
  });
  ipcMain.handle(
    IPC.recents,
    guard('local', () => recents.list()),
  );
  ipcMain.handle(
    IPC.openRecent,
    guard('local', async (_w, id: unknown) => {
      requireLicence();
      const item = typeof id === 'string' ? recents.find(id) : undefined;
      if (!item) throw new Error('Fichier introuvable.');
      if (item.target.kind === 'local') return openLocal(item.target.path);
      openInstanceWindow(item.target.origin, item.target.file);
      return null;
    }),
  );
  ipcMain.on(IPC.home, (e) => {
    if (!sender(e)) return;
    const w = localWindow();
    if (w) w.focus();
    else createWindow({ kind: 'home' });
  });
}

function parseInstanceFile(v: unknown): InstanceFile | undefined {
  if (!v || typeof v !== 'object') return undefined;
  const { space, path: p, name } = v as Record<string, unknown>;
  if (typeof space !== 'string' || typeof p !== 'string' || typeof name !== 'string')
    return undefined;
  if (space.length > 200 || p.length > 4096 || name.length > 255) return undefined;
  return { space, path: p, name };
}

async function openLocal(file: string): Promise<OpenedFile> {
  const opened = await files.open(file);
  app.addRecentDocument(file);
  await recents.add({ kind: 'local', path: file }, opened.name);
  return opened;
}

async function openInWindow(file: string): Promise<void> {
  const win = localWindow();
  if (!win || !usable()) {
    pending.push(file);
    return;
  }
  try {
    win.webContents.send(IPC.openFile, await openLocal(file));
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
    const w = localWindow() ?? focusedWindow();
    if (w) {
      if (w.isMinimized()) w.restore();
      w.focus();
    }
  });
  // macOS : fichier ouvert depuis le Finder.
  app.on('open-file', (e, file) => {
    e.preventDefault();
    void openInWindow(file);
  });

  void app.whenReady().then(async () => {
    const data = app.getPath('userData');
    store = new InstanceStore(
      path.join(data, 'instances.json'),
      {
        available: () =>
          safeStorage.isEncryptionAvailable() &&
          // Sous Linux sans trousseau, Electron chiffrerait avec une clé écrite en clair.
          (process.platform !== 'linux' ||
            safeStorage.getSelectedStorageBackend() !== 'basic_text'),
        encrypt: (s) => safeStorage.encryptString(s),
        decrypt: (b) => safeStorage.decryptString(b),
      },
      netFetch,
    );
    recents = new Recents(path.join(data, 'recents.json'));
    certs = new PinnedCerts(path.join(data, 'certificates.json'));
    await Promise.all([store.load(), recents.load(), certs.load()]);
    licence = await store.licence();

    const ses = session.defaultSession;
    // Aucune autorisation (caméra, micro, notifications…) n'est accordée à l'interface.
    ses.setPermissionRequestHandler((_wc, _perm, cb) => cb(false));
    installCertificateCheck();
    handleScheme({ rendererDir: RENDERER_DIR, devUrl: RENDERER_URL, access, fetch: netFetch });
    injectRealtimeAuth(ses, access);
    registerIpc();
    setupUpdates({
      fetch: netFetch,
      isLocal: (e) => {
        const w = sender(e);
        return !!w && w.ctx.kind !== 'instance';
      },
    });
    buildMenu(focusedWindow);
    createWindow({ kind: 'home' });
    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow({ kind: 'home' });
    });
    void refreshAll();
    setInterval(() => void refreshAll(), 6 * 3_600_000).unref();
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });

  // Aucune page web ne peut s'attacher : seules nos fenêtres existent.
  app.on('web-contents-created', (_e, contents) => {
    contents.on('will-attach-webview', (ev) => ev.preventDefault());
  });
}
