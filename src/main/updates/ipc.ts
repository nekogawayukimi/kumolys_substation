import { REPOSITORY } from '../../shared/edition';
import path from 'node:path';
import {
  app,
  BrowserWindow,
  ipcMain,
  shell,
  type IpcMainEvent,
  type IpcMainInvokeEvent,
} from 'electron';
import { IPC, type UpdateInfo, type UpdatePrefs } from '../../shared/ipc';
import { setUpdateReady } from '../menu';
import { applyUpdate, installKind } from './install';
import { keyFingerprint } from './manifest';
import { Updater } from './updater';

const ISSUES = `${REPOSITORY}/issues/new`;
const SIX_HOURS = 6 * 3_600_000;

/**
 * Mises à jour signées (maquettes « installateurs ») : recherche au démarrage puis toutes les
 * 24 h, téléchargement en arrière-plan si choisi, installation après la fermeture normale de
 * l'app (les fenêtres demandent d'enregistrer avant de se fermer).
 */
export function setupUpdates(opts: {
  fetch: typeof fetch;
  /** L'appel vient-il d'une fenêtre locale de l'app (pas d'une page d'instance) ? */
  isLocal: (e: IpcMainInvokeEvent | IpcMainEvent) => boolean;
}): Updater {
  const kind = installKind();
  const updater = new Updater({
    fetch: opts.fetch,
    version: app.getVersion(),
    platform: process.platform,
    arch: process.arch,
    linuxKind: kind === 'deb' || kind === 'rpm' ? kind : 'appimage',
    dir: path.join(app.getPath('userData'), 'updates'),
    // Essais seulement : jamais dans l'app installée.
    releases: app.isPackaged
      ? undefined
      : process.env.KUMOLYS_UPDATE_RELEASES ||
        app.commandLine.getSwitchValue('kumolys-update-releases') ||
        undefined,
    install: (file, entry, relaunch) => applyUpdate(file, entry, process.execPath, relaunch),
  });

  updater.onChange((state) => {
    for (const w of BrowserWindow.getAllWindows())
      if (!w.isDestroyed()) w.webContents.send(IPC.updateChanged, state);
    if (state.status === 'available' && updater.prefs.background) void updater.download();
    setUpdateReady(state.status === 'ready' ? state.version : undefined);
  });

  const local =
    <A extends unknown[], R>(fn: (...args: A) => R) =>
    (e: IpcMainInvokeEvent, ...args: A): R => {
      if (!opts.isLocal(e)) throw new Error('Appel refusé.');
      return fn(...args);
    };
  const localSend =
    <A extends unknown[]>(fn: (...args: A) => void) =>
    (e: IpcMainEvent, ...args: A): void => {
      if (opts.isLocal(e)) fn(...args);
    };

  ipcMain.handle(
    IPC.updates,
    local((): UpdateInfo => ({
      state: updater.state,
      prefs: updater.prefs,
      keyFingerprint: keyFingerprint(),
      installKind: kind,
    })),
  );
  ipcMain.handle(
    IPC.updateCheck,
    local(() => updater.check(true)),
  );
  ipcMain.handle(
    IPC.updatePrefs,
    local((patch: unknown) => {
      const p = (patch ?? {}) as Partial<UpdatePrefs>;
      const clean: Partial<UpdatePrefs> = {};
      for (const k of ['auto', 'background', 'installOnQuit'] as const)
        if (typeof p[k] === 'boolean') clean[k] = p[k];
      if (Array.isArray(p.skipped)) clean.skipped = p.skipped.filter((v) => typeof v === 'string');
      return updater.setPrefs(clean);
    }),
  );
  ipcMain.handle(
    IPC.updateDownload,
    local(() => updater.download()),
  );
  ipcMain.on(
    IPC.updateCancel,
    localSend(() => updater.cancel()),
  );
  ipcMain.handle(
    IPC.updateDismiss,
    local(async (skip: unknown) => {
      const s = updater.state;
      if (skip === true && 'version' in s) await updater.skip(s.version as string);
      else await updater.dismiss();
    }),
  );
  ipcMain.handle(
    IPC.updateInstall,
    local(async (now: unknown) => {
      if (!updater.isReady) return;
      installAtQuit = true;
      relaunch = now === true;
      if (relaunch) app.quit();
      else updater.schedule();
    }),
  );
  ipcMain.on(
    IPC.updateReport,
    localSend(() => {
      const s = updater.state;
      const body = [
        `Version installée : ${app.getVersion()} (${process.platform}, ${process.arch})`,
        `État : ${JSON.stringify(s)}`,
      ].join('\n');
      const url = `${ISSUES}?title=${encodeURIComponent('Mise à jour refusée')}&body=${encodeURIComponent(body)}`;
      void shell.openExternal(url);
    }),
  );

  // Installation après la fermeture normale de toutes les fenêtres.
  let installAtQuit = false;
  let relaunch = false;
  let installing = false;
  app.on('will-quit', (e) => {
    if (installing || !updater.isReady || !(installAtQuit || updater.prefs.installOnQuit)) return;
    e.preventDefault();
    installing = true;
    void updater
      .install(relaunch)
      .catch(() => false)
      .finally(() => app.exit(0));
  });

  void updater.load().then(() => {
    const tick = () => {
      if (updater.due()) void updater.check();
    };
    tick();
    setInterval(tick, SIX_HOURS).unref();
  });
  return updater;
}
