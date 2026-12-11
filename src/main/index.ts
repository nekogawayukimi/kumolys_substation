import { openBeside, relativeTo, shareFile } from './hostFiles';
import { localPath } from './tools/ipc';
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
import { Backups } from './backups';
import { ChosenFiles } from './files';
import { InstanceStore } from './instances';
import {
  buildMenu,
  cleanEditorMenus,
  forgetWindowMenus,
  setEditorMenus,
  setLanguageMenu,
} from './menu';
import { fetchFingerprint, PinnedCerts, pemFingerprint } from './certs';
import { loopbackLogin, normalizeInstance, probeInstance, UntrustedCertificateError } from './oidc';
import {
  handleScheme,
  injectRealtimeAuth,
  LOCAL_HOST,
  LOCAL_ORIGIN,
  registerScheme,
  SCHEME,
  type InstanceAccess,
} from './protocol';
import { Recents } from './recents';
import { setMainLanguage, tr } from './texts';
import { AppSettings } from './settings';
import { effectiveLanguage, languageOfTag } from '../shared/languages';
import type { PreferencesSection } from '../shared/tools';
import type { Caller } from './tools/ipc';
import { setupTools } from './tools/setup';
import { setupGrammar } from './grammar';
import { setupFonts } from './fontsIpc';
import { setupScripts } from './scripts';
import { setupUpdates } from './updates/ipc';
import { PRODUCT_NAME, SUBLIME } from '../shared/edition';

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
let backups: Backups;
let settings: AppSettings;
/** Copies de secours de la session précédente, proposées une fois l'app utilisable. */
let recoverable: Awaited<ReturnType<Backups['list']>> | null = null;
// Kumolys SubLime : aucune instance, l'app est toujours utilisable.
let licence: LicenceInfo = { status: SUBLIME ? 'ok' : 'none' };
const unreachable = new Set<string>();

/** Fichiers passés à l'app avant que l'interface soit prête (double-clic, argument). */
const pending: string[] = [];
const RENDERER_URL = process.env.ELECTRON_RENDERER_URL;
const RENDERER_DIR = path.join(import.meta.dirname, '../renderer');

interface Win {
  win: BrowserWindow;
  ctx: WindowContext;
  /** Fichier affiché : chemin sur l'ordinateur, `'new'` (jamais enregistré) ou `null` (accueil). */
  shown: string | null;
  name: string;
  edited: boolean;
  /** Copie de secours de cette fenêtre. */
  backupId: string;
  /** Fichiers à afficher dès que l'interface est prête. */
  queue: Array<() => Promise<OpenedFile>>;
  /** Interface plantée : la copie de secours est gardée. */
  crashed?: boolean;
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

/**
 * Instance dont une fenêtre de l'ordinateur parcourt les fichiers (« Ouvrir une vidéo de
 * Kumolys ») : la dernière jointe parmi celles connectées.
 */
function localAccess(): InstanceAccess | undefined {
  if (!usable()) return undefined;
  const recent = (i: { lastContact?: number; attestedAt?: number }) =>
    i.lastContact ?? (i.attestedAt ?? 0) * 1000;
  const list = store
    .list()
    .filter((i) => i.connected)
    .sort((a, b) => recent(b) - recent(a));
  for (const i of list) {
    const token = store.token(i.origin);
    if (token) return { origin: i.origin, token };
  }
  return undefined;
}

function fromArgs(argv: string[]): string[] {
  return argv
    .slice(app.isPackaged ? 1 : 2)
    .filter((a) => !a.startsWith('-') && files.isSubtitle(a));
}

function createWindow(
  ctx: WindowContext,
  options: { queue?: Win['queue']; backupId?: string } = {},
): BrowserWindow {
  const prefsWindow = ctx.kind === 'preferences';
  const win = new BrowserWindow({
    width: prefsWindow ? 1100 : 1440,
    height: prefsWindow ? 760 : 900,
    minWidth: prefsWindow ? 760 : 960,
    minHeight: prefsWindow ? 520 : 600,
    title: PRODUCT_NAME,
    backgroundColor: '#1b1b1b',
    show: false,
    webPreferences: {
      preload: path.join(import.meta.dirname, '../preload/index.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      webSecurity: true,
      spellcheck: false,
      // Fenêtre en arrière-plan : la connexion de co-édition reste vivante (sinon « Hors
      // ligne » au retour sur la fenêtre, surtout sous macOS).
      backgroundThrottling: false,
    },
  });
  const id = win.webContents.id;
  const entry: Win = {
    win,
    ctx,
    shown: null,
    name: '',
    edited: false,
    backupId: options.backupId ?? Backups.newId(),
    queue: options.queue ?? [],
  };
  windows.set(id, entry);
  win.once('ready-to-show', () => win.show());
  // Fermeture avec des modifications : dialogue natif Enregistrer / Ne pas enregistrer / Annuler.
  win.webContents.on('will-prevent-unload', (e) => {
    const choice = dialog.showMessageBoxSync(win, {
      type: 'warning',
      message: tr('Enregistrer les modifications de « {name} » ?', { name: entry.name }),
      detail: tr('Sinon, vos modifications seront perdues.'),
      buttons: [tr('Enregistrer'), tr('Ne pas enregistrer'), tr('Annuler')],
      defaultId: 0,
      cancelId: 2,
      noLink: true,
    });
    if (choice === 1) e.preventDefault();
    else if (choice === 0) win.webContents.send(IPC.menu, 'save-and-close');
  });
  win.webContents.on('render-process-gone', (_e, details) => {
    if (details.reason !== 'clean-exit') entry.crashed = true;
  });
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
  win.on('closed', () => {
    windows.delete(id);
    forgetWindowMenus(id);
    if (!entry.crashed) void backups.remove(entry.backupId);
  });
  return win;
}

/** Fenêtre d'accueil ou de fichier de l'ordinateur (ni instance, ni préférences). */
const isDocWindow = (w: Win) => w.ctx.kind === 'home' || w.ctx.kind === 'local';

/** Préférences : une seule fenêtre, ramenée au premier plan et placée sur la section voulue. */
function openPreferences(section?: PreferencesSection): void {
  for (const w of windows.values())
    if (w.ctx.kind === 'preferences') {
      if (section) {
        w.ctx = { ...w.ctx, section };
        w.win.webContents.send(IPC.menu, `prefs-${section}`);
      }
      return bringToFront(w.win);
    }
  createWindow({ kind: 'preferences', section });
}

/** Fenêtre qui affiche déjà ce fichier de l'ordinateur. */
function windowShowing(file: string): BrowserWindow | null {
  for (const w of windows.values()) if (w.ctx.kind === 'local' && w.shown === file) return w.win;
  return null;
}

/** Fenêtre d'accueil libre (aucun fichier affiché), pour y ouvrir un fichier. */
function homeWindow(): BrowserWindow | null {
  for (const w of windows.values())
    if (isDocWindow(w) && w.shown === null && w.queue.length === 0) return w.win;
  return null;
}

function bringToFront(win: BrowserWindow): void {
  if (win.isMinimized()) win.restore();
  win.focus();
}

/** Ouvre un fichier de l'ordinateur dans une nouvelle fenêtre. */
function newFileWindow(open: () => Promise<OpenedFile>, backupId?: string): void {
  createWindow({ kind: 'local' }, { queue: [open], backupId });
}

/** Fenêtre « ordinateur » au premier plan (accueil ou fichier de l'ordinateur). */
function localWindow(): BrowserWindow | null {
  const focused = BrowserWindow.getFocusedWindow();
  const entry = focused ? windows.get(focused.webContents.id) : undefined;
  if (entry && isDocWindow(entry)) return focused;
  for (const w of windows.values()) if (isDocWindow(w)) return w.win;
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

const filters = () => [
  { name: tr('Sous-titres'), extensions: [...SUBTITLE_EXTENSIONS] },
  { name: 'ASS / SSA', extensions: ['ass', 'ssa'] },
  { name: 'SRT', extensions: ['srt'] },
  { name: 'WebVTT', extensions: ['vtt'] },
  { name: 'TTML / DFXP', extensions: ['ttml', 'ttml2', 'dfxp', 'xml'] },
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
  if (!SUBLIME) licence = await store.licence();
  broadcast();
  offerRecovery();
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

/** Identifiant de la session de l’ordinateur. */
function osUserName(): string | undefined {
  try {
    const { username } = os.userInfo();
    return username || undefined;
  } catch {
    return undefined;
  }
}

function registerIpc(): void {
  ipcMain.handle(
    IPC.info,
    guard('any', (): AppInfo => ({
      version: app.getVersion(),
      platform: process.platform,
      arch: process.arch,
      userName: osUserName(),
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
    guard('local', async (w, newWindow: unknown): Promise<OpenedFile | null> => {
      requireLicence();
      const res = await dialog.showOpenDialog(w.win, {
        properties: ['openFile', 'multiSelections'],
        filters: [
          ...filters(),
          {
            name: tr('Vidéos (pistes de sous-titres) et .sup'),
            extensions: [...TRACK_EXTENSIONS],
          },
        ],
      });
      if (res.canceled || res.filePaths.length === 0) return null;
      // Un fichier par fenêtre : la première ouverture reste dans cette fenêtre si elle est
      // libre, les autres (ou toutes si elle affiche déjà un fichier) dans de nouvelles.
      let here: OpenedFile | null = null;
      for (const file of res.filePaths) {
        const already = windowShowing(file);
        if (already) bringToFront(already);
        else if (isTrackSource(file)) {
          // Vidéo ou .sup : nouveau sous-titre, l'éditeur ouvre les pistes (ou lit le PGS).
          if (!here && newWindow !== true) here = trackDocument(file);
          else newFileWindow(async () => trackDocument(file));
        } else if (!here && newWindow !== true) here = await openLocal(file);
        else newFileWindow(() => openLocal(file));
      }
      return here;
    }),
  );
  ipcMain.handle(
    IPC.pending,
    guard('local', async (w): Promise<OpenedFile | null> => {
      if (!usable()) return null;
      const next = w.queue.shift();
      if (next) return next();
      // Fichiers passés au lancement : le premier ici, les autres dans de nouvelles fenêtres.
      const [first, ...rest] = pending.splice(0);
      for (const f of rest) newFileWindow(() => openLocal(f));
      return first ? openLocal(first) : null;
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
        filters: filters(),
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
  // Section projet des .ass : vidéo à côté du sous-titre, et chemin relatif à l'enregistrement.
  ipcMain.handle(
    IPC.projectBeside,
    guard('local', async (_w, token: unknown, relative: unknown) => {
      const subtitle = typeof token === 'string' ? files.entry(token)?.path : undefined;
      if (!subtitle) throw new Error('Fichier inconnu : rouvrez-le.');
      return openBeside(subtitle, relative);
    }),
  );
  ipcMain.handle(
    IPC.projectRelative,
    guard('local', async (_w, token: unknown, media: unknown) => {
      const subtitle = typeof token === 'string' ? files.entry(token)?.path : undefined;
      if (!subtitle) return null;
      return relativeTo(subtitle, localPath(media));
    }),
  );
  ipcMain.on(IPC.documentState, (e, name: unknown, edited: unknown, file: unknown) => {
    const w = sender(e);
    if (!w || w.ctx.kind === 'instance') return;
    if (typeof name !== 'string' || typeof edited !== 'boolean') return;
    w.name = name.slice(0, 200);
    w.edited = edited;
    w.shown =
      file === 'new' ? 'new' : typeof file === 'string' ? (files.entry(file)?.path ?? null) : null;
    w.win.setTitle(w.shown ? `${edited ? '• ' : ''}${w.name} — ${PRODUCT_NAME}` : PRODUCT_NAME);
    w.win.setDocumentEdited(edited);
    if (w.shown && w.shown !== 'new') w.win.setRepresentedFilename(w.shown);
  });
  ipcMain.on(IPC.newWindow, (e, templateId: unknown) => {
    const w = sender(e);
    if (!w || w.ctx.kind === 'instance' || !usable()) return;
    if (typeof templateId !== 'string' || templateId.length > 50) return;
    createWindow({ kind: 'local', template: templateId });
  });
  ipcMain.on(IPC.openDocument, (e, name: unknown, text: unknown) => {
    if (!sender(e) || !usable()) return;
    if (typeof name !== 'string' || typeof text !== 'string') return;
    if (name.length > 255 || text.length > 50_000_000) return;
    newFileWindow(async () => ({ token: '', name, text, encoding: 'utf-8' }));
  });
  ipcMain.on(IPC.backup, (e, name: unknown, text: unknown) => {
    const w = sender(e);
    if (!w || w.ctx.kind === 'instance' || typeof name !== 'string') return;
    if (text === null) {
      void backups.remove(w.backupId);
      return;
    }
    if (typeof text !== 'string') return;
    const local = w.shown && w.shown !== 'new' ? w.shown : undefined;
    const encoding = local ? encodingOf(local) : undefined;
    void backups
      .write({
        id: w.backupId,
        name: name.slice(0, 255),
        path: local,
        encoding,
        text,
        savedAt: Date.now(),
      })
      .catch(() => undefined);
  });

  // Instances Kumolys : absentes de Kumolys SubLime (code retiré du paquet).
  if (!SUBLIME) {
    ipcMain.handle(
      IPC.probe,
      guard('local', async (_w, address: unknown): Promise<ProbeResult> => {
        if (typeof address !== 'string' || address.length > 300)
          throw new Error('Adresse invalide.');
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
    ipcMain.handle(
      IPC.saveToInstance,
      guard('local', async (_w, origin: unknown, folder: unknown, text: unknown) => {
        requireLicence();
        const dir = parseInstanceFile(folder);
        const inst = typeof origin === 'string' ? access(pageHost(origin)) : undefined;
        if (!inst || !dir || typeof text !== 'string') throw new Error('Instance non connectée.');
        if (!files.isSubtitle(dir.name) || /[/\\]/.test(dir.name)) throw new Error('Nom invalide.');
        const saved = await uploadText(inst, dir, text);
        openInstanceWindow(inst.origin, saved);
        return saved;
      }),
    );
    ipcMain.on(IPC.instanceFile, (e, file: unknown) => {
      const w = sender(e);
      if (!w || w.ctx.kind !== 'instance' || !w.ctx.origin) return;
      const origin = w.ctx.origin;
      const f = parseInstanceFile(file);
      w.ctx = { ...w.ctx, file: f };
      // « Épisode 07.ass — km.oyu.li › Studio › Saison 1 » (maquette 1.1.2).
      const folders = f ? f.path.split('/').filter(Boolean).slice(0, -1) : [];
      w.win.setTitle(
        `${f ? f.name : 'Kumolys Substation'} — ${[hostOf(origin), ...folders].join(' › ')}`,
      );
      if (f) void recents.add({ kind: 'instance', origin, file: f }, f.name);
    });
  }
  ipcMain.handle(
    IPC.recents,
    guard('local', () => recents.list()),
  );
  ipcMain.handle(
    IPC.openRecent,
    guard('local', async (_w, id: unknown, newWindow: unknown) => {
      requireLicence();
      const item = typeof id === 'string' ? recents.find(id) : undefined;
      if (!item) throw new Error('Fichier introuvable.');
      if (item.target.kind === 'local') {
        const file = item.target.path;
        const already = windowShowing(file);
        if (already) bringToFront(already);
        else if (newWindow === true) newFileWindow(() => openLocal(file));
        else return openLocal(file);
        return null;
      }
      if (SUBLIME) throw new Error('Fichier introuvable.');
      openInstanceWindow(item.target.origin, item.target.file);
      return null;
    }),
  );
  ipcMain.on(IPC.home, (e) => {
    if (sender(e)) showHome();
  });
  ipcMain.handle(IPC.language, (e) => (sender(e) ? settings.language : 'system'));
  // Menus de l'éditeur joints à la barre de menus du système (une seule barre, 1.1.1).
  ipcMain.on(IPC.editorMenus, (e, menus: unknown) => {
    const w = sender(e);
    if (w) setEditorMenus(w.win, cleanEditorMenus(menus));
  });
}

/** Langue de l'app : menus du système, puis toutes les fenêtres (accueil, éditeur, instances). */
function applyLanguage(): void {
  setMainLanguage(effectiveLanguage(settings.language, app.getLocale()));
  setLanguageMenu(settings.language, languageOfTag(app.getLocale()), (choice) => {
    void settings.setLanguage(choice).then(() => {
      applyLanguage();
      for (const { win } of windows.values())
        if (!win.isDestroyed()) win.webContents.send(IPC.languageChanged, settings.language);
    });
  });
}

/** Appelant des outils (FFmpeg, Whisper, IA) : n'importe laquelle de nos fenêtres. */
function toolsCaller(e: IpcMainInvokeEvent | IpcMainEvent): Caller | undefined {
  const w = sender(e);
  if (!w) return undefined;
  if (w.ctx.kind !== 'instance' || !w.ctx.origin)
    return { pageHost: LOCAL_HOST, instance: localAccess() };
  const inst = access(pageHost(w.ctx.origin));
  return { pageHost: pageHost(w.ctx.origin), instance: inst };
}

/** Trousseau utilisé par safeStorage (affiché dans Préférences › Traduction IA). */
function keychain(): string {
  if (process.platform === 'darwin') return 'macos';
  if (process.platform === 'win32') return 'windows';
  const backend = safeStorage.getSelectedStorageBackend();
  if (backend === 'basic_text' || backend === 'unknown') return 'none';
  if (backend.startsWith('gnome')) return 'gnome';
  if (backend.startsWith('kwallet')) return 'kwallet';
  return 'other';
}

function parseInstanceFile(v: unknown): InstanceFile | undefined {
  if (!v || typeof v !== 'object') return undefined;
  const { space, path: p, name } = v as Record<string, unknown>;
  if (typeof space !== 'string' || typeof p !== 'string' || typeof name !== 'string')
    return undefined;
  if (space.length > 200 || p.length > 4096 || name.length > 255) return undefined;
  return { space, path: p, name };
}

/** Vidéos dont l'éditeur lit les pistes de sous-titres, et sous-titres PGS (.sup). */
const TRACK_EXTENSIONS = ['mkv', 'mk3d', 'mp4', 'm4v', 'mov', 'm2ts', 'mts', 'ts', 'sup'];

function isTrackSource(file: string): boolean {
  return TRACK_EXTENSIONS.includes(path.extname(file).slice(1).toLowerCase());
}

function trackDocument(file: string): OpenedFile {
  const name = path.basename(file);
  return {
    token: '',
    name: `${name.replace(/\.[^.]+$/, '')}.ass`,
    text: '',
    encoding: 'utf-8',
    trackSource: { id: shareFile(file), name },
  };
}

async function openLocal(file: string): Promise<OpenedFile> {
  const opened = await files.open(file);
  app.addRecentDocument(file);
  await recents.add({ kind: 'local', path: file }, opened.name);
  return opened;
}

function encodingOf(file: string): OpenedFile['encoding'] | undefined {
  return files.entry(files.register(file))?.encoding;
}

/** Accueil : la fenêtre d'accueil libre, sinon une nouvelle. */
function showHome(): void {
  const w = homeWindow();
  if (w) bringToFront(w);
  else createWindow({ kind: 'home' });
}

/** Envoi d'un texte dans un dossier d'instance (envoi par morceaux de Kumolys, en un seul). */
async function uploadText(
  inst: InstanceAccess,
  dir: InstanceFile,
  text: string,
): Promise<InstanceFile> {
  const body = Buffer.from(text, 'utf8');
  const call = async <T>(p: string, init: RequestInit): Promise<T> => {
    const headers = new Headers(init.headers);
    headers.set('Authorization', `Bearer ${inst.token}`);
    headers.set('Accept', 'application/json');
    const res = await netFetch(`${inst.origin}/api/v1${p}`, { ...init, headers });
    const json = (await res.json().catch(() => null)) as
      (T & { error?: { message?: string } }) | null;
    if (!res.ok || !json)
      throw new Error(json?.error?.message ?? `L’instance a répondu ${res.status}.`);
    return json;
  };
  const target = `${dir.path.replace(/\/$/, '')}/${dir.name}`;
  const { id } = await call<{ id: string }>('/files/uploads', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ space: dir.space, path: target, size: body.length, conflict: 'rename' }),
  });
  const up = encodeURIComponent(id);
  await call(`/files/uploads/${up}`, {
    method: 'PUT',
    headers: { 'Upload-Offset': '0', 'Content-Type': 'application/offset+octet-stream' },
    body,
  });
  const entry = await call<{ space: string; path: string; name: string }>(
    `/files/uploads/${up}/complete`,
    { method: 'POST' },
  );
  return { space: entry.space, path: entry.path, name: entry.name };
}

/** Fichier › Ouvrir depuis Kumolys… : le sélecteur des instances, dans une fenêtre de l'ordinateur. */
function openFromKumolys(target: BrowserWindow | null): void {
  const w = [...windows.values()].find((x) => x.win === target);
  if (w && isDocWindow(w)) return w.win.webContents.send(IPC.menu, 'open-kumolys');
  const home = homeWindow();
  if (!home) return showHome();
  bringToFront(home);
  home.webContents.send(IPC.menu, 'open-kumolys');
}

/** Fichier ouvert depuis le système (double-clic, glisser sur l'icône) pendant que l'app tourne. */
async function openInWindow(file: string): Promise<void> {
  if (!usable()) {
    pending.push(file);
    return;
  }
  const already = windowShowing(file);
  if (already) return bringToFront(already);
  const home = homeWindow();
  if (!home) return newFileWindow(() => openLocal(file));
  try {
    home.webContents.send(IPC.openFile, await openLocal(file));
    bringToFront(home);
  } catch (err) {
    dialog.showErrorBox(
      tr('Ouverture impossible'),
      err instanceof Error ? err.message : String(err),
    );
  }
}

/**
 * Copies de secours laissées par un arrêt brutal : proposées une fois l'app utilisable (après
 * la connexion s'il le faut), chacune rouverte dans sa fenêtre avec ses modifications.
 */
function offerRecovery(): void {
  const list = recoverable;
  if (!list || list.length === 0 || !usable()) return;
  recoverable = null;
  const parent = localWindow() ?? undefined;
  const options: Electron.MessageBoxOptions = {
    type: 'question',
    message: tr('Rouvrir les fichiers non enregistrés ?'),
    detail: tr(
      'Kumolys Substation s’est fermé sans que ces modifications soient enregistrées : {names}',
      { names: list.map((b) => b.name).join(', ') },
    ),
    buttons: [tr('Rouvrir'), tr('Supprimer')],
    defaultId: 0,
    cancelId: 0,
    noLink: true,
  };
  void (parent ? dialog.showMessageBox(parent, options) : dialog.showMessageBox(options)).then(
    ({ response }) => {
      for (const b of list) {
        if (response !== 0) {
          void backups.remove(b.id);
          continue;
        }
        newFileWindow(async () => {
          const token = b.path ? files.register(b.path, b.encoding) : '';
          return {
            token,
            name: b.name,
            text: b.text,
            encoding: b.encoding ?? 'utf-8',
            recovered: true,
          };
        }, b.id);
      }
    },
  );
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  pending.push(...fromArgs(process.argv));
  app.on('second-instance', (_e, argv) => {
    const list = fromArgs(argv);
    for (const f of list) void openInWindow(f);
    const w = list.length ? null : (localWindow() ?? focusedWindow());
    if (w) bringToFront(w);
  });
  // macOS : fichier ouvert depuis le Finder.
  app.on('open-file', (e, file) => {
    e.preventDefault();
    void openInWindow(file);
  });

  void app.whenReady().then(async () => {
    const data = app.getPath('userData');
    const crypt = {
      available: () =>
        safeStorage.isEncryptionAvailable() &&
        // Sous Linux sans trousseau, Electron chiffrerait avec une clé écrite en clair.
        (process.platform !== 'linux' || safeStorage.getSelectedStorageBackend() !== 'basic_text'),
      encrypt: (s: string) => safeStorage.encryptString(s),
      decrypt: (b: Buffer) => safeStorage.decryptString(b),
    };
    store = new InstanceStore(path.join(data, 'instances.json'), crypt, netFetch);
    recents = new Recents(path.join(data, 'recents.json'));
    certs = new PinnedCerts(path.join(data, 'certificates.json'));
    backups = new Backups(path.join(data, 'backups'));
    settings = new AppSettings(path.join(data, 'settings.json'));
    await Promise.all([store.load(), recents.load(), certs.load(), settings.load()]);
    applyLanguage();
    recoverable = await backups.list();
    if (!SUBLIME) licence = await store.licence();

    const ses = session.defaultSession;
    // Aucune autorisation (caméra, micro, notifications…) n'est accordée à l'interface, sauf
    // le presse-papiers à nos propres fenêtres : « Coller » du clic droit des lignes de
    // Substation lit le presse-papiers du système (Ctrl+V, lui, n'en a pas besoin).
    const clipboard = new Set(['clipboard-read', 'clipboard-sanitized-write']);
    const ours = (wc: Electron.WebContents | null) => !!wc && windows.has(wc.id);
    ses.setPermissionRequestHandler((wc, perm, cb) => cb(clipboard.has(perm) && ours(wc)));
    // Vérifications : comportement par défaut d'Electron (accordé), sauf le presse-papiers.
    ses.setPermissionCheckHandler((wc, perm) => (clipboard.has(perm) ? ours(wc) : true));
    installCertificateCheck();
    const tools = await setupTools({
      caller: toolsCaller,
      fetch: netFetch,
      crypt,
      keychain,
      openPreferences,
    });
    app.on('before-quit', tools.stop);
    const grammar = await setupGrammar({
      windowKind: (e) => {
        const w = sender(e);
        return w ? (w.ctx.kind === 'instance' ? 'instance' : 'local') : undefined;
      },
      changed: () => {
        for (const { win } of windows.values())
          if (!win.isDestroyed()) win.webContents.send('tools:changed');
      },
    });
    app.on('before-quit', grammar.stop);
    const fonts = await setupFonts({
      allowed: (e) => !!sender(e),
      changed: () => {
        for (const { win } of windows.values())
          if (!win.isDestroyed()) win.webContents.send('tools:changed');
      },
    });
    await setupScripts({
      allowed: (e) => !!sender(e),
      changed: () => {
        for (const { win } of windows.values())
          if (!win.isDestroyed()) win.webContents.send('tools:changed');
      },
    });
    handleScheme({
      rendererDir: RENDERER_DIR,
      devUrl: RENDERER_URL,
      access,
      localAccess,
      instanceAt: (origin) => {
        try {
          return access(pageHost(origin));
        } catch {
          return undefined;
        }
      },
      fetch: netFetch,
      media: (token, host) => tools.tokens.get(token, host),
      fontCache: { cache: fonts.cache, enabled: () => fonts.prefs.get().keepCloudCache },
    });
    injectRealtimeAuth(ses, access);
    registerIpc();
    setupUpdates({
      fetch: netFetch,
      isLocal: (e) => {
        const w = sender(e);
        return !!w && w.ctx.kind !== 'instance';
      },
    });
    buildMenu(focusedWindow, showHome, openPreferences, openFromKumolys);
    createWindow({ kind: 'home' });
    offerRecovery();
    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow({ kind: 'home' });
    });
    if (!SUBLIME) {
      void refreshAll();
      setInterval(() => void refreshAll(), 6 * 3_600_000).unref();
    }
  });

  // Fermer la dernière fenêtre quitte l'app partout, macOS compris (Substation 1.1.3) : rien ne
  // reste ouvert en arrière-plan (FFmpeg, Whisper et OCR s'arrêtent avec elle, voir before-quit).
  app.on('window-all-closed', () => app.quit());

  // Aucune page web ne peut s'attacher : seules nos fenêtres existent.
  app.on('web-contents-created', (_e, contents) => {
    contents.on('will-attach-webview', (ev) => ev.preventDefault());
  });
}
